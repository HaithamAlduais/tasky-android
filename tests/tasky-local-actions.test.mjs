import assert from 'node:assert/strict';
import test from 'node:test';
import { createTaskyOperations } from '../scripts/tasky-local-actions.mjs';
import { prepareProfile } from '../src/profile.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const day = '2026-12-09';
const now = () => new Date(`${day}T09:30:00+03:00`);

function fixture() {
  const base = freshState();
  const blocks = [
    { id: 'test-family', kind: 'family', start: '09:00', end: '10:00', categoryIds: [] },
    { id: 'test-study', kind: 'study', start: '10:00', end: '11:30', categoryIds: ['study'] },
  ];
  const first = { id: 'a', title: 'تحضير الدرس التجريبي', categoryId: 'study', minutes: 60, doneMinutes: 0, priority: 3 };
  const second = { ...first, id: 'b', title: 'مراجعة تجريبية', minutes: 30, dependsOn: 'a' };
  let profile = prepareProfile({ ...base, settings: { ...base.settings, location: cityLocation('riyadh'), schedules: { work: blocks, rest: blocks } },
    categories: [{ id: 'study', title: 'التعلّم', split: true, minPart: 5, days: [0, 1, 2, 3, 4, 5, 6] }], tasks: [first, second] }, now());
  let revision = 1;
  let currentWallTime = 100_000;
  const read = () => ({ profile, revision: String(revision) });
  const commit = (expected, next) => {
    if (expected !== String(revision)) return null;
    profile = next;
    revision += 1;
    return read();
  };
  const make = () => createTaskyOperations({ read, commit, now, wallClock: () => currentWallTime });
  return { ops: make(), make, read, commit, advance: () => { currentWallTime += 301_000; } };
}

function progress(ops) {
  const [task] = ops.call('tasky_list_tasks', {}, 'read').tasks;
  return { change: { type: 'progress', taskId: task.id, expectedVersion: task.version, minutes: 20 } };
}

test('approved progress persists one receipt and 40 remaining while preserving protected time and dependency order', () => {
  const { ops, make, read, commit } = fixture();
  const input = progress(ops);
  assert.equal(ops.call('tasky_preview_change', input, 'read').code, 'scope-denied');
  const { proposal } = ops.call('tasky_preview_change', input, 'write');
  assert.equal(read().profile.tasks[0].doneMinutes, 0);
  assert.deepEqual(proposal.preview.changes.map(item => item.after.bookings.map(({ start, end }) => [start, end])), [[[600, 640]], [[640, 670]]]);
  const apply = { proposalId: proposal.id, requestId: 'one' };
  assert.equal(ops.call('tasky_apply_change', apply, 'write').code, 'approval-required');
  assert.equal(ops.decide(proposal.id, 'approve').ok, true);
  const result = ops.call('tasky_apply_change', apply, 'write');
  assert.equal(result.ok, true);
  assert.equal(result.receipt.remaining, 40);
  assert.equal(read().profile.tasks[0].doneMinutes, 20);
  const [current] = ops.call('tasky_get_agenda', {}, 'read').days;
  assert.ok(current.blocks.some(item => item.kind === 'family' && item.protected && item.start === 540 && item.end === 600));
  commit(read().revision, { ...read().profile, tasks: read().profile.tasks.map(task => ({ ...task, title: `${task.title} محدث` })) });
  assert.deepEqual(make().call('tasky_apply_change', apply, 'write'), { ...result, replayed: true });
  assert.equal(make().call('tasky_apply_change', { ...apply, proposalId: 'other' }, 'write').code, 'request-conflict');
});

test('stale and expired proposals do not alter the selected task', () => {
  const { ops, read, commit, advance } = fixture();
  const first = ops.call('tasky_preview_change', progress(ops), 'write').proposal;
  assert.equal(ops.decide(first.id, 'approve').ok, true);
  commit(read().revision, { ...read().profile, reminders: false });
  assert.equal(ops.call('tasky_apply_change', { proposalId: first.id, requestId: 'stale' }, 'write').code, 'stale-proposal');
  const second = ops.call('tasky_preview_change', progress(ops), 'write').proposal;
  advance();
  assert.equal(ops.decide(second.id, 'approve').ok, false);
  assert.equal(ops.call('tasky_apply_change', { proposalId: second.id, requestId: 'expired' }, 'write').code, 'proposal-unavailable');
  assert.equal(read().profile.tasks[0].doneMinutes, 0);
});

