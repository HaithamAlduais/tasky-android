import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTaskyLocalFixture, taskyTestTime } from '../scripts/tasky-local-fixture.mjs';
import { adjustEstimate } from '../src/duration-learning.mjs';
import { prepareTaskAction, taskRecordVersion } from '../src/task-actions.mjs';

const now = new Date(taskyTestTime);
const day = '2026-12-09';
let counter = 0;
const makeId = () => `new-${++counter}`;

function base() {
  const profile = makeTaskyLocalFixture(now);
  return { ...profile,
    goals: [{ id: 'novel', title: 'رواية المؤامرة', due: '2027-02-01', milestones: [{ id: 'draft', title: 'المسودة' }] }],
    relationships: [{ id: 'mom', title: 'أمي', branch: 'parents' }],
    tasks: [...profile.tasks,
      { id: 'read', title: 'قراءة يومية', minutes: 20, doneMinutes: 0, goalId: 'novel', milestoneId: 'draft', categoryId: 'study',
        habit: { unit: 'check', target: 1 }, repeat: { from: '2026-12-01', days: [0, 1, 2, 3, 4, 5, 6] } }] };
}
const run = (profile, command) => prepareTaskAction(profile, { requestId: `r-${++counter}`, ...command }, { now, makeId });

test('creates a goal with milestones, refuses a duplicate open goal, and replays the same request without a second goal', () => {
  const profile = base();
  const command = { type: 'create-goal', requestId: 'goal-once', input: { title: 'تعلم البرمجة', due: '2027-06-01', lifeArea: 'learning', milestones: ['الأساسيات', 'مشروع'] } };
  const created = prepareTaskAction(profile, command, { now, makeId: () => 'code' });
  assert.equal(created.ok, true, created.error);
  assert.deepEqual(created.goal, { id: 'code', title: 'تعلم البرمجة', goalPhase: 'active', createdAt: now.getTime(), due: '2027-06-01', lifeArea: 'learning',
    milestones: [{ id: 'code-m1', title: 'الأساسيات' }, { id: 'code-m2', title: 'مشروع' }] });
  assert.equal(created.state.goals.length, 2);
  assert.equal(created.task, undefined);
  const replay = prepareTaskAction(created.state, command, { now, makeId: () => 'other' });
  assert.equal(replay.replayed, true);
  assert.equal(replay.goal.id, 'code');
  assert.equal(replay.state.goals.length, 2);
  assert.equal(run(created.state, { type: 'create-goal', input: { title: 'تعلم البرمجة' } }).code, 'duplicate-goal');
  assert.equal(run(profile, { type: 'create-goal', input: { title: 'x', due: '2020-01-01' } }).code, 'invalid-date');
  assert.equal(run(profile, { type: 'create-goal', input: { title: 'x', lifeArea: 'money' } }).code, 'invalid-area');
});

test('adds a milestone inside the goal window only', () => {
  const profile = base();
  const added = run(profile, { type: 'create-milestone', input: { goalId: 'novel', title: 'المراجعة', due: '2027-01-15' } });
  assert.equal(added.ok, true, added.error);
  assert.deepEqual(added.goal.milestones.map(stage => stage.title), ['المسودة', 'المراجعة']);
  assert.equal(run(profile, { type: 'create-milestone', input: { goalId: 'novel', title: 'بعد الموعد', due: '2027-03-01' } }).code, 'invalid-date');
  assert.equal(run(profile, { type: 'create-milestone', input: { goalId: 'nope', title: 'x' } }).code, 'not-found');
  assert.equal(run(profile, { type: 'create-milestone', input: { goalId: 'novel', title: 'المسودة' } }).code, 'duplicate-milestone');
});

test('a task can be linked to a goal and to a person from the relationship list', () => {
  const profile = base();
  const linked = run(profile, { type: 'create', input: { title: 'كتابة الفصل الثالث', minutes: 60, importance: 4 }, context: { goalId: 'novel', milestoneId: 'draft' } });
  assert.equal(linked.ok, true, linked.error);
  assert.deepEqual([linked.task.goalId, linked.task.milestoneId, linked.task.importance], ['novel', 'draft', 4]);
  const visit = run(profile, { type: 'create', input: { title: 'زيارة أمي', minutes: 60, lifeArea: 'relationships', relatedPersonId: 'mom' } });
  assert.equal(visit.ok, true, visit.error);
  assert.deepEqual([visit.task.lifeArea, visit.task.relatedPersonId, visit.task.relationship], ['relationships', 'mom', undefined]);
  assert.equal(run(profile, { type: 'create', input: { title: 'زيارة', minutes: 60, relatedPersonId: 'ghost' } }).code, 'invalid-person');
});

