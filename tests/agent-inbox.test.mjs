import assert from 'node:assert/strict';
import test from 'node:test';
import { addInboxMessage, capInbox, freshInboxAlerts, inboxActionFragment, inboxByAgent, inboxListing, inboxMessage,
  markInboxRead, mergeInbox, unreadInbox } from '../src/agent-inbox.mjs';
import { mergeDocuments } from '../src/agenda-sync.mjs';

const at = minute => new Date(Date.UTC(2026, 11, 9, 8, minute));
const message = (id, minute, extra = {}) => ({ id, from: 'المال', title: `رسالة ${id}`, body: '', createdAt: at(minute).toISOString(), ...extra });
const doc = inbox => ({ version: 1, tasks: [], categories: [], settings: {}, inbox });

test('a message is built from requestId or content, validated and stored oldest first', () => {
  const built = inboxMessage({ from: ' مدير الحياة ', title: 'صباح الخير', body: 'ثلاث مهام اليوم', requestId: 'brief-2026-12-09' }, { now: at(0) });
  assert.equal(built.ok, true);
  assert.deepEqual(built.message, { id: 'n-brief-2026-12-09', from: 'مدير الحياة', title: 'صباح الخير', body: 'ثلاث مهام اليوم',
    createdAt: at(0).toISOString() });
  assert.equal(inboxMessage({ from: 'المال', title: '' }).ok, false);
  assert.equal(inboxMessage({ from: 'المال', title: 'x', action: { kind: 'task' } }).code, 'invalid-action');
  assert.equal(inboxMessage({ from: 'المال', title: 'x', action: { kind: 'day', day: '2026-12-10' } }).message.action.day, '2026-12-10');
  const first = inboxMessage({ from: 'المال', title: 'x' }, { now: at(1) }).message.id;
  assert.equal(inboxMessage({ from: 'المال', title: 'x' }, { now: at(50) }).message.id, first, 'same content, same day: same id');
});

test('adding is idempotent and a reused request id with other content is refused', () => {
  const profile = { tasks: [] };
  const input = { from: 'المال', title: 'فاتورة الكهرباء غدًا', requestId: 'bill-1', action: { kind: 'money' } };
  const one = addInboxMessage(profile, input, { now: at(0) });
  assert.equal(one.replayed, false);
  assert.equal(one.profile.inbox.length, 1);
  const again = addInboxMessage(one.profile, input, { now: at(5) });
  assert.equal(again.replayed, true);
  assert.equal(again.profile, one.profile);
  assert.equal(addInboxMessage(one.profile, { ...input, title: 'شيء آخر' }).code, 'request-conflict');
});

test('the inbox keeps only the newest 200 messages', () => {
  const many = Array.from({ length: 205 }, (_, index) => message(`m${String(index).padStart(3, '0')}`, index));
  const capped = capInbox(many.reverse());
  assert.equal(capped.length, 200);
  assert.equal(capped[0].id, 'm005');
  assert.equal(capped.at(-1).id, 'm204');
});

test('merge unions by id, keeps the earliest «مقروء», and honours a removal only when the other side left it alone', () => {
  const base = [message('a', 0), message('b', 1)];
  const local = [message('a', 0, { readAt: at(10).toISOString() }), message('c', 3)];
  const remote = [message('a', 0, { readAt: at(20).toISOString() }), message('b', 1), message('d', 4)];
  const merged = mergeInbox(base, local, remote);
  assert.deepEqual(merged.map(item => item.id), ['a', 'c', 'd'], 'b was removed locally and untouched remotely');
  assert.equal(merged[0].readAt, at(10).toISOString());
  const kept = mergeInbox(base, [message('a', 0)], [message('a', 0), message('b', 1, { readAt: at(9).toISOString() })]);
  assert.deepEqual(kept.map(item => item.id), ['a', 'b'], 'a change on the other side keeps it');
});

test('agenda sync merges inbox messages from both devices without a conflict copy', () => {
  const base = doc([message('a', 0)]);
  const phone = doc([message('a', 0, { readAt: at(5).toISOString() })]);
  const server = doc([message('a', 0, { readAt: at(7).toISOString() }), message('b', 2)]);
  const { document, conflicts } = mergeDocuments(base, phone, server);
  assert.deepEqual(conflicts, []);
  assert.deepEqual(document.inbox.map(item => [item.id, item.readAt ?? null]), [['a', at(5).toISOString()], ['b', null]]);
  const first = mergeDocuments(null, doc([message('x', 1)]), doc([message('y', 2)]));
  assert.deepEqual(first.document.inbox.map(item => item.id), ['x', 'y']);
  assert.deepEqual(first.conflicts, []);
});

test('read marking, grouping, alerts, listing and action links', () => {
  const inbox = [message('a', 0), message('b', 1, { from: 'الأهداف' }), message('c', 2, { action: { kind: 'task', id: 'task-1' } })];
  const read = markInboxRead({ inbox }, ['a'], at(30));
  assert.equal(read.inbox[0].readAt, at(30).toISOString());
  assert.equal(markInboxRead(read, ['a'], at(40)), read, 'already read: unchanged');
  assert.deepEqual(unreadInbox(read.inbox).map(item => item.id), ['b', 'c']);
  const groups = inboxByAgent(read.inbox);
  assert.deepEqual(groups.map(group => [group.from, group.messages.map(item => item.id), group.unread]),
    [['المال', ['c', 'a'], 1], ['الأهداف', ['b'], 1]]);
  assert.deepEqual(freshInboxAlerts(read.inbox, new Set(['b']), { now: at(60).getTime() }).map(item => item.id), ['c']);
  assert.deepEqual(freshInboxAlerts(read.inbox, new Set(), { now: at(0).getTime() + 2 * 86_400_000 }), [], 'old messages do not alert');
  assert.deepEqual(inboxListing(read.inbox, { unreadOnly: true, limit: 1 }), { total: 3, unread: 2, messages: [inbox[2]] });
  assert.equal(inboxActionFragment({ kind: 'task', id: 'task-1' }), 'tasks?task=task-1');
  assert.equal(inboxActionFragment({ kind: 'day', day: '2026-12-10' }), 'today?view=day&day=2026-12-10');
  assert.equal(inboxActionFragment({ kind: 'money' }), 'money');
  assert.equal(inboxActionFragment({ kind: 'goal', id: 'g' }), 'tasks');
});
