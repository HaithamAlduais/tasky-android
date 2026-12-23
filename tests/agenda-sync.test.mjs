import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAgendaSync, documentHash, emptyOutbox, markAttemptFailed, markSent, mergeDocuments, outboxDue, pairDevice,
  queueChange, setAtPath, syncDocument, syncKey } from '../src/agenda-sync.mjs';
import { startSyncServer } from '../scripts/tasky-sync-server.mjs';

const doc = (tasks, extra = {}) => ({ version: 1, onboarded: true, settings: { weekStart: 0, flexibleTime: true }, categories: [], goals: [], tasks, ...extra });
const task = (id, extra = {}) => ({ id, title: `t${id}`, minutes: 30, doneMinutes: 0, ...extra });
let counter = 0;
const newId = id => `${id}~c${++counter}`;

test('merge: independent edits to different records and fields both survive', () => {
  const base = doc([task('a'), task('b')]);
  const local = doc([task('a', { title: 'A local' }), task('b'), task('c')]);
  const remote = doc([task('a', { minutes: 45 }), task('b', { completed: true })], { settings: { weekStart: 6, flexibleTime: true } });
  const { document, conflicts } = mergeDocuments(base, local, remote, { newId });
  assert.deepEqual(conflicts, []);
  assert.deepEqual(document.tasks.map(item => item.id), ['a', 'b', 'c']);
  assert.equal(document.tasks[0].title, 'A local');
  assert.equal(document.tasks[0].minutes, 45);
  assert.equal(document.tasks[1].completed, true);
  assert.equal(document.settings.weekStart, 6);
});

test('merge: progress never goes backwards', () => {
  const { document, conflicts } = mergeDocuments(doc([task('a')]), doc([task('a', { doneMinutes: 20 })]), doc([task('a', { doneMinutes: 10 })]), { newId });
  assert.equal(document.tasks[0].doneMinutes, 20);
  assert.deepEqual(conflicts, []);
});

test('merge: same field changed on both sides without timestamps keeps both copies and reports تعارض', () => {
  const { document, conflicts } = mergeDocuments(doc([task('a')]), doc([task('a', { title: 'mine' })]), doc([task('a', { title: 'theirs' })]), { newId });
  assert.equal(document.tasks.length, 2);
  assert.equal(document.tasks[0].title, 'theirs');
  assert.equal(document.tasks[1].title, 'تعارض: mine');
  assert.equal(document.tasks[1].syncConflictOf, 'a');
  assert.equal(conflicts[0].kind, 'kept-both');
});

test('merge: records with updatedAt resolve to the newer side', () => {
  const base = doc([], { notes: [{ id: 'n', title: 'x', body: '1', updatedAt: 1 }] });
  const local = doc([], { notes: [{ id: 'n', title: 'x', body: 'local', updatedAt: 5 }] });
  const remote = doc([], { notes: [{ id: 'n', title: 'x', body: 'remote', updatedAt: 3 }] });
  const { document, conflicts } = mergeDocuments(base, local, remote, { newId });
  assert.deepEqual(conflicts, []);
  assert.equal(document.notes[0].body, 'local');
  assert.equal(document.notes[0].updatedAt, 5);
});

test('merge: delete vs edit keeps the edited record; untouched deletes apply', () => {
  const base = doc([task('a'), task('b')]);
  const local = doc([task('b')]);                       // deleted a, kept b
  const remote = doc([task('a', { doneMinutes: 15 })]); // edited a, deleted b
  const { document, conflicts } = mergeDocuments(base, local, remote, { newId });
  assert.deepEqual(document.tasks.map(item => item.id), ['a']);
  assert.equal(document.tasks[0].doneMinutes, 15);
  assert.equal(conflicts[0].kind, 'kept-after-delete');
});

test('merge: scalar clash outside records keeps remote and saves the local value for «اعتمد نسختي»', () => {
  const base = doc([], { settings: { weekStart: 0 } });
  const { document, conflicts } = mergeDocuments(base, doc([], { settings: { weekStart: 1 } }), doc([], { settings: { weekStart: 6 } }), { newId });
  assert.equal(document.settings.weekStart, 6);
  assert.deepEqual(conflicts, [{ kind: 'value', path: ['settings', 'weekStart'], local: 1, remote: 6 }]);
  assert.equal(setAtPath(document, conflicts[0].path, conflicts[0].local).settings.weekStart, 1);
  assert.equal(setAtPath(doc([task('a')]), ['tasks', { id: 'a' }, 'title'], 'z').tasks[0].title, 'z');
});

test('merge: without a base, records union by id and fresh additions are kept', () => {
  const { document } = mergeDocuments(null, doc([task('a')]), doc([task('b')]), { newId });
  assert.deepEqual(document.tasks.map(item => item.id).sort(), ['a', 'b']);
});

test('syncDocument drops device-local focus state; hash ignores key order', () => {
  assert.equal('activeFocus' in syncDocument({ ...doc([]), activeFocus: { id: 'x' } }), false);
  assert.equal(documentHash({ a: 1, b: 2 }), documentHash({ b: 2, a: 1 }));
});

