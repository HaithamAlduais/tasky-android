import assert from 'node:assert/strict';
import test from 'node:test';
import { currentReminderItems, isDeadlinePolicyWarning, reminderGrace } from '../src/notification-delivery.mjs';
import { notificationFragment } from '../src/notification-route.mjs';

const startAt = Date.parse('2026-11-29T09:00:00+03:00');
const periodId = 'period:2026-11-29:study:540';
const taskId = 'task:2026-11-29:learn:540';
const start = (id, at = startAt) => ({ id, at, exact: true });

test('only a currently forecast prayer survives reconciliation, and legacy alarms are never restored', () => {
  const prayer = { ...start('prayer:dhuhr:2026-11-29'), kind: 'prayer', target: 'dhuhr', alarm: true };
  const legacy = { ...start(periodId + ':before'), kind: 'period', alarm: true, clockStarts: [periodId] };
  const options = { now: startAt + 1000, unchanged: true };
  assert.deepEqual(currentReminderItems([prayer], [legacy], options), [prayer]);
  assert.deepEqual(currentReminderItems([], [legacy, prayer], options), []);
  const moved = { ...prayer, at: startAt + 60_000 };
  assert.deepEqual(currentReminderItems([moved], [prayer, legacy], options), [moved]);
});

test('ordinary due reminders reconcile only within grace and only on passive refresh', () => {
  const old = start(periodId);
  assert.deepEqual(currentReminderItems([], [old], { now: startAt + 3000, unchanged: true }), [old]);
  assert.deepEqual(currentReminderItems([], [old], { now: startAt + 3000 }), []);
  assert.deepEqual(currentReminderItems([], [old], { now: startAt - 1, unchanged: true }), []);
  assert.deepEqual(currentReminderItems([], [old], { now: startAt + reminderGrace, unchanged: true }), []);
  const moved = start(periodId, startAt + 600_000);
  assert.deepEqual(currentReminderItems([moved], [old], { now: startAt + 3000, unchanged: true }), [moved]);
});

test('deadline risk alerts use daily receipts while ordinary notices follow the scheduled timestamp', () => {
  for (const rule of ['shortfall', 'reserve', 'miss-deadline', 'miss-reserve', 'overrun']) {
    assert.equal(isDeadlinePolicyWarning('deadline:' + rule + ':fixture'), true);
  }
  for (const id of ['deadline:reminder:fixture', periodId, taskId, 'tasky-test-notice']) {
    assert.equal(isDeadlinePolicyWarning(id), false);
  }
});

test('notification links preserve the calendar date, habit occurrence, and exact prayer', () => {
  assert.equal(notificationFragment('today', '2026-11-30'), 'today?view=day&day=2026-11-30');
  assert.equal(notificationFragment('habits', 'legacy-habit-study~2026-11-28'), 'habits?task=legacy-habit-study~2026-11-28');
  assert.equal(notificationFragment('tasks', 'fixture-1'), 'tasks?task=fixture-1');
  assert.equal(notificationFragment('tasks'), 'tasks');
  assert.equal(notificationFragment('worship', 'dhuhr'), 'worship?prayer=dhuhr');
  assert.equal(notificationFragment('muhasaba'), 'muhasaba');
  assert.equal(notificationFragment('tasks', 'foo&view=week'), 'tasks');
  assert.equal(notificationFragment('finance', 'fixture'), 'today');
});
