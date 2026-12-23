// «خلال اليوم»: a repeating task with no time of its own (greeting people, a dhikr through the day).
// The app never books it; it waits on the day to be ticked.
const weekday = day => new Date(`${day}T00:00:00Z`).getUTCDay();

export function anyTimeTasksOn(tasks, day) {
  return (tasks ?? []).filter(task => task.anyTime && !task.completed && task.repeat?.days?.includes(weekday(day)) &&
    (!task.repeat.from || day >= task.repeat.from) && (!task.repeat.until || day <= task.repeat.until) &&
    !(task.skippedOccurrences ?? []).includes(day));
}

export const anyTimeDone = (task, day) => (task.doneDays ?? []).includes(day);

export function toggleAnyTime(task, day) {
  const days = new Set(task.doneDays ?? []);
  if (days.has(day)) days.delete(day); else days.add(day);
  return { ...task, doneDays: [...days].sort() };
}
