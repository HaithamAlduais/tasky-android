import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createTaskyOperations } from '../scripts/tasky-local-actions.mjs';
import { makeTaskyLocalFixture } from '../scripts/tasky-local-fixture.mjs';
import { startSyncServer } from '../scripts/tasky-sync-server.mjs';
import { createSyncAgendaStore } from '../scripts/tasky-sync-store.mjs';

async function service(t, { seed = true } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'tasky-sync-mcp-'));
  const sync = await startSyncServer({ directory, port: 0 });
  t.after(async () => { await sync.close(); rmSync(directory, { recursive: true, force: true }); });
  const { token } = sync.store.addDevice('hermes');
  const phone = sync.store.addDevice('phone').token;
  const put = async (document, version, as = phone) => fetch(`${sync.url}/v1/agenda`, { method: 'PUT',
    headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json', 'if-match': `"v${version}"` }, body: JSON.stringify({ document }) });
  const get = async () => (await fetch(`${sync.url}/v1/agenda`, { headers: { authorization: `Bearer ${phone}` } })).json();
  if (seed) {
    const { activeFocus: _, focusSession: __, ...document } = makeTaskyLocalFixture(new Date());
    assert.equal((await put(JSON.parse(JSON.stringify(document)), 0)).status, 200);
  }
  return { sync, token, put, get };
}

test('reads and writes the live agenda through the sync service with If-Match and request IDs', async t => {
  const { sync, token, put, get } = await service(t);
  const store = createSyncAgendaStore(sync.url, { token });
  const ops = createTaskyOperations({ read: store.read, commit: store.commit, now: () => new Date(), mode: 'sync-service' });
  const context = await store.run(() => ops.call('tasky_get_context', {}, 'read'));
  assert.deepEqual([context.revision, context.mode], ['v1', 'sync-service']);

  const preview = await store.run(() => ops.call('tasky_create_goal', { title: 'هدف من Hermes' }, 'write'));
  ops.decide(preview.proposal.id, 'approve');
  const applied = await store.run(() => ops.call('tasky_apply_change', { proposalId: preview.proposal.id, requestId: 'hermes-goal-1' }, 'write'), 'hermes-goal-1');
  assert.equal(applied.ok, true, applied.message);
  const remote = await get();
  assert.equal(remote.version, 2);
  assert.deepEqual(remote.document.goals.map(goal => goal.title), ['هدف من Hermes']);
  assert.equal(remote.document.activeFocus, undefined);
  assert.ok(remote.document.taskyMcpReceipts['local-mcp:hermes-goal-1']);

  // The same request again replays the receipt and does not write a new version.
  const again = await store.run(() => ops.call('tasky_apply_change', { proposalId: preview.proposal.id, requestId: 'hermes-goal-1' }, 'write'), 'hermes-goal-1');
  assert.equal(again.replayed, true);
  assert.equal((await get()).version, 2);
});

test('a phone edit between preview and apply is not overwritten', async t => {
  const { sync, token, put, get } = await service(t);
  const store = createSyncAgendaStore(sync.url, { token });
  const ops = createTaskyOperations({ read: store.read, commit: store.commit, now: () => new Date(), approval: 'auto-apply' });
  const preview = await store.run(() => ops.call('tasky_create_goal', { title: 'متأخر' }, 'write'));
  const phone = await get();
  phone.document.tasks[0].title = 'عدّلها الهاتف';
  assert.equal((await put(phone.document, phone.version)).status, 200);
  const late = await store.run(() => ops.call('tasky_apply_change', { proposalId: preview.proposal.id, requestId: 'late-goal' }, 'write'), 'late-goal');
  assert.equal(late.code, 'stale-proposal');
  const after = await get();
  assert.equal(after.version, 2);
  assert.equal(after.document.tasks[0].title, 'عدّلها الهاتف');
  assert.equal(after.document.goals.length, 0);

  // Also when the phone writes in the instant between this call's read and its PUT.
  const racedStore = createSyncAgendaStore(sync.url, { token, fetchImpl: async (url, init) => {
    if (init.method === 'PUT') {
      const current = await get();
      current.document.tasks[0].title = 'كتبه الهاتف أثناء الحفظ';
      assert.equal((await put(current.document, current.version)).status, 200);
    }
    return fetch(url, init);
  } });
  const racedOps = createTaskyOperations({ read: racedStore.read, commit: racedStore.commit, now: () => new Date(), approval: 'auto-apply' });
  const proposal = await racedStore.run(() => racedOps.call('tasky_create_goal', { title: 'لن يُحفظ' }, 'write'));
  const lost = await racedStore.run(() => racedOps.call('tasky_apply_change', { proposalId: proposal.proposal.id, requestId: 'lost' }, 'write'), 'lost');
  assert.equal(lost.code, 'stale-proposal', JSON.stringify(lost));
  assert.equal((await get()).document.tasks[0].title, 'كتبه الهاتف أثناء الحفظ');
});

test('an empty service or a bad token is reported, not crashed on', async t => {
  const { sync, token } = await service(t, { seed: false });
  const empty = createSyncAgendaStore(sync.url, { token });
  const ops = createTaskyOperations({ read: empty.read, commit: empty.commit, now: () => new Date() });
  assert.equal((await empty.run(() => ops.call('tasky_list_tasks', {}, 'read'))).code, 'sync-empty');
  const wrong = createSyncAgendaStore(sync.url, { token: 'x'.repeat(43) });
  assert.equal((await wrong.run(() => ({ ok: true }))).code, 'sync-unauthorized');
  assert.throws(() => createSyncAgendaStore('http://example.com:8790', { token }), /https/);
});

test('the MCP server runs on --store with the token from the environment', async t => {
  const { sync, token, get } = await service(t);
  const client = new Client({ name: 'tasky-store-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, stderr: 'pipe',
    args: [fileURLToPath(new URL('../scripts/tasky-mcp.mjs', import.meta.url)), '--store', sync.url],
    env: { ...process.env, TASKY_SYNC_TOKEN: token } }));
  const call = async (name, args) => (await client.callTool({ name, arguments: args })).structuredContent;
  assert.equal((await call('tasky_get_context', {})).mode, 'sync-service');
  const day = (await call('tasky_get_context', {})).today;
  const reduced = await call('tasky_set_reduced_day', { day, reduced: true });
  assert.equal(reduced.ok, true, reduced.message);
  const applied = await call('tasky_apply_change', { proposalId: reduced.proposal.id, requestId: 'reduce-today' });
  assert.equal(applied.ok, true, applied.message);
  assert.equal((await get()).document.settings.overrides[day].reduced, true);
});

