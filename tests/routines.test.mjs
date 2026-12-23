import assert from 'node:assert/strict';
import test from 'node:test';
import {
  archiveHabit, habitProgress, habitStreak, nextRoutineDay, quranCheckIn, quranOccurrence, recordHabit, recordQuran,
  recordTraining, routineBlocks, routineBounds, routineSummary, saveExercise, saveHabit, saveQuranTrack, saveTrainingSettings,
  trainingCheckIn, trainingOccurrence, trainingTargets, undoQuran, undoTraining, validRoutineDate, verseIndex, verseReference,
} from '../src/routines.mjs';

const saturday = '2026-11-21';
const sunday = '2026-11-22';
const monday = '2026-11-23';
const tuesday = '2026-11-24';
const wednesday = '2026-11-25';
const thursday = '2026-11-26';
const allDays = [6, 0, 1, 2, 3, 4, 5];
const startQuran = amendment => ({ id: 'reading', startsOn: saturday, days: allDays, anchor: { prayer: 'fajr', offset: 25 },
  amount: 5, minutes: 12, surah: 2, verse: 4, ...amendment });
const startTraining = amendment => ({ startsOn: saturday, days: [6, 1, 3], anchor: '18:00', minutes: 65, deloadEvery: 4, restDays: 1, ...amendment });
const pushup = amendment => ({ id: 'push', name: 'ضغط', sets: 3, reps: 8, kg: null, days: [], ...amendment });
const startHabit = amendment => ({ id: 'some-habit', name: 'مشي', startsOn: saturday, days: allDays, anchor: '06:30', minutes: 20, unit: 'minutes', target: 20, ...amendment });

test('fresh routines do not seed plans, blocks, visits or progress', () => {
  assert.deepEqual(routineBlocks({}), []);
  assert.deepEqual(routineSummary({}, saturday), []);
  assert.equal(trainingOccurrence({}, saturday), null);
  assert.equal(validRoutineDate('2026-02-30'), false);
});

test('routine limits derive from the goal and preserve independent manual overrides', () => {
  assert.deepEqual(routineBounds(20, 1440), { minimum: 10, maximum: 25 });
  assert.deepEqual(routineBounds(200, 220, { minimum: 30 }), { minimum: 30, maximum: 220 });
  assert.deepEqual(routineBounds(20, 1440, { maximum: 40 }), { minimum: 10, maximum: 40 });
  const blank = saveQuranTrack({}, startQuran());
  const recorded = recordQuran(blank, { id: 'reading', day: saturday, today: saturday, amount: 3 });
  assert.equal(blank.tracks[0].minimum, undefined);
  assert.deepEqual([recorded.logs[0].minimum, recorded.logs[0].maximum], [3, 7]);
  assert.equal(recorded.logs[0].done, false);
  assert.equal(recorded.tracks[0].cursor, verseIndex(2, 7));
});

test('automatic exercise limits help close a legacy partial session without changing its plan', () => {
  let state = saveExercise(saveTrainingSettings({}, startTraining()), pushup());
  const next = trainingTargets(state, saturday);
  assert.deepEqual([next.exercises[0].minimumSets, next.exercises[0].maximumSets], [2, 3]);
  const recovery = trainingTargets(state, '2026-12-12');
  assert.deepEqual([recovery.exercises[0].minimumSets, recovery.exercises[0].maximumSets], [1, 2]);
  state = { ...state, logs: [{ ...next, exercises: [{ ...state.exercises[0], performed: 2 }], complete: false }] };
  assert.equal(trainingTargets(state, saturday).exercises[0].minimumSets, 2);
  assert.equal(state.logs[0].exercises[0].minimumSets, undefined);
  const recorded = recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 2 } }, closeAtMinimum: true });
  assert.equal(recorded.logs[0].closed, true);
  assert.equal(recorded.logs[0].complete, false);
});

test('Quran indices cross the end of a surah and validate independently', () => {
  const endFatiha = verseIndex(1, 7);
  assert.deepEqual(verseReference(endFatiha + 1), { surah: 2, name: 'البقرة', verse: 1 });
  assert.throws(() => verseIndex(1, 8), /تحقق/);
});

