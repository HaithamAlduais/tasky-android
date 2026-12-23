import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewGoalChange, reviewTaskAssignments, reviewTaskChange } from '../src/schedule.mjs';
import { focusFor } from '../src/today-flow.mjs';
import { buildWidgetSnapshot } from '../src/widget-model.mjs';
import { planReminders } from '../src/reminders.mjs';

const today = '2026-11-23';
const tomorrow = '2026-11-24';
const later = '2026-11-25';
const week = [0, 1, 2, 3, 4, 5, 6];
const now = new Date(`${today}T09:00:00Z`);
const stages = [{ id: 'first', title: 'الأولى' }, { id: 'second', title: 'الثانية' }];
const goal = { id: 'goal', title: 'مسار', due: later, milestones: stages };
const work = { id: 'work', title: 'العمل', kind: 'work', start: '09:00', end: '13:00', categoryIds: ['work'] };
const task = (id, milestoneId, extra = {}) => ({ id, title: id, categoryId: 'work', goalId: goal.id, milestoneId,
  priority: 2, minutes: 30, ...extra });
const done = input => ({ ...input, completed: true, completedDay: today, doneMinutes: input.minutes });
const options = { from: today, days: 3, now };

function profile(tasks = [], goals = [goal], blocks = [work]) {
  return { tasks, goals, categories: [{ id: 'work', days: week, linkedOnly: true }], modules: [], routines: {},
    settings: { flexibleTime: true, location: { timeZone: 'UTC' }, workDays: week, schedules: { work: blocks, rest: [] } } };
}

test('the second stage is allocated after every first-stage task and starts only after their actual completion', () => {
  const last = task('الإطلاق', 'second', { priority: 1 });
  const slow = task('التحضير الثاني', 'first', { priority: 4 });
  const fast = task('التحضير الأول', 'first', { priority: 3 });
  const dated = [{ ...goal, milestones: stages.map(stage => ({ ...stage, due: today })) }];
  const input = profile([last, slow, fast], dated);
  const plan = buildPlan(input, options);
  assert.deepEqual(plan.days[0].bookings.map(part => part.taskId), [fast.id, slow.id, last.id]);
  const inheritedEnd = Math.max(plan.tasks[fast.id].bookings[0].endsAt, plan.tasks[slow.id].bookings[0].endsAt);
  assert.equal(plan.tasks[last.id].bookings[0].startsAt, inheritedEnd);
  assert.equal(focusFor(input, plan, today, now).task.id, fast.id);
  assert.ok(!focusFor(input, plan, today, now).alternatives.some(option => option.task.id === last.id));
  const blockedWidget = buildWidgetSnapshot(input, now).sections.today.rows.find(row => row.title === last.title);
  assert.ok(blockedWidget && !blockedWidget.actions.some(action => action.label === 'ابدأ'));

  const oneDone = profile([last, slow, done(fast)], dated);
  const waiting = buildPlan(oneDone, options);
  assert.equal(focusFor(oneDone, waiting, today, now).task.id, slow.id);
  assert.equal(waiting.tasks[last.id].waitingOn?.taskId, slow.id);

  const bothDone = profile([last, done(slow), done(fast)], dated);
  const ready = buildPlan(bothDone, options);
  assert.equal(focusFor(bothDone, ready, today, now).task.id, last.id);
  assert.ok(buildWidgetSnapshot(bothDone, now).sections.today.rows[0].actions.some(action => action.label === 'ابدأ'));
  const beforeWork = new Date(now.getTime() - 60_000);
  assert.ok(!planReminders({ state: input, plan, now: beforeWork }).some(item => item.kind === 'task' && item.target === last.id));
  assert.ok(planReminders({ state: bothDone, plan: ready, now: beforeWork }).some(item => item.kind === 'task' && item.target === last.id));
});

