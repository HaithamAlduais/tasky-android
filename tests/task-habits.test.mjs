import assert from 'node:assert/strict';
import test from 'node:test';
import { planningProfile, prepareProfile } from '../src/profile.mjs';
import { habitProgress, habitStreak, saveHabit } from '../src/routines.mjs';
import { buildPlan } from '../src/schedule.mjs';
import { freshState } from '../src/state.mjs';
import { preserveTaskHabitHistory, recordTaskHabit, taskHabitState, validateTaskHabit } from '../src/task-habits.mjs';

const today = '2026-11-24';
const yesterday = '2026-11-23';
const tomorrow = '2026-11-25';
const goals = [{ id: 'goal', title: 'Goal', milestones: [{ id: 'stage', title: 'Stage' }] }];
const weekdays = [0, 1, 2, 3, 4, 5, 6];
const habitTask = (changes = {}) => ({ id: 'habit-task', title: 'Habit Task', goalId: 'goal', milestoneId: 'stage',
  minutes: 15, categoryId: 'focus', priority: 2, repeat: { from: yesterday, days: weekdays },
  habit: { unit: 'count', target: 4, kind: 'build', direction: 'increase' }, ...changes });
const record = (task, type, amount, day = today, context = goals) => recordTaskHabit(task, { day, today, type, amount, goals: context });

function progressFor(task, day = today, context = goals) {
  const state = taskHabitState(task, context);
  return habitProgress(state, state.items[0], day);
}

test('habit creation requires a real goal, its own stage, a recurrence and valid measurement', () => {
  assert.equal(validateTaskHabit({}, goals), '');
  assert.equal(validateTaskHabit(habitTask(), goals), '');
  for (const task of [
    habitTask({ goalId: '' }), habitTask({ milestoneId: '' }), habitTask({ milestoneId: 'another-stage' }),
    habitTask({ repeat: null }), habitTask({ repeat: { from: '2026-02-31', days: weekdays } }),
    habitTask({ repeat: { from: today, days: [8] } }), habitTask({ repeat: { from: today, until: yesterday, days: weekdays } }),
    habitTask({ habit: { unit: 'count', target: 0 } }), habitTask({ habit: { unit: 'check', target: 2 } }),
    habitTask({ habit: { unit: 'minutes', target: 20, minimum: 21 } }),
    habitTask({ habit: { unit: 'count', target: 4, maximum: 3 } }),
  ]) assert.notEqual(validateTaskHabit(task, goals), '');
  assert.equal(validateTaskHabit(habitTask({ habit: { unit: 'count', target: 0, kind: 'avoid', direction: 'reduce' } }), goals), '');
});

test('count logs reserve only remaining estimate and undo reverses progress atomically', () => {
  const task = habitTask();
  const partial = record(task, 'add', 2);
  assert.equal(progressFor(partial).total, 2);
  assert.equal(partial.occurrenceProgress[today].doneMinutes, 7);
  assert.equal(partial.occurrenceProgress[today].completedDay, undefined);
  const finished = record(partial, 'add', 2);
  assert.equal(finished.occurrenceProgress[today].doneMinutes, 15);
  assert.equal(finished.occurrenceProgress[today].completedDay, today);
  assert.deepEqual(finished.occurrenceProgress[today].progressLog, [{ day: today, minutes: 15, categoryId: 'focus' }]);
  assert.equal(finished.completed, undefined);
  assert.deepEqual(record(finished, 'undo'), partial);
  assert.equal(task.habitLogs, undefined);

  const short = record(habitTask({ minutes: 1, habit: { unit: 'count', target: 1000 } }), 'add', 999);
  assert.equal(short.occurrenceProgress[today].doneMinutes, 0);
  assert.equal(short.occurrenceProgress[today].completedDay, undefined);
});

test('dated windows and manually skipped occurrences cannot receive new habit entries', () => {
  const bounds = [{ ...goals[0], milestones: [{ ...goals[0].milestones[0], startDate: today, due: today }] }];
  const task = habitTask({ minutes: 25, habit: { unit: 'minutes', target: 40 } });
  assert.equal(progressFor(task, yesterday, bounds).settings, null);
  assert.equal(progressFor(task, tomorrow, bounds).settings, null);
  assert.throws(() => record(task, 'add', 10, yesterday, bounds), /خارج خطة العادة/);
  assert.throws(() => record(task, 'add', 10, tomorrow, bounds), /خارج خطة العادة/);
  assert.throws(() => record({ ...task, skippedOccurrences: [today] }, 'add', 10), /خارج خطة العادة/);
  const partial = record(task, 'add', 20, today, bounds);
  assert.equal(progressFor(partial, today, bounds).total, 20);
  assert.equal(partial.occurrenceProgress[today].doneMinutes, 12);
});

test('check and reduce measurements preserve their own completion and rest rules', () => {
  const check = habitTask({ habit: { unit: 'check', target: 1 }, skippedOccurrences: [tomorrow] });
  const done = record(check, 'toggle');
  const rest = record(done, 'rest');
  assert.equal(progressFor(rest).resting, true);
  assert.deepEqual(rest.skippedOccurrences, [tomorrow, today]);
  assert.strictEqual(rest.occurrenceProgress, done.occurrenceProgress);
  assert.deepEqual(record(rest, 'undo'), done);
  assert.equal(record(done, 'toggle').occurrenceProgress[today].doneMinutes, 0);

  const reduce = habitTask({ habit: { unit: 'count', target: 2, kind: 'avoid', direction: 'reduce' } });
  const recorded = record(reduce, 'add', 2);
  assert.equal(recorded.occurrenceProgress[today].doneMinutes, 0);
  const confirmed = record(recorded, 'confirm');
  assert.equal(confirmed.occurrenceProgress[today].completedDay, today);
  const exceeded = record(record(confirmed, 'add', 1), 'confirm');
  assert.equal(progressFor(exceeded).exceeded, true);
  assert.equal(exceeded.occurrenceProgress[today].doneMinutes, 0);
});

test('changing task recurrence and target keeps prior habit records and streak context', () => {
  const previous = record(habitTask(), 'add', 4, yesterday);
  const draft = { ...previous, habit: { ...previous.habit, target: 12 }, repeat: { ...previous.repeat, days: [2, 3] } };
  const changed = preserveTaskHabitHistory(previous, draft, today, goals);
  assert.equal(changed.habitPlanSince, today);
  assert.equal(progressFor(changed, yesterday).target, 4);
  assert.equal(progressFor(changed, yesterday).completed, true);
  assert.equal(progressFor(changed).target, 12);
  const state = taskHabitState(changed, goals);
  assert.equal(habitStreak(state, state.items[0], today), 1);
  const onceMore = preserveTaskHabitHistory(changed, { ...changed, habit: { ...changed.habit, target: 13 } }, today, goals);
  assert.equal(onceMore.habitHistory.length, 1);
  assert.equal(progressFor(onceMore).target, 13);
});