test('each Quran track has a distinct start date, cursor, weekly rule and planned block', () => {
  const first = saveQuranTrack({}, startQuran({ startsOn: monday, days: [1, 3] }));
  const state = saveQuranTrack(first, startQuran({ id: 'memorizing', days: [2], anchor: '15:00', surah: 3, verse: 50 }));
  assert.deepEqual(quranOccurrence(state, state.tracks[0], saturday), { date: monday, needsReview: false, remaining: 5 });
  assert.equal(quranOccurrence(state, state.tracks[1], saturday).date, tuesday);
  assert.deepEqual(routineBlocks({ quran: state }).map(row => [row.id, row.start, row.duration]), [
    ['quran-reading', { prayer: 'fajr', offset: 25 }, 12], ['quran-memorizing', '15:00', 12],
  ]);
});

test('optional missed Quran reporting updates the current ward from the exact verse', () => {
  const blank = saveQuranTrack({}, startQuran());
  assert.equal(quranOccurrence(blank, blank.tracks[0], sunday).date, sunday);
  assert.deepEqual(quranCheckIn(blank, blank.tracks[0], sunday), { date: saturday });
  const actual = recordQuran(blank, { id: 'reading', day: saturday, today: sunday, end: { surah: 2, verse: 6 } });
  assert.equal(actual.logs[0].credited, 3);
  assert.equal(actual.tracks[0].cursor, verseIndex(2, 7));
  assert.equal(quranOccurrence(actual, actual.tracks[0], sunday).date, sunday);
  assert.equal(quranCheckIn(actual, actual.tracks[0], sunday), null);
  const current = recordQuran(actual, { id: 'reading', day: sunday, today: sunday, amount: 2 });
  assert.equal(current.logs[1].before, verseIndex(2, 7));
  assert.equal(current.tracks[0].cursor, verseIndex(2, 9));
  assert.equal(blank.tracks[0].cursor, verseIndex(2, 4));
});

test('current Quran progress is independent of older check-ins for every prayer anchor', () => {
  for (const prayer of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
    const state = saveQuranTrack({}, startQuran({ anchor: { prayer, offset: 25 } }));
    assert.deepEqual(quranCheckIn(state, state.tracks[0], sunday), { date: saturday });
    assert.deepEqual(quranOccurrence(state, state.tracks[0], sunday), { date: sunday, needsReview: false, remaining: 5 });
    const current = recordQuran(state, { id: 'reading', day: sunday, today: sunday, amount: 2 });
    assert.equal(current.logs.length, 1);
    assert.equal(current.logs[0].before, verseIndex(2, 4));
    assert.equal(current.tracks[0].cursor, verseIndex(2, 6));
    assert.equal(quranCheckIn(current, current.tracks[0], sunday), null);
    assert.throws(() => recordQuran(current, { id: 'reading', day: saturday, today: sunday, end: { surah: 2, verse: 7 } }), /اختر ورد اليوم/);
  }
});

test('same-day Quran entries add progress and undo restores the original pointer', () => {
  const blank = saveQuranTrack({}, startQuran());
  const partial = recordQuran(blank, { id: 'reading', day: saturday, today: saturday, amount: 2 });
  assert.equal(quranOccurrence(partial, partial.tracks[0], saturday).remaining, 3);
  const done = recordQuran(partial, { id: 'reading', day: saturday, today: saturday, amount: 3 });
  assert.equal(done.logs.length, 1);
  assert.equal(done.logs[0].done, true);
  assert.equal(quranOccurrence(done, done.tracks[0], saturday).date, sunday);
  assert.deepEqual(undoQuran(done, 'reading'), { ...blank, logs: [] });
});

test('review loops within a chosen range and memorization stops at its boundary', () => {
  let state = saveQuranTrack({}, startQuran({ id: 'reviewing', lastSurah: 2, lastVerse: 6, loop: true }));
  state = saveQuranTrack(state, startQuran({ id: 'memorizing', lastSurah: 2, lastVerse: 6, loop: true }));
  assert.equal(quranOccurrence(state, state.tracks[0], saturday).remaining, 3);
  state = recordQuran(state, { id: 'reviewing', day: saturday, today: saturday, amount: 3 });
  state = recordQuran(state, { id: 'memorizing', day: saturday, today: saturday, amount: 3 });
  assert.equal(state.tracks[0].cursor, verseIndex(2, 4));
  assert.equal(quranOccurrence(state, state.tracks[1], sunday), null);
  assert.deepEqual(routineBlocks({ quran: state }).map(row => row.id), ['quran-reviewing']);
});