test('tasky_notify on --store adds an inbox message without approval, once per request id, and tasky_list_inbox reads it', async t => {
  const { sync, token, get, put } = await service(t);
  const client = new Client({ name: 'tasky-notify-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, stderr: 'pipe',
    args: [fileURLToPath(new URL('../scripts/tasky-mcp.mjs', import.meta.url)), '--store', sync.url],
    env: { ...process.env, TASKY_SYNC_TOKEN: token } }));
  const call = async (name, args) => (await client.callTool({ name, arguments: args })).structuredContent;
  const input = { from: 'المال', title: 'فاتورة الكهرباء غدًا', body: '٢٤٠ ريال', action: { kind: 'money' }, requestId: 'bill-2026-12' };
  const sent = await call('tasky_notify', input);
  assert.equal(sent.ok, true, sent.message);
  assert.equal(sent.replayed, false);
  assert.equal((await call('tasky_notify', input)).replayed, true);
  const live = await get();
  assert.deepEqual(live.document.inbox.map(item => [item.id, item.from, item.title]), [['n-bill-2026-12', 'المال', 'فاتورة الكهرباء غدًا']]);
  assert.equal(live.version, 2, 'the replay did not write');
  // The phone marks it read; a second agent's message merges in on the next notify.
  const read = { ...live.document, inbox: live.document.inbox.map(item => ({ ...item, readAt: new Date().toISOString() })) };
  assert.equal((await put(read, live.version)).status, 200);
  assert.equal((await call('tasky_notify', { from: 'مدير الحياة', title: 'صباح الخير', requestId: 'brief-1' })).ok, true);
  const listing = await call('tasky_list_inbox', { unreadOnly: true });
  assert.deepEqual([listing.total, listing.unread, listing.messages.map(item => item.from)], [2, 1, ['مدير الحياة']]);
  assert.equal((await get()).document.inbox[0].readAt !== undefined, true, 'the phone’s «مقروء» was kept');
});
