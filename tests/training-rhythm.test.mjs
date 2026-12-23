import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyEngagement } from '../src/engagement.mjs';
import {
  closeTrainingShort, enableSuggestedTraining, recordTrainingSet, routineBlocks, saveExercise, saveTrainingSettings, shiftRoutineDate, trainingCheckIn,
  trainingOccurrence, trainingOpportunity, trainingRhythm, trainingTargets, trainingWeekProgress, undoTrainingSet,
} from '../src/routines.mjs';

const start = '2026-11-21';
const date = offset => shiftRoutineDate(start, offset);
const draft = { mode: 'rolling', startsOn: start, sessionsPer7Days: 3, restDays: 1, deloadEvery: 0, minutes: 45 };
const exercise = { id: 'press', name: 'تمرين دفع', sets: 2, reps: 8, kg: null, days: [] };
const setup = options => saveExercise(saveTrainingSettings({}, { ...draft, ...options }), exercise);
const save = (state, today, id, kind = 'work') => recordTrainingSet(state, {
  today, now: `${today}T14:00:00+03:00`, exerciseId: exercise.id, id, kind, reps: 8,
});
const complete = (state, day) => save(save(state, day, `${day}:1`), day, `${day}:2`);

test('enabling the shared workout installs one useful program and keeps a prior program intact', () => {
  const quran = { tracks: [] };
  const personal = { quran, training: setup() };
  assert.equal(enableSuggestedTraining(personal, start), personal);
  const enabled = enableSuggestedTraining({ quran }, start);
  assert.equal(enabled.quran, quran);
  assert.equal(enableSuggestedTraining(enabled, date(1)), enabled);
  assert.equal(enabled.training.sharedPlan, true);
  assert.equal(enabled.training.settings.sessionsPer7Days, 3);
  const session = trainingTargets(enabled.training, start);
  assert.deepEqual(session.exercises.map(item => item.movement), ['squat', 'push', 'hinge', 'pull', 'core']);
  assert.ok(session.exercises.every(item => item.equipment === 'bodyweight' && item.minimumSets < item.sets));
});

test('new rhythm permits no selected weekdays but rejects an impossible sustained target', () => {
  const state = setup();
  const { mode, ...withoutMode } = draft;
  assert.equal(saveTrainingSettings({}, withoutMode).settings.mode, 'rolling');
  assert.deepEqual(state.settings.days, []);
  assert.deepEqual(routineBlocks({ training: state }), []);
  assert.equal(trainingOccurrence(state, start).date, start);
  assert.throws(() => saveTrainingSettings({}, { ...draft, sessionsPer7Days: 4 }), /هدف الحصص/);
  assert.throws(() => saveTrainingSettings({}, { ...draft, restDays: 7 }), /الراحة/);
});

test('rolling status uses a sliding seven-date window and real sessions only', () => {
  let state = complete(setup(), start);
  assert.deepEqual(trainingRhythm(state, start), { completed: 1, target: 3, eligible: false, status: 'done' });
  assert.equal(trainingRhythm(state, date(1)).status, 'recovery');
  assert.equal(trainingOccurrence(state, date(1), { skippedRoutineDays: [date(2)] }).date, date(3));
  state = complete(state, date(2));
  state = complete(state, date(4));
  assert.equal(trainingRhythm(state, date(6)).status, 'goal');
  assert.equal(trainingOccurrence(state, date(6)).date, date(7));
  assert.equal(trainingRhythm(state, date(7)).completed, 2);
  assert.deepEqual(trainingWeekProgress(state, date(7), 1), trainingWeekProgress(state, date(7), 6));
  assert.equal(trainingWeekProgress(state, date(7)).visits, 2);
  assert.equal(trainingWeekProgress(state, date(7)).rows[0].goal, 6);
});

test('unfinished actual work starts recovery without claiming completion, and missed days never create reviews', () => {
  const empty = setup();
  assert.equal(trainingCheckIn(empty, date(6)), null);
  const warm = save(empty, start, 'warm', 'warmup');
  assert.equal(trainingRhythm(warm, date(1)).eligible, true);
  assert.equal(trainingCheckIn(warm, date(1)), null);
  let state = save(warm, start, 'partial');
  assert.equal(trainingRhythm(state, date(1)).status, 'recovery');
  assert.equal(trainingRhythm(state, date(1)).completed, 0);
  assert.throws(() => save(state, date(1), 'too-early'), /المتاحة للتسجيل/);
  assert.deepEqual(trainingCheckIn(state, date(2)), { date: start, needsReview: true });
  state = save(state, date(2), 'new-partial');
  assert.deepEqual(trainingCheckIn(state, date(2)), { date: start, needsReview: true });
  state = closeTrainingShort(state, { today: date(2), reason: 'minimum' });
  assert.equal(trainingRhythm(state, date(2)).completed, 1);
  state = undoTrainingSet(state, { today: date(2) });
  assert.equal(trainingRhythm(state, date(2)).completed, 0);
});

test('Home only recommends a rolling session when an actual set fits around protected time and bookings', () => {
  const training = setup();
  const plan = { days: [{ date: start, timeZone: 'Asia/Riyadh', blocks: [{ kind: 'prayer', start: 720, end: 780, protected: true }],
    bookings: [{ start: 780, end: 840 }] }] };
  const at = clock => ({ day: start, plan, now: `${start}T${clock}:00+03:00` });
  assert.equal(trainingOpportunity(training, at('11:59')), null);
  assert.equal(trainingOpportunity(training, at('12:15')), null);
  assert.equal(trainingOpportunity(training, at('13:30')), null);
  assert.equal(trainingOpportunity(training, at('14:00')).exercise.name, exercise.name);
  assert.equal(trainingOpportunity(training, { ...at('14:00'), plan: { ...plan, skippedRoutineDays: [start] } }), null);
  assert.equal(trainingOpportunity(complete(training, start), at('14:00')), null);
  assert.equal(trainingTargets(training, start, { skippedRoutineDays: [start] }), null);
});

test('fixed legacy schedules still use named days, blocks, and the original review rules', () => {
  const { mode, sessionsPer7Days, ...fixed } = draft;
  const state = saveTrainingSettings({}, { ...fixed, anchor: '18:00', days: [6, 1] });
  assert.equal(state.settings.mode, 'fixed');
  assert.equal(trainingRhythm(state, date(1)), null);
  assert.equal(trainingOccurrence(state, date(1)).date, date(2));
  assert.equal(trainingCheckIn(state, date(2)).date, start);
  assert.equal(routineBlocks({ training: state })[0].start, '18:00');
  const chosen = setup({ sessionsPer7Days: 2 });
  const fixedAgain = saveTrainingSettings(chosen, { ...chosen.settings, mode: 'fixed', anchor: '18:00', days: [6, 1] });
  const rollingAgain = saveTrainingSettings(fixedAgain, { ...fixedAgain.settings, mode: 'rolling' });
  assert.equal(trainingRhythm(rollingAgain, start).target, 2);
});

test('engagement treats recovery as neutral and completed sessions as actual progress', () => {
  const training = complete(setup(), start);
  const state = { modules: ['training'], routines: { training } };
  const row = day => dailyEngagement(state, {}, day).find(item => item.kind === 'training');
  assert.equal(row(start).status, 'done');
  assert.equal(row(start).done, 2);
  assert.equal(row(date(1)).status, 'rest');
  assert.equal(row(date(1)).total, null);
  assert.equal(row(date(1)).done, 0);
});
