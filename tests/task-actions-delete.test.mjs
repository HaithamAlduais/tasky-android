import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTaskyLocalFixture, taskyTestTime } from '../scripts/tasky-local-fixture.mjs';
import { createTaskyOperations } from '../scripts/tasky-local-actions.mjs';
import { prepareTaskAction, taskRecordVersion } from '../src/task-actions.mjs';

const now = new Date(taskyTestTime);
let counter = 0;
const run = (profile, command) => prepareTaskAction(profile, { requestId: `d-${++counter}`, ...command }, { now, makeId: () => `n-${counter}` });

function base() {
  const profile = makeTaskyLocalFixture(now);
  return { ...profile,
    goals: [{ id: 'novel', title: 'رواية', milestones: [{ id: 'draft', title: 'المسودة' }, { id: 'edit', title: 'التحرير' }] }],
    tasks: [...profile.tasks,
      { id: 'write', title: 'كتابة', minutes: 60, doneMinutes: 0, goalId: 'novel', milestoneId: 'draft' },
      { id: 'old', title: 'فصل منجز', minutes: 30, doneMinutes: 30, completed: true, goalId: 'novel', milestoneId: 'edit' },
      { id: 'walk', title: 'مشي', minutes: 20, doneMinutes: 0, repeat: { from: '2026-12-01', days: [0, 1, 2, 3, 4, 5, 6] } },
      { id: 'after', title: 'تابع', minutes: 10, doneMinutes: 0, dependsOn: 'first' },
      { id: 'first', title: 'أولًا', minutes: 10, doneMinutes: 0 }] };
}
const task = (profile, id) => profile.tasks.find(item => item.id === id);
const version = (profile, id) => taskRecordVersion(task(profile, id));

test('deletes a whole task, and refuses a stale version or a task another one depends on', () => {
  const profile = base();
  const gone = run(profile, { type: 'delete', taskId: 'write', expectedVersion: version(profile, 'write') });
  assert.equal(gone.ok, true, gone.error);
  assert.equal(task(gone.state, 'write'), undefined);
  assert.deepEqual(gone.deleted, { kind: 'task', id: 'write', title: 'كتابة', occurrenceDay: undefined });
  assert.equal(run(profile, { type: 'delete', taskId: 'write', expectedVersion: 't1-0000000000000000' }).code, 'stale-task');
  assert.equal(run(profile, { type: 'delete', taskId: 'first', expectedVersion: version(profile, 'first') }).code, 'has-dependent');
  assert.equal(run(gone.state, { type: 'delete', taskId: 'write', expectedVersion: version(profile, 'write') }).code, 'not-found');
});

test('deletes only one day of a repeating task, and only a future day', () => {
  const profile = base();
  const day = '2026-12-12';
  const skipped = run(profile, { type: 'delete', taskId: 'walk', expectedVersion: version(profile, 'walk'), occurrenceDay: day });
  assert.equal(skipped.ok, true, skipped.error);
  assert.deepEqual(task(skipped.state, 'walk').skippedOccurrences, [day]);
  assert.equal(skipped.state.tasks.length, profile.tasks.length);
  assert.equal(run(profile, { type: 'delete', taskId: 'walk', expectedVersion: version(profile, 'walk'), occurrenceDay: '2026-11-01' }).code, 'invalid-date');
  assert.equal(run(profile, { type: 'delete', taskId: 'write', expectedVersion: version(profile, 'write'), occurrenceDay: day }).code, 'invalid-occurrence');
});

test('deletes a milestone or goal only when no unfinished task is linked; finished tasks are unlinked and kept', () => {
  const profile = base();
  assert.equal(run(profile, { type: 'delete-goal', goalId: 'novel' }).code, 'linked-task');
  const stage = run(profile, { type: 'delete-goal', goalId: 'novel', milestoneId: 'edit' });
  assert.equal(stage.ok, true, stage.error);
  assert.deepEqual(stage.state.goals[0].milestones.map(item => item.id), ['draft']);
  assert.equal(task(stage.state, 'old').milestoneId, '');
  const free = { ...profile, tasks: profile.tasks.filter(item => item.id !== 'write') };
  const goal = run(free, { type: 'delete-goal', goalId: 'novel' });
  assert.equal(goal.ok, true, goal.error);
  assert.deepEqual(goal.state.goals, []);
  assert.ok(task(goal.state, 'old'), 'the finished task stays');
  assert.equal(run(profile, { type: 'delete-goal', goalId: 'missing' }).code, 'not-found');
});

test('Hermes tools: a delete preview saves nothing; apply removes the task', () => {
  let profile = base(); let revision = 1;
  const ops = createTaskyOperations({ read: () => ({ profile, revision }), commit: (rev, next) => rev === revision && ((profile = next), revision++, true),
    now: () => now, approval: 'auto-apply' });
  const preview = ops.call('tasky_delete_task', { taskId: 'write', expectedVersion: version(profile, 'write') }, 'write');
  assert.equal(preview.ok, true, preview.message);
  assert.equal(preview.saved, false);
  assert.equal(preview.proposal.preview.deleted.title, 'كتابة');
  assert.ok(task(profile, 'write'), 'still there before apply');
  const applied = ops.call('tasky_apply_change', { proposalId: preview.proposal.id, requestId: 'del-1' }, 'write');
  assert.equal(applied.ok, true, applied.message);
  assert.equal(task(profile, 'write'), undefined);
});