test('an exact second-stage reservation cannot take time before the first stage', () => {
  const prior = task('prior', 'first');
  const exact = task('exact', 'second', { priority: 1, urgentSlot: { day: today, start: 545 } });
  const input = profile([prior]);
  const checked = reviewTaskChange(input, exact, options);
  assert.ok(checked.conflict);
  assert.deepEqual(checked.task.bookings, []);
  assert.equal(checked.plan.tasks.prior.bookings[0].start, 540);

  const laterSlot = { ...exact, urgentSlot: { day: today, start: 570 } };
  const permitted = reviewTaskChange(input, laterSlot, options);
  assert.equal(permitted.conflict, null);
  assert.equal(permitted.task.bookings[0].startsAt, permitted.plan.tasks.prior.bookings[0].endsAt);
});

test('a stage cannot use earlier idle capacity to beat its deadline while the previous stage still works', () => {
  const late = task('late', 'first', { priority: 1, urgentSlot: { day: today, start: 750 } });
  const next = task('next', 'second', { due: today });
  const checked = reviewTaskChange(profile([late]), next, options);
  assert.ok(checked.conflict);
  assert.equal(checked.task.unscheduled, next.minutes);
  assert.deepEqual(checked.task.bookings, []);
  assert.equal(checked.plan.tasks.late.bookings[0].start, 750);
});

test('adding a predecessor stage cannot silently displace an active later-stage focus', () => {
  const running = task('running', 'second');
  const input = { ...profile([running]), activeFocus: { taskId: running.id, day: today, blockId: work.id, minutes: 30,
    startedAt: now.getTime(), dueAt: now.getTime() + 30 * 60_000 } };
  assert.ok(buildPlan(input, options).tasks.running.bookings[0].focusing);
  const checked = reviewTaskChange(input, task('new-prior', 'first'), options);
  assert.equal(checked.conflict, 'displaced');
  assert.deepEqual(checked.affected.map(item => item.id), [running.id]);
  assert.equal(input.tasks.length, 1);
});

test('an unfinished earlier stage blocks even beyond empty intermediate stages without blocking another goal', () => {
  const third = { id: 'third', title: 'الثالثة' };
  const other = { ...goal, id: 'other' };
  const impossible = task('impossible', 'first', { categoryId: 'unavailable' });
  const next = task('next', third.id);
  const independent = task('independent', 'second', { goalId: other.id });
  const input = profile([next, impossible, independent], [{ ...goal, milestones: [...stages, third] }, other]);
  const plan = buildPlan(input, options);
  assert.deepEqual(plan.tasks.next.bookings, []);
  assert.equal(plan.tasks.next.waitingOn?.taskId, impossible.id);
  assert.equal(focusFor(input, plan, today, now).task.id, independent.id);
});

test('a task shared by both stages is scheduled once in its first stage and counts toward each', () => {
  const shared = task('shared', 'second', { goalLinks: [{ goalId: goal.id, milestoneId: 'first' }] });
  const laterTask = task('later-only', 'second', { priority: 1 });
  const firstTask = task('first-only', 'first', { priority: 4 });
  const input = profile([laterTask, shared, firstTask]);
  const plan = buildPlan(input, options);
  assert.deepEqual(plan.days[0].bookings.map(part => part.taskId), [shared.id, firstTask.id, laterTask.id]);
  assert.equal(plan.tasks.shared.bookings.length, 1);
  assert.equal(plan.goals.goal.total, 3);
  assert.equal(plan.goals.goal.milestones.first.total, 2);
  assert.equal(plan.goals.goal.milestones.second.total, 2);
});

test('a recurring earlier stage is complete only after all its required occurrences', () => {
  const recurring = task('daily', 'first', { repeat: { days: week, from: today, until: tomorrow }, occurrenceProgress: {
    [today]: { doneMinutes: 30, completedDay: today },
  } });
  const next = task('next', 'second', { priority: 1 });
  const input = profile([next, recurring]);
  const plan = buildPlan(input, options);
  const lastOccurrence = plan.tasks.daily.occurrences[tomorrow];
  assert.equal(lastOccurrence.bookings.length, 1);
  assert.equal(plan.tasks.next.bookings[0].startsAt, lastOccurrence.bookings[0].endsAt);
  assert.equal(plan.tasks.next.waitingOn?.taskId, recurring.id);
  assert.equal(plan.tasks.next.waitingOn?.occurrenceDay, tomorrow);
});

