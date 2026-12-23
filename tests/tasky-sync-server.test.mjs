import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startSyncServer } from '../scripts/tasky-sync-server.mjs';

const agenda = tasks => ({ version: 1, settings: {}, categories: [], goals: [], tasks });

async function withServer(run) {
  const directory = mkdtempSync(join(tmpdir(), 'tasky-sync-server-'));
  const server = await startSyncServer({ directory, port: 0 });
  try { await run(server, directory); }
  finally { await server.close(); rmSync(directory, { recursive: true, force: true }); }
}

const pair = async (server, code, name = 'test') => fetch(`${server.url}/v1/pair`, { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name }) });

test('server: loopback only, pairing is one-time and limited, token hashed at rest', () => withServer(async (server, directory) => {
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:/);
  assert.equal((await fetch(`${server.url}/v1/agenda`)).status, 401);
  const { code } = server.store.startPairing();
  const wrong = await pair(server, 'AAAAA-AAAAA');
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).attemptsLeft, 4);
  const ok = await pair(server, code.toLowerCase());
  const { token } = await ok.json();
  assert.equal(ok.status, 200);
  assert.ok(token.length >= 40);
  assert.equal((await pair(server, code)).status, 410);
  assert.equal(readFileSync(join(directory, 'devices.json'), 'utf8').includes(token), false);

  const second = server.store.startPairing();
  for (let attempt = 0; attempt < 5; attempt += 1) await pair(server, 'BBBBB-BBBBB');
  assert.equal((await pair(server, second.code)).status, 410);
}));

test('server: versioned writes, 409 returns the newer document, idempotent request ids, log and backups', () => withServer(async (server, directory) => {
  const { token } = server.store.addDevice('mcp');
  const auth = { Authorization: `Bearer ${token}` };
  const put = (version, document, requestId) => fetch(`${server.url}/tasky-sync/v1/agenda`, { method: 'PUT',
    headers: { ...auth, 'Content-Type': 'application/json', ...(version === null ? {} : { 'If-Match': `"v${version}"` }),
      ...(requestId ? { 'X-Request-Id': requestId } : {}) }, body: JSON.stringify({ document }) });

  const empty = await (await fetch(`${server.url}/v1/agenda`, { headers: auth })).json();
  assert.equal(empty.version, 0);
  assert.equal((await put(null, agenda([]))).status, 428);
  assert.equal((await put(0, { nope: true })).status, 422);
  const first = await put(0, agenda([{ id: 'a', title: 'a', minutes: 5 }]), 'req-00000001');
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('etag'), '"v1"');
  const replay = await (await put(0, agenda([{ id: 'a', title: 'a', minutes: 5 }]), 'req-00000001')).json();
  assert.deepEqual([replay.version, replay.replayed], [1, true]);
  const stale = await put(0, agenda([]), 'req-00000002');
  assert.equal(stale.status, 409);
  const newer = await stale.json();
  assert.equal(newer.version, 1);
  assert.equal(newer.document.tasks[0].id, 'a');
  assert.equal((await put(1, agenda([]), 'req-00000003')).status, 200);
  assert.equal((await fetch(`${server.url}/v1/agenda`, { headers: { ...auth, 'If-None-Match': '"v2"' } })).status, 304);
  const changes = await (await fetch(`${server.url}/v1/changes?since=0`, { headers: auth })).json();
  assert.deepEqual(changes.changes.map(entry => entry.version), [1, 2]);
  assert.equal(readdirSync(join(directory, 'backups')).length, 1);
  assert.ok(existsSync(join(directory, 'changes.log')));
  assert.equal((await fetch(`${server.url}/v1/agenda`, { method: 'OPTIONS' })).headers.get('access-control-allow-origin'), '*');
}));
