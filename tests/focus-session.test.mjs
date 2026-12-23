import assert from 'node:assert/strict';
import test from 'node:test';
import { addFocusTimers, extendFocusTimer, focusSessionView, pauseFocusSession, removeFocusTimer,
  resumeFocusSession, setFocusCycle, startFocusSession } from '../src/focus-session.mjs';

const start = Date.parse('2026-11-30T12:00:00+03:00');
const minute = 60_000;
const at = elapsed => start + elapsed * minute;
const task = (taskId, minutes, extra = {}) => ({ taskId, minutes, ...extra });
const status = (session, elapsed) => focusSessionView(session, at(elapsed));
const times = view => view.timers.map(({ taskId, elapsedMinutes, remainingMs, dueAt }) => [taskId, elapsedMinutes, remainingMs / minute, dueAt]);

test('tasks start in parallel and removing one preserves the other countdown', () => {
  const active = startFocusSession([task('first', 8), task('second', 20)], { now: start });
  assert.deepEqual(times(status(active, 4.5)), [['first', 4, 3.5, at(8)], ['second', 4, 15.5, at(20)]]);
  const partial = removeFocusTimer(active, 'first');
  assert.deepEqual(times(status(partial, 9)), [['second', 9, 11, at(20)]]);
  assert.equal(removeFocusTimer(partial, 'second'), null);
  assert.equal(active.timers.length, 2);
});

test('adding a later task gives it its own accumulated focus time, including after all older tasks are due', () => {
  const active = startFocusSession([task('first', 3)], { now: start, cycle: true });
  const idle = status(active, 58);
  assert.equal(idle.until, 0);
  assert.equal(idle.nativeCycle, null);
  const joined = addFocusTimers(active, [task('later', 10)], at(58));
  // The second task starts during a break and resumes automatically at minute 60.
  assert.deepEqual(times(status(joined, 58)), [['first', 3, 0, at(3)], ['later', 0, 10, at(70)]]);
  assert.deepEqual(times(status(joined, 64)), [['first', 3, 0, at(3)], ['later', 4, 6, at(70)]]);
});

test('five-minute extensions preserve counted work and restart a real countdown after expiration', () => {
  const active = startFocusSession([task('first', 10)], { now: start });
  const extended = extendFocusTimer(active, 'first', undefined, 5, at(8));
  assert.deepEqual(times(status(extended, 8)), [['first', 8, 7, at(15)]]);
  const expired = status(extended, 28);
  assert.equal(expired.timers[0].elapsedMinutes, 15);
  assert.equal(expired.until, 0);
  const resumed = extendFocusTimer(extended, 'first', undefined, 5, at(28));
  assert.deepEqual(times(status(resumed, 28)), [['first', 15, 5, at(33)]]);
  const again = extendFocusTimer(resumed, 'first', undefined, 5, at(29));
  assert.deepEqual(times(status(again, 29)), [['first', 16, 9, at(38)]]);
  assert.equal(extendFocusTimer(again, 'missing', undefined, 5, at(29)), again);
});

test('pause and reload preserve elapsed progress and delay task deadlines by the paused time', () => {
  const active = startFocusSession([task('first', 12), task('second', 30)], { now: start });
  const paused = pauseFocusSession(active, new Date(at(6)));
  const restored = JSON.parse(JSON.stringify(paused));
  assert.equal(status(restored, 16).paused, true);
  assert.equal(status(restored, 16).until, null);
  assert.deepEqual(times(status(restored, 16)), [['first', 6, 6, null], ['second', 6, 24, null]]);
  const resumed = resumeFocusSession(restored, at(16));
  assert.deepEqual(times(status(resumed, 19)), [['first', 9, 3, at(22)], ['second', 9, 21, at(40)]]);
});

test('Pomodoro excludes five-minute breaks and restores the correct phase after dormant cycles', () => {
  const active = JSON.parse(JSON.stringify(startFocusSession([task('first', 25), task('second', 65)], { now: start, cycle: true })));
  assert.equal(status(active, 24).phase, 'focus');
  assert.equal(status(active, 24).nextPhaseAt, at(25));
  assert.equal(status(active, 27).phase, 'break');
  assert.equal(status(active, 27).phaseRemainingMs, 3 * minute);
  assert.equal(status(active, 27).nextPhaseAt, at(30));
  assert.deepEqual(times(status(active, 27)), [['first', 25, 0, at(25)], ['second', 25, 40, at(75)]]);
  assert.deepEqual(times(status(active, 56)), [['first', 25, 0, at(25)], ['second', 50, 15, at(75)]]);
  assert.equal(status(active, 71).phase, 'focus');
  assert.equal(status(active, 71).until, at(75));
  assert.equal(status(active, 71).nextPhaseAt, null);
  assert.equal(status(active, 76).nativeCycle, null);
});

test('native Pomodoro timing after resume retains the prior phase and updated cutoff', () => {
  const active = startFocusSession([task('first', 50)], { now: start, cycle: true });
  assert.deepEqual(status(active, 5).nativeCycle, { startsAt: start, workMs: 25 * minute, breakMs: 5 * minute });
  const paused = pauseFocusSession(active, at(28));
  assert.equal(status(paused, 38).nativeCycle, null);
  const resumed = resumeFocusSession(paused, at(38));
  const restored = status(resumed, 39);
  assert.equal(restored.phase, 'break');
  assert.equal(restored.nextPhaseAt, at(40));
  assert.equal(restored.until, at(65));
  assert.deepEqual(restored.nativeCycle, { startsAt: at(10), workMs: 25 * minute, breakMs: 5 * minute });
});

test('live Pomodoro changes preserve independent timer credit through a break and pause', () => {
  const first = startFocusSession([task('first', 60)], { now: start });
  const together = addFocusTimers(first, [task('second', 45)], at(3));
  const cycled = setFocusCycle(together, true, at(7));
  assert.deepEqual(times(status(cycled, 7)), [['first', 7, 53, at(70)], ['second', 4, 41, at(53)]]);
  assert.equal(status(cycled, 7).nextPhaseAt, at(32));
  assert.equal(setFocusCycle(cycled, true, at(12)), cycled);
  assert.equal(status(cycled, 34).phase, 'break');

  const paused = pauseFocusSession(cycled, at(34));
  const disabled = setFocusCycle(paused, false, at(40));
  assert.equal(status(disabled, 41).paused, true);
  assert.equal(status(disabled, 41).nativeCycle, null);
  assert.deepEqual(times(status(disabled, 41)), [['first', 32, 28, null], ['second', 29, 16, null]]);
  const resumed = resumeFocusSession(disabled, at(45));
  assert.deepEqual(times(status(resumed, 46)), [['first', 33, 27, at(73)], ['second', 30, 15, at(61)]]);
});

test('the same recurring task can be timed for different occurrences without duplication', () => {
  const day = '2026-11-30';
  const nextDay = '2026-12-01';
  const active = startFocusSession([
    task('same', 12, { occurrenceDay: day, categoryId: 'work' }),
    task('same', 5, { occurrenceDay: day, categoryId: 'study' }),
    task('same', 15, { occurrenceDay: nextDay }),
    task('invalid', -1),
  ], { now: start });
  assert.equal(active.timers.length, 2);
  assert.equal(status(active, 2).timers[0].categoryId, 'work');
  const changed = removeFocusTimer(active, 'same', day);
  assert.equal(changed.timers[0].occurrenceDay, nextDay);
  assert.equal(startFocusSession([task('bad', 0)], { now: start }), null);
  assert.equal(startFocusSession(undefined, { now: start }), null);
});
