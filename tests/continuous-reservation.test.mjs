import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewTaskChange } from '../src/schedule.mjs';

const date = '2026-11-22';
const nextDate = '2026-11-23';
const options = { now: `${date}T07:00:00Z`, from: date, days: 2 };
const days = [0, 1, 2, 3, 4, 5, 6];
const work = { id: 'work', title: 'العمل', kind: 'work', start: '08:00', end: '09:00', categoryIds: ['work'] };
const family = { id: 'family', title: 'الأسرة', kind: 'family', start: '09:00', end: '10:00' };
const task = (id = 'continuous', extra = {}) => ({ id, title: id, categoryId: 'work', minutes: 90, due: date,
  priority: 1, contiguous: true, ...extra });
const profile = (tasks = [], blocks = [work, family]) => ({ tasks, goals: [], categories: [{ id: 'work', days }],
  settings: { timeZone: 'UTC', workDays: days, schedules: { work: blocks, rest: [] }, overrides: {} } });
const project = (state, opts = {}) => buildPlan(state, { ...options, ...opts });
const intervals = result => result.bookings.map(part => [part.day, part.start, part.end, part.blockId, !!part.urgent && !part.overflowPrefix]);
const overflowing = (draft, { day = date, start = 480, blockId = work.id, end = 540, credited = 0 } = {}) => ({
  ...draft, urgentSlot: { day, start, overflow: { blockId, end, credited, until: start + draft.minutes - credited } },
});

test('an oversized continuous task gets a real single-window limit and requires explicit excess approval', () => {
  const draft = task();
  const state = profile();
  const preview = reviewTaskChange(state, draft, options);
  assert.equal(preview.task.continuousLimit, 60);
  assert.equal(preview.task.unscheduled, 90);
  assert.deepEqual(preview.task.bookings, []);
  assert.deepEqual(preview.plan.days[0].bookings, []);
  assert.equal(preview.conflict, 'capacity');
  assert.deepEqual(preview.task.overflowOption, overflowing(draft).urgentSlot);
  assert.deepEqual(state.tasks, []);
});

test('the ordinary limit follows the actual prerequisite, category quota, and window', () => {
  const draft = task('continuous', { dependsOn: 'prior' });
  const state = profile([task('prior', { minutes: 25, priority: 2 })]);
  state.categories[0].dailyMaxMinutes = 50;
  const preview = reviewTaskChange(state, draft, options);
  assert.equal(preview.task.continuousLimit, 25);
  assert.equal(preview.task.unscheduled, 90);
  assert.deepEqual(intervals(preview.plan.tasks.prior), [[date, 480, 505, work.id, false]]);
  assert.deepEqual(preview.task.bookings, []);
});

test('express approval makes one continuous task spanning the regular period and urgent excess', () => {
  const draft = overflowing(task('continuous', { priority: 4 }));
  const preview = reviewTaskChange(profile(), draft, options);
  assert.equal(preview.conflict, null);
  assert.equal(preview.task.unscheduled, 0);
  assert.deepEqual(intervals(preview.task), [[date, 480, 540, work.id, false], [date, 540, 570, family.id, true]]);
  assert.equal(preview.task.bookings[0].overflowPrefix, true);
  assert.equal(preview.task.bookings[0].endsAt, preview.task.bookings[1].startsAt);
  assert.ok(preview.task.bookings.every(part => part.taskId === draft.id));
  assert.deepEqual(Object.keys(preview.plan.tasks), [draft.id]);
  assert.equal(draft.priority, 4);
  assert.ok(preview.plan.days[0].blocks.find(block => block.id === family.id).protected);
});

test('an urgent excess cannot take an earlier exact reservation or hide a collision', () => {
  const appointment = task('appointment', { minutes: 20, priority: 3, urgentSlot: { day: date, start: 555 } });
  const state = profile([appointment]);
  const preview = reviewTaskChange(state, overflowing(task()), options);
  assert.ok(preview.conflict);
  assert.deepEqual(preview.task.bookings, []);
  assert.deepEqual(intervals(preview.plan.tasks.appointment), [[date, 555, 575, family.id, true]]);
  assert.equal(state.tasks.length, 1);
});

