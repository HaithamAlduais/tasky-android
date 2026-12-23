import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewTaskChange } from '../src/schedule.mjs';
import { focusFor } from '../src/today-flow.mjs';
import { buildWidgetSnapshot } from '../src/widget-model.mjs';

const day = '2026-11-23';
const yesterday = '2026-11-22';
const tomorrow = '2026-11-24';
const now = new Date(`${day}T09:00:00Z`);
const allDays = [0, 1, 2, 3, 4, 5, 6];
const work = { id: 'work', title: 'Work', kind: 'work', start: '09:00', end: '12:00', categoryIds: ['study'] };
const task = (id, options = {}) => ({ id, title: id, categoryId: 'study', minutes: 30, priority: 1, ...options });
const state = (tasks, schedules = [work]) => ({
  tasks, goals: [], modules: [], categories: [{ id: 'study', linkedOnly: true }],
  settings: { flexibleTime: true, location: { timeZone: 'UTC' }, workDays: allDays, schedules: { work: schedules } },
});
const plan = input => buildPlan(input, { from: day, days: 2, now });
const completed = { completed: true, completedDay: yesterday, doneMinutes: 30 };
const order = draft => draft.days[0].bookings.map(booking => booking.taskId);

test('an early project completion leaves Chapter 6 behind the unfinished Chapter 5', () => {
  const chapterSix = task('Chapter 6', { dependsOn: 'Project' });
  const project = task('Project', { dependsOn: 'Chapter 5', ...completed });
  const chapterFive = task('Chapter 5', { priority: 4 });
  const input = state([chapterSix, project, chapterFive]);
  const draft = plan(input);
  assert.deepEqual(order(draft), ['Chapter 5', 'Chapter 6']);
  assert.deepEqual(draft.tasks['Chapter 6'].waitingOn, { taskId: 'Chapter 5' });
  const today = focusFor(input, draft, day, now);
  assert.equal(today.task.id, 'Chapter 5');
  assert.deepEqual(today.alternatives, []);
  assert.equal(buildWidgetSnapshot(input, now).sections.today.rows[0].title, 'Chapter 5');

  const after = state([chapterSix, project, { ...chapterFive, ...completed }]);
  const unlocked = plan(after);
  assert.deepEqual(order(unlocked), ['Chapter 6']);
  assert.equal(unlocked.tasks['Chapter 6'].waitingOn, undefined);
  assert.equal(focusFor(after, unlocked, day, now).task.id, 'Chapter 6');
  assert.equal(after.tasks[0].dependsOn, 'Project');
});

test('an exact appointment and an earlier focus cannot start ahead of a transitive prerequisite', () => {
  const first = task('first');
  const project = task('project', { dependsOn: first.id, ...completed });
  const after = task('after', { dependsOn: project.id, urgentSlot: { day, start: 550 } });
  const exact = plan(state([after, project, first]));
  assert.deepEqual(order(exact), ['first']);
  assert.equal(exact.tasks.after.reason, 'urgent-slot');
  assert.deepEqual(exact.tasks.after.waitingOn, { taskId: first.id });

  const input = { ...state([task('after', { dependsOn: project.id }), project, first]), activeFocus: {
    taskId: 'after', day, blockId: work.id, minutes: 30, startedAt: now.getTime(), dueAt: now.getTime() + 30 * 60_000,
  } };
  const draft = plan(input);
  assert.ok(!draft.tasks.after.bookings.some(part => part.focusing));
  assert.equal(focusFor(input, draft, day, now).task.id, first.id);
  assert.equal(focusFor(input, draft, day, now).active, null);
});

test('missing and cyclic inherited relationships cannot be hidden behind completed tasks', () => {
  const missing = plan(state([task('later', { dependsOn: 'finished' }), task('finished', { ...completed, dependsOn: 'missing' })]));
  assert.equal(missing.tasks.later.reason, 'dependency');
  assert.deepEqual(missing.tasks.later.bookings, []);

  const circular = plan(state([task('later', { dependsOn: 'finished' }), task('finished', { ...completed, dependsOn: 'other' }),
    task('other', { ...completed, dependsOn: 'later' })]));
  assert.equal(circular.tasks.later.reason, 'cycle');
  assert.deepEqual(circular.tasks.later.bookings, []);
});

test('the same recurring occurrence blocks booking and Today through a completed intermediate', () => {
  const first = task('first', { repeat: { days: allDays, from: yesterday, until: tomorrow }, occurrenceProgress: {
    [yesterday]: { doneMinutes: 30, completedDay: yesterday },
  } });
  const project = task('project', { dependsOn: 'first', repeat: { days: allDays, from: day, until: tomorrow }, occurrenceProgress: {
    [day]: { doneMinutes: 30, completedDay: yesterday }, [tomorrow]: { doneMinutes: 30, completedDay: yesterday },
  } });
  const after = task('after', { dependsOn: 'project', repeat: { days: allDays, from: day, until: tomorrow } });
  const input = state([after, project, first]);
  const current = plan(input);
  assert.deepEqual(current.tasks.after.occurrences[day].waitingOn, { taskId: 'first', occurrenceDay: day });
  assert.deepEqual(current.tasks.after.occurrences[tomorrow].waitingOn, { taskId: 'first', occurrenceDay: tomorrow });
  assert.deepEqual(order(current), ['first', 'after']);
  assert.equal(focusFor(input, current, day, now).task.id, 'first');
});

test('a completed historical occurrence remains satisfied when the consumer no longer needs a newer repeat', () => {
  const first = task('first', { repeat: { days: [0], from: yesterday, until: yesterday },
    occurrenceProgress: { [yesterday]: { doneMinutes: 30, completedDay: yesterday } } });
  const project = task('project', { dependsOn: first.id, ...completed });
  const after = task('after', { dependsOn: project.id });
  const input = state([after, project, first]);
  const current = plan(input);
  assert.deepEqual(order(current), ['after']);
  assert.equal(focusFor(input, current, day, now).task.id, after.id);
});

test('a later milestone start chooses the matching recurring prerequisite', () => {
  const first = task('first', { repeat: { days: allDays, from: day, until: tomorrow } });
  const after = task('after', { dependsOn: first.id, goalId: 'goal', milestoneId: 'stage' });
  const input = { ...state([after, first]), goals: [{ id: 'goal', milestones: [{ id: 'stage', startDate: tomorrow, due: tomorrow }] }] };
  const current = plan(input);
  assert.deepEqual(current.tasks.after.waitingOn, { taskId: first.id, occurrenceDay: tomorrow });
  assert.equal(current.tasks.after.bookings[0].startsAt, current.tasks.first.occurrences[tomorrow].bookings[0].endsAt);
});

test('editing a completed intermediary cannot break the next task’s exact reservation', () => {
  const first = task('first', completed);
  const project = task('project', { ...completed, dependsOn: first.id });
  const after = task('after', { dependsOn: project.id, urgentSlot: { day, start: 550 } });
  const additional = task('additional');
  const input = state([after, project, first, additional]);
  assert.equal(plan(input).tasks.after.bookings[0].start, 550);
  const review = reviewTaskChange(input, { ...project, dependsOn: additional.id }, { from: day, days: 2, now });
  assert.deepEqual(review.plan.tasks.after.waitingOn, { taskId: additional.id });
  assert.equal(review.conflict, 'displaced');
  assert.deepEqual(review.affected.map(item => item.id), [after.id]);
  assert.equal(input.tasks[1].dependsOn, first.id);
});