test('task edits preview the exact fields and use the approved planner result without changing logged work', () => {
  const { ops, read, make } = fixture();
  const { proposal: progressProposal } = ops.call('tasky_preview_change', progress(ops), 'write');
  ops.decide(progressProposal.id, 'approve');
  ops.call('tasky_apply_change', { proposalId: progressProposal.id, requestId: 'initial-progress' }, 'write');

  const [before] = ops.call('tasky_list_tasks', {}, 'read').tasks;
  const initial = read().profile.tasks[0];
  const change = { type: 'edit', taskId: before.id, expectedVersion: before.version,
    patch: { title: 'تحضير الدرس بعد المراجعة', minutes: 50, importance: 4, due: day } };
  assert.equal(ops.call('tasky_preview_change', { change }, 'read').code, 'scope-denied');
  const prepared = ops.call('tasky_preview_change', { change }, 'write');
  assert.equal(prepared.ok, true, prepared.message);
  const { proposal } = prepared;
  assert.strictEqual(read().profile.tasks[0], initial);
  assert.deepEqual(proposal.preview.edits, [
    { field: 'title', before: initial.title, after: change.patch.title },
    { field: 'minutes', before: 60, after: 50 },
    { field: 'importance', before: 3, after: 4 },
    { field: 'due', before: null, after: day },
  ]);
  assert.equal(proposal.preview.actual, 20);
  assert.equal(proposal.preview.remaining, 30);
  const request = { proposalId: proposal.id, requestId: 'edit-once' };
  assert.equal(ops.call('tasky_apply_change', request, 'write').code, 'approval-required');
  assert.equal(ops.decide(proposal.id, 'approve').ok, true);
  const applied = ops.call('tasky_apply_change', request, 'write');
  assert.equal(applied.ok, true);
  assert.deepEqual(applied.receipt.edits, proposal.preview.edits);
  assert.equal(read().profile.tasks[0].doneMinutes, 20);
  assert.deepEqual(read().profile.tasks[0].progressLog, initial.progressLog);
  const [agenda] = ops.call('tasky_get_agenda', {}, 'read').days;
  assert.ok(agenda.blocks.some(item => item.kind === 'family' && item.protected && item.start === 540 && item.end === 600));
  assert.deepEqual(agenda.bookings.map(({ taskId, start, end }) => [taskId, start, end]), [['a', 600, 630], ['b', 630, 660]]);
  assert.deepEqual(make().call('tasky_apply_change', request, 'write'), { ...applied, replayed: true });
  assert.equal(ops.call('tasky_preview_change', { change }, 'write').code, 'stale-task');

  const clear = ops.call('tasky_preview_change', { change: { ...change, expectedVersion: applied.receipt.version,
    patch: { due: null } } }, 'write');
  assert.equal(clear.ok, true, clear.message);
  assert.deepEqual(clear.proposal.preview.edits, [{ field: 'due', before: day, after: null }]);
  ops.decide(clear.proposal.id, 'approve');
  assert.equal(ops.call('tasky_apply_change', { proposalId: clear.proposal.id, requestId: 'clear-due' }, 'write').ok, true);
  assert.equal(read().profile.tasks[0].due, '');
  assert.equal(read().profile.tasks[0].doneMinutes, 20);
});

test('task edit rejects hidden fields, completion by estimate, and moving a protected task', () => {
  const { ops, read, commit } = fixture();
  const next = patch => {
    const [task] = ops.call('tasky_list_tasks', {}, 'read').tasks;
    return ops.call('tasky_preview_change', { change: { type: 'edit', taskId: task.id, expectedVersion: task.version, patch } }, 'write');
  };
  const modify = patch => {
    const { profile, revision } = read();
    commit(revision, { ...profile, tasks: [{ ...profile.tasks[0], ...patch }, profile.tasks[1]] });
  };
  assert.equal(next({ doneMinutes: 60 }).code, 'invalid-edit');
  assert.equal(next({}).code, 'no-change');
  modify({ doneMinutes: 20, minimumMinutes: 30 });
  assert.equal(next({ minutes: 20 }).code, 'progress-conflict');
  assert.equal(next({ minutes: 25 }).code, 'minimum-conflict');
  assert.equal(next({ minutes: 1440, due: day }).code, 'displaced');
  modify({ fixedDay: day });
  assert.equal(next({ minutes: 50 }).code, 'protected-task');
  assert.equal(next({ title: 'اسم أوضح' }).ok, true);
  assert.equal(read().profile.tasks[0].title, 'تحضير الدرس التجريبي');
});
