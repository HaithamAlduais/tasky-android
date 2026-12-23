// Agent messages («رسائل المساعد»): what Hermes agents send to the owner first. Stored in the synced agenda document as
// `inbox`, oldest first, capped. Pure helpers only: the MCP writes through addInboxMessage, sync merges with mergeInbox,
// the app reads with inboxByAgent / freshInboxAlerts and marks with markInboxRead.

export const inboxCap = 200;
export const inboxActionKinds = ['task', 'goal', 'day', 'money'];
export const inboxAlertWindow = 24 * 60 * 60_000;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const time = value => { const at = Date.parse(value); return Number.isFinite(at) ? at : 0; };
const requestPattern = /^[A-Za-z0-9_.:-]{1,128}$/;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

function hash(value) {
  let result = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 0x01000193);
  return (result >>> 0).toString(36);
}

export const inboxList = profile => Array.isArray(profile?.inbox) ? profile.inbox.filter(item => isObject(item) && typeof item.id === 'string') : [];

export function normalizeInboxAction(action) {
  if (action == null) return null;
  if (!isObject(action) || !inboxActionKinds.includes(action.kind)) return null;
  const id = action.id == null ? null : String(action.id).slice(0, 128);
  const day = typeof action.day === 'string' && dayPattern.test(action.day) ? action.day : null;
  if ((action.kind === 'task' || action.kind === 'goal') && !id) return null;
  if (action.kind === 'day' && !day) return null;
  const label = text(action.label, 40);
  return { kind: action.kind, ...(id && { id }), ...(day && { day }), ...(label && { label }) };
}

/** Builds the stored record. The id comes from requestId when given, else from the content and the day, so a resend is a no-op. */
export function inboxMessage(input, { now = new Date() } = {}) {
  const from = text(input?.from, 40);
  const title = text(input?.title, 120);
  const body = text(input?.body, 1000);
  if (!from || !title) return { ok: false, code: 'invalid-message', message: 'الرسالة تحتاج مرسلًا وعنوانًا.' };
  if (input.action != null && !normalizeInboxAction(input.action)) {
    return { ok: false, code: 'invalid-action', message: 'الإجراء يشير إلى مهمة أو هدف (id) أو يوم (day) أو المال.' };
  }
  if (input.requestId != null && !requestPattern.test(input.requestId)) return { ok: false, code: 'invalid-request', message: 'معرّف الطلب غير صالح.' };
  const action = normalizeInboxAction(input.action);
  const createdAt = new Date(now).toISOString();
  const id = input.requestId ? `n-${input.requestId}` :
    `n-${createdAt.slice(0, 10)}-${hash(JSON.stringify([from, title, body, action]))}`;
  return { ok: true, message: { id, from, title, body, createdAt, ...(action && { action }) } };
}

const sameContent = (first, second) => JSON.stringify([first.from, first.title, first.body, first.action ?? null]) ===
  JSON.stringify([second.from, second.title, second.body, second.action ?? null]);

export function capInbox(list, cap = inboxCap) {
  const sorted = [...list].sort((first, second) => time(first.createdAt) - time(second.createdAt) || first.id.localeCompare(second.id));
  return sorted.length > cap ? sorted.slice(-cap) : sorted;
}

/** Adds one message. Returns { ok, profile, message, replayed }; a replay never writes. */
export function addInboxMessage(profile, input, options) {
  const built = inboxMessage(input, options);
  if (!built.ok) return built;
  const inbox = inboxList(profile);
  const existing = inbox.find(item => item.id === built.message.id);
  if (existing) {
    if (!sameContent(existing, built.message)) return { ok: false, code: 'request-conflict', message: 'معرّف الطلب مرتبط برسالة أخرى.' };
    return { ok: true, replayed: true, profile, message: existing };
  }
  return { ok: true, replayed: false, profile: { ...profile, inbox: capInbox([...inbox, built.message]) }, message: built.message };
}

