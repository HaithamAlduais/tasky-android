import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTaskyLocalFixture, taskyTestTime } from '../scripts/tasky-local-fixture.mjs';
import { createTaskyOperations } from '../scripts/tasky-local-actions.mjs';
import { parseTaskyCall } from '../scripts/tasky-mcp-tools.mjs';
import { prepareTaskAction, taskRecordVersion } from '../src/task-actions.mjs';
import { linksForTask } from '../src/task-links.mjs';

const now = new Date(taskyTestTime);
let counter = 0;
const run = (profile, command) => prepareTaskAction(profile, { requestId: `tree-${++counter}`, ...command }, { now, makeId: () => `n-${counter}` });

function base() {
  const profile = makeTaskyLocalFixture(now);
  return { ...profile,
    goals: [
      { id: 'novel', title: 'رواية', milestones: [{ id: 'draft', title: 'المسودة' }, { id: 'edit', title: 'التحرير' }] },
      { id: 'channel', title: 'قناة', goalType: 'distribution', milestones: [] },
    ],
    tasks: [...profile.tasks,
      { id: 'write', title: 'كتابة', minutes: 60, doneMinutes: 0, goalId: 'novel', milestoneId: 'draft' },
      { id: 'course', title: 'دورة', minutes: 45, doneMinutes: 0, goalId: 'novel', milestoneId: 'edit' }] };
}
const task = (profile, id) => profile.tasks.find(item => item.id === id);

test('create: after another task, serving two goals, repeating on chosen weekdays', () => {
  const profile = base();
  const made = run(profile, { type: 'create', input: { title: 'مراجعة', minutes: 30, after: 'write', repeatDays: [1, 3] },
    context: { goalId: 'novel', milestoneId: 'draft', goalLinks: [{ goalId: 'channel' }] } });
  assert.equal(made.ok, true, made.error);
  assert.equal(made.task.dependsOn, 'write');
  assert.deepEqual(made.task.repeat.days, [1, 3]);
  assert.deepEqual(linksForTask(made.task).map(link => link.goalId), ['novel', 'channel']);
  assert.equal(run(profile, { type: 'create', input: { title: 'x', minutes: 10, after: 'missing' } }).code, 'not-found');
  assert.equal(run(profile, { type: 'create', input: { title: 'x', minutes: 10 }, context: { goalLinks: [{ goalId: 'nope' }] } }).code, 'invalid-goal');
  assert.equal(run(profile, { type: 'create', input: { title: 'x', minutes: 10, repeatDays: [9] } }).code, 'invalid-repeat');
});

test('create refuses an order that loops through milestone gates', () => {
  // A draft task cannot wait for an editing task: editing already waits for the whole draft milestone.
  const looped = run(base(), { type: 'create', input: { title: 'فصل', minutes: 30, after: 'course' }, context: { goalId: 'novel', milestoneId: 'draft' } });
  assert.equal(looped.code, 'dependency-cycle');
});

test('edit: set the task it comes after, and link one more goal', () => {
  const profile = base();
  const ordered = run(profile, { type: 'edit', taskId: 'course', expectedVersion: taskRecordVersion(task(profile, 'course')), patch: { after: 'write' } });
  assert.equal(ordered.ok, true, ordered.error);
  assert.equal(ordered.task.dependsOn, 'write');
  const linked = run(profile, { type: 'edit', taskId: 'course', expectedVersion: taskRecordVersion(task(profile, 'course')), patch: { alsoGoal: { goalId: 'channel' } } });
  assert.equal(linked.ok, true, linked.error);
  assert.deepEqual(linksForTask(linked.task).map(link => link.goalId), ['novel', 'channel']);
  assert.equal(run(linked.state, { type: 'edit', taskId: 'course', expectedVersion: taskRecordVersion(linked.task), patch: { alsoGoal: { goalId: 'channel' } } }).code, 'no-change');
  assert.equal(run(profile, { type: 'edit', taskId: 'course', expectedVersion: taskRecordVersion(task(profile, 'course')), patch: { after: 'write', title: 'y' } }).code, 'invalid-edit');
});

