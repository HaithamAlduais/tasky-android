import assert from 'node:assert/strict';
import test from 'node:test';
import * as schedule from '../src/schedule.mjs';

const today = '2026-11-22';
const tomorrow = '2026-11-23';
const later = '2026-11-24';
const options = { from: today, now: `${today}T08:00:00Z`, days: 3 };
const allDays = [0, 1, 2, 3, 4, 5, 6];
const meeting = { id: 'work', title: 'العمل', kind: 'work', start: '09:00', end: '09:30', categoryIds: ['work'] };
const reserve = { id: 'reserve', title: 'احتياط', kind: 'family', start: '10:00', end: '10:30', fallback: true, categoryIds: ['work'] };
const task = (id, extra = {}) => ({ id, title: id, categoryId: 'work', priority: 2, minutes: 30, ...extra });
const goal = (id, milestones = [], extra = {}) => ({ id, title: id, milestones, ...extra });
const stage = (id, extra = {}) => ({ id, title: id, ...extra });

function profile(tasks, goals = [], openings = { [today]: [meeting] }) {
  return { tasks, goals, categories: [{ id: 'work', title: 'العمل', days: allDays, split: false }], settings: {
    ...schedule.defaultSettings, timeZone: 'UTC', workDays: allDays, schedules: { work: [], rest: [] },
    overrides: Object.fromEntries(Object.entries(openings).map(([day, blocks]) => [day, { blocks }])),
  } };
}

test('the assignment picker offers a feasible stage and prevents selecting a full goal or stage', () => {
  const full = goal('full', [], { due: today });
  const mixed = goal('mixed', [stage('closed', { due: today }), stage('open', { startDate: tomorrow, due: tomorrow })], { due: later });
  const existing = task('existing', { due: today });
  const moving = task('moving');
  const state = profile([existing, moving], [full, mixed], { [today]: [meeting], [tomorrow]: [meeting] });
  const optionsForTask = schedule.reviewTaskAssignments(state, moving, options);

  assert.equal(optionsForTask.goals.full.available, false);
  assert.equal(optionsForTask.goals.mixed.available, true);
  assert.equal(optionsForTask.goals.mixed.direct, true);
  assert.deepEqual(optionsForTask.goals.mixed.milestones, { closed: false, open: true });

  const accepted = schedule.reviewTaskChange(state, { ...moving, goalId: 'mixed', milestoneId: 'open' }, options);
  assert.equal(accepted.conflict, null);
  assert.deepEqual(accepted.task.bookings.map(booking => booking.day), [tomorrow]);
  assert.equal(accepted.plan.tasks.existing.unscheduled, 0);
  assert.deepEqual(state.tasks, [existing, moving]);
});

test('moving into a shared pool cannot take an undated task’s existing booking', () => {
  const incumbent = task('incumbent');
  const moving = task('moving');
  const state = profile([incumbent, moving], [goal('pool', [stage('open')])]);
  const before = schedule.buildPlan(state, options);
  assert.equal(before.tasks.incumbent.unscheduled, 0);
  assert.equal(before.tasks.moving.unscheduled, 30);

  const draft = { ...moving, goalId: 'pool', milestoneId: 'open' };
  const result = schedule.reviewTaskChange(state, draft, options);
  assert.equal(result.conflict, 'displaced');
  assert.deepEqual(result.affected.map(item => item.id), ['incumbent']);
  const choices = schedule.reviewTaskAssignments(state, moving, options).goals.pool;
  assert.equal(choices.milestones.open, false);
  assert.equal(choices.conflicts.milestones.open, 'displaced');
  assert.deepEqual(state.tasks, [incumbent, moving]);
});

test('an undated destination rejects remaining work that cannot find any booking', () => {
  const assigned = { goalId: 'pool', milestoneId: 'step' };
  const incumbent = task('incumbent', assigned);
  const moving = task('moving');
  const state = profile([incumbent, moving], [goal('pool', [stage('step')])]);
  const result = schedule.reviewTaskChange(state, { ...moving, ...assigned }, options);
  assert.equal(result.conflict, 'assignment');
  assert.equal(result.task.unscheduled, 30);
  assert.deepEqual(result.affected, []);
  assert.equal(schedule.reviewTaskChange(state, { ...moving, title: 'Corrected name' }, options).conflict, null);
});

test('a stage from a different goal and a removed goal cannot be saved as new destinations', () => {
  const moving = task('moving');
  const state = profile([moving], [goal('target', [stage('target-stage')]), goal('other', [stage('other-stage')])]);
  assert.equal(schedule.reviewTaskChange(state, { ...moving, goalId: 'target', milestoneId: 'other-stage' }, options).conflict, 'assignment');
  assert.equal(schedule.reviewTaskChange(state, { ...moving, goalId: 'removed' }, options).conflict, 'assignment');
});

