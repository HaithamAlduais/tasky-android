import assert from 'node:assert/strict';
import test from 'node:test';
import { anyTimeDone, anyTimeTasksOn, toggleAnyTime } from '../src/any-time.mjs';

const greet = { id: 'g', title: 'السلام', anyTime: true, minutes: 0, repeat: { from: '2026-12-12', days: [0, 1, 2, 3, 4] } };

test('a «خلال اليوم» task shows on its own days only and is ticked per day', () => {
  assert.deepEqual(anyTimeTasksOn([greet], '2026-12-13').map(task => task.id), ['g']); // Sunday
  assert.deepEqual(anyTimeTasksOn([greet], '2026-12-12'), []); // Saturday
  assert.deepEqual(anyTimeTasksOn([greet], '2026-12-06'), []); // before it starts
  assert.deepEqual(anyTimeTasksOn([{ ...greet, skippedOccurrences: ['2026-12-13'] }], '2026-12-13'), []);
  const done = toggleAnyTime(greet, '2026-12-13');
  assert.equal(anyTimeDone(done, '2026-12-13'), true);
  assert.equal(anyTimeDone(done, '2026-12-14'), false);
  assert.equal(anyTimeDone(toggleAnyTime(done, '2026-12-13'), '2026-12-13'), false);
});
