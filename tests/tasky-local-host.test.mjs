import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startTaskyLocalHost, taskyLocalOwner } from '../scripts/tasky-local-host.mjs';

test('the isolated host shares a revision-checked profile with authenticated browser and MCP clients', async context => {
  const assetsDirectory = await mkdtemp(join(tmpdir(), 'tasky-host-test-'));
  const indexPath = join(assetsDirectory, 'index.html');
  await writeFile(indexPath, '<html><head><script type="module" src="main.js"></script></head></html>');
  context.after(async () => { await unlink(indexPath); await rmdir(assetsDirectory); });

  const app = await startTaskyLocalHost({ assetsDirectory });
  context.after(app.close);
  const owner = `Basic ${Buffer.from(`${taskyLocalOwner}:${app.credentials.ownerPassword}`).toString('base64')}`;
  const readBearer = `Bearer ${app.credentials.readToken}`;
  const writeBearer = `Bearer ${app.credentials.writeToken}`;

  const request = (path, authorization, method = 'GET', body, origin = app.origin) => fetch(app.origin + path, {
    method,
    headers: { authorization, ...(method !== 'GET' && { origin, 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const readProfile = async () => (await request('/_tasky/profile', owner)).json();
  const call = async (tool, input, bearer = writeBearer) => (await request('/_tasky/mcp-call', bearer, 'POST', { tool, input })).json();

  assert.equal((await fetch(app.origin)).status, 401);
  assert.equal((await request('/_tasky/profile', readBearer)).status, 401);
  const html = await (await request('/', owner)).text();
  assert.match(html, /<head><script src="\/_tasky\/bootstrap\.js"><\/script><script type="module"/);
  const original = await readProfile();
  const taskList = await call('tasky_list_tasks', {}, readBearer);
  const task = taskList.tasks.find(item => item.id === 'fixture-task');
  assert.deepEqual((await (await request('/_tasky/status', owner)).json()).scopes,
    ['tasks:read', 'agenda:read', 'goals:read', 'habits:read', 'relationships:read', 'money:read', 'skills:read']);
  assert.equal((await call('tasky_get_agenda', { days: 100 })).code, 'invalid-input');

  const change = { type: 'progress', taskId: task.id, expectedVersion: task.version, minutes: 20 };
  assert.equal((await call('tasky_preview_change', { change }, readBearer)).code, 'scope-denied');
  const { proposal } = await call('tasky_preview_change', { change });
  assert.equal(proposal.preview.remaining, 40);
  assert.deepEqual(await readProfile(), original);
  const changeRequest = { proposalId: proposal.id, requestId: 'verify-once' };
  assert.equal((await call('tasky_apply_change', changeRequest)).code, 'approval-required');
  const approval = { id: proposal.id, decision: 'approve' };
  assert.equal((await request('/_tasky/decide', owner, 'POST', approval, 'http://outside.example')).status, 403);
  assert.equal((await (await request('/_tasky/decide', owner, 'POST', approval)).json()).ok, true);
  const applied = await call('tasky_apply_change', changeRequest);
  assert.equal(applied.receipt.actual, 20);
  assert.deepEqual(await call('tasky_apply_change', changeRequest), { ok: true, replayed: true, receipt: applied.receipt });

  const agenda = (await call('tasky_get_agenda', {})).days[0];
  assert.ok(agenda.blocks.some(block => block.kind === 'family' && block.start === 540 && block.end === 600 && block.protected));
  assert.deepEqual(agenda.bookings.map(entry => [entry.taskId, entry.start, entry.end]), [['fixture-task', 600, 640], ['fixture-dependent', 640, 670]]);
  assert.equal((await request('/_tasky/profile', owner, 'PUT', original)).status, 409);
  const saved = await readProfile();
  assert.equal(saved.profile.tasks[0].doneMinutes, 20);
  assert.equal(saved.profile.taskyMcpReceipts, undefined);
  saved.profile.tasks[0].title = 'تعديل اختباري';
  saved.profile.taskyMcpReceipts = {};
  assert.equal((await request('/_tasky/profile', owner, 'PUT', saved)).status, 200);
  assert.equal((await call('tasky_list_tasks', {})).tasks[0].title, 'تعديل اختباري');
  assert.deepEqual((await call('tasky_apply_change', changeRequest)).receipt, applied.receipt);

  const [updated] = (await call('tasky_list_tasks', {})).tasks;
  const edit = { type: 'edit', taskId: updated.id, expectedVersion: updated.version, patch: { title: 'اسم معتمد' } };
  assert.equal((await call('tasky_preview_change', { change: { ...edit, patch: { approvedSlot: {} } } })).code, 'invalid-input');
  const { proposal: editProposal } = await call('tasky_preview_change', { change: edit });
  assert.deepEqual(editProposal.preview.edits, [{ field: 'title', before: updated.title, after: 'اسم معتمد' }]);
  assert.equal((await readProfile()).profile.tasks[0].title, updated.title);
  const editRequest = { proposalId: editProposal.id, requestId: 'edit-verify-once' };
  assert.equal((await call('tasky_apply_change', editRequest)).code, 'approval-required');
  assert.equal((await (await request('/_tasky/decide', owner, 'POST', { id: editProposal.id, decision: 'approve' })).json()).ok, true);
  assert.equal((await call('tasky_apply_change', editRequest)).ok, true);
  assert.equal((await readProfile()).profile.tasks[0].title, 'اسم معتمد');
  assert.equal((await readProfile()).profile.tasks[0].doneMinutes, 20);

  assert.equal((await request('/_tasky/revoke', owner, 'POST', {})).status, 200);
  assert.equal((await call('tasky_get_context', {})).code, 'revoked');
  assert.equal((await call('tasky_get_context', {}, readBearer)).code, 'revoked');
  assert.deepEqual((await (await request('/_tasky/status', owner)).json()).scopes, []);
});

test('the host can serve a real agenda backup file with auto-applied previews', async context => {
  const { createAgendaBackup, readAgendaBackup } = await import('../src/agenda-backup.mjs');
  const { makeTaskyLocalFixture, taskyTestTime } = await import('../scripts/tasky-local-fixture.mjs');
  const { readFile } = await import('node:fs/promises');
  const folder = await mkdtemp(join(tmpdir(), 'tasky-host-backup-'));
  const indexPath = join(folder, 'index.html');
  const profilePath = join(folder, 'agenda.json');
  await writeFile(indexPath, '<html><head></head></html>');
  await writeFile(profilePath, createAgendaBackup(makeTaskyLocalFixture(new Date(taskyTestTime)), new Date(taskyTestTime)));
  context.after(async () => { await unlink(indexPath); await unlink(profilePath); await rmdir(folder); });
  const app = await startTaskyLocalHost({ assetsDirectory: folder, profilePath, approval: 'auto-apply' });
  context.after(app.close);
  const call = async (tool, input) => (await fetch(`${app.origin}/_tasky/mcp-call`, { method: 'POST',
    headers: { authorization: `Bearer ${app.credentials.writeToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tool, input }) })).json();
  const contextInfo = await call('tasky_get_context', {});
  assert.deepEqual([contextInfo.mode, contextInfo.approval], ['backup-file', 'auto-apply']);
  const { proposal } = await call('tasky_create_goal', { title: 'هدف من المضيف' });
  assert.equal(proposal.status, 'approved');
  assert.equal((await call('tasky_apply_change', { proposalId: proposal.id, requestId: 'host-goal' })).ok, true);
  assert.deepEqual(readAgendaBackup(await readFile(profilePath, 'utf8')).agenda.goals.map(goal => goal.title), ['هدف من المضيف']);
});
