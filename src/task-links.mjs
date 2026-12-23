function normalizeId(value) {
  if (typeof value === 'string') return value.trim();
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

function storedLinks(task) {
  const extra = Array.isArray(task?.goalLinks) ? task.goalLinks : [];
  return [{ goalId: task?.goalId, milestoneId: task?.milestoneId }, ...extra];
}

export function linksForTask(task) {
  const links = new Map();
  for (const entry of storedLinks(task)) {
    const goalId = normalizeId(entry?.goalId);
    if (!goalId) continue;
    const milestoneId = normalizeId(entry.milestoneId);
    const key = JSON.stringify([goalId, milestoneId]);
    if (!links.has(key)) links.set(key, { goalId, milestoneId });
  }
  return [...links.values()];
}

function setGoalLinks(task, links) {
  const [primary, ...extra] = links;
  return { ...task, goalId: primary?.goalId ?? '', milestoneId: primary?.milestoneId ?? '', goalLinks: extra };
}

export function detachCompletedGoalLinks(tasks, goalId, milestoneId) {
  const matches = link => link.goalId === String(goalId) && (milestoneId == null || link.milestoneId === String(milestoneId));
  const detached = new Map();
  for (const task of tasks) {
    const links = linksForTask(task);
    const removed = links.filter(matches);
    if (!removed.length) continue;
    const finished = task.completed || !task.repeat && Number(task.minutes) > 0 && Number(task.doneMinutes) >= Number(task.minutes);
    if (!finished) return { blocked: task };
    detached.set(String(task.id), { task, removed, kept: links.filter(link => !matches(link)) });
  }

  return {
    tasks: tasks.map(task => {
      const record = detached.get(String(task.id));
      return record ? setGoalLinks(task, record.kept) : task;
    }),
    restore(current) {
      return current.map(task => {
        const record = detached.get(String(task.id));
        if (!record) return task;
        const present = linksForTask(task);
        const unchanged = present.length === record.kept.length && present.every((link, index) =>
          link.goalId === record.kept[index].goalId && link.milestoneId === record.kept[index].milestoneId);
        if (unchanged) {
          const restored = { ...task };
          for (const field of ['goalId', 'milestoneId', 'goalLinks']) {
            if (Object.hasOwn(record.task, field)) restored[field] = record.task[field];
            else delete restored[field];
          }
          return restored;
        }
        return setGoalLinks(task, linksForTask({ goalLinks: [...present, ...record.removed] }));
      });
    },
  };
}

export function categoriesForTask(task) {
  const extra = Array.isArray(task?.categoryIds) ? task.categoryIds : [];
  return [...new Set([task?.categoryId, ...extra].map(normalizeId).filter(Boolean))];
}

export function validTaskDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function milestoneDateBounds(goal, stageId) {
  const stages = goal?.milestones ?? [];
  const index = stageId == null ? -1 : stages.findIndex(stage => normalizeId(stage.id) === normalizeId(stageId));
  const position = index < 0 ? stages.length : index;
  const earlier = stages.slice(0, position).flatMap(stage => [stage.startDate, stage.due]);
  const later = stages.slice(position + 1).map(stage => stage.due);
  return {
    min: [goal?.startDate, stages[position]?.startDate, ...earlier].filter(validTaskDate).sort().at(-1),
    max: [goal?.due, ...later].filter(validTaskDate).sort()[0],
  };
}

export function taskGoalWindow(task, goalsMap) {
  const goals = new Set();
  const milestones = new Set();
  let invalid = storedLinks(task).some(entry => normalizeId(entry?.milestoneId) && !normalizeId(entry?.goalId));
  for (const link of linksForTask(task)) {
    const goal = goalsMap.get(link.goalId);
    if (!goal) {
      invalid = true;
      continue;
    }
    goals.add(goal);
    if (!link.milestoneId) continue;
    const milestone = goal.milestones?.find(item => normalizeId(item?.id) === link.milestoneId);
    if (milestone) milestones.add(milestone);
    else invalid = true;
  }

  const constraints = [...goals, ...milestones];
  return {
    start: constraints.map(item => item.startDate).filter(validTaskDate).sort().at(-1),
    end: constraints.map(item => item.due).filter(validTaskDate).sort()[0],
    goals: [...goals], milestones: [...milestones], invalid,
    rank: milestones.size ? 2 : goals.size ? 1 : 0,
  };
}
