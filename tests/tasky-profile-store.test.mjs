import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTaskyOperations } from '../scripts/tasky-local-actions.mjs';
import { makeTaskyLocalFixture, taskyTestTime } from '../scripts/tasky-local-fixture.mjs';
import { createBackupFileStore } from '../scripts/tasky-profile-store.mjs';
import { createAgendaBackup, readAgendaBackup } from '../src/agenda-backup.mjs';

const now = () => new Date(taskyTestTime);

function writeBackup(t, extra = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'tasky-backup-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const profile = makeTaskyLocalFixture(now());
  const file = join(folder, 'agenda.json');
  writeFileSync(file, createAgendaBackup({ ...profile, relationships: [{ id: 'mom', title: 'أمي', branch: 'parents' }], ...extra }, now()));
  return { folder, file };
}

test('serves a real agenda backup and writes approved changes back atomically, keeping the app format', t => {
  const { folder, file } = writeBackup(t);
  const store = createBackupFileStore(file, { now });
  const first = store.read();
  assert.match(first.revision, /^f-[0-9a-f]{16}$/);
  assert.ok(first.profile.tasks.some(task => task.id === 'fixture-task'));
  const ops = createTaskyOperations({ read: store.read, commit: store.commit, now, mode: 'backup-file' });
  assert.equal(ops.call('tasky_get_context', {}, 'read').mode, 'backup-file');

  const { proposal } = ops.call('tasky_create_goal', { title: 'رواية المؤامرة', milestones: ['المسودة'] }, 'write');
  assert.equal(proposal.status, 'pending');
  ops.decide(proposal.id, 'approve');
  const applied = ops.call('tasky_apply_change', { proposalId: proposal.id, requestId: 'goal-1' }, 'write');
  assert.equal(applied.ok, true, applied.message);

  const saved = readFileSync(file, 'utf8');
  const { agenda } = readAgendaBackup(saved); // the app can still import the file
  assert.deepEqual(agenda.goals.map(goal => goal.title), ['رواية المؤامرة']);
  assert.ok(JSON.parse(saved).taskyMcp.receipts['local-mcp:goal-1']);
  assert.deepEqual(readdirSync(folder), ['agenda.json'], 'no temp file is left behind');
  assert.notEqual(store.read().revision, first.revision);

  // The same request ID replays the receipt after a restart instead of adding a second goal.
  const restarted = createTaskyOperations({ read: store.read, commit: store.commit, now });
  const replay = restarted.call('tasky_apply_change', { proposalId: proposal.id, requestId: 'goal-1' }, 'write');
  assert.equal(replay.replayed, true);
  assert.equal(readAgendaBackup(readFileSync(file, 'utf8')).agenda.goals.length, 1);
});

test('a change previewed before someone else edited the file is refused instead of overwriting it', t => {
  const { file } = writeBackup(t);
  const store = createBackupFileStore(file, { now });
  const ops = createTaskyOperations({ read: store.read, commit: store.commit, now, approval: 'auto-apply' });
  const { proposal, approvalRequired } = ops.call('tasky_create_goal', { title: 'هدف' }, 'write');
  assert.equal(approvalRequired, false);
  assert.equal(proposal.status, 'approved');
  const { revision } = store.read();
  const edited = JSON.parse(readFileSync(file, 'utf8'));
  edited.agenda.tasks[0].title = 'عُدّلت من الهاتف';
  writeFileSync(file, JSON.stringify(edited));
  assert.equal(store.commit(revision, store.read().profile), null);
  assert.equal(ops.call('tasky_apply_change', { proposalId: proposal.id, requestId: 'late' }, 'write').code, 'stale-proposal');
  assert.equal(readAgendaBackup(readFileSync(file, 'utf8')).agenda.goals.length, 0);
});

test('refuses files that are not Tasky agenda backups and rejects unknown approval modes', t => {
  const { folder } = writeBackup(t);
  const other = join(folder, 'other.json');
  writeFileSync(other, '{"hello":1}');
  assert.throws(() => createBackupFileStore(other), /Tasky/);
  assert.throws(() => createBackupFileStore(join(folder, 'missing.json')), /No agenda backup/);
  assert.throws(() => createTaskyOperations({ read() {}, commit() {}, now, approval: 'sometimes' }), /approval mode/);
});
