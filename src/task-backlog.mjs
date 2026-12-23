import { taskPriority } from './schedule.mjs';
import { categoriesForTask, linksForTask, taskGoalWindow, validTaskDate } from './task-links.mjs';
import { compareTaskImportance, importanceValues, taskImportance } from './task-priority.mjs';

export const taskPriorities = [['0', 'الآن'], ['1', 'هام وعاجل'], ['2', 'هام'], ['3', 'عاجل'], ['4', 'عادي']];
const priorityNumber = new Intl.NumberFormat('ar-SA');

export function orderedTaskGoals(goals, order) {
  if (!Array.isArray(order) || !order.length) return goals;
  const positions = new Map(order.map((id, index) => [String(id), index]));
  return [...goals].sort((first, second) =>
    (positions.get(String(first.id)) ?? order.length) - (positions.get(String(second.id)) ?? order.length));
}

const flatGroup = (id, title, entries) => ({ id, title, sections: [{ id: 'rows', entries }] });

const emptyProgress = () => ({ completed: 0, total: 0, recurring: 0 });
const progressId = value => String(value ?? '').trim();

export function taskProgressTotals(tasks, goals, today) {
  const overall = emptyProgress();
  const unlinked = emptyProgress();
  const goalsById = new Map(goals.map(goal => [progressId(goal.id), goal]));
  const byGoal = new Map([...goalsById].map(([id, goal]) => [id, {
    ...emptyProgress(),
    stages: new Map((goal.milestones ?? []).map(stage => [progressId(stage.id), emptyProgress()])),
  }]));
  const referenceDay = validTaskDate(today) ? today : undefined;
  const seen = new Set();

  for (const task of tasks) {
    const id = progressId(task.id);
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);

    const days = task.repeat?.days;
    const recurring = Array.isArray(days) && days.some(day => Number.isInteger(day) && day >= 0 && day <= 6);
    const minutes = Number(task.minutes);
    const done = Number(task.doneMinutes);
    const completed = task.completed === true ||
      (!recurring && Number.isFinite(minutes) && minutes > 0 && Number.isFinite(done) && done >= minutes);

    if (referenceDay && recurring && !completed) {
      const { end } = taskGoalWindow(task, goalsById);
      const expired = [task.repeat.until, task.due, end].some(date => validTaskDate(date) && date < referenceDay);
      if (expired) continue;
    }

    const linked = new Set();
    for (const { goalId, milestoneId } of linksForTask(task)) {
      const goal = byGoal.get(goalId);
      if (!goal) continue;
      linked.add(goal);
      const stage = goal.stages.get(milestoneId);
      if (stage) linked.add(stage);
    }
    if (!linked.size) linked.add(unlinked);
    linked.add(overall);
    for (const progress of linked) {
      if (recurring && !completed) progress.recurring++;
      else {
        progress.total++;
        if (completed) progress.completed++;
      }
    }
  }

  return {
    overall,
    goals: Object.fromEntries([...byGoal].map(([id, { stages, ...progress }]) =>
      [id, { ...progress, stages: Object.fromEntries(stages) }])),
    unlinked,
  };
}

