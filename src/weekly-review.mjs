// The weekly review: a mandatory task on the days off. It looks back over the seven days before them,
// type by type («الدين»، «الأدب»…), and asks of each what went well, what fell short, and what comes next.
import { normalizeRecoveryDays, recoveryDayPreset } from './recovery-days.mjs';
import { shiftDate, weekday } from './schedule.mjs';
import { linksForTask } from './task-links.mjs';
import { instanceLogs } from './task-occurrences.mjs';

export const weeklyReviewTaskId = 'weekly-review';
const otherType = '__other';

const restDays = state => {
  const days = normalizeRecoveryDays(state.settings?.recoveryDays ?? recoveryDayPreset);
  return days.length ? days : [...recoveryDayPreset];
};

export function withWeeklyReview(state, today) {
  if (state.weeklyReviewInitialized) return state;
  const exists = (state.tasks ?? []).some(task => task.quota === 'weekly-review');
  const task = { id: weeklyReviewTaskId, title: 'المراجعة الأسبوعية', quota: 'weekly-review', minutes: 45, doneMinutes: 0,
    repeat: { from: today, days: restDays(state) }, created: `${today}T00:00:00.000Z` };
  return { ...state, weeklyReviewInitialized: true, tasks: exists ? state.tasks : [...(state.tasks ?? []), task] };
}

export const weeklyReviewTask = tasks => (tasks ?? []).find(task => task.quota === 'weekly-review' && !task.completed);

// The review belongs to the run of days off a day falls in; it is keyed by the first of them.
export function reviewKey(state, day) {
  const rest = new Set(restDays(state));
  if (!rest.has(weekday(day))) return null;
  let first = day;
  for (let step = 0; step < 6 && rest.has(weekday(shiftDate(first, -1))); step++) first = shiftDate(first, -1);
  return first;
}

function typeOf(state, task) {
  const goals = new Map((state.goals ?? []).map(goal => [String(goal.id), goal]));
  const projects = new Map((state.workProjects ?? []).map(project => [String(project.id), project]));
  for (const { goalId } of linksForTask(task)) {
    const goal = goals.get(goalId);
    if (!goal) continue;
    if (goal.domainId) return String(goal.domainId);
    const project = projects.get(String(goal.projectId ?? ''));
    if (project?.domainId) return String(project.domainId);
  }
  return otherType;
}

// What the week held: minutes done per day, and per type the minutes and the tasks worked on.
export function weekSummary(state, key) {
  const days = Array.from({ length: 7 }, (_, index) => shiftDate(key, index - 7));
  const inWeek = new Set(days);
  const perDay = Object.fromEntries(days.map(day => [day, 0]));
  const types = new Map();
  for (const task of state.tasks ?? []) {
    if (task.quota === 'weekly-review') continue;
    const minutes = instanceLogs(task).minutes.filter(entry => inWeek.has(entry.day));
    const done = minutes.reduce((sum, entry) => sum + entry.minutes, 0);
    if (!done) continue;
    for (const entry of minutes) perDay[entry.day] += entry.minutes;
    const id = typeOf(state, task);
    const record = types.get(id) ?? { id, minutes: 0, tasks: [] };
    record.minutes += done;
    record.tasks.push({ id: task.id, title: task.title, minutes: done });
    types.set(id, record);
  }
  const titles = new Map((state.workDomains ?? []).map(domain => [String(domain.id), domain.title]));
  const listed = [...(state.workDomains ?? []).map(domain => String(domain.id)), otherType]
    .map(id => types.get(id) ?? { id, minutes: 0, tasks: [] })
    .map(record => ({ ...record, title: record.id === otherType ? 'مهام أخرى' : titles.get(record.id),
      tasks: record.tasks.sort((first, second) => second.minutes - first.minutes) }))
    .filter(record => record.title && (record.minutes || record.id !== otherType));
  return { key, from: days[0], to: days[6], days: days.map(day => ({ day, minutes: perDay[day] })),
    total: Object.values(perDay).reduce((sum, value) => sum + value, 0), types: listed };
}

// Saving the review closes this run of days off: the remaining days in it don't ask again.
export function saveWeeklyReview(state, key, notes, savedAt = Date.now()) {
  const rest = new Set(restDays(state));
  const run = [];
  for (let day = key; rest.has(weekday(day)) && run.length < 7; day = shiftDate(day, 1)) run.push(day);
  const tasks = (state.tasks ?? []).map(task => task.quota !== 'weekly-review' ? task : {
    ...task, doneDays: [...new Set([...(task.doneDays ?? []), key])],
    skippedOccurrences: [...new Set([...(task.skippedOccurrences ?? []), ...run])].sort(),
  });
  return { ...state, tasks, weeklyReviews: { ...state.weeklyReviews, [key]: { ...notes, savedAt } } };
}
