// Serves the live agenda from the Tasky sync service (TASKY_SYNC_API.md) to the MCP operations.
// Each call starts from a fresh GET; a write is one PUT with If-Match on the version that call read, so a change
// made on the phone in between is never overwritten (409 → the proposal is stale, preview again).
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { prepareAppAgenda } from '../src/profile.mjs';
import { freshState } from '../src/state.mjs';

const deviceLocal = ['activeFocus', 'focusSession'];
const fail = (code, message) => ({ ok: false, code, message });

/** The sync token comes from TASKY_SYNC_TOKEN or a file (never a command-line argument, which other users can read). */
export function syncToken({ env = process.env, file } = {}) {
  const token = (file ? readFileSync(file, 'utf8') : env.TASKY_SYNC_TOKEN ?? '').trim();
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) {
    throw Error('Set TASKY_SYNC_TOKEN (or --store-token-file) to a token from `node scripts/tasky-sync-server.mjs token --name hermes`.');
  }
  return token;
}

function profileFromDocument(document, now) {
  const base = freshState();
  if(document.taskyPlan===5)return {...base,...document};
  return prepareAppAgenda({ ...base, ...document, settings: { ...base.settings, ...document.settings },
    routines: document.routines ?? {}, goals: document.goals ?? [], modules: document.modules ?? [] }, now);
}

function documentFromProfile(profile) {
  const document = { ...profile };
  for (const key of deviceLocal) delete document[key];
  return JSON.parse(JSON.stringify(document));
}

const putId = requestId => {
  const id = `tasky-mcp:${requestId}`;
  return /^[A-Za-z0-9_.:-]{8,100}$/.test(id) ? id : `tasky-mcp:${createHash('sha256').update(requestId).digest('hex').slice(0, 40)}`;
};

export function createSyncAgendaStore(url, { token, now = () => new Date(), fetchImpl = fetch } = {}) {
  const base = new URL(url);
  if (!['http:', 'https:'].includes(base.protocol)) throw Error('--store must be an http(s) URL of the Tasky sync service.');
  if (base.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) {
    throw Error('Use https for a sync service that is not on this machine.');
  }
  const endpoint = new URL(`${base.pathname.replace(/\/+$/, '')}/v1/agenda`, base);
  const headers = extra => ({ authorization: `Bearer ${token}`, ...extra });
  let cache = null; // { version, document, profile }
  let staged = null;

  async function request(method, extra, body) {
    const response = await fetchImpl(endpoint, { method, redirect: 'error', signal: AbortSignal.timeout(15000), headers: headers(extra),
      ...(body !== undefined && { body: JSON.stringify(body) }) });
    const data = response.status === 304 ? null : await response.json().catch(() => null);
    return { status: response.status, data };
  }

  function remember(version, document) {
    cache = { version, document, profile: document ? profileFromDocument(document, now()) : null };
  }

  async function refresh() {
    const { status, data } = await request('GET', cache ? { 'if-none-match': `"v${cache.version}"` } : {});
    if (status === 304) return;
    if (status === 401) throw Object.assign(Error('The sync service refused the token.'), { code: 'sync-unauthorized' });
    if (status !== 200 || !data?.ok) throw Object.assign(Error(`The sync service answered ${status}.`), { code: 'sync-unavailable' });
    remember(data.version, data.document);
  }

  function read() {
    if (!cache?.profile) throw Object.assign(Error('The sync service has no agenda yet.'), { code: 'sync-empty' });
    return { profile: structuredClone(cache.profile), revision: `v${cache.version}` };
  }

  function commit(expectedRevision, next) {
    if (!cache || expectedRevision !== `v${cache.version}`) return null;
    staged = { version: cache.version, document: documentFromProfile(next) };
    return { profile: structuredClone(next), revision: `${expectedRevision}+` };
  }

  async function flush(requestId) {
    const write = staged;
    staged = null;
    const { status, data } = await request('PUT', { 'content-type': 'application/json', 'if-match': `"v${write.version}"`,
      'x-request-id': putId(requestId ?? randomUUID()) }, { document: write.document });
    if (status === 200 && data?.ok) {
      remember(data.version, write.document);
      return { ok: true };
    }
    if (status === 409 && data) {
      remember(data.version, data.document);
      return fail('stale-proposal', 'تغيّرت الأجندة على جهاز آخر قبل الحفظ. اقرأ من جديد واطلب معاينة جديدة.');
    }
    return fail(status === 422 ? 'invalid-document' : 'sync-unavailable', `تعذّر الحفظ في خدمة المزامنة (${status}).`);
  }

  /** Runs one operation against a fresh copy and pushes its write, if any. `requestId` makes a retried PUT idempotent. */
  async function run(operation, requestId) {
    staged = null;
    try {
      await refresh();
      if (!cache.document) return fail('sync-empty', 'لا توجد أجندة في خدمة المزامنة بعد. افتح Tasky على الهاتف وزامن مرة.');
    } catch (error) {
      return fail(error.code ?? 'sync-unavailable', error.message);
    }
    const result = operation();
    if (!staged) return result;
    try {
      const saved = await flush(requestId);
      return saved.ok ? result : saved;
    } catch {
      return fail('sync-unavailable', 'انقطع الاتصال بخدمة المزامنة أثناء الحفظ. أعد الطلب بالمعرّف نفسه.');
    }
  }

  return { url: endpoint.href, read, commit, run, refresh, close() {} };
}
