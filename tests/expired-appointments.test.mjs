import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, defaultSettings, prayerTimesForDay, reviewTaskChange } from '../src/schedule.mjs';

const today = '2026-11-25';
const yesterday = '2026-11-24';
const riyadh = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const category = { id: 'reading', title: 'القراءة' };
const early = { id: 'early', title: 'وقت مبكر', kind: 'free', start: '08:00', end: '08:30', categoryIds: [category.id] };
const late = { id: 'late', title: 'وقت آخر', kind: 'free', start: '09:00', end: '11:00', categoryIds: [category.id] };
const ordinary = { id: 'reading-task', title: 'اقرأ الفصل', minutes: 20, doneMinutes: 5, categoryId: category.id, priority: 2 };
const slot = { day: today, start: 480, end: 510, blockId: early.id, offset: 0 };
const profile = (tasks, blocks = [early, late], extra = {}) => ({
  settings: { ...defaultSettings, location: riyadh, schedules: { work: blocks, rest: blocks } }, categories: [category], tasks, ...extra,
});
const clock = (time, date = today) => ({ now: new Date(`${date}T${time}:00+03:00`), from: date, days: 2 });

test('a missed same-day appointment releases into the next eligible period and keeps the written task exact', () => {
  const task = { ...ordinary, calendarSlot: slot, progressLog: [{ day: today, minutes: 5 }] };
  const state = profile([task]);
  assert.equal(buildPlan(state, clock('08:10')).tasks[task.id].bookings[0].blockId, early.id);
  const rolled = buildPlan(state, clock('08:20')).tasks[task.id];
  assert.deepEqual(rolled.bookings.map(({ blockId, start, minutes }) => [blockId, start, minutes]),
    [[early.id, 500, 10], [late.id, 540, 5]]);
  assert.ok(rolled.bookings.every(({ categoryId, taskId }) => categoryId === category.id && taskId === task.id));
  assert.equal(rolled.unscheduled, 0);
  assert.deepEqual(state.tasks, [task]);
  assert.strictEqual(state.tasks[0].calendarSlot, slot);
});

test('prayer-relative appointments expire at their shifted actual end', () => {
  const next = { ...early, start: { prayer: 'fajr', edge: 'end' }, duration: 50, end: undefined };
  const onset = prayerTimesForDay(today, riyadh).fajr + defaultSettings.prayerMinutes.fajr;
  const task = { ...ordinary, calendarSlot: { ...slot, start: onset - 60, end: onset - 10, offset: 5 } };
  const state = profile([task], [next, late]);
  const minAt = minute => new Date(new Date(`${today}T00:00:00+03:00`).getTime() + minute * 60_000);
  const before = buildPlan(state, { now: minAt(onset + 12), from: today, days: 1 });
  assert.equal(before.tasks[task.id].bookings[0].start, onset + 10);
  const after = buildPlan(state, { now: minAt(onset + 25), from: today, days: 1 });
  assert.equal(after.tasks[task.id].bookings[0].start, onset + 25);
});

test('an expired fixed day preserves actual deadlines, dependencies and a parent window', () => {
  const prep = { ...ordinary, id: 'prep', minutes: 30, doneMinutes: 0, priority: 4 };
  const task = { ...ordinary, fixedDay: yesterday, due: today, goalId: 'goal', dependsOn: prep.id };
  const trulyOverdue = { ...ordinary, id: 'overdue', fixedDay: yesterday, due: yesterday };
  const state = profile([prep, task, trulyOverdue], [late], { goals: [{ id: 'goal', title: 'إكمال القراءة', startDate: today, due: today }] });
  const plan = buildPlan(state, clock('06:00'));
  assert.equal(plan.tasks[prep.id].bookings[0].end, plan.tasks[task.id].bookings[0].start);
  assert.equal(plan.tasks[task.id].due, today);
  assert.equal(plan.tasks[task.id].bookings[0].day, today);
  assert.equal(plan.tasks.overdue.reason, 'deadline');
  assert.equal(plan.tasks.overdue.bookings.length, 0);
  assert.equal(plan.tasks.overdue.due, yesterday);
  assert.equal(state.tasks[1].fixedDay, yesterday);
});

test('runtime leaves recurring, urgent and focused appointments and strict task reviews alone', () => {
  const repeat = { ...ordinary, id: 'repeat', calendarSlot: slot, repeat: { from: today, days: [3, 4] } };
  const urgent = { ...ordinary, id: 'urgent', priority: 1, urgentSlot: { day: yesterday, start: 500 } };
  const focused = { ...ordinary, id: 'focused', calendarSlot: slot };
  const ordinaryPinned = { ...ordinary, calendarSlot: slot };
  const state = profile([repeat, urgent, focused, ordinaryPinned], [early, late], { activeFocus: { taskId: focused.id, day: today } });
  const now = clock('09:05');
  const runtime = buildPlan(state, now).tasks;
  assert.equal(runtime.repeat.occurrences[today].reason, 'calendar-slot');
  assert.equal(runtime.urgent.bookings.length, 0);
  assert.equal(runtime.focused.reason, 'calendar-slot');
  assert.equal(runtime[ordinaryPinned.id].bookings[0].blockId, late.id);
  const reviewed = reviewTaskChange(state, { ...ordinaryPinned, title: 'احفظ النص' }, now);
  assert.equal(reviewed.task.reason, 'calendar-slot');
  assert.equal(reviewed.task.bookings.length, 0);
});