test('date override skips the next prayer and training slot without manufacturing a missed item', () => {
  const plan = { skippedRoutineDays: [saturday], days: [{ date: sunday, skipRoutines: true }] };
  const quran = saveQuranTrack({}, startQuran());
  assert.equal(quranOccurrence(quran, quran.tracks[0], sunday, plan).date, monday);
  const training = saveTrainingSettings({}, startTraining());
  assert.equal(trainingOccurrence(training, sunday, plan).needsReview, false);
  assert.equal(trainingOccurrence(training, sunday, plan).date, monday);
});

test('training follows the actual selected date and rejects too little rest across the week edge', () => {
  assert.throws(() => saveTrainingSettings({}, startTraining({ days: [6, 0] })), /أيام راحة/);
  const state = saveTrainingSettings({}, startTraining({ startsOn: tuesday, days: [2, 4] }));
  assert.equal(trainingTargets(state, saturday), null);
  assert.equal(nextRoutineDay(state.settings, wednesday), thursday);
  assert.equal(trainingOccurrence(state, monday).date, tuesday);
  assert.equal(routineBlocks({ training: state })[0].startsOn, tuesday);
});

test('training records missed partial sets and prioritizes unfinished work within the next target volume', () => {
  let state = saveTrainingSettings({}, startTraining());
  state = saveExercise(state, pushup({ id: 'new-first' }));
  state = saveExercise(state, pushup());
  assert.deepEqual(trainingOccurrence(state, monday), { date: monday, needsReview: false });
  assert.deepEqual(trainingCheckIn(state, monday), { date: saturday, needsReview: true });
  state = recordTraining(state, { day: saturday, today: monday, actual: { push: { performed: 1, reps: 6, kg: 0 }, 'new-first': { performed: 3 } } });
  assert.equal(state.logs[0].complete, false);
  assert.equal(state.logs[0].exercises.find(item => item.id === 'push').actualReps, 6);
  assert.equal(trainingOccurrence(state, monday).date, monday);
  assert.equal(trainingTargets(state, monday).exercises[0].id, 'push');
  assert.equal(trainingTargets(state, monday).exercises.reduce((sum, item) => sum + item.sets, 0), 6);
  assert.throws(() => recordTraining(state, { day: monday, today: monday, actual: { push: { performed: 4 } } }), /المجموعات/);
});

test('training protects a started session from edits and deload applies from configured start', () => {
  let state = saveTrainingSettings({}, startTraining());
  state = saveExercise(state, pushup({ sets: 4 }));
  const recovery = trainingTargets(state, '2026-12-12');
  assert.equal(recovery.week, 4);
  assert.equal(recovery.exercises[0].sets, 2);
  state = recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 1 } } });
  state = saveExercise(state, pushup({ sets: 6 }));
  assert.equal(trainingTargets(state, saturday).exercises[0].sets, 4);
  state = recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 4 } } });
  assert.equal(state.logs[0].complete, true);
  assert.deepEqual(undoTraining(state).logs, []);
});

test('measured habits accumulate dated units and count a streak only after the target', () => {
  let state = saveHabit({}, startHabit(), saturday);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: saturday, type: 'add', amount: 12 });
  assert.equal(habitProgress(state, state.items[0], saturday).completed, false);
  assert.equal(habitStreak(state, state.items[0], saturday), 0);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: saturday, type: 'add', amount: 8 });
  assert.equal(habitStreak(state, state.items[0], sunday), 1);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: sunday, type: 'undo' });
  assert.equal(habitProgress(state, state.items[0], saturday).total, 12);
});

test('a future habit target change preserves the prior target and changes timed blocks without overlap', () => {
  let state = saveHabit({}, startHabit({ unit: 'count', target: 3 }), saturday);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: saturday, type: 'add', amount: 3 });
  state = saveHabit(state, startHabit({ unit: 'count', target: 7, anchor: '07:00' }), saturday);
  assert.equal(habitProgress(state, state.items[0], saturday).target, 3);
  assert.equal(habitProgress(state, state.items[0], sunday).target, 7);
  assert.deepEqual(routineBlocks({ habits: state }).map(row => [row.startsOn, row.endsOn, row.start]), [
    [saturday, saturday, '06:30'], [sunday, undefined, '07:00'],
  ]);
});

