// Travel: the days away are light («مخفّف») and their prayers follow the city of travel.
import { shiftDate } from './schedule.mjs';
import { cityLocation } from './state.mjs';

const valid = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);

export function setTravel(settings, { from, until, city }) {
  if (!valid(from) || !valid(until) || until < from) throw Error('اختر يوم السفر ويوم العودة.');
  if (shiftDate(from, 60) < until) throw Error('السفر أطول من شهرين؛ غيّر المدينة من الإعداد.');
  const location = city ? cityLocation(city) : null;
  const overrides = { ...settings.overrides };
  for (let day = from; day <= until; day = shiftDate(day, 1)) {
    overrides[day] = { ...overrides[day], travel: true, reduced: true, ...(location && { location }) };
  }
  return { ...settings, overrides };
}

export function travelDays(settings, today) {
  return Object.entries(settings.overrides ?? {}).filter(([day, override]) => override?.travel && day >= today).map(([day]) => day).sort();
}

// Ending travel restores the days from today on; what has passed stays as it was.
export function endTravel(settings, today) {
  const overrides = { ...settings.overrides };
  for (const day of travelDays(settings, today)) {
    const { travel, reduced, location, ...rest } = overrides[day];
    if (Object.keys(rest).length) overrides[day] = rest; else delete overrides[day];
  }
  return { ...settings, overrides };
}
