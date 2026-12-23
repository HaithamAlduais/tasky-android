import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeTrainingShort, recordTraining, recordTrainingSet, saveExercise, saveTrainingSettings, trainingCheckIn,
  trainingOccurrence, trainingTargets, trainingWeekProgress, undoTrainingSet, workoutSession,
} from '../src/routines.mjs';
import { availableWorkoutTime, exerciseVariant, warmupPlan, weightFor, weightKg, workoutRecommendation, workoutVenue } from '../src/workout-adaptive.mjs';
import { timestampForMinute } from '../src/schedule.mjs';

const saturday = '2026-11-21';
const monday = '2026-11-23';
const wednesday = '2026-11-25';
const zone = 'Asia/Riyadh';
const at = (day, minute = 1080) => timestampForMinute(day, minute, zone);
const base = (settings = {}, exercise = {}) => saveExercise(saveTrainingSettings({}, {
  startsOn: saturday, days: [6, 1, 3], anchor: '18:00', minutes: 45, deloadEvery: 0, restDays: 1, ...settings,
}), { id: 'press', name: 'ضغط', kg: 20, sets: 3, reps: 8, days: [], primary: true, movement: 'push', ...exercise });
const enter = (state, today, actual = {}) => recordTrainingSet(state, {
  today, now: at(today), expectedRevision: state.revision ?? 0, exerciseId: 'press',
  id: 'set-' + today + '-' + (state.revision ?? 0), kind: 'work', ...actual,
});

function calendar(date, blocks, bookings = []) {
  return { days: [{ date, timeZone: zone, blocks, bookings }] };
}

test('today starts while prior session is optional and ignores a stale reconstruction after actual work', () => {
  const before = base();
  assert.equal(trainingOccurrence(before, monday).date, monday);
  assert.deepEqual(trainingCheckIn(before, monday), { date: saturday, needsReview: true });
  let state = enter(before, monday, { reps: 8, kg: 20, rir: 2, leftReps: 8, rightReps: 7 });
  assert.equal(trainingCheckIn(state, monday), null);
  assert.equal(state.logs.length, 1);
  assert.equal(state.logs[0].exercises[0].performed, 1);
  assert.deepEqual(state.logs[0].exercises[0].actualSets[0].leftReps, 8);
  assert.throws(() => recordTraining(state, { day: saturday, today: monday, actual: { press: { performed: 2 } } }), /حصة اليوم/);
  assert.throws(() => enter(state, monday, { id: 'out-of-date', expectedRevision: 0 }), /حدّث/);
  assert.throws(() => enter(state, monday, { id: state.logs[0].exercises[0].actualSets[0].id }), /مرتين/);
  state = undoTrainingSet(state, { today: monday, expectedRevision: state.revision });
  assert.equal(state.logs.length, 0);
  assert.ok(before.logs == null);
});

test('optional review can finish an earlier partial session without duplicating set detail', () => {
  let state = enter(base(), saturday, { reps: 7, kg: 18 });
  const prior = state.logs[0].exercises[0].actualSets[0];
  assert.equal(trainingCheckIn(state, monday).date, saturday);
  assert.throws(() => recordTraining(state, { day: saturday, today: monday, skipped: true }), /مجموعات مسجّلة/);
  state = recordTraining(state, { day: saturday, today: monday, actual: { press: { performed: 2 } } });
  assert.equal(state.logs[0].reviewed, true);
  assert.equal(state.logs[0].exercises[0].performed, 2);
  assert.deepEqual(state.logs[0].exercises[0].actualSets, [prior]);
  assert.equal(trainingCheckIn(state, monday), null);
  assert.equal(trainingTargets(state, monday).exercises[0].carry, true);
  assert.equal(trainingTargets(state, '2026-12-07').exercises[0].carry, false);
});

test('warmup and actual working sets stay distinct and set undo preserves legacy measurements', () => {
  let state = recordTraining(base(), { day: saturday, today: saturday, actual: { press: { performed: 1, reps: 7, kg: 19 } } });
  state = enter(state, saturday, { kind: 'warmup', reps: 9, kg: 10 });
  let saved = state.logs[0].exercises[0];
  assert.equal(saved.performed, 1);
  assert.equal(saved.actualReps, 7);
  assert.equal(saved.actualKg, 19);
  assert.equal(saved.actualSets[0].kind, 'warmup');
  state = enter(state, saturday, { reps: 9, kg: 21, rir: 1 });
  saved = state.logs[0].exercises[0];
  assert.equal(saved.performed, 2);
  assert.equal(saved.actualReps, 9);
  assert.equal(workoutSession(state, { day: saturday, now: at(saturday) }).restUntil, at(saturday) + 90_000);
  state = undoTrainingSet(state, { today: saturday });
  saved = state.logs[0].exercises[0];
  assert.deepEqual([saved.performed, saved.actualReps, saved.actualKg], [1, 7, 19]);
  assert.equal(saved.actualSets.length, 1);
  state = undoTrainingSet(state, { today: saturday });
  assert.equal(state.logs[0].exercises[0].performed, 1);
});

