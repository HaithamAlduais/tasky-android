import assert from 'node:assert/strict';
import test from 'node:test';
import { recordWorkoutSession, removeWorkoutSession, saveWeeklyTraining, trainingWeekStart, weeklyTrainingModel,
  weeklyTrainingProgress } from '../src/workout-week.mjs';

const today = '2026-12-09'; // Wednesday; week starts Saturday 2026-12-05

test('the default week is two full-body days and one running day, each with ideal and minimum minutes', () => {
  const { sessions } = weeklyTrainingModel(undefined);
  assert.deepEqual(sessions.map(item => item.kind), ['strength', 'strength', 'cardio']);
  assert.ok(sessions.every(item => item.minimumMinutes >= 1 && item.minimumMinutes <= item.idealMinutes));
  assert.equal(trainingWeekStart(today), '2026-12-05');
  assert.equal(trainingWeekStart(today, 0), '2026-12-06');
});

test('ideal and minimum durations are editable and validated', () => {
  const routines = saveWeeklyTraining({ habits: {} }, { run: { idealMinutes: '40', minimumMinutes: '5' } });
  assert.deepEqual(routines.habits, {});
  assert.equal(weeklyTrainingModel(routines).sessions[2].idealMinutes, 40);
  assert.equal(weeklyTrainingModel(routines).sessions[0].idealMinutes, 60);
  assert.throws(() => saveWeeklyTraining(routines, { run: { idealMinutes: 10, minimumMinutes: 20 } }), /الحد الأدنى/);
  assert.throws(() => saveWeeklyTraining(routines, { run: { idealMinutes: 10, minimumMinutes: 0 } }), /الحد الأدنى/);
});

test('hand-entered sessions are marked manual and graded against ideal and minimum', () => {
  let routines = recordWorkoutSession(undefined, { day: '2026-12-06', today, sessionId: 'run', minutes: '12', distanceKm: '2.345' });
  routines = recordWorkoutSession(routines, { day: today, today, sessionId: 'full-a', minutes: 60 });
  routines = recordWorkoutSession(routines, { day: '2026-12-01', today, sessionId: 'full-b', minutes: 60 }); // previous week
  const run = routines.trainingWeek.logs[0];
  assert.deepEqual(run, { id: '2026-12-06:run', day: '2026-12-06', sessionId: 'run', minutes: 12, distanceKm: 2.35, source: 'manual' });
  const progress = weeklyTrainingProgress(routines, today);
  assert.deepEqual(progress.rows.map(row => [row.session.id, row.status, row.manual]),
    [['full-a', 'ideal', true], ['full-b', 'missing', false], ['run', 'minimum', true]]);
  assert.equal(progress.done, 2);
  assert.equal(progress.cardio, true);
  const short = recordWorkoutSession(routines, { day: today, today, sessionId: 'run', minutes: 5 });
  assert.equal(weeklyTrainingProgress(short, today).rows[2].status, 'short');
  assert.equal(weeklyTrainingProgress(removeWorkoutSession(routines, '2026-12-06', 'run'), today).rows[2].status, 'missing');
});

test('bad workout logs are refused', () => {
  assert.throws(() => recordWorkoutSession(undefined, { day: '2026-12-10', today, sessionId: 'run', minutes: 10 }), /تاريخًا/);
  assert.throws(() => recordWorkoutSession(undefined, { day: today, today, sessionId: 'swim', minutes: 10 }), /حصة/);
  assert.throws(() => recordWorkoutSession(undefined, { day: today, today, sessionId: 'run', minutes: 0 }), /المدة/);
  assert.throws(() => recordWorkoutSession(undefined, { day: today, today, sessionId: 'full-a', minutes: 10, distanceKm: 3 }), /المسافة/);
});

test('finished gym sessions from the workout flow fill the full-body slots', () => {
  const performed = [{ performed: 2 }];
  const routines = { training: { logs: [
    { day: '2026-12-07', complete: true, exercises: performed },
    { day: '2026-12-08', closed: true, closure: 'minimum', exercises: performed },
    { day: '2026-12-08', skipped: true, exercises: [] },
    { day: '2026-12-02', complete: true, exercises: performed },
  ] } };
  const progress = weeklyTrainingProgress(routines, today);
  assert.deepEqual(progress.rows.map(row => [row.status, row.manual]), [['ideal', false], ['minimum', false], ['missing', false]]);
  assert.equal(progress.cardio, false);
});
