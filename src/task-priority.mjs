export const importanceValues = [5, 4, 3, 2, 1];
// One scale: 1–5, bigger is more important. Old bands map onto it; an ordinary task sits in the middle.
const legacyImportance = { 1: 5, 2: 4, 3: 3, 4: 2 };

export function validImportance(value) {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

function legacyRank(priority) {
  if (priority === 0 || priority === '0') return 0;
  const value = priority == null || priority === '' ? 3 : Number(priority);
  return Number.isFinite(value) ? Math.max(1, Math.min(4, value)) : 3;
}

export function legacyTaskImportance(priority) {
  const band = legacyRank(priority);
  return band === 0 ? 1 : legacyImportance[Math.round(band)];
}

export function taskImportance(task) {
  return validImportance(task.importance) ? task.importance : legacyTaskImportance(task.priority);
}

export function compareTaskImportance(first, second) {
  const firstRank = legacyRank(first.priority);
  const secondRank = legacyRank(second.priority);
  return Number(secondRank === 0) - Number(firstRank === 0) || taskImportance(second) - taskImportance(first);
}