export function markInboxRead(profile, ids, now = new Date()) {
  const wanted = new Set(ids.map(String));
  const at = new Date(now).toISOString();
  let changed = false;
  const inbox = inboxList(profile).map(item => {
    if (!wanted.has(item.id) || item.readAt) return item;
    changed = true;
    return { ...item, readAt: at };
  });
  return changed ? { ...profile, inbox } : profile;
}

const earliest = (...values) => values.filter(value => typeof value === 'string' && value).sort((a, b) => time(a) - time(b))[0];

/**
 * Three-way merge by id. A message is never lost to a clash: both sides' copies union, «مقروء» wins (earliest readAt),
 * and a message removed on one side (the cap, or a delete) stays removed only if the other side left it untouched.
 */
export function mergeInbox(base, local, remote) {
  const listOf = value => Array.isArray(value) ? value.filter(item => isObject(item) && typeof item.id === 'string') : [];
  const was = new Map(listOf(base).map(item => [item.id, item]));
  const mine = new Map(listOf(local).map(item => [item.id, item]));
  const theirs = new Map(listOf(remote).map(item => [item.id, item]));
  const merged = [];
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const left = mine.get(id); const right = theirs.get(id);
    if (!left || !right) {
      const present = left ?? right;
      if (was.has(id) && JSON.stringify(was.get(id)) === JSON.stringify(present)) continue;
      merged.push(present);
      continue;
    }
    const readAt = earliest(left.readAt, right.readAt);
    const record = { ...left, ...right };
    if (readAt) record.readAt = readAt; else delete record.readAt;
    merged.push(record);
  }
  return capInbox(merged);
}

export const unreadInbox = inbox => inbox.filter(item => !item.readAt);

/** Agents ordered by their latest message; each agent's messages newest first. */
export function inboxByAgent(inbox) {
  const groups = new Map();
  for (const item of [...inbox].sort((first, second) => time(second.createdAt) - time(first.createdAt))) {
    if (!groups.has(item.from)) groups.set(item.from, { from: item.from, messages: [], unread: 0 });
    const group = groups.get(item.from);
    group.messages.push(item);
    if (!item.readAt) group.unread += 1;
  }
  return [...groups.values()];
}

/** Unread messages not alerted yet and not older than the window; oldest first. `seen` is a Set of ids. */
export function freshInboxAlerts(inbox, seen, { now = Date.now(), window = inboxAlertWindow, limit = 3 } = {}) {
  return unreadInbox(inbox).filter(item => !seen.has(item.id) && now - time(item.createdAt) <= window)
    .sort((first, second) => time(first.createdAt) - time(second.createdAt)).slice(-limit);
}

/** Where tapping a message's action goes, as an app hash fragment. */
export function inboxActionFragment(action) {
  const item = normalizeInboxAction(action);
  if (!item) return null;
  if (item.kind === 'task') return `tasks?task=${encodeURIComponent(item.id)}`;
  if (item.kind === 'goal') return 'tasks';
  if (item.kind === 'day') return `today?view=day&day=${item.day}`;
  return 'money';
}

export const inboxActionLabel = action => normalizeInboxAction(action)?.label ||
  ({ task: 'افتح المهمة', goal: 'افتح الأهداف', day: 'افتح اليوم', money: 'افتح المال' })[action?.kind] || '';

/** What tasky_list_inbox returns: newest first, bounded. */
export function inboxListing(inbox, { from, unreadOnly = false, limit = 20, since } = {}) {
  const sinceAt = since ? time(since) : 0;
  const items = [...inbox].sort((first, second) => time(second.createdAt) - time(first.createdAt))
    .filter(item => (!from || item.from === from) && (!unreadOnly || !item.readAt) && time(item.createdAt) >= sinceAt);
  return { total: inbox.length, unread: unreadInbox(inbox).length, messages: items.slice(0, limit) };
}
