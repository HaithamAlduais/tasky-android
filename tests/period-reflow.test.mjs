import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, defaultSettings, reflowPeriodAppointments, reviewTaskChange } from '../src/schedule.mjs';

const today = '2026-11-25';
const tomorrow = '2026-11-26';
const now = new Date(`${today}T04:00:00+03:00`);
const location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const work = { id: 'work', title: 'عمل', linkedOnly: true, days: [0, 1, 2, 3, 4, 5, 6], split: true, minPart: 15 };
const period = { id: 'work-time', title: 'العمل', kind: 'free', categoryIds: [work.id], start: { prayer: 'fajr', edge: 'end' }, duration: 150 };
const task = { id: 'course', title: 'تحضير الدرس', priority: 3, categoryId: work.id, minutes: 95, doneMinutes: 5,
  progressLog: [{ day: today, minutes: 5 }], due: tomorrow,
  calendarSlot: { blockId: period.id, day: today, start: 339, end: 489, offset: 0, windowStart: 339 } };
const layout = (tasks, shortened = false) => ({ tasks, categories: [work],
  settings: { ...defaultSettings, flexibleTime: true, location, schedules: { work: [period], rest: [period] },
    overrides: shortened ? { [today]: { blocks: [{ ...period, duration: 40 }] } } : {} } });
const bookings = plan => plan.tasks[task.id].bookings.map(part => [part.day, part.minutes]);

test('shortening a prayer-relative period redistributes a pinned task across suitable days and preserves progress', () => {
  const original = layout([task]);
  const next = layout([task], true);
  assert.deepEqual(bookings(buildPlan(original, { now })), [[today, 90]]);
  const tasks = reflowPeriodAppointments(original, next, now);
  assert.equal(tasks[0].calendarSlot, undefined);
  assert.strictEqual(tasks[0].progressLog, task.progressLog);
  assert.equal(tasks[0].doneMinutes, 5);
  assert.equal(tasks[0].due, tomorrow);
  assert.deepEqual(bookings(buildPlan({ ...next, tasks }, { now })), [[today, 40], [tomorrow, 50]]);
  assert.deepEqual(bookings(buildPlan(next, { now })), [[today, 40], [tomorrow, 50]]);
  assert.equal(next.tasks[0], task);
});

test('shrinking a period keeps an appointment that still fits and respects deadlines that cannot move', () => {
  const short = { ...task, id: 'short', minutes: 15 };
  const dueToday = { ...task, due: today };
  const original = layout([short, dueToday]);
  const next = layout([short, dueToday], true);
  const tasks = reflowPeriodAppointments(original, next, now);
  assert.equal(tasks[0], short);
  const plan = buildPlan({ ...next, tasks }, { now });
  assert.equal(plan.tasks[short.id].bookings[0].day, today);
  assert.ok(plan.tasks[dueToday.id].bookings.every(part => part.day === today));
  assert.ok(plan.tasks[dueToday.id].unscheduled > 0);
});

test('period edits preserve live focus, repeating schedules and independently fixed day constraints', () => {
  const fixed = { ...task, fixedDay: today };
  const focus = { ...task, id: 'focus' };
  const repeated = { ...task, id: 'repeat', repeat: { days: [3, 4] } };
  const state = { ...layout([fixed, focus, repeated]), activeFocus: { taskId: focus.id } };
  const next = { ...layout(state.tasks, true), activeFocus: state.activeFocus };
  const [afterFixed, afterFocus, afterRepeat] = reflowPeriodAppointments(state, next, now);
  assert.equal(afterFixed.fixedDay, fixed.fixedDay);
  assert.equal(afterFocus, focus);
  assert.equal(afterRepeat, repeated);
});

test('the day and week projections agree on the same period and task parts after reflow', () => {
  const next = layout([task], true);
  const day = buildPlan(next, { now, from: today, days: 1 }).days[0];
  const week = buildPlan(next, { now, from: '2026-11-21', days: 7 }).days.find(entry => entry.date === today);
  assert.deepEqual(day.bookings, week.bookings);
  assert.deepEqual(day.blocks, week.blocks);
});

test('editing a period category releases only the affected recurring appointment', () => {
  const series = { ...task, minutes: 30, doneMinutes: 0, progressLog: [], repeat: { days: [3, 4], from: today, until: tomorrow } };
  const original = layout([series]);
  const backup = { ...period, id: 'backup', title: 'فترة تعلم أخرى', start: '09:00', duration: 60 };
  const state = { ...original, settings: { ...original.settings,
    overrides: { [today]: { blocks: [{ ...period, title: 'لعب', categoryIds: ['other'] }, backup] } } } };
  const projected = buildPlan(state, { now }).tasks[series.id];
  assert.deepEqual(Object.keys(projected.occurrences), [today, tomorrow]);
  assert.deepEqual(projected.bookings.map(part => [part.day, part.blockId, part.minutes]),
    [[today, backup.id, 30], [tomorrow, period.id, 30]]);
  const preview = reviewTaskChange(state, { ...series, title: 'راجع الفصل' }, { now });
  assert.deepEqual(preview.task.bookings.map(part => [part.day, part.blockId, part.minutes]),
    [[today, backup.id, 30], [tomorrow, period.id, 30]]);
  const draft = { ...series, id: 'new-pin' };
  assert.equal(reviewTaskChange({ ...state, tasks: [] }, draft, { now }).task.occurrences[today].reason, 'calendar-slot');
  assert.strictEqual(state.tasks[0].calendarSlot, task.calendarSlot);
});
