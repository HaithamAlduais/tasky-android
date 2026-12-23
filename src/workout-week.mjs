import { shiftRoutineDate, validRoutineDate } from './routines.mjs';

// Weekly model (requirement D, audit 42): two full-body days and one running day.
// Each session has an ideal duration and a "No Zero" minimum that still counts.
export const workoutKinds = { strength: 'جسم كامل', cardio: 'جري/كارديو' };
export const defaultWeeklyTraining = Object.freeze({
  sessions: Object.freeze([
    Object.freeze({ id: 'full-a', kind: 'strength', title: 'جسم كامل أ', idealMinutes: 60, minimumMinutes: 15 }),
    Object.freeze({ id: 'full-b', kind: 'strength', title: 'جسم كامل ب', idealMinutes: 60, minimumMinutes: 15 }),
    Object.freeze({ id: 'run', kind: 'cardio', title: 'جري', idealMinutes: 30, minimumMinutes: 10 }),
  ]),
});
export const sessionStatusLabels = { ideal: 'مثالي', minimum: 'الحد الأدنى', short: 'أقل من الحد الأدنى', missing: 'لم يُسجّل' };

const whole = (value, min, max) => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return Number.isInteger(number) && number >= min && number <= max ? number : undefined;
};
const weekday = day => new Date(`${day}T12:00:00Z`).getUTCDay();

export function weeklyTrainingModel(routines) {
  const sessions = routines?.trainingWeek?.sessions;
  const logs = Array.isArray(routines?.trainingWeek?.logs) ? routines.trainingWeek.logs : [];
  return { sessions: Array.isArray(sessions) && sessions.length ? sessions : defaultWeeklyTraining.sessions, logs };
}

/** Changes ideal/minimum minutes of the fixed sessions. Throws an Arabic message on bad input. */
export function saveWeeklyTraining(routines, draft) {
  const model = weeklyTrainingModel(routines);
  const sessions = model.sessions.map(session => {
    const change = draft?.[session.id];
    if (!change) return session;
    const idealMinutes = whole(change.idealMinutes, 1, 360);
    const minimumMinutes = whole(change.minimumMinutes, 1, 360);
    if (!idealMinutes || !minimumMinutes || minimumMinutes > idealMinutes) {
      throw Error('اجعل الحد الأدنى دقيقة على الأقل ولا يتجاوز المدة المثالية.');
    }
    return { ...session, idealMinutes, minimumMinutes };
  });
  return { ...routines, trainingWeek: { ...routines?.trainingWeek, sessions, logs: model.logs } };
}

/** Logs one session by hand. Hand-entered logs are marked `source: 'manual'`. */
export function recordWorkoutSession(routines, { day, today, sessionId, minutes, distanceKm, logId }) {
  if (!validRoutineDate(day) || !validRoutineDate(today) || day > today) throw Error('اختر اليوم أو تاريخًا سابقًا.');
  const model = weeklyTrainingModel(routines);
  const session = model.sessions.find(item => item.id === sessionId);
  if (!session) throw Error('اختر حصة من الأسبوع.');
  const duration = whole(minutes, 1, 600);
  if (!duration) throw Error('أدخل المدة بالدقائق.');
  let distance;
  if (distanceKm != null && String(distanceKm).trim() !== '') {
    distance = Number(distanceKm);
    if (session.kind !== 'cardio' || !Number.isFinite(distance) || distance <= 0 || distance > 200) throw Error('تحقّق من المسافة.');
    distance = Math.round(distance * 100) / 100;
  }
  const logs = model.logs.filter(log => !(log.day === day && log.sessionId === sessionId));
  const entry = { id: logId ?? `${day}:${sessionId}`, day, sessionId, minutes: duration, ...(distance && { distanceKm: distance }), source: 'manual' };
  return { ...routines, trainingWeek: { ...routines?.trainingWeek, sessions: model.sessions, logs: [...logs, entry] } };
}

export function removeWorkoutSession(routines, day, sessionId) {
  const logs = (routines?.trainingWeek?.logs ?? []).filter(log => !(log.day === day && log.sessionId === sessionId));
  return { ...routines, trainingWeek: { ...routines?.trainingWeek, logs } };
}

export function trainingWeekStart(today, weekStart = 6) {
  return shiftRoutineDate(today, -((weekday(today) - weekStart + 7) % 7));
}

const statusFor = (session, minutes) => minutes >= session.idealMinutes ? 'ideal' :
  minutes >= session.minimumMinutes ? 'minimum' : minutes > 0 ? 'short' : 'missing';

/**
 * This week's state of each session. Finished gym sessions from the existing workout flow
 * (`routines.training.logs`) fill the full-body slots in order; they are not hand-entered.
 */
export function weeklyTrainingProgress(routines, today, weekStart = 6) {
  const model = weeklyTrainingModel(routines);
  const start = trainingWeekStart(today, weekStart);
  const end = shiftRoutineDate(start, 6);
  const inWeek = day => validRoutineDate(day) && day >= start && day <= end && day <= today;
  const manual = model.logs.filter(log => inWeek(log.day)).toSorted((first, second) => first.day.localeCompare(second.day));
  const gym = (routines?.training?.logs ?? []).filter(log => inWeek(log.day) && !log.skipped && (log.complete || log.closed) &&
    log.exercises?.some(row => (row.performed ?? 0) > 0)).sort((first, second) => first.day.localeCompare(second.day));
  let gymIndex = 0;
  const rows = model.sessions.map(session => {
    const log = manual.findLast(item => item.sessionId === session.id);
    if (log) return { session, log, minutes: log.minutes, status: statusFor(session, log.minutes), manual: true };
    if (session.kind === 'strength' && gym[gymIndex]) {
      const workout = gym[gymIndex++];
      return { session, workout, status: workout.complete ? 'ideal' : 'minimum', manual: false };
    }
    return { session, status: 'missing', minutes: 0, manual: false };
  });
  const done = rows.filter(row => row.status === 'ideal' || row.status === 'minimum').length;
  return { start, end, rows, done, target: rows.length, cardio: rows.some(row => row.session.kind === 'cardio' && row.status !== 'missing' && row.status !== 'short') };
}
