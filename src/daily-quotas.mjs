// Daily quotas the app keeps and books itself: meals, seven hours of sleep, and reading a number of pages.
export const readingTaskId = 'daily-reading';
export const minutesPerPage = 2;
const allDays = [0, 1, 2, 3, 4, 5, 6];

// Mandatory daily reading, any book. A book read for writing stays under its work goal (الأدب).
export function withReadingQuota(state, today) {
  if (state.readingQuotaInitialized) return state;
  const exists = (state.tasks ?? []).some(task => task.quota === 'reading');
  const task = { id: readingTaskId, title: 'القراءة اليومية', quota: 'reading', pages: 10, minutes: 10 * minutesPerPage,
    doneMinutes: 0, repeat: { from: today, days: allDays }, created: `${today}T00:00:00.000Z` };
  return { ...state, readingQuotaInitialized: true, tasks: exists ? state.tasks : [...(state.tasks ?? []), task] };
}

export const readingTask = tasks => (tasks ?? []).find(task => task.quota === 'reading' && !task.completed);

export function readingDone(task, day) {
  const record = task?.occurrenceProgress?.[day];
  return Boolean(record?.completedDay) || (record?.doneMinutes ?? 0) >= (record?.estimateMinutes ?? task?.minutes ?? Infinity);
}

// Planned sleep that belongs to a day: the night that ends its morning, then the daytime blocks.
export function plannedSleep(plan, day) {
  const index = plan?.days?.findIndex(entry => entry.date === day) ?? -1;
  if (index < 0) return 0;
  const sleep = entry => (entry?.blocks ?? []).filter(block => block.kind === 'sleep');
  const today = plan.days[index];
  const daytime = sleep(today).filter(block => block.dailySleep);
  if (daytime.length) return daytime[0].nightSleep + daytime.reduce((sum, block) => sum + block.end - block.start, 0);
  const evening = index > 0 ? sleep(plan.days[index - 1]).filter(block => block.end === 24 * 60).reduce((sum, block) => sum + block.end - block.start, 0) : 0;
  return evening + sleep(today).filter(block => block.end < 24 * 60).reduce((sum, block) => sum + block.end - block.start, 0);
}
