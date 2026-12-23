import { buildPlan, reservedPeriods, reviewTaskChange, shiftDate, timestampForMinute, wholePeriodOptions } from './schedule.mjs';
import { directPeriodTime, unallocatedCalendarTime, urgentCalendarTime } from './calendar-availability.mjs';
import { firstFutureMinute } from './urgent-slot-help.mjs';
import { validTaskDate } from './task-links.mjs';

const lookAhead = 7;
const dayEnd = 1440;
const overlaps = (a, b) => a.start < b.end && a.end > b.start;
const contains = (outer, inner) => outer.start <= inner.start && outer.end >= inner.end;
const byTime = (a, b) => a.start - b.start || a.end - b.end;
const taskKey = value => String(value ?? '');

function fixedBooking(booking, task) {
  return booking.urgent || booking.focusing || Boolean(task?.calendarSlot) ||
    (task?.approvedSlot?.day === booking.day && overlaps(task.approvedSlot, booking));
}

function validClockRange(day, { start, end }) {
  if (end <= start) return false;
  const wallEnd = end === day.clockGap?.start ? day.clockGap.end : end;
  const startAt = timestampForMinute(day.date, start, day.timeZone);
  const endAt = timestampForMinute(day.date, wallEnd, day.timeZone);
  return startAt != null && endAt != null && endAt - startAt === (end - start) * 60_000;
}

function remainingRows(current, periods, { task, taskId, today, now }) {
  const bookings = current.bookings.filter(part => taskKey(part.taskId) !== taskKey(taskId));
  const saved = task?.urgentSlot?.day === current.date ? reservedPeriods(task.urgentSlot) : [];
  const unoccupied = saved.length ? urgentCalendarTime({ ...current, bookings }, 0) : [];
  const existing = saved.flatMap(part => {
    if (part?.partial !== true || !Number.isInteger(part.start) || !Number.isInteger(part.end)) return [];
    const block = periods.find(item => taskKey(item.id) === taskKey(part.blockId) && contains(item, part));
    if (!block || !unoccupied.some(gap => contains(gap, part)) || !validClockRange(current, part)) return [];
    return [{ id: block.id, title: block.title, start: part.start, end: part.end, partial: true, saved: true }];
  }).sort(byTime);
  if (current.closed || current.date < today) return existing;
  const minuteStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  const from = current.date === today ? firstFutureMinute(minuteStart, current.timeZone) : 0;
  const started = periods.filter(block => block.started);
  if (from >= dayEnd || !started.length) return existing;
  const open = urgentCalendarTime({ ...current, bookings: [...bookings, ...existing] }, from);
  const remaining = started.flatMap(block => open.flatMap(gap => {
    const range = { start: Math.max(gap.start, block.start), end: Math.min(gap.end, block.end) };
    return validClockRange(current, range) ? [{ id: block.id, title: block.title, ...range, partial: true }] : [];
  }));
  return [...existing, ...remaining].sort(byTime);
}

export function wholePeriodPicker(state, date, { now = new Date(), categories, taskId }) {
  if (!validTaskDate(date)) return null;
  const plan = buildPlan(state, { now, from: date, days: lookAhead + 1, includeAlternatives: false, deadlineForecast: false });
  const current = plan.days.find(day => day.date === date);
  const tasks = new Map(state.tasks.map(task => [taskKey(task.id), task]));
  function rows(day) {
    const bookings = day.bookings.filter(part => taskKey(part.taskId) !== taskKey(taskId));
    return wholePeriodOptions(state, day.date, { now, categories }).map(block => {
      const collisions = bookings.filter(part => overlaps(part, block));
      const fixed = collisions.find(part => fixedBooking(part, tasks.get(taskKey(part.taskId))));
      return { ...block, occupied: Boolean(collisions.length), fixed };
    });
  }
  const periods = current ? rows(current) : [];
  const remaining = current ? remainingRows(current, periods, {
    task: tasks.get(taskKey(taskId)), taskId, today: plan.today, now: new Date(now),
  }) : [];
  const reason = periods.length ? 'blocked' :
    current?.closed ? 'closed' : categories.length && wholePeriodOptions(state, date, { now }).length ? 'category' : 'none';
  return { plan, current, periods, remaining, reason, rows, categories };
}

function allowedOnDay(category, day) {
  return (!category.startDate || category.startDate <= day.date) &&
    (!Array.isArray(category.days) || day.flexible && !category.daysOnly || category.days.includes(day.weekday));
}

function timedStarts(state, task, picker, now, minutes) {
  const { current, plan, categories } = picker;
  if (!current || current.closed || current.date < plan.today) return [];
  const day = { ...current, bookings: current.bookings.filter(part => taskKey(part.taskId) !== taskKey(task.id)) };
  const from = day.date === plan.today ? firstFutureMinute(now, day.timeZone) : 0;
  const eligible = new Set(state.categories.filter(category => categories.includes(taskKey(category.id)) &&
    allowedOnDay(category, day)).map(category => taskKey(category.id)));
  const windows = [
    ...day.free.filter(slot => !categories.length || slot.categoryIds.some(id => eligible.has(taskKey(id)))),
    ...day.blocks.flatMap(block => directPeriodTime(day, block, from, [])),
    ...unallocatedCalendarTime(day, from),
  ];
  const open = urgentCalendarTime(day, from);
  const previous = plan.tasks[task.dependsOn]?.bookings.at(-1);
  if (previous?.day > day.date) return [];
  const afterPrevious = previous?.day === day.date ? previous.end : 0;
  const starts = windows.flatMap(window => open.flatMap(gap => {
    const start = Math.max(window.start, gap.start, afterPrevious);
    return Math.min(window.end, gap.end) - start >= minutes ? [start] : [];
  }));
  return [...new Set(starts)].sort((first, second) => first - second);
}

export function wholePeriodAlternatives(state, task, picker, { now, minutes, min, max }) {
  if (!picker?.current) return {};
  const done = task.doneMinutes ?? 0;
  const remaining = minutes - done;
  const date = picker.current.date;
  const within = day => (!min || day >= min) && (!max || day <= max);
  function accepts(draft) {
    const review = reviewTaskChange(state, draft, {
      now, from: draft.urgentSlot.day, days: 2, includeAlternatives: false, deadlineForecast: false,
    });
    return !review.conflict && !review.task.unscheduled && review.task.bookings.length > 0;
  }
  const timedStart = remaining > 0 && within(date) ? timedStarts(state, task, picker, now, remaining).find(start =>
    start >= done && accepts({ ...task, minutes, urgentSlot: { day: date, start: start - done } })) : undefined;
  let next;
  for (const day of picker.plan.days) {
    if (day.date <= date || day.date > shiftDate(date, lookAhead) || !within(day.date)) continue;
    const free = picker.rows(day).find(block => !block.started && !block.occupied && accepts({
      ...task, minutes: block.end - block.start,
      urgentSlot: { day: day.date, start: block.start, periods: [{ blockId: String(block.id), start: block.start, end: block.end }] },
    }));
    if (free) { next = { day: day.date, title: free.title, start: free.start, end: free.end }; break; }
  }
  return { next, timed: timedStart == null ? undefined : { day: date, start: timedStart, end: timedStart + remaining, slotStart: timedStart - done } };
}