test('an explicit reserve can be reviewed as a safer alternative to displacing another task', () => {
  const incumbent = task('incumbent');
  const moving = task('moving');
  const state = profile([incumbent, moving], [goal('pool', [stage('open')])], { [today]: [meeting, reserve] });
  const draft = { ...moving, goalId: 'pool', milestoneId: 'open' };
  const review = schedule.reviewTaskChange(state, draft, options);
  assert.equal(review.conflict, 'displaced');
  const alternative = review.task.alternatives.find(item => item.blockId === reserve.id);
  assert.ok(alternative);
  const approved = schedule.reviewTaskChange(state, { ...draft, approvedSlot: alternative }, options);
  assert.equal(approved.conflict, null);
  assert.equal(approved.plan.tasks.incumbent.unscheduled, 0);
  assert.equal(approved.task.bookings[0].fallback, true);
});

test('changing start dates and deadlines revalidates followers and other bookings', () => {
  const first = task('first');
  const following = task('following', { dependsOn: first.id });
  const state = profile([first, following], [], { [today]: [{ ...meeting, end: '10:00' }], [tomorrow]: [meeting] });
  const review = schedule.reviewTaskChange(state, { ...first, earliest: tomorrow }, options);
  assert.equal(review.conflict, 'displaced');
  assert.deepEqual(review.affected.map(item => item.id), ['following']);

  const pending = task('pending');
  const timed = profile([first, pending]);
  const shortened = schedule.reviewTaskChange(timed, { ...pending, due: today }, options);
  assert.equal(shortened.conflict, 'displaced');
  assert.deepEqual(shortened.affected.map(item => item.id), ['first']);
});

test('removing a deadline is blocked when it would silently unbook the edited task', () => {
  const pending = task('pending');
  const reserved = task('reserved', { due: today });
  const state = profile([pending, reserved]);
  const previous = schedule.buildPlan(state, options);
  assert.equal(previous.tasks.reserved.bookings.length, 1);
  const review = schedule.reviewTaskChange(state, { ...reserved, due: '' }, options);
  assert.equal(review.conflict, 'capacity');
  assert.equal(review.task.unscheduled, 30);
  assert.equal(state.tasks[1].due, today);
});

test('missing, self, and indirect cyclic predecessors are rejected before saving', () => {
  const first = task('first');
  const second = task('second', { dependsOn: 'first' });
  const third = task('third', { dependsOn: 'second' });
  const state = profile([first, second, third], [], { [today]: [{ ...meeting, end: '10:30' }] });
  for (const predecessor of ['absent', 'first', 'third']) {
    const review = schedule.reviewTaskChange(state, { ...first, dependsOn: predecessor }, options);
    assert.equal(review.conflict, 'dependency', predecessor);
  }
  assert.equal(state.tasks[0].dependsOn, undefined);
});

test('moving a repeating task cannot erase its queued occurrences or use an empty recurrence as capacity', () => {
  const moving = task('moving', { repeat: { days: [1, 2], from: tomorrow, until: later } });
  const dueBeforeFirst = goal('before-first', [stage('ended', { due: today })]);
  const dueBeforeLast = goal('before-last', [stage('narrow', { due: tomorrow })]);
  const state = profile([moving], [dueBeforeFirst, dueBeforeLast], { [tomorrow]: [meeting], [later]: [meeting] });
  const initial = schedule.buildPlan(state, options);
  assert.deepEqual(Object.keys(initial.tasks.moving.occurrences), [tomorrow, later]);
  for (const [goalId, milestoneId] of [['before-first', 'ended'], ['before-last', 'narrow']]) {
    const result = schedule.reviewTaskChange(state, { ...moving, goalId, milestoneId }, options);
    assert.equal(result.conflict, 'assignment', milestoneId);
  }
  assert.deepEqual(state.tasks, [moving]);
});

test('an exact reservation remains intact when a compatible task assignment succeeds', () => {
  const exact = task('exact', { calendarSlot: { day: today, start: 540, end: 570, blockId: meeting.id, offset: 0 } });
  const moving = task('moving');
  const target = goal('target', [stage('step', { due: tomorrow })]);
  const state = profile([exact, moving], [target], { [today]: [meeting], [tomorrow]: [meeting] });
  const result = schedule.reviewTaskChange(state, { ...moving, goalId: 'target', milestoneId: 'step' }, options);
  assert.equal(result.conflict, null);
  assert.equal(result.plan.tasks.exact.bookings[0].day, today);
  assert.equal(result.plan.tasks.exact.bookings[0].start, 540);
  assert.equal(result.task.bookings[0].day, tomorrow);
});

test('changing a milestone deadline cannot displace an already booked undated task', () => {
  const reserved = task('reserved', { priority: 1 });
  const tracked = task('tracked', { goalId: 'target', milestoneId: 'step' });
  const target = goal('target', [stage('step')]);
  const state = profile([reserved, tracked], [target]);
  const before = schedule.buildPlan(state, options);
  assert.equal(before.tasks.reserved.bookings.length, 1);
  const result = schedule.reviewGoalChange(state, { ...target, milestones: [stage('step', { due: today })] }, options);
  assert.equal(result.conflict, 'displaced');
  assert.deepEqual(result.affected.map(item => item.id), ['reserved']);
  assert.equal(state.goals[0].milestones[0].due, undefined);
});
