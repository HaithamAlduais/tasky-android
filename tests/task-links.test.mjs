import assert from 'node:assert/strict';
import test from 'node:test';
import { categoriesForTask, detachCompletedGoalLinks, linksForTask, taskGoalWindow, validTaskDate } from '../src/task-links.mjs';

test('legacy scalars remain the primary goal, milestone and category', () => {
  const draft = { categoryId: 0, goalId: 7, milestoneId: 8 };
  assert.deepEqual(categoriesForTask(draft), ['0']);
  assert.deepEqual(linksForTask(draft), [{ goalId: '7', milestoneId: '8' }]);
  assert.deepEqual(linksForTask({ goalId: 'only' }), [{ goalId: 'only', milestoneId: '' }]);
  assert.deepEqual(categoriesForTask({ ...draft, categoryIds: [] }), ['0']);
  assert.deepEqual(linksForTask({ ...draft, goalLinks: [] }), [{ goalId: '7', milestoneId: '8' }]);
});

test('new links preserve separate milestones and normalize exact duplicates only', () => {
  const draft = { goalId: 'a', milestoneId: 'first', goalLinks: [
    { goalId: 'a', milestoneId: 'first' }, { goalId: ' a ', milestoneId: 'first' },
    { goalId: 'a', milestoneId: 'second' }, { goalId: 'a' }, { goalId: 'b', milestoneId: 'first' },
    null, { goalId: null },
  ] };
  assert.deepEqual(linksForTask(draft), [
    { goalId: 'a', milestoneId: 'first' }, { goalId: 'a', milestoneId: 'second' },
    { goalId: 'a', milestoneId: '' }, { goalId: 'b', milestoneId: 'first' },
  ]);
  assert.equal(draft.goalLinks.length, 7);
});

test('multiple categories are deduplicated and retain the selected primary first', () => {
  assert.deepEqual(categoriesForTask({ categoryId: 'main', categoryIds: [' side ', 'main', 'side', 12, null, Infinity] }), ['main', 'side', '12']);
  assert.deepEqual(categoriesForTask({ categoryId: 'main', categoryIds: ['side'] }), ['main', 'side']);
  assert.deepEqual(categoriesForTask({ categoryId: undefined }), []);
});

test('the linked goal and milestone constraints intersect and rank once', () => {
  const first = { id: 'phase', startDate: '2026-11-23', due: '2026-11-29' };
  const second = { id: 'phase', startDate: '2026-11-31', due: '2026-11-27' };
  const a = { id: 'a', due: '2026-11-30', milestones: [first] };
  const b = { id: 'b', startDate: '2026-11-24', milestones: [second] };
  const goals = new Map([['a', a], ['b', b]]);
  const links = { goalLinks: [{ goalId: 'a', milestoneId: first.id }, { goalId: 'a' }, { goalId: 'b', milestoneId: second.id }] };
  assert.deepEqual(taskGoalWindow(links, goals), { start: '2026-11-24', end: '2026-11-27',
    goals: [a, b], milestones: [first, second], invalid: false, rank: 2 });
  assert.equal(taskGoalWindow({ goalId: 'a' }, goals).rank, 1);
  assert.equal(taskGoalWindow({}, goals).rank, 0);
});

test('unavailable or wrongly paired targets preserve known goal constraints and report invalid links', () => {
  const a = { id: 'a', due: '2026-11-30', milestones: [{ id: 'own' }] };
  const b = { id: 'b', milestones: [{ id: 'foreign' }] };
  const goals = new Map([['a', a], ['b', b]]);
  const links = { goalLinks: [{ goalId: 'a', milestoneId: 'foreign' }, { goalId: 'removed' }, { milestoneId: 'own' }] };
  assert.deepEqual(taskGoalWindow(links, goals), { start: undefined, end: a.due, goals: [a], milestones: [], invalid: true, rank: 1 });
  assert.equal(taskGoalWindow({ milestoneId: 'own' }, goals).invalid, true);
});

test('strict local calendar dates recognize leap days and reject calendar rollovers', () => {
  assert.equal(validTaskDate('2028-02-29'), true);
  assert.equal(validTaskDate('2026-02-29'), false);
  assert.equal(validTaskDate('2026-11-31'), false);
  assert.equal(validTaskDate('2026-1-01'), false);
  assert.equal(validTaskDate('2026-11-01T00:00:00'), false);
});

test('deleting a milestone detaches only completed tasks while keeping their history and other links', () => {
  const finished = { id: 'complete', minutes: 30, doneMinutes: 30, goalId: 7, milestoneId: 8, progressLog: [{ minutes: 30 }],
    goalLinks: [{ goalId: '7', milestoneId: 'other' }, { goalId: 'other-goal' }] };
  const activeElsewhere = { id: 'active', goalId: 7, milestoneId: 'other', minutes: 30 };
  const change = detachCompletedGoalLinks([finished, activeElsewhere], '7', '8');
  const [detached, unchanged] = change.tasks;
  assert.deepEqual(linksForTask(detached), [{ goalId: '7', milestoneId: 'other' }, { goalId: 'other-goal', milestoneId: '' }]);
  assert.equal(detached.doneMinutes, 30);
  assert.equal(detached.progressLog, finished.progressLog);
  assert.equal(unchanged, activeElsewhere);
  assert.deepEqual(change.restore(change.tasks), [finished, activeElsewhere]);

  const edited = { ...detached, title: 'Changed', goalId: 'latest-goal', milestoneId: '' };
  const restored = change.restore([edited])[0];
  assert.equal(restored.title, 'Changed');
  assert.deepEqual(linksForTask(restored), [
    { goalId: 'latest-goal', milestoneId: '' }, { goalId: 'other-goal', milestoneId: '' }, { goalId: '7', milestoneId: '8' },
  ]);
});

test('deleting a goal is atomic and recurring work must be globally complete to allow detachment', () => {
  const historical = { id: 'closed', goalId: 'delete', completed: true, repeat: { days: [1] }, occurrenceProgress: { '2026-11-30': { doneMinutes: 20 } },
    goalLinks: [{ goalId: 'delete', milestoneId: 'first' }, { goalId: 'keep' }] };
  const recurring = { ...historical, id: 'ongoing', completed: false, minutes: 20, doneMinutes: 20 };
  assert.equal(detachCompletedGoalLinks([historical, recurring], 'delete').blocked, recurring);
  const change = detachCompletedGoalLinks([historical], 'delete');
  assert.deepEqual(linksForTask(change.tasks[0]), [{ goalId: 'keep', milestoneId: '' }]);
  assert.equal(change.tasks[0].occurrenceProgress, historical.occurrenceProgress);
  assert.deepEqual(change.restore(change.tasks), [historical]);
});