test('real minutes reported at completion teach the estimate for similar work', () => {
  let profile = base();
  const task = profile.tasks.find(item => item.id === 'fixture-task'); // «إعداد المسودة التجريبية», 60 minutes
  const partial = run(profile, { type: 'progress', taskId: task.id, expectedVersion: taskRecordVersion(task), minutes: 50 });
  assert.equal(partial.ok, true, partial.error);
  assert.equal(partial.task.actualMinutes, 50);
  assert.equal(partial.learned, undefined);
  profile = partial.state;
  const current = profile.tasks.find(item => item.id === task.id);
  // «خلصتها في ٤٠ دقيقة أخرى»: done 90 minutes in all against 60 planned.
  const done = run(profile, { type: 'progress', taskId: task.id, expectedVersion: taskRecordVersion(current), minutes: 40, complete: true });
  assert.equal(done.ok, true, done.error);
  assert.equal(done.task.completed, true);
  assert.equal(done.loggedMinutes, 10);
  assert.deepEqual(done.learned, { estimate: 60, actual: 90, ratio: 1.5 });
  assert.deepEqual(done.state.durationLearning.patterns.اعداد, { ratio: 1.5, samples: 1 });
  assert.deepEqual(done.state.durationLearning.categories.study, { ratio: 1.5, samples: 1 });

  // A second overrun on the same kind of work: progress beyond the estimate also completes and teaches.
  const second = done.state.tasks.find(item => item.id === 'fixture-dependent'); // «مراجعة …» 30 minutes, also study
  const over = run(done.state, { type: 'progress', taskId: second.id, expectedVersion: taskRecordVersion(second), minutes: 45 });
  assert.deepEqual(over.learned, { estimate: 30, actual: 45, ratio: 1.5 });
  assert.equal(adjustEstimate(over.state.durationLearning, { title: 'تحضير درس', categoryId: 'study', minutes: 40 }).minutes, 60);

  // Marking done without minutes records completion but teaches nothing.
  const fresh = base();
  const plain = fresh.tasks.find(item => item.id === 'fixture-task');
  const unmeasured = run(fresh, { type: 'progress', taskId: plain.id, expectedVersion: taskRecordVersion(plain), minutes: 60, complete: true, measured: false });
  assert.equal(unmeasured.task.completed, true);
  assert.equal(unmeasured.learned, undefined);
  assert.equal(unmeasured.state.durationLearning, undefined);
});

test('logs a habit for today through the same receipts and version checks', () => {
  const profile = base();
  const habit = profile.tasks.find(item => item.id === 'read');
  const logged = run(profile, { type: 'log-habit', taskId: 'read', expectedVersion: taskRecordVersion(habit), action: 'toggle' });
  assert.equal(logged.ok, true, logged.error);
  assert.deepEqual(logged.task.habitLogs.map(log => [log.day, log.entries]), [[day, [1]]]);
  assert.equal(run(profile, { type: 'log-habit', taskId: 'read', expectedVersion: 't1-0000000000000000' }).code, 'stale-task');
  assert.equal(run(profile, { type: 'log-habit', taskId: 'fixture-task' }).code, 'not-found');
});

test('a reduced day books each task at its minimum share and can be turned back off', () => {
  const profile = base();
  const on = run(profile, { type: 'reduced-day', day, reduced: true });
  assert.equal(on.ok, true, on.error);
  assert.equal(on.state.settings.overrides[day].reduced, true);
  assert.deepEqual(on.reducedDay, { day, reduced: true });
  assert.equal(run(on.state, { type: 'reduced-day', day, reduced: true }).code, 'no-change');
  const off = run(on.state, { type: 'reduced-day', day, reduced: false });
  assert.equal(off.state.settings.overrides[day], undefined);
  assert.equal(run(profile, { type: 'reduced-day', day: '2026-12-01', reduced: true }).code, 'invalid-date');
});
