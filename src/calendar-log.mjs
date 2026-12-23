import { validRoutineDate } from './routines.mjs';
import { weeklyTrainingProgress } from './workout-week.mjs';

// Logging that happens by tapping a block in the calendar («تسجيل»). Pure helpers; stored data stays in
// the same places the old «حياتي» pages used, plus a small learning log for the after-Fajr learning mornings.

export function learningFor(profile, day) {
  const record = validRoutineDate(day) && profile?.routines?.learningLog?.[day];
  return record && typeof record === 'object' ? record : null;
}

/** «طلب العلم» morning: done flag plus optional minutes. Clearing removes the day's record. */
export function recordLearning(profile, day, today, { done, minutes } = {}) {
  if (!validRoutineDate(day) || !validRoutineDate(today) || day > today) throw Error('اختر اليوم أو تاريخًا سابقًا.');
  const learningLog = { ...profile.routines?.learningLog };
  if (!done) delete learningLog[day];
  else {
    const value = minutes == null || String(minutes).trim() === '' ? undefined : Number(minutes);
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > 600)) throw Error('أدخل الدقائق بين ١ و٦٠٠.');
    learningLog[day] = { done: true, ...(value && { minutes: value }) };
  }
  return { ...profile, routines: { ...profile.routines, learningLog } };
}

/**
 * Which weekly session a training morning stands for: «تمرين: جري» → the run, otherwise the first
 * full-body session logged that day, else the first not done yet this week (or the last one, so a repeat still logs somewhere sensible).
 */
export function morningSession(profile, block, today, weekStart = 6) {
  const { rows } = weeklyTrainingProgress(profile?.routines, today, weekStart);
  const kind = /جري/.test(block?.title ?? '') ? 'cardio' : 'strength';
  const matching = rows.filter(row => row.session.kind === kind);
  return matching.find(row => row.log?.day === today) ??
    matching.find(row => row.status === 'missing' || row.status === 'short') ?? matching.at(-1) ?? null;
}
