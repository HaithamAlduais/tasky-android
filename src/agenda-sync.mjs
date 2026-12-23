// Tasky ↔ PC sync client. Pure merge/queue helpers + a framework-free controller + one React hook.
// Server contract: TASKY_SYNC_API.md. Never overwrites newer progress silently: 3-way merge against the
// last synced copy, per record by id; true clashes keep both copies or record a «تعارض» the user can resolve.
import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeInbox } from './agent-inbox.mjs';

export const syncKey = 'tasky-sync-v1';
export const syncBaseKey = 'tasky-sync-base-v1';
export const deviceLocalFields = ['activeFocus', 'focusSession'];
export const pushDelay = 1500;
const pullEvery = 60_000;
const ABSENT = Symbol('absent');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasId = item => isObject(item) && (typeof item.id === 'string' || Number.isFinite(item.id));

// ---------- equality / hashing ----------
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item === undefined ? null : item)).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).filter(key => value[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
export const sameValue = (left, right) => left === right || (left !== ABSENT && right !== ABSENT && stableStringify(left) === stableStringify(right));
export function documentHash(document) {
  const text = stableStringify(document);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${(hash >>> 0).toString(36)}-${text.length.toString(36)}`;
}

// ---------- document <-> profile ----------
export function syncDocument(profile) {
  const document = { ...profile };
  for (const key of deviceLocalFields) delete document[key];
  return JSON.parse(JSON.stringify(document));
}
export function applySyncDocument(profile, document) {
  const next = { ...document };
  for (const key of deviceLocalFields) if (Object.hasOwn(profile, key)) next[key] = profile[key];
  return next;
}
export const freshProfile = profile => !profile?.onboarded && !profile?.tasks?.length && !profile?.goals?.length;

// ---------- merge ----------
const idArray = value => Array.isArray(value) && value.every(hasId) && new Set(value.map(item => String(item.id))).size === value.length;
const recordArrays = (...values) => values.some(value => Array.isArray(value) && value.length) &&
  values.every(value => value === ABSENT || value === undefined || idArray(value));
const progressKeys = new Set(['doneMinutes']);
const stamp = record => {
  const value = record?.updatedAt;
  const time = typeof value === 'string' ? Date.parse(value) : value;
  return Number.isFinite(time) ? time : null;
};
const describe = record => (typeof record?.title === 'string' && record.title) || (typeof record?.name === 'string' && record.name) || String(record?.id ?? '');

function merge3(base, local, remote, path, scope) {
  if (sameValue(local, remote)) return local;
  if (sameValue(local, base)) return remote;
  if (sameValue(remote, base)) return local;
  const key = path[path.length - 1];
  if (isObject(local) && isObject(remote)) return mergeObject(isObject(base) ? base : {}, local, remote, path, scope);
  if (recordArrays(base, local, remote) && local !== ABSENT && remote !== ABSENT) {
    return mergeRecords(Array.isArray(base) ? base : [], local, remote, path, scope);
  }
  if (progressKeys.has(key) && Number.isFinite(local) && Number.isFinite(remote)) return Math.max(local, remote);
  // A true clash. Deleting on one side never beats a change on the other.
  if (remote === ABSENT) return local;
  if (local === ABSENT) return remote;
  scope.fields.push({ path, local, remote });
  return remote;
}

function mergeObject(base, local, remote, path, scope) {
  const result = {};
  for (const key of new Set([...Object.keys(remote), ...Object.keys(local), ...Object.keys(base)])) {
    const value = merge3(Object.hasOwn(base, key) ? base[key] : ABSENT, Object.hasOwn(local, key) ? local[key] : ABSENT,
      Object.hasOwn(remote, key) ? remote[key] : ABSENT, [...path, key], scope);
    if (value !== ABSENT) result[key] = value;
  }
  return result;
}

function setRelative(target, relative, value) {
  let node = target;
  for (const segment of relative.slice(0, -1)) {
    node = isObject(segment) ? node.find(item => String(item.id) === segment.id) : node[segment];
    if (!node) return;
  }
  const last = relative[relative.length - 1];
  if (!isObject(last)) node[last] = value;
}

function mergeRecords(base, local, remote, path, scope) {
  const byId = list => new Map(list.map(item => [String(item.id), item]));
  const b = byId(base); const l = byId(local); const r = byId(remote);
  const order = remote.map(item => String(item.id));
  local.forEach((item, index) => {
    const id = String(item.id);
    if (order.includes(id)) return;
    const before = index > 0 ? order.indexOf(String(local[index - 1].id)) : -1;
    order.splice(before + 1, 0, id);
  });
  for (const id of b.keys()) if (!order.includes(id)) order.push(id);
  const result = [];
  for (const id of order) {
    const recordPath = [...path, { id }];
    const was = b.has(id) ? b.get(id) : ABSENT;
    const mine = l.has(id) ? l.get(id) : ABSENT;
    const theirs = r.has(id) ? r.get(id) : ABSENT;
    if (mine === ABSENT && theirs === ABSENT) continue;
    if (mine === ABSENT || theirs === ABSENT) {
      const present = mine === ABSENT ? theirs : mine;
      if (was !== ABSENT && sameValue(present, was)) continue; // deleted on the other side, untouched here
      if (was !== ABSENT) scope.all.push({ kind: 'kept-after-delete', path: recordPath, title: describe(present),
        side: mine === ABSENT ? 'remote' : 'local' });
      result.push(present);
      continue;
    }
    const inner = { all: scope.all, fields: [] };
    const merged = merge3(was, mine, theirs, recordPath, inner);
    if (!inner.fields.length) { result.push(merged); continue; }
    const localTime = stamp(mine); const remoteTime = stamp(theirs);
    if (localTime !== null && remoteTime !== null && localTime !== remoteTime) {
      for (const clash of inner.fields) {
        setRelative([merged], [{ id }, ...clash.path.slice(recordPath.length)], localTime > remoteTime ? clash.local : clash.remote);
      }
      if (localTime > remoteTime && Object.hasOwn(mine, 'updatedAt')) merged.updatedAt = mine.updatedAt;
      result.push(merged);
      continue;
    }
    // Same record changed differently on both devices and nothing says which is newer: keep both.
    const copyId = scope.newId(id);
    const copy = { ...mine, id: copyId, syncConflictOf: mine.id };
    if (typeof copy.title === 'string') copy.title = `تعارض: ${copy.title}`;
    else if (typeof copy.name === 'string') copy.name = `تعارض: ${copy.name}`;
    result.push(merged, copy);
    scope.all.push({ kind: 'kept-both', path: recordPath, copyId, title: describe(theirs),
      fields: inner.fields.map(clash => clash.path.slice(recordPath.length).map(String).join('.')) });
  }
  return result;
}

/**
 * Three-way merge. `base` is the last document both sides agreed on (null if unknown).
 * Returns { document, conflicts }. conflicts: kind 'value' (remote kept, local value saved for «اعتمد نسختي»),
 * 'kept-both' (a «تعارض:» copy was added) or 'kept-after-delete' (a deleted record came back because it changed).
 */
export function mergeDocuments(base, local, remote, { newId = id => `${id}~sync-${Math.random().toString(36).slice(2, 8)}` } = {}) {
  if (remote == null) return { document: local, conflicts: [] };
  if (local == null) return { document: remote, conflicts: [] };
  const scope = { all: [], fields: [], newId };
  // Agent messages merge on their own rules (union by id, «مقروء» wins, capped): never a «تعارض» copy.
  const inboxed = [base, local, remote].some(value => Array.isArray(value?.inbox));
  if (inboxed) {
    const inbox = mergeInbox(base?.inbox, local.inbox, remote.inbox);
    const pin = value => isObject(value) ? { ...value, inbox } : value;
    [base, local, remote] = [pin(base), pin(local), pin(remote)];
  }
  const document = merge3(base ?? ABSENT, local, remote, [], scope);
  const conflicts = [...scope.all, ...scope.fields.map(clash => ({ kind: 'value', path: clash.path, local: clash.local, remote: clash.remote }))];
  return { document, conflicts };
}

export function setAtPath(root, path, value) {
  if (!path.length) return value;
  const [segment, ...rest] = path;
  if (isObject(segment)) {
    if (!Array.isArray(root)) return root;
    return root.map(item => String(item.id) === segment.id ? setAtPath(item, rest, value) : item);
  }
  return { ...(isObject(root) ? root : {}), [segment]: setAtPath(root?.[segment], rest, value) };
}

export const conflictPathLabel = path => path.map(segment => isObject(segment) ? `#${segment.id}` : segment).join(' › ');

// ---------- outbox (offline queue) ----------
// One outgoing snapshot at a time: only the newest document matters, but a request id is reused for a retry only
// while the snapshot is unchanged, so the server's idempotency can never confirm a different body.
export const emptyOutbox = () => ({ item: null });
export function queueChange(outbox, { hash, baseVersion, now, requestId }) {
  const item = outbox.item;
  if (item && item.hash === hash && item.baseVersion === baseVersion) return outbox;
  return { item: { hash, baseVersion, requestId, attempts: 0, nextAttemptAt: now, queuedAt: item?.queuedAt ?? now } };
}
export const outboxDue = (outbox, now) => Boolean(outbox.item) && outbox.item.nextAttemptAt <= now;
export function markAttemptFailed(outbox, now) {
  if (!outbox.item) return outbox;
  const attempts = outbox.item.attempts + 1;
  const wait = Math.min(5 * 60_000, 2000 * 2 ** Math.min(attempts - 1, 8));
  return { item: { ...outbox.item, attempts, nextAttemptAt: now + wait } };
}
export const markSent = (outbox, hash) => outbox.item?.hash === hash ? emptyOutbox() : outbox;

// ---------- storage ----------
function readJson(storage, key, fallback) {
  try { const raw = storage?.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}
function writeJson(storage, key, value) {
  try { if (value == null) storage?.removeItem(key); else storage?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
export const readSyncPairing = (storage = globalThis.localStorage) => readJson(storage, syncKey, null);
// Android only lets the WebView reach the one origin registered here (MainActivity.setSyncOrigin). Elsewhere a no-op.
export function registerSyncOrigin(endpoint, bridge = globalThis.BaytnaAndroid) {
  if (typeof bridge?.setSyncOrigin !== 'function') return true;
  try { return bridge.setSyncOrigin(endpoint ? new URL(endpoint).origin : '') === true; } catch { return false; }
}
export function forgetSyncPairing(storage = globalThis.localStorage) {
  registerSyncOrigin('');
  writeJson(storage, syncKey, null);
  writeJson(storage, syncBaseKey, null);
}

export function normalizeSyncUrl(text) {
  const url = new URL(String(text).trim());
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw Error('استخدم عنوان https من شبكتك الخاصة.');
  if (url.username || url.password || url.search || url.hash) throw Error('العنوان يحتوي أجزاء غير مسموحة.');
  return url.href.replace(/\/+$/, '');
}

export async function pairDevice(urlText, code, { name = 'phone', fetch = globalThis.fetch, storage = globalThis.localStorage } = {}) {
  const endpoint = normalizeSyncUrl(urlText);
  if (!registerSyncOrigin(endpoint)) throw Error('على الهاتف استخدم عنوان Tailscale الآمن (https://….ts.net).');
  let response;
  try {
    response = await fetch(`${endpoint}/v1/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name }) });
  } catch { throw Error('تعذّر الوصول إلى خادم المزامنة. تأكد من اتصال Tailscale.'); }
  const body = await response.json().catch(() => ({}));
  if (response.status === 403) throw Error(`الرمز غير صحيح. المحاولات المتبقية: ${body.attemptsLeft ?? 0}`);
  if (response.status === 410) throw Error('انتهى الرمز. أنشئ رمزًا جديدًا على الحاسوب.');
  if (!response.ok || !body.token) throw Error('تعذّر الاقتران.');
  const pairing = { endpoint, token: body.token, deviceId: body.deviceId, pairedAt: new Date().toISOString(), outbox: emptyOutbox(), conflicts: [] };
  writeJson(storage, syncBaseKey, null);
  if (!writeJson(storage, syncKey, pairing)) throw Error('تعذّر حفظ الاقتران على هذا الجهاز.');
  return pairing;
}

// ---------- controller ----------
/**
 * getProfile(): current profile. applyProfile(fn): replace the profile with fn(current) (main.jsx `update`).
 * onChange(status): { state: 'idle'|'syncing'|'offline'|'error'|'unpaired', version, conflicts, lastSyncAt, message }.
 */
export function createAgendaSync({ getProfile, applyProfile, fetch = globalThis.fetch, storage = globalThis.localStorage,
  now = () => Date.now(), onChange = () => {}, newRequestId = () => globalThis.crypto.randomUUID() }) {
  let pairing = readSyncPairing(storage);
  if (pairing) registerSyncOrigin(pairing.endpoint);
  let base = readJson(storage, syncBaseKey, null); // { version, document }
  let running = null;
  let again = false;
  let status = { state: pairing ? 'idle' : 'unpaired', version: base?.version ?? 0, conflicts: pairing?.conflicts ?? [], lastSyncAt: pairing?.lastSyncAt ?? null };
  const publish = patch => { status = { ...status, ...patch, conflicts: pairing?.conflicts ?? [] }; onChange(status); };
  const savePairing = () => pairing && writeJson(storage, syncKey, pairing);
  const saveBase = next => { base = next; if (!writeJson(storage, syncBaseKey, next)) base = next; };

  async function call(method, body, headers = {}) {
    const response = await fetch(`${pairing.endpoint}/v1/agenda`, { method, headers: { Authorization: `Bearer ${pairing.token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const data = response.status === 304 ? null : await response.json().catch(() => null);
    return { status: response.status, data };
  }

  function adopt(remote) {
    let conflicts = [];
    applyProfile(current => {
      const local = syncDocument(current);
      if (!base && freshProfile(current)) return applySyncDocument(current, remote.document);
      const merged = mergeDocuments(base?.document ?? null, local, remote.document);
      conflicts = merged.conflicts;
      return sameValue(merged.document, local) ? current : applySyncDocument(current, merged.document);
    });
    saveBase({ version: remote.version, document: remote.document });
    if (conflicts.length) {
      const at = new Date(now()).toISOString();
      pairing.conflicts = [...(pairing.conflicts ?? []), ...conflicts.map(conflict => ({ ...conflict, at }))].slice(-50);
    }
  }

  async function cycle(force) {
    if (!pairing) return publish({ state: 'unpaired' });
    publish({ state: 'syncing' });
    for (let round = 0; round < 4; round += 1) {
      const local = syncDocument(getProfile());
      const hash = documentHash(local);
      const changed = !base || !sameValue(local, base.document);
      if (changed && base) {
        pairing.outbox = queueChange(pairing.outbox ?? emptyOutbox(), { hash, baseVersion: base.version, now: now(), requestId: newRequestId() });
        savePairing();
        if (!force && !outboxDue(pairing.outbox, now())) return publish({ state: 'offline' });
        const { requestId } = pairing.outbox.item;
        const result = await call('PUT', { document: local }, { 'If-Match': `"v${base.version}"`, 'X-Request-Id': requestId });
        if (result.status === 200) {
          saveBase({ version: result.data.version, document: local });
          pairing.outbox = markSent(pairing.outbox, hash);
          continue;
        }
        if (result.status === 409) { adopt(result.data); continue; }
        if (result.status === 401) return publish({ state: 'error', message: 'أُلغي اقتران هذا الجهاز. اقترن من جديد.' });
        throw Error(`push ${result.status}`);
      }
      const result = await call('GET', null, base ? { 'If-None-Match': `"v${base.version}"` } : {});
      if (result.status === 401) return publish({ state: 'error', message: 'أُلغي اقتران هذا الجهاز. اقترن من جديد.' });
      if (result.status === 304) break;
      if (result.status !== 200) throw Error(`pull ${result.status}`);
      if (result.data.version === 0) {
        // Empty server: the first device seeds it.
        saveBase({ version: 0, document: null });
        const put = await call('PUT', { document: local }, { 'If-Match': '"v0"', 'X-Request-Id': newRequestId() });
        if (put.status === 200) { saveBase({ version: put.data.version, document: local }); continue; }
        if (put.status === 409) { base = null; adopt(put.data); continue; }
        throw Error(`seed ${put.status}`);
      }
      if (!base || result.data.version !== base.version) { adopt(result.data); continue; }
      if (!changed) break;
    }
    pairing.lastSyncAt = new Date(now()).toISOString();
    savePairing();
    publish({ state: 'idle', version: base?.version ?? 0, lastSyncAt: pairing.lastSyncAt, message: '' });
  }

  // Explicit calls (open, reconnect, «زامن الآن», a new change) ignore the retry backoff; timers pass { force: false }.
  async function sync({ force = true } = {}) {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        try { await cycle(force); }
        catch {
          if (pairing?.outbox?.item) pairing.outbox = markAttemptFailed(pairing.outbox, now());
          savePairing();
          publish({ state: 'offline', message: 'غير متصل — ستُرسل التغييرات عند عودة الاتصال.' });
          again = false;
        }
      } while (again);
    })().finally(() => { running = null; });
    return running;
  }

  return {
    sync,
    status: () => status,
    reload() { pairing = readSyncPairing(storage); base = readJson(storage, syncBaseKey, null); publish({ state: pairing ? 'idle' : 'unpaired' }); },
    dismissConflict(index) { if (!pairing) return; pairing.conflicts = pairing.conflicts.filter((_, at) => at !== index); savePairing(); publish({}); },
    useMine(index) {
      const conflict = pairing?.conflicts?.[index];
      if (conflict?.kind === 'value') applyProfile(current => setAtPath(current, conflict.path, conflict.local));
      this.dismissConflict(index);
    },
    nextRetryAt: () => pairing?.outbox?.item?.nextAttemptAt ?? null,
  };
}

/**
 * Stage 2 wiring in main.jsx: `const agendaSync = useAgendaSync(state, update);`
 * Pulls on open, focus and reconnect; pushes 1.5 s after each saved change; retries with backoff while offline.
 */
export function useAgendaSync(state, update, { fetch = globalThis.fetch, storage = globalThis.localStorage } = {}) {
  const latest = useRef(state);
  latest.current = state;
  const [status, setStatus] = useState(() => ({ state: readSyncPairing(storage) ? 'idle' : 'unpaired', conflicts: readSyncPairing(storage)?.conflicts ?? [] }));
  const controller = useRef(null);
  if (!controller.current) {
    controller.current = createAgendaSync({ getProfile: () => latest.current,
      applyProfile: fn => update(current => { const next = fn(current); latest.current = next; return next; }),
      fetch: (...args) => fetch(...args), storage, onChange: setStatus });
  }
  const sync = useCallback(() => controller.current.sync(), []);
  const retry = useCallback(() => controller.current.sync({ force: false }), []);
  useEffect(() => {
    sync();
    const visible = () => { if (globalThis.document?.visibilityState !== 'hidden') controller.current.sync({ force: false }); };
    globalThis.addEventListener?.('online', sync);
    globalThis.addEventListener?.('focus', sync);
    globalThis.document?.addEventListener?.('visibilitychange', visible);
    const timer = setInterval(visible, pullEvery);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener?.('online', sync);
      globalThis.removeEventListener?.('focus', sync);
      globalThis.document?.removeEventListener?.('visibilitychange', visible);
    };
  }, [sync]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    if (controller.current.status().state === 'unpaired') return undefined;
    const timer = setTimeout(sync, pushDelay);
    return () => clearTimeout(timer);
  }, [state, sync]);
  useEffect(() => {
    if (status.state !== 'offline') return undefined;
    const at = controller.current.nextRetryAt();
    const timer = setTimeout(retry, Math.max(2000, (at ?? Date.now() + 15_000) - Date.now()));
    return () => clearTimeout(timer);
  }, [status, retry]);
  return { ...status, sync, reload: () => controller.current.reload(),
    dismissConflict: index => controller.current.dismissConflict(index), useMine: index => controller.current.useMine(index) };
}
