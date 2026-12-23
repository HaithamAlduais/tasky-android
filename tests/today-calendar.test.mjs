import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, prayerTimesForDay, reviewTaskChange } from '../src/schedule.mjs';
import { focusFor, reflectionFor } from '../src/today-flow.mjs';
import { planReminders } from '../src/reminders.mjs';

const day = '2026-11-22';
const next = '2026-11-23';
const location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const work = { id: 'work', title: 'عمل', kind: 'work', start: { prayer: 'asr', offset: 30 }, end: { prayer: 'maghrib' }, categoryIds: ['work'] };
const anchor = prayerTimesForDay(day, location).asr + 35;
const settings = { location, workDays: [0, 1], schedules: { work: [work], rest: [] }, overrides: {}, muhasaba: { enabled: true, beforeFajr: 45, minutes: 10 } };
const task = { id: 'review-task', title: 'مراجعة', categoryId: 'work', minutes: 30, priority: 3 };
const pinned = { ...task, calendarSlot: { day, blockId: 'work', start: anchor, end: anchor + 45, offset: 5 }, repeat: { days: [0, 1], from: day } };
const state = (tasks, extra = {}) => ({ settings, modules: [], categories: [{ id: 'work', title: 'عمل' }], tasks, ...extra });
const options = { from: day, now: `${day}T01:00:00+03:00`, days: 2 };

test('calendar bookings follow a prayer-relative window across a weekly series', () => {
  const input = state([pinned]);
  const plan = buildPlan(input, options);
  for (const actual of [day, next]) {
    const booking = plan.tasks[pinned.id].occurrences[actual].bookings[0];
    assert.equal(booking.start, prayerTimesForDay(actual, location).asr + 35);
    assert.equal(booking.taskId, pinned.id);
    assert.equal(booking.occurrenceDay, actual);
  }
  const done = { ...pinned, occurrenceProgress: { [day]: { doneMinutes: 30, completedDay: day, progressLog: [{ day, minutes: 30 }] } } };
  const revised = buildPlan(state([done]), options);
  assert.equal(revised.days[0].bookings.length, 0);
  assert.equal(revised.days[1].bookings[0].minutes, 30);
  assert.equal(revised.tasks[pinned.id].occurrences[day].unscheduled, 0);
});

test('changing a repeat occurrence keeps an existing holiday conflict visible without blocking logged progress', () => {
  const input = state([pinned], { settings: { ...settings, overrides: { [next]: { type: 'rest' } } } });
  const draft = { ...pinned, occurrenceProgress: { [day]: { doneMinutes: 10 } } };
  const { task: result, conflict } = reviewTaskChange(input, draft, options);
  assert.equal(conflict, null);
  assert.equal(result.occurrences[day].bookings[0].minutes, 20);
  assert.equal(result.occurrences[next].reason, 'calendar-slot');
  assert.equal(result.occurrences[next].bookings.length, 0);
});

test('Today offers an underway calendar task and omits work during protected prayer', () => {
  const anytime = buildPlan(state([pinned]), options).days[0].bookings[0];
  const underway = new Date(anytime.startsAt + 4 * 60_000);
  const nowPlan = buildPlan(state([pinned]), { ...options, now: underway });
  const focus = focusFor(state([pinned]), nowPlan, day, underway);
  assert.equal(focus.task.id, pinned.id);
  assert.equal(focus.budget, 26);
  const prayer = new Date(anytime.startsAt - 34 * 60_000);
  const quietPlan = buildPlan(state([pinned]), { ...options, now: prayer });
  assert.equal(focusFor(state([pinned]), quietPlan, day, prayer).task, undefined);
});

test('Today checklist includes distinct occurrences in the current period and releases a completed occurrence', () => {
  const ordinary = { ...task, id: 'ordinary', title: 'قراءة' };
  const future = { ...task, id: 'future', title: 'غدًا', fixedDay: next };
  const input = state([pinned, ordinary, future]);
  const now = new Date(buildPlan(input, options).days[0].bookings[0].startsAt + 60_000);
  const plan = buildPlan(input, { ...options, now });
  const rows = focusFor(input, plan, day, now).checklist;
  assert.deepEqual(new Map(rows.map(row => [row.task.id, row.booking.occurrenceDay])), new Map([[pinned.id, day], [ordinary.id, undefined]]));
  const done = { ...pinned, occurrenceProgress: { [day]: { doneMinutes: 30, completedDay: day } } };
  const updated = state([done, ordinary, future]);
  assert.deepEqual(focusFor(updated, buildPlan(updated, { ...options, now }), day, now).checklist.map(row => row.task.id), [ordinary.id]);
});

test('the qiyam review opens from its alarm, shows verified work, and stops the alarm once saved', () => {
  const previous = '2026-11-21';
  const input = state([{ ...task, completed: true, doneMinutes: 30, completedDay: previous, progressLog: [{ day: previous, minutes: 30 }] }]);
  const plan = buildPlan(input, options);
  const review = reflectionFor(input, plan, day);
  assert.deepEqual(review.worked, [{ title: task.title, minutes: 30, completed: true }]);
  const reminder = planReminders({ state: input, plan, now: options.now }).find(item => item.kind === 'muhasaba');
  assert.equal(reminder.route, 'muhasaba');
  const saved = state(input.tasks, { reflections: { [day]: { savedAt: 1 } } });
  assert.ok(!planReminders({ state: saved, plan, now: options.now }).some(item => item.id === `muhasaba:${day}`));
});