test('outbox: coalesces, keeps the request id only for an unchanged body, backs off', () => {
  let outbox = queueChange(emptyOutbox(), { hash: 'h1', baseVersion: 3, now: 0, requestId: 'r1' });
  assert.equal(outboxDue(outbox, 0), true);
  outbox = markAttemptFailed(outbox, 0);
  assert.equal(outboxDue(outbox, 1000), false);
  assert.equal(outboxDue(outbox, 2000), true);
  assert.equal(queueChange(outbox, { hash: 'h1', baseVersion: 3, now: 5, requestId: 'r2' }).item.requestId, 'r1');
  const changed = queueChange(outbox, { hash: 'h2', baseVersion: 3, now: 5, requestId: 'r2' });
  assert.equal(changed.item.requestId, 'r2');
  assert.equal(changed.item.attempts, 0);
  assert.equal(markSent(changed, 'h1').item.hash, 'h2');
  assert.equal(markSent(changed, 'h2').item, null);
  let slow = outbox;
  for (let index = 0; index < 20; index += 1) slow = markAttemptFailed(slow, 0);
  assert.equal(slow.item.nextAttemptAt, 5 * 60_000);
});

function memoryStorage() {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) };
}

function device(server, initial, fetchImpl = fetch) {
  const storage = memoryStorage();
  let profile = initial;
  let online = true;
  const net = (...args) => online ? fetchImpl(...args) : Promise.reject(TypeError('offline'));
  const sync = createAgendaSync({ getProfile: () => profile, applyProfile: fn => { profile = fn(profile); }, fetch: net, storage });
  return { storage, sync, get profile() { return profile; }, edit(fn) { profile = fn(profile); }, setOnline(value) { online = value; },
    async pair(code) { await pairDevice(server.url, code, { fetch: net, storage }); sync.reload(); } };
}

test('controller: two devices sync through the real server, offline edits merge without silent overwrite', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tasky-sync-test-'));
  const server = await startSyncServer({ directory, port: 0 });
  try {
    const phone = device(server, doc([task('a')]));
    const pc = device(server, { version: 1, onboarded: false, settings: {}, categories: [], goals: [], tasks: [] });
    await phone.pair(server.store.startPairing().code);
    await pc.pair(server.store.startPairing().code);
    await phone.sync.sync();
    await pc.sync.sync();
    assert.deepEqual(pc.profile.tasks.map(item => item.id), ['a']);

    phone.edit(profile => ({ ...profile, tasks: [...profile.tasks, task('b')] }));
    await phone.sync.sync();
    await pc.sync.sync();
    assert.deepEqual(pc.profile.tasks.map(item => item.id), ['a', 'b']);

    phone.setOnline(false);
    pc.setOnline(false);
    phone.edit(profile => ({ ...profile, tasks: profile.tasks.map(item => item.id === 'a' ? { ...item, title: 'phone title', doneMinutes: 20 } : item) }));
    pc.edit(profile => ({ ...profile, tasks: profile.tasks.map(item => item.id === 'a' ? { ...item, title: 'pc title' } : item) }));
    await phone.sync.sync();
    assert.equal(phone.sync.status().state, 'offline');
    phone.setOnline(true);
    pc.setOnline(true);
    await pc.sync.sync();
    await phone.sync.sync();
    await pc.sync.sync();
    const titles = profile => profile.tasks.filter(item => item.id === 'a' || item.syncConflictOf === 'a').map(item => item.title).sort();
    assert.deepEqual(titles(phone.profile), ['pc title', 'تعارض: phone title']);
    assert.deepEqual(titles(pc.profile), titles(phone.profile));
    assert.equal(phone.profile.tasks.find(item => item.id === 'a').doneMinutes, 20);
    assert.equal(phone.sync.status().conflicts[0].kind, 'kept-both');
    assert.ok(server.store.read().version >= 4);
  } finally {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('controller: a lost response is replayed by request id instead of double-applying', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tasky-sync-test-'));
  const server = await startSyncServer({ directory, port: 0 });
  try {
    let dropNextPut = false;
    const flaky = async (url, init) => {
      const response = await fetch(url, init);
      if (init?.method === 'PUT' && dropNextPut) { dropNextPut = false; throw TypeError('connection reset'); }
      return response;
    };
    const phone = device(server, doc([task('a')]), flaky);
    await phone.pair(server.store.startPairing().code);
    await phone.sync.sync();
    const before = server.store.read().version;
    phone.edit(profile => ({ ...profile, tasks: [...profile.tasks, task('z')] }));
    dropNextPut = true;
    await phone.sync.sync();
    assert.equal(server.store.read().version, before + 1);
    assert.equal(phone.sync.status().state, 'offline');
    const pairing = JSON.parse(phone.storage.getItem(syncKey));
    pairing.outbox.item.nextAttemptAt = 0;
    phone.storage.setItem(syncKey, JSON.stringify(pairing));
    phone.sync.reload();
    await phone.sync.sync();
    assert.equal(server.store.read().version, before + 1);
    assert.equal(phone.sync.status().state, 'idle');
  } finally {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Android bridge: pairing registers only the sync origin, and a refused origin stops pairing', async () => {
  const calls = [];
  const bridge = { setSyncOrigin: origin => { calls.push(origin); return origin === '' || origin.endsWith('.ts.net:8444'); } };
  const { registerSyncOrigin } = await import('../src/agenda-sync.mjs');
  assert.equal(registerSyncOrigin('https://pc.tail1.ts.net:8444/sync', bridge), true);
  assert.equal(registerSyncOrigin('https://example.com', bridge), false);
  assert.equal(registerSyncOrigin('', bridge), true);
  assert.deepEqual(calls, ['https://pc.tail1.ts.net:8444', 'https://example.com', '']);
  assert.equal(registerSyncOrigin('https://anything', {}), true);
  globalThis.BaytnaAndroid = bridge;
  try {
    let fetched = false;
    await assert.rejects(pairDevice('https://example.com', 'AAAAA-AAAAA', { fetch: () => { fetched = true; }, storage: memoryStorage() }), /ts\.net/);
    assert.equal(fetched, false);
  } finally { delete globalThis.BaytnaAndroid; }
});