test('prayer and family cut off the available interval and the brief plan prioritizes the key lift with its rest', () => {
  let state = base({}, { restSeconds: 90 });
  state = saveExercise(state, { id: 'extra', name: 'مساعد', sets: 3, reps: 10, days: [] });
  const blocks = [
    { start: 990, end: 1010, kind: 'training', protected: true },
    { start: 1010, end: 1025, kind: 'prayer', protected: true },
    { start: 1025, end: 1030, kind: 'family', protected: true },
  ];
  const plan = calendar(saturday, blocks);
  const quick = workoutSession(state, { day: saturday, plan, now: at(saturday, 1007), short: true });
  assert.equal(quick.capacity.seconds, 180);
  assert.equal(quick.allocation.availableSets, 1);
  assert.equal(quick.allocation.next.id, 'press');
  assert.ok(quick.allocation.duration > 90);
  assert.equal(availableWorkoutTime(state.settings, plan, saturday, at(saturday, 1011), 120).gap, at(saturday, 1030));
  assert.equal(workoutSession(state, { day: saturday, plan, now: at(saturday, 1011) }).allocation.next, undefined);
  state = enter(state, saturday, { restSeconds: 120, workSeconds: 40 });
  assert.equal(workoutSession(state, { day: saturday, plan, now: at(saturday, 1007) }).allocation.next.pace.rest, 120);
});

test('a real device step is suggested only after comparable exposures, and an alternate device starts its own history', () => {
  let state = base({}, { sets: 1, equipment: 'barbell', repsMax: 10 });
  state = enter(state, saturday, { reps: 10, kg: 20, rir: 2 });
  assert.equal(workoutSession(state, { day: monday, now: at(monday) }).rows[0].recommendation.kg, 20);
  state = enter(state, monday, { reps: 10, kg: 20, rir: 3 });
  const rules = workoutSession(state, { day: wednesday, now: at(wednesday) }).rows[0];
  assert.equal(rules.recommendation.kg, 22.5);
  assert.equal(rules.trend.length, 2);
  const home = workoutSession(state, { day: wednesday, now: at(wednesday), venueId: 'home' });
  assert.equal(home.rows[0].available, false);
  const substitutions = { press: { name: 'ضغط أرضي', equipment: 'bodyweight', loadMode: 'bodyweight' } };
  const alternate = workoutSession(state, { day: wednesday, now: at(wednesday), venueId: 'home', substitutions }).rows[0];
  assert.equal(alternate.available, true);
  assert.equal(alternate.recommendation.previous, undefined);
  state = enter(state, wednesday, { venueId: 'home', substitutions, reps: 9 });
  assert.equal(state.logs.at(-1).exercises[0].substitutedFor, 'ضغط');
  assert.equal(state.exercises[0].equipment, 'barbell');
});

test('recorded discomfort suppresses an increase and assistance changes in the opposite direction', () => {
  let state = base({}, { sets: 1, loadMode: 'assisted', repsMax: 9, increment: 1 });
  state = enter(state, saturday, { reps: 9, kg: 20, rir: 2 });
  const marked = enter(state, monday, { reps: 9, kg: 20, rir: 2, discomfort: true });
  assert.match(workoutSession(marked, { day: wednesday, now: at(wednesday) }).rows[0].recommendation.reason, /انزعاج/u);
  assert.equal(workoutSession(marked, { day: wednesday, now: at(wednesday) }).rows[0].recommendation.kg, 20);
  state = enter(state, monday, { reps: 9, kg: 20, rir: 2 });
  assert.equal(workoutSession(state, { day: wednesday, now: at(wednesday) }).rows[0].recommendation.kg, 19);
});

test('repeated declines target a single exercise, and a long break offers a bounded return', () => {
  let state = base({}, { sets: 1, equipment: 'dumbbell' });
  for (const date of [saturday, monday, wednesday]) state = enter(state, date, { reps: 6, kg: 20 });
  const venue = workoutVenue(state.settings, 'gym');
  const row = exerciseVariant(state.exercises[0], venue);
  const targeted = workoutRecommendation(state, row, '2026-11-28', venue);
  assert.equal(targeted.targetedDeload, true);
  assert.equal(targeted.kg, 17.5);
  assert.match(workoutRecommendation(state, row, '2026-12-12', venue).reason, /انقطاع/u);
  assert.equal(weightFor(weightKg(10, 'lb'), 'lb'), 10);
});

test('weekly coverage credits working sets only and records closing a short session without claiming its target', () => {
  let state = enter(base(), saturday, { kind: 'warmup', reps: 5, kg: 10 });
  assert.equal(trainingWeekProgress(state, saturday).visits, 0);
  state = enter(state, saturday, { reps: 8, kg: 20 });
  assert.throws(() => closeTrainingShort(state, { today: saturday, reason: 'minimum' }), /الحد الأدنى/u);
  state = closeTrainingShort(state, { today: saturday, reason: 'time' });
  assert.equal(state.logs[0].complete, false);
  assert.equal(state.logs[0].closure, 'time');
  assert.deepEqual(trainingWeekProgress(state, saturday), {
    rows: [{ id: 'push', minimum: 6, goal: 9, maximum: 9, actual: 1 }], visits: 1, recovery: 1,
  });
});

test('warmup loads respect the empty bar, available increment and per-side calculation', () => {
  const state = base({}, { equipment: 'barbell' });
  const venue = workoutVenue(state.settings, 'gym');
  assert.deepEqual(warmupPlan(state.exercises[0], venue, 50), [{ load: 20, perSide: 0 }, { load: 30, perSide: 5 }, { load: 40, perSide: 10 }]);
  assert.deepEqual(warmupPlan(state.exercises[0], venue, 20), []);
});