test('binary habits, rest, archive and future-date prevention preserve their existing history', () => {
  let state = saveHabit({}, startHabit({ unit: 'check', anchor: null }), saturday);
  assert.throws(() => recordHabit(state, { id: 'some-habit', day: sunday, today: saturday, type: 'toggle' }), /خارج/);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: saturday, type: 'toggle' });
  state = recordHabit(state, { id: 'some-habit', day: sunday, today: sunday, type: 'rest' });
  assert.equal(habitStreak(state, state.items[0], monday), 1);
  state = archiveHabit(state, 'some-habit', monday);
  assert.equal(habitProgress(state, state.items[0], monday).settings, null);
  assert.equal(habitProgress(state, state.items[0], saturday).completed, true);
  assert.equal(state.logs.length, 2);
});

test('simple text habits track daily activity without occupying calendar time', () => {
  const draft = { simple: true, id: 'water', name: 'شرب الماء', notes: '  بعد الاستيقاظ\nمع الوجبة  ',
    startsOn: saturday, days: [0, 1, 2, 3, 4, 5, 6], unit: 'check' };
  let state = saveHabit({}, draft, saturday);
  assert.equal(state.items[0].notes, 'بعد الاستيقاظ\nمع الوجبة');
  assert.deepEqual(routineBlocks({ habits: state }), []);
  state = recordHabit(state, { id: 'water', day: saturday, today: saturday, type: 'toggle' });
  const plans = state.items[0].plans;
  state = saveHabit(state, { ...draft, notes: 'بعد الوجبة' }, sunday);
  assert.strictEqual(state.items[0].plans, plans);
  assert.equal(state.items[0].notes, 'بعد الوجبة');
  assert.equal(habitProgress(state, state.items[0], saturday).completed, true);
  assert.equal(habitProgress(state, state.items[0], sunday).completed, false);
});

test('simple habit can move from an end-of-prayer anchor into a named period while retaining prior days', () => {
  const draft = { simple: true, id: 'reading', name: 'الأدب', startsOn: saturday, days: [6, 0], unit: 'check', minutes: 30 };
  let state = saveHabit({}, { ...draft, anchor: { prayer: 'fajr', offset: 10 }, afterPrayer: true }, saturday);
  state = saveHabit(state, { ...draft, periodId: 'morning', periodOffset: 5 }, sunday);
  const [old, next] = routineBlocks({ habits: state });
  assert.deepEqual({ start: old.start, afterPrayer: old.afterPrayer, endsOn: old.endsOn }, {
    start: { prayer: 'fajr', offset: 10 }, afterPrayer: true, endsOn: saturday,
  });
  assert.deepEqual({ periodId: next.periodId, periodOffset: next.periodOffset, start: next.start, startsOn: next.startsOn }, {
    periodId: 'morning', periodOffset: 5, start: undefined, startsOn: sunday,
  });
  assert.throws(() => saveHabit(state, { ...draft, periodId: 'morning', periodOffset: -1 }, sunday), /صالح/);
  assert.throws(() => saveHabit(state, { ...draft, anchor: '07:00', afterPrayer: true }, sunday), /صالح/);
});

test('Quran keeps the real reading above the planned ceiling and carries only its regular next target', () => {
  assert.throws(() => saveQuranTrack({}, startQuran({ amount: 3, minimum: 4, maximum: 6 })), /الحد الأدنى/);
  let state = saveQuranTrack({}, startQuran({ amount: 3, minimum: 2, maximum: 4 }));
  state = recordQuran(state, { id: 'reading', day: saturday, today: saturday, end: { surah: 2, verse: 8 } });
  assert.deepEqual([state.logs[0].minimum, state.logs[0].target, state.logs[0].maximum, state.logs[0].credited], [2, 3, 4, 5]);
  assert.equal(state.logs[0].lastVerse, verseIndex(2, 8));
  assert.equal(state.tracks[0].cursor, verseIndex(2, 9));
  assert.equal(quranOccurrence(state, state.tracks[0], saturday).remaining, 3);
  const missed = quranOccurrence(state, state.tracks[0], monday);
  assert.deepEqual([missed.date, missed.remaining], [monday, 3]);
  assert.deepEqual(quranCheckIn(state, state.tracks[0], monday), { date: sunday });
  assert.equal(undoQuran(state, 'reading').tracks[0].cursor, verseIndex(2, 4));
});

