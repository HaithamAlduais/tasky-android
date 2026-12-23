import { planningProfile } from './profile.mjs';
import { buildPlan, builtInEveningPeriod, nightSixthsBoundaries, planDisplacements } from './schedule.mjs';
import { localDay } from './state.mjs';
import { validTaskDate } from './task-links.mjs';

function minutesByPeriod(day) {
  const periods = new Map();
  for (const block of day.blocks) {
    if (block.general || block.nightPhase || block.kind === 'muhasaba' || builtInEveningPeriod(block)) continue;
    const key = `${block.id}:${block.origin}`;
    const current = periods.get(key);
    periods.set(key, { title: block.title, minutes: (current?.minutes ?? 0) + block.end - block.start });
  }
  return periods;
}

export function changeNightTemplate(state, enabled, now) {
  if (validTaskDate(state.settings.nightSixthsFrom) === enabled) return state;
  const today = localDay(state.settings, now);
  if (enabled && !nightSixthsBoundaries(today, state.settings)) throw Error('حدّد المدينة لحساب الليل بين المغرب والفجر.');
  const settings = { ...state.settings };
  if (enabled) settings.nightSixthsFrom = today;
  else settings.nightSixthsFrom = false;
  const next = { ...state, settings };
  const options = { now, from: today, days: 31, deadlineForecast: false };
  const before = buildPlan(planningProfile(state, today), options);
  const after = buildPlan(planningProfile(next, today), options);
  const displaced = planDisplacements(state.tasks, before, after, undefined, { protectFlexible: true })[0];
  if (displaced) throw Error(`راجع حجز «${displaced.task.title}» قبل تغيير قالب الليل.`);
  const afterByDate = new Map(after.days.map(day => [day.date, minutesByPeriod(day)]));
  for (const day of before.days) {
    const periods = afterByDate.get(day.date);
    for (const [key, { title, minutes }] of minutesByPeriod(day)) {
      if ((periods.get(key)?.minutes ?? 0) < minutes) throw Error(`يتداخل قالب الليل مع «${title}». راجع هذه الفترة أولًا.`);
    }
  }
  return next;
}