export function backlogGroups(entries, { goals, categories }, plan, mode, categoryFilter) {
  const position = entry => entry.placement?.startsAt ?? plan.tasks[entry.task.id]?.bookings?.[0]?.startsAt ?? Infinity;
  const ordered = [...entries].sort((a, b) => {
    const priority = compareTaskImportance(a.task, b.task);
    const schedule = position(a) - position(b) ||
      (plan.tasks[a.task.id]?.order ?? Infinity) - (plan.tasks[b.task.id]?.order ?? Infinity);
    return (mode === 'priority' ? priority || schedule : schedule || priority) ||
      a.task.title.localeCompare(b.task.title) || (a.completion?.day ?? '').localeCompare(b.completion?.day ?? '');
  });
  if (mode === 'priority') {
    const now = ordered.filter(({ task }) => taskPriority(task) === 0);
    return [...(now.length ? [flatGroup('now', 'الآن', now)] : []), ...importanceValues.flatMap(importance => {
      const rows = ordered.filter(({ task }) => taskPriority(task) !== 0 && taskImportance(task) === importance);
      return rows.length ? [flatGroup(`importance:${importance}`, `الأولوية ${priorityNumber.format(importance)}`, rows)] : [];
    })];
  }
  if (mode === 'category') {
    const visibleCategories = categoryFilter ? categories.filter(category => String(category.id) === String(categoryFilter)) : categories;
    const byCategory = new Map(visibleCategories.map(category => [String(category.id), { ...category, entries: [] }]));
    const unclassified = [];
    for (const entry of ordered) {
      const groups = categoriesForTask(entry.task).map(id => byCategory.get(id)).filter(Boolean);
      if (groups.length) for (const group of groups) group.entries.push(entry);
      else unclassified.push(entry);
    }
    const groups = [...byCategory.values()].filter(category => category.entries.length)
      .map(category => flatGroup(`category:${category.id}`, category.title, category.entries));
    if (unclassified.length) groups.push(flatGroup('unclassified', 'بدون فئة', unclassified));
    return groups;
  }

  const unlinked = { id: 'unlinked', title: 'بدون هدف', entries: [] };
  const byGoal = new Map(goals.map(goal => [String(goal.id), {
    id: `goal:${goal.id}`, title: goal.title,
    stages: new Map((goal.milestones ?? []).map(stage => [String(stage.id), { id: `stage:${stage.id}`, title: stage.title, entries: [] }])),
    direct: { id: 'direct', title: 'بدون مرحلة', entries: [] },
  }]));
  for (const entry of ordered) {
    const matched = new Map();
    for (const { goalId, milestoneId } of linksForTask(entry.task)) {
      const goal = byGoal.get(goalId);
      if (!goal) continue;
      if (!matched.has(goal)) matched.set(goal, new Set());
      const sections = matched.get(goal);
      const stage = goal.stages.get(milestoneId);
      if (stage) { sections.delete(goal.direct); sections.add(stage); }
      else if (!sections.size) sections.add(goal.direct);
    }
    if (!matched.size) unlinked.entries.push(entry);
    for (const sections of matched.values()) for (const section of sections) section.entries.push(entry);
  }
  const result = [...byGoal.values()].flatMap(({ id, title, stages, direct }) => {
    const sections = [...stages.values(), direct].filter(section => section.entries.length);
    return sections.length ? [{ id, title, sections }] : [];
  });
  if (unlinked.entries.length) result.push(flatGroup(unlinked.id, unlinked.title, unlinked.entries));
  return result;
}

// Automatic duration estimate: the median of similar tasks (same milestone, then goal, then tag, then category), else 30 minutes.
export function estimateTaskMinutes(tasks, { goalId, milestoneId, tags = [], categoryId } = {}) {
  const valid = (tasks ?? []).filter(task => !task.habit && Number.isInteger(task.minutes) && task.minutes > 0 && task.minutes <= 1440);
  const goal = String(goalId ?? '');
  const stage = String(milestoneId ?? '');
  const linked = matches => valid.filter(task => linksForTask(task).some(matches));
  const wanted = new Set(tags.map(tag => String(tag).toLocaleLowerCase('ar')));
  const groups = [
    stage && goal ? linked(link => link.goalId === goal && link.milestoneId === stage) : [],
    goal ? linked(link => link.goalId === goal) : [],
    wanted.size ? valid.filter(task => (task.tags ?? []).some(tag => wanted.has(String(tag).toLocaleLowerCase('ar')))) : [],
    categoryId ? valid.filter(task => categoriesForTask(task).includes(String(categoryId))) : [],
  ];
  const sample = groups.find(group => group.length >= 2) ?? groups.find(group => group.length) ?? [];
  if (!sample.length) return 30;
  const sorted = sample.map(task => task.minutes).sort((a, b) => a - b);
  const middle = sorted[Math.floor((sorted.length - 1) / 2)];
  return Math.max(5, Math.round(middle / 5) * 5);
}