test('plan-goal: milestones, ordered and repeating tasks, and a linked task in one change; any bad task refuses it all', () => {
  const profile = base();
  const plan = run(profile, { type: 'plan-goal', goalId: 'channel',
    milestones: [{ title: 'الانطلاقة' }, { title: 'الإيقاع' }],
    tasks: [{ title: 'تحديد الجمهور', minutes: 45, milestone: 0 }, { title: 'خمسة منشورات', minutes: 120, milestone: 0, after: 0 },
      { title: 'منشور أسبوعي', minutes: 40, milestone: 1, repeatDays: [4] }],
    link: [{ taskId: 'course', milestone: 0 }] });
  assert.equal(plan.ok, true, plan.error);
  const goal = plan.state.goals.find(item => item.id === 'channel');
  assert.deepEqual(goal.milestones.map(stage => stage.title), ['الانطلاقة', 'الإيقاع']);
  const [audience, posts, weekly] = plan.planned.tasks;
  assert.equal(posts.dependsOn, audience.id);
  assert.equal(audience.milestoneId, goal.milestones[0].id);
  assert.deepEqual(weekly.repeat.days, [4]);
  assert.deepEqual(linksForTask(task(plan.state, 'course')), [{ goalId: 'novel', milestoneId: 'edit' }, { goalId: 'channel', milestoneId: goal.milestones[0].id }]);
  const bad = run(profile, { type: 'plan-goal', goalId: 'channel', milestones: [{ title: 'أ' }], tasks: [{ title: 'ب', minutes: 10, milestone: 3 }] });
  assert.equal(bad.code, 'invalid-plan');
  assert.equal(run(profile, { type: 'plan-goal', goalId: 'channel', tasks: [{ title: 'ب', minutes: 10, after: 0 }] }).code, 'invalid-plan');
});

test('Hermes tools: a whole plan is one preview that saves nothing, then one apply', () => {
  let profile = base(); let revision = 1;
  const ops = createTaskyOperations({ read: () => ({ profile, revision }), commit: (rev, next) => rev === revision && ((profile = next), revision++, true),
    now: () => now, approval: 'auto-apply' });
  const input = { goalId: 'channel', milestones: [{ title: 'الانطلاقة' }], tasks: [{ title: 'تحديد الجمهور', minutes: 45, milestone: 0 }, { title: 'منشور', minutes: 30, milestone: 0, after: 0 }] };
  assert.equal(parseTaskyCall('tasky_plan_goal', input).ok, true);
  const preview = ops.call('tasky_plan_goal', input, 'write');
  assert.equal(preview.ok, true, preview.message);
  assert.equal(preview.saved, false);
  assert.deepEqual(preview.proposal.preview.tasks.map(item => [item.title, item.milestone, item.after]),
    [['تحديد الجمهور', 'الانطلاقة', null], ['منشور', 'الانطلاقة', 'تحديد الجمهور']]);
  assert.equal(profile.goals.find(goal => goal.id === 'channel').milestones.length, 0, 'nothing saved before apply');
  const applied = ops.call('tasky_apply_change', { proposalId: preview.proposal.id, requestId: 'plan-1' }, 'write');
  assert.equal(applied.ok, true, applied.message);
  assert.equal(profile.goals.find(goal => goal.id === 'channel').milestones.length, 1);
  assert.equal(profile.tasks.filter(item => linksForTask(item).some(link => link.goalId === 'channel')).length, 2);
});

test('Hermes tools: a goal due months away is not refused because a daily habit runs past the preview horizon', () => {
  const daily = { id: 'daily', title: 'قراءة', minutes: 20, doneMinutes: 0, repeat: { days: [0, 1, 2, 3, 4, 5, 6], from: '2026-12-01' }, habit: { unit: 'minutes', target: 20, kind: 'build' } };
  let profile = { ...base(), tasks: [...base().tasks, daily] };
  const ops = createTaskyOperations({ read: () => ({ profile, revision: 1 }), commit: () => true, now: () => now, approval: 'auto-apply' });
  const preview = ops.call('tasky_create_goal', { title: 'السفر', due: '2027-06-01' }, 'write');
  assert.equal(preview.ok, true, preview.message);
  assert.deepEqual(preview.proposal.preview.changes, []);
});
