import assert from 'node:assert/strict';
import test from 'node:test';
import { learningFor, morningSession, recordLearning } from '../src/calendar-log.mjs';
import { freshState } from '../src/state.mjs';
import { recordWorkoutSession } from '../src/workout-week.mjs';

const today = '2026-12-09';

test('a learning morning logs done and minutes per day, and clearing removes only that day', () => {
  const original = freshState();
  const first = recordLearning(original, today, today, { done: true, minutes: '40' });
  const second = recordLearning(first, '2026-12-07', today, { done: true });
  assert.deepEqual(learningFor(second, today), { done: true, minutes: 40 });
  assert.deepEqual(learningFor(second, '2026-12-07'), { done: true });
  const cleared = recordLearning(second, today, today, { done: false });
  assert.equal(learningFor(cleared, today), null);
  assert.deepEqual(learningFor(cleared, '2026-12-07'), { done: true });
  assert.equal(cleared.tasks, original.tasks);
  assert.throws(() => recordLearning(original, '2026-12-10', today, { done: true }), /تاريخًا سابقًا/);
  assert.throws(() => recordLearning(original, today, today, { done: true, minutes: '0' }), /الدقائق/);
});

test('a training morning stands for the run or the next full-body session not yet done this week', () => {
  const profile = freshState();
  assert.equal(morningSession(profile, { title: 'تمرين: جري' }, today).session.id, 'run');
  assert.equal(morningSession(profile, { title: 'تمرين: جسم كامل' }, today).session.id, 'full-a');
  const logged = { ...profile, routines: recordWorkoutSession(profile.routines, { day: today, today, sessionId: 'full-a', minutes: 15 }) };
  assert.equal(morningSession(logged, { title: 'تمرين: جسم كامل' }, today).session.id, 'full-a');
  assert.equal(morningSession(logged, { title: 'تمرين: جسم كامل' }, '2026-12-10').session.id, 'full-b');
});
