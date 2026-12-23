import { linksForTask } from './task-links.mjs';

export const recoveryDayPreset = Object.freeze([4, 5, 6]);

export function normalizeRecoveryDays(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort((first, second) => first - second);
}

// Rest days are compensation days for work and learning goals; otherwise they hold «مهام أخرى»: errands,
// relationship follow-ups and other tasks that belong to no goal.
export function acceptsOrdinaryTaskOn(day, task, priorityNow = false) {
  if (!day.recovery || task.allowRecovery === true) return true;
  if (!task.workDaysOnly && !linksForTask(task).length) return true;
  // Religion is not work: its tasks keep their windows on rest days too.
  if (task.categoryId === '__religion') return true;
  return [task.fixedDay, task.occurrenceDay, task.preferredSlot?.day, priorityNow && task.priorityDay].includes(day.date);
}
