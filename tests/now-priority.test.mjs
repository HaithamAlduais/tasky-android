import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewTaskChange, taskPriority } from '../src/schedule.mjs';

const day = '2026-11-24';
const tomorrow = '2026-11-25';
const later = '2026-11-27';
const week = [0, 1, 2, 3, 4, 5, 6];
const clock = { now: `${day}T07:00:00Z`, from: day, days: 2 };
const block = (id, start, end, categoryIds = ['main']) => ({ id, title: id, start, end, kind: 'work', categoryIds });
const work = block('work', '08:00', '10:00');
const task = (id, options = {}) => ({ id, title: id, categoryId: 'main', priority: 4, minutes: 30, ...options });
const urgentToday = (id, options = {}) => task(id, { priority: 0, priorityDay: day, ...options });
const fixture = (tasks = [], blocks = [work], goals = [], flexibleTime = false) => ({
  tasks, goals,
  categories: [{ id: 'main', days: week }, { id: 'dated', days: week }],
  settings: { timeZone: 'UTC', flexibleTime, workDays: week, schedules: { work: blocks, rest: [] } },
});
const times = projection => projection.bookings.map(({ day, start, end }) => [day, start, end]);

test('Now pins a task to today and advances ahead of regular and flexible high priorities', () => {
  assert.equal(taskPriority({ priority: 0 }), 0);
  assert.equal(taskPriority({ priority: '0' }), 0);
  assert.notEqual(taskPriority({ priority: null }), 0);
  const regular = task('dated', { priority: 1, due: tomorrow, minutes: 120 });
  const { task: placed, plan, conflict } = reviewTaskChange(fixture([regular], [work], [], true),
    urgentToday('now', { priority: '0', preferredSlot: { day: tomorrow, start: 480, blockId: 'work' } }), clock);
  assert.equal(conflict, null);
  assert.equal(placed.due, day);
  assert.deepEqual(times(placed), [[day, 480, 510]]);
  assert.equal(plan.tasks.dated.unscheduled, 0);
  assert.ok(plan.tasks.dated.bookings.every(part => part.day === tomorrow || part.start >= 510));
});

test('a threatened deadline reserves its own required window first when Now fits safely later today', () => {
  const blocks = [block('shared', '08:00', '09:00', ['main', 'dated']), block('main', '09:00', '10:00')];
  const deadline = task('deadline', { categoryId: 'dated', due: day, minutes: 60 });
  // The shared block is the only way to meet the dated category obligation.
  const { task: placed, plan, conflict } = reviewTaskChange(fixture([deadline], blocks), urgentToday('now', { minutes: 60 }), clock);
  assert.equal(conflict, null);
  assert.deepEqual(times(plan.tasks.deadline), [[day, 480, 540]]);
  assert.deepEqual(times(placed), [[day, 540, 600]]);
});

test('a same-day shortfall blocks saving Now and leaves other deadlines intact', () => {
  const limited = block('work', '08:00', '09:00');
  const deadline = task('deadline', { due: day, minutes: 45 });
  const result = reviewTaskChange(fixture([deadline], [limited]), urgentToday('now', { minutes: 30 }), clock);
  assert.equal(result.conflict, 'capacity');
  assert.equal(result.strict, true);
  assert.deepEqual(times(result.plan.tasks.deadline), [[day, 480, 525]]);
  assert.deepEqual(times(result.task), [[day, 525, 540]]);
  assert.equal(result.task.unscheduled, 15);
});

test('Now honors earlier work dependencies and cannot borrow time from a future goal or stage', () => {
  const before = task('before');
  const usual = task('usual', { priority: 1 });
  const goals = [{ id: 'goal', due: later, milestones: [{ id: 'today', due: tomorrow }, { id: 'next', startDate: tomorrow }] }];
  const state = fixture([usual, before], [work], goals);
  const applied = reviewTaskChange(state, urgentToday('now', { dependsOn: 'before', goalId: 'goal', milestoneId: 'today' }), clock);
  assert.equal(applied.conflict, null);
  assert.deepEqual(times(applied.plan.tasks.before), [[day, 480, 510]]);
  assert.deepEqual(times(applied.task), [[day, 510, 540]]);
  const future = reviewTaskChange(state, urgentToday('future', { goalId: 'goal', milestoneId: 'next' }), clock);
  assert.equal(future.conflict, 'assignment');
  assert.deepEqual(times(future.task), []);
  assert.equal(future.task.reason, 'deadline');
});

test('multiple Now tasks are ordered by actual task or goal deadlines before goal rank', () => {
  const goals = [{ id: 'goal', due: tomorrow, milestones: [{ id: 'stage', due: tomorrow }] }];
  const list = [urgentToday('unlinked', { due: later }), urgentToday('goal', { goalId: 'goal' }),
    urgentToday('stage', { goalId: 'goal', milestoneId: 'stage' }), urgentToday('own', { due: day })];
  const { tasks } = buildPlan(fixture(list, [work], goals), clock);
  assert.deepEqual(['own', 'stage', 'goal', 'unlinked'].map(id => tasks[id].bookings[0].start), [480, 510, 540, 570]);
});

test('existing manual urgent and calendar reservations remain ahead of Now', () => {
  const urgent = task('urgent', { priority: 3, minutes: 15, urgentSlot: { day, start: 480 } });
  const calendar = task('calendar', { minutes: 15, calendarSlot: { day, blockId: 'work', start: 495, end: 600, offset: 15 } });
  const result = reviewTaskChange(fixture([urgent, calendar]), urgentToday('now'), clock);
  assert.equal(result.conflict, null);
  assert.deepEqual(times(result.plan.tasks.urgent), [[day, 480, 495]]);
  assert.deepEqual(times(result.plan.tasks.calendar), [[day, 495, 510]]);
  assert.deepEqual(times(result.task), [[day, 510, 540]]);
});

test('expired Now tasks never roll forward implicitly and may be renamed or explicitly rebooked', () => {
  const saved = urgentToday('now', { doneMinutes: 15 });
  const nextDay = { now: `${tomorrow}T07:00:00Z`, from: tomorrow, days: 2 };
  const state = fixture([saved]);
  const original = buildPlan(state, nextDay).tasks.now;
  assert.deepEqual(times(original), []);
  assert.equal(original.reason, 'priority-day');
  assert.equal(original.remaining, 15);
  assert.equal(reviewTaskChange(state, { ...saved, title: 'تعديل الاسم' }, nextDay).conflict, null);
  const reapplied = reviewTaskChange(state, { ...saved, priorityDay: tomorrow }, nextDay);
  assert.equal(reapplied.conflict, null);
  assert.deepEqual(times(reapplied.task), [[tomorrow, 480, 495]]);
});

test('invalid Now values, recurrent masters and combined urgent modes do not allocate time', () => {
  for (const patch of [
    { priorityDay: undefined },
    { priorityDay: tomorrow },
    { repeat: { days: week, from: day } },
    { habit: { dose: 1 } },
    { urgentSlot: { day, start: 480 } },
  ]) {
    const value = urgentToday('bad', patch);
    const result = reviewTaskChange(fixture(), value, clock);
    assert.ok(result.conflict, JSON.stringify(patch));
    assert.deepEqual(times(result.task), [], JSON.stringify(patch));
    assert.equal(result.task.reason, 'priority-day');
  }
});