test('continuous excess crossing midnight honors the goal or stage deadline', () => {
  const lateWork = { ...work, start: '22:00', end: '23:00' };
  const sleep = { id: 'sleep', title: 'النوم', kind: 'sleep', start: '23:00', end: '07:00' };
  const draft = task('continuous', { minutes: 150, due: undefined, goalId: 'goal', milestoneId: 'phase' });
  const state = profile([], [lateWork, sleep]);
  state.goals = [{ id: 'goal', milestones: [{ id: 'phase', due: date }] }];
  const accepted = overflowing(draft, { start: 1320, end: 1380 });
  const denied = reviewTaskChange(state, accepted, options);
  assert.ok(denied.conflict);
  assert.deepEqual(denied.task.bookings, []);

  state.goals[0].milestones[0].due = nextDate;
  const permitted = reviewTaskChange(state, accepted, options);
  assert.equal(permitted.conflict, null);
  assert.deepEqual(intervals(permitted.task), [
    [date, 1320, 1380, work.id, false], [date, 1380, 1440, sleep.id, true], [nextDate, 0, 30, sleep.id, true],
  ]);
  assert.equal(permitted.task.bookings[1].endsAt, permitted.task.bookings[2].startsAt);
});

test('saved progress is credited once and continuation survives past the regular boundary', () => {
  const draft = task('continuous', { minutes: 110, doneMinutes: 20 });
  const initial = reviewTaskChange(profile(), draft, options);
  assert.equal(initial.task.continuousLimit, 80);
  assert.deepEqual(initial.task.overflowOption, overflowing(draft, { credited: 20 }).urgentSlot);
  const confirmed = overflowing(draft, { credited: 20 });
  const first = project(profile([confirmed])).tasks[confirmed.id];
  assert.deepEqual(intervals(first), [[date, 480, 540, work.id, false], [date, 540, 570, family.id, true]]);

  const during = project(profile([{ ...confirmed, doneMinutes: 30 }]), { now: `${date}T08:10:00Z` }).tasks[confirmed.id];
  assert.deepEqual(intervals(during), [[date, 490, 540, work.id, false], [date, 540, 570, family.id, true]]);
  assert.equal(during.remaining, 80);
  assert.equal(during.unscheduled, 0);

  const runningExcess = project(profile([{ ...confirmed, doneMinutes: 90 }]), { now: `${date}T09:10:00Z` }).tasks[confirmed.id];
  assert.deepEqual(intervals(runningExcess), [[date, 550, 570, family.id, true]]);
  assert.equal(runningExcess.remaining, 20);
  assert.equal(runningExcess.unscheduled, 0);
});

test('a longer duration requires approval for the additional urgent time', () => {
  const approved = overflowing(task());
  const state = profile([approved]);
  const review = reviewTaskChange(state, { ...approved, minutes: 105 }, options);
  assert.ok(review.conflict);
  assert.equal(review.task.reason, 'urgent-slot');
  assert.equal(state.tasks[0].urgentSlot.overflow.until, 570);
});

test('an overflow reuses the secondary category selected for its ordinary prefix', () => {
  const state = profile([], [{ ...work, categoryIds: ['secondary'] }, family]);
  state.categories.push({ id: 'secondary', days });
  const draft = task('continuous', { categoryIds: ['secondary'] });
  const option = reviewTaskChange(state, draft, options).task.overflowOption;
  assert.equal(option?.overflow.categoryId, 'secondary');

  const accepted = reviewTaskChange(state, { ...draft, urgentSlot: option }, options);
  assert.equal(accepted.conflict, null);
  assert.equal(accepted.task.unscheduled, 0);
  assert.ok(accepted.task.bookings.every(part => part.categoryId === 'secondary'));

  const unavailable = reviewTaskChange(state, { ...draft, categoryIds: [], urgentSlot: option }, options);
  assert.ok(unavailable.conflict);
  assert.deepEqual(unavailable.task.bookings, []);
});