test('an open-ended earlier series cannot unlock a later stage just because the visible horizon ends', () => {
  const ongoingGoal = { ...goal, due: undefined };
  const recurring = task('daily', 'first', { repeat: { days: week, from: today } });
  const next = task('next', 'second', { priority: 1 });
  const projection = buildPlan(profile([next, recurring], [ongoingGoal]), options);
  assert.deepEqual(projection.tasks.next.bookings, []);
  assert.equal(projection.tasks.next.reason, 'dependency');
  assert.equal(projection.tasks.next.waitingOn?.taskId, recurring.id);

  const draft = { ...next, goalId: '', milestoneId: '' };
  const choices = reviewTaskAssignments(profile([recurring], [ongoingGoal]), draft, { ...options, appendLinks: true });
  assert.deepEqual(choices.goals.goal.conflicts.milestones, { first: null, second: 'milestone-order' });

  const closed = buildPlan(profile([next, done(recurring)], [ongoingGoal]), options);
  assert.ok(closed.tasks.next.bookings.length);
});

test('stages with the same deadline can have different task-assignment availability', () => {
  const dated = { ...goal, milestones: stages.map(stage => ({ ...stage, due: today })) };
  const finalPriorWork = task('final-prior-work', 'first', { priority: 1, urgentSlot: { day: today, start: 750 } });
  const draft = task('new-work', '');
  const choices = reviewTaskAssignments(profile([finalPriorWork], [dated]), draft, options);
  assert.deepEqual(choices.goals.goal.milestones, { first: true, second: false });
});

test('an explicit dependency that goes backward across ordered stages surfaces a cycle', () => {
  const first = task('first', 'first', { dependsOn: 'second' });
  const second = task('second', 'second', { priority: 1 });
  const plan = buildPlan(profile([first, second]), options);
  assert.equal(plan.tasks.first.reason, 'cycle');
  assert.equal(plan.tasks.second.reason, 'cycle');
  assert.deepEqual(plan.days[0].bookings, []);
});

test('incompatible stage positions across two shared goals surface a cycle', () => {
  const other = { ...goal, id: 'other' };
  const first = task('first', 'first', { goalLinks: [{ goalId: other.id, milestoneId: 'second' }] });
  const second = task('second', 'second', { goalLinks: [{ goalId: other.id, milestoneId: 'first' }] });
  const plan = buildPlan(profile([first, second], [goal, other]), options);
  assert.equal(plan.tasks.first.reason, 'cycle');
  assert.equal(plan.tasks.second.reason, 'cycle');
  assert.deepEqual(plan.days[0].bookings, []);
});

test('a new stage cannot have an earlier deadline, and an edited stage cannot pass the next deadline', () => {
  const saved = { ...goal, milestones: [{ ...stages[0], due: tomorrow }, stages[1]] };
  const input = profile([], [saved]);
  const early = { ...saved, milestones: [...saved.milestones, { id: 'third', title: 'الثالثة', due: today }] };
  const rejected = reviewGoalChange(input, early, options);
  assert.equal(rejected.conflict, 'bounds');
  assert.deepEqual(rejected.goals, [saved]);

  const onSameDay = { ...early, milestones: [...saved.milestones, { ...early.milestones[2], due: tomorrow }] };
  assert.equal(reviewGoalChange(input, onSameDay, options).conflict, null);

  const firstAfterNext = { ...onSameDay, milestones: [{ ...stages[0], due: later }, ...onSameDay.milestones.slice(1)] };
  const moved = reviewGoalChange(profile([], [onSameDay]), firstAfterNext, options);
  assert.equal(moved.conflict, 'bounds');
});

test('a legacy deadline inversion is preserved on an unrelated title edit', () => {
  const legacy = { ...goal, milestones: [{ ...stages[0], due: tomorrow }, { ...stages[1], due: today }] };
  const draft = { ...legacy, title: 'اسم جديد' };
  const checked = reviewGoalChange(profile([], [legacy]), draft, options);
  assert.equal(checked.conflict, null);
  assert.deepEqual(checked.goals, [draft]);
});
