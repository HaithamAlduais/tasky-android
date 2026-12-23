import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInlineTask, inlineTaskCategory } from '../src/inline-task.mjs';

const fixture = {
  goals: [{ id: 'goal', categoryId: 'default', milestones: [{ id: 'first' }, { id: 'second' }] }],
  categories: ['default', 'study', 'work', 'family'].map(id => ({ id })),
  tasks: [
    { id: 'stage-task', categoryId: 'study', goalLinks: [{ goalId: 'goal', milestoneId: 'first' }] },
    { id: 'goal-task', categoryId: 'work', goalId: 'goal' },
    { id: 'different-task', categoryId: 'family' },
    { id: 'stale-task', categoryId: 'removed', goalId: 'goal', milestoneId: 'first' },
  ],
};
const fields = { title: '  مهمة جديدة  ', minutes: '٣٥' };
const options = { makeId: () => 'new-task', now: 42 };

test('optional numeric importance is saved independently of reservation priority', () => {
  const { task } = buildInlineTask(fixture, { ...fields, importance: 5 }, {}, options);
  assert.equal(task.importance, 5);
  assert.equal(task.priority, 4);
  assert.equal(task.urgentSlot, undefined);
  assert.ok(buildInlineTask(fixture, { ...fields, importance: 8 }, {}, options).error);
});

test('inline entry creates a standard task and inherits its selected milestone and category', () => {
  const selected = { goalId: 'goal', milestoneId: 'first' };
  assert.deepEqual(buildInlineTask(fixture, fields, selected, options), { task: {
    id: 'new-task', title: 'مهمة جديدة', minutes: 35, categoryId: 'study', goalId: 'goal', milestoneId: 'first',
    priority: 4, doneMinutes: 0, earliest: '', due: '', dependsOn: '', createdAt: 42, importance: 3,
  } });
  assert.equal(fixture.tasks.length, 4);
});

test('explicit category wins and an empty milestone uses the most recent available category in its goal', () => {
  const context = { goalId: 'goal', milestoneId: 'second' };
  const inherited = buildInlineTask(fixture, fields, context, options);
  assert.equal(inherited.task.categoryId, 'work');
  const explicit = buildInlineTask(fixture, fields, { ...context, categoryId: 'study' }, options);
  assert.equal(explicit.task.categoryId, 'study');
});

test('goal and global category defaults work without assigning a goal to a standalone task', () => {
  const emptyGoal = { ...fixture, tasks: fixture.tasks.filter(task => task.id === 'different-task') };
  assert.equal(buildInlineTask(emptyGoal, fields, { goalId: 'goal' }, options).task.categoryId, 'default');
  const standalone = buildInlineTask(fixture, fields, {}, options).task;
  assert.deepEqual([standalone.goalId, standalone.milestoneId, standalone.categoryId], ['', '', 'family']);
  const oneCategory = { tasks: [], goals: [], categories: [{ id: 'work' }] };
  assert.equal(buildInlineTask(oneCategory, fields, {}, options).task.categoryId, 'work');
});

test('the composer pre-seeds the same category as save and omits invalid context', () => {
  const contexts = [{}, { goalId: 'goal' }, { goalId: 'goal', milestoneId: 'first' }, { categoryId: 'work' }];
  for (const context of contexts) {
    assert.equal(inlineTaskCategory(fixture, context), buildInlineTask(fixture, fields, context, options).task.categoryId);
  }
  assert.equal(inlineTaskCategory(fixture, { goalId: 'missing' }), '');
  assert.equal(inlineTaskCategory(fixture, { goalId: 'goal', milestoneId: 'missing' }), '');
  assert.equal(inlineTaskCategory(fixture, { categoryId: 'removed' }), '');
  assert.equal(inlineTaskCategory({ tasks: [], goals: [], categories: [] }), '');
});

test('submitted category and priority override inherited defaults, including the uncategorized choice', () => {
  const context = { goalId: 'goal', milestoneId: 'first', categoryId: 'study' };
  const result = buildInlineTask(fixture, { ...fields, categoryId: 'family', priority: '1' }, context, options).task;
  assert.deepEqual([result.goalId, result.milestoneId, result.categoryId, result.priority], ['goal', 'first', 'family', 1]);
  const uncategorized = buildInlineTask(fixture, { ...fields, categoryId: '', priority: 3 }, context, options).task;
  assert.deepEqual([uncategorized.categoryId, uncategorized.priority, uncategorized.priorityDay], ['', 3, undefined]);
  assert.ok(buildInlineTask(fixture, { ...fields, categoryId: 'removed' }, context, options).error);
  for (const priority of [-1, '', '2.2', 5, null, false]) {
    assert.ok(buildInlineTask(fixture, { ...fields, priority }, context, options).error);
  }
});

test('Now stores the local booking day at save time', () => {
  const state = { ...fixture, settings: { timeZone: 'Asia/Riyadh' } };
  const now = new Date('2026-11-29T22:00:00Z');
  const result = buildInlineTask(state, { ...fields, priority: '0' }, {}, { ...options, now }).task;
  assert.equal(result.priority, 0);
  assert.equal(result.priorityDay, '2026-11-30');
  assert.equal(result.createdAt, now.getTime());
});

test('invalid form fields and stale selections do not create an unrelated task', () => {
  for (const context of [
    { goalId: 'removed' }, { goalId: 'goal', milestoneId: 'removed' },
    { milestoneId: 'first' }, { categoryId: 'removed' },
  ]) {
    assert.ok(buildInlineTask(fixture, fields, context, options).error);
  }
  for (const patch of [{ title: '' }, { title: 'x'.repeat(121) }, { minutes: '٠' }, { minutes: '5.5' }, { minutes: 1441 }]) {
    assert.ok(buildInlineTask(fixture, { ...fields, ...patch }, {}, options).error);
  }
  assert.ok(buildInlineTask(fixture, fields, {}, { makeId: () => 'stage-task' }).error);
});