test('Quran minimum ends the session without inventing its target or erasing confirmed verses on reopening', () => {
  let state = saveQuranTrack({}, startQuran({ amount: 5, minimum: 2, maximum: 6 }));
  assert.throws(() => recordQuran(state, { id: 'reading', day: saturday, today: saturday, closeAtMinimum: true }), /الحد الأدنى/);
  state = recordQuran(state, { id: 'reading', day: saturday, today: saturday, amount: 2 });
  state = recordQuran(state, { id: 'reading', day: saturday, today: saturday, closeAtMinimum: true });
  assert.deepEqual([state.logs[0].credited, state.logs[0].closed, state.logs[0].done], [2, true, false]);
  assert.equal(quranOccurrence(state, state.tracks[0], saturday).date, sunday);
  state = undoQuran(state, 'reading');
  assert.equal(state.logs[0].credited, 2);
  assert.equal(quranOccurrence(state, state.tracks[0], saturday).remaining, 3);
});

test('workout closure can use the minimum, rejects counts above the maximum and never auto-increases volume', () => {
  let state = saveTrainingSettings({}, startTraining());
  assert.throws(() => saveExercise(state, pushup({ sets: 4, maximumSets: 3 })), /السقف/);
  state = saveExercise(state, pushup({ sets: 4, minimumSets: 2, maximumSets: 5 }));
  assert.throws(() => recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 6 } } }), /المجموعات/);
  assert.throws(() => recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 1 } }, closeAtMinimum: true }), /الحد الأدنى/);
  const expanded = recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 5 } } });
  assert.deepEqual([expanded.logs[0].exercises[0].performed, expanded.logs[0].complete], [5, true]);
  state = recordTraining(state, { day: saturday, today: saturday, actual: { push: { performed: 2 } }, closeAtMinimum: true });
  assert.deepEqual([state.logs[0].exercises[0].performed, state.logs[0].complete, state.logs[0].closed], [2, false, true]);
  assert.equal(trainingOccurrence(state, saturday).date, monday);
  assert.equal(trainingTargets(state, monday).exercises[0].sets, 4);
  const exercise = trainingTargets(state, '2026-12-12').exercises[0];
  assert.deepEqual([exercise.minimumSets, exercise.sets, exercise.maximumSets], [1, 2, 3]);
  assert.equal(undoTraining(state).logs[0].exercises[0].performed, 2);
});

test('measured habits preserve actual results, identify an optional minimum and mark planned ceiling overruns', () => {
  let state = saveHabit({}, startHabit({ unit: 'count', target: 7, minimum: 3, maximum: 9 }), saturday);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: saturday, type: 'add', amount: 4 });
  let progress = habitProgress(state, state.items[0], saturday);
  assert.deepEqual([progress.total, progress.reachedMinimum, progress.completed], [4, true, false]);
  state = recordHabit(state, { id: 'some-habit', day: saturday, today: saturday, type: 'add', amount: 6 });
  progress = habitProgress(state, state.items[0], saturday);
  assert.deepEqual([progress.total, progress.maximum, progress.exceeded], [10, 9, true]);
  assert.deepEqual(state.logs[0].entries, [4, 6]);
});

test('a reduction habit can confirm a true zero and requires fresh confirmation when the actual amount changes', () => {
  let state = saveHabit({}, startHabit({ target: 0, maximum: 1, direction: 'reduce' }), saturday);
  const habit = state.items[0];
  assert.equal(habitProgress(state, habit, saturday).completed, false);
  state = recordHabit(state, { id: habit.id, day: saturday, today: saturday, type: 'confirm' });
  assert.equal(habitProgress(state, habit, saturday).completed, true);
  assert.deepEqual(state.logs[0].entries, []);
  assert.equal(habitStreak(state, habit, saturday), 1);
  state = recordHabit(state, { id: habit.id, day: saturday, today: saturday, type: 'add', amount: 2 });
  assert.deepEqual([habitProgress(state, habit, saturday).confirmed, habitProgress(state, habit, saturday).exceeded], [false, true]);
  state = recordHabit(state, { id: habit.id, day: saturday, today: saturday, type: 'confirm' });
  assert.equal(habitProgress(state, habit, saturday).completed, false);
  assert.equal(habitStreak(state, habit, saturday), 0);
});
