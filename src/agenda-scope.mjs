import { shiftDate, weekStartFor } from './schedule.mjs';
import { monthCalendarRange } from './calendar-dates.mjs';

export const agendaModes = [['period', 'الفترة'], ['goals', 'الهدف'], ['priority', 'الأولوية'], ['category', 'الفئة']];

export function agendaRows(tasks, plan, { view, date, today, weekStart }) {
  const all = view === 'all';
  const month = view === 'month' ? monthCalendarRange(date, weekStart) : null;
  const from = month?.first ?? (view === 'week' ? weekStartFor(date, weekStart) : date);
  const through = month?.last ?? (view === 'week' ? shiftDate(from, 6) : date);
  const within = day => typeof day === 'string' && day >= from && day <= through;
  const scheduled = [];
  const withoutTime = [];
  const completed = [];

  for (const task of tasks) {
    const projection = plan.tasks[task.id];
    const repeating = Boolean(task.repeat?.days?.length);
    const dates = repeating && (!all || !task.completed) ? new Set([
      ...Object.keys(projection?.occurrences ?? {}), ...Object.keys(task.occurrenceProgress ?? {}),
    ]) : [undefined];
    if (all && repeating && !task.completed) {
      const placement = projection?.bookings?.[0];
      scheduled.push({ task, placement, occurrenceDay: placement?.occurrenceDay, projection });
    }
    for (const occurrenceDay of dates) {
      const progress = occurrenceDay ? task.occurrenceProgress?.[occurrenceDay] : task;
      const instance = occurrenceDay ? projection?.occurrences?.[occurrenceDay] : projection;
      const done = progress?.completedDay || progress?.completed ||
        (Number.isFinite(task.minutes) && task.minutes > 0 && progress?.doneMinutes >= (progress?.estimateMinutes ?? task.minutes));
      if (done) {
        const day = progress.completedDay ?? occurrenceDay;
        if (all || within(day)) completed.push({ task, occurrenceDay, day });
        continue;
      }
      const bookings = instance?.bookings ?? [];
      if (all) {
        if (!repeating) scheduled.push({ task, placement: bookings[0], projection });
        continue;
      }
      const placement = bookings.find(booking => within(booking.day));
      if (placement) scheduled.push({ task, placement, occurrenceDay });

      const assignedInFuture = bookings.some(booking => booking.day > through);
      const firstPossibleDay = occurrenceDay ?? instance?.earliest ?? task.earliest ?? task.startDate;
      const inBacklog = occurrenceDay ? within(occurrenceDay) || occurrenceDay <= today && within(today) :
        within(today) || within(instance?.due ?? task.due);
      if (inBacklog && (!firstPossibleDay || firstPossibleDay <= through) &&
          (instance?.unscheduled > 0 || !placement && !assignedInFuture && !bookings.length)) {
        withoutTime.push({ task, occurrenceDay, projection: instance && { ...instance, bookings: [], remaining: instance.unscheduled || instance.remaining } });
      }
    }
  }
  return { scheduled, completed: completed.sort((a, b) => (b.day ?? '').localeCompare(a.day ?? '')), withoutTime };
}
