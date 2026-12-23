import { shiftDate, weekStartFor } from './schedule.mjs';

const atNoon = day => new Date(`${day}T12:00:00Z`);
const dayMilliseconds = 86_400_000;
const monthTitle = new Intl.DateTimeFormat('ar-SA', { calendar: 'gregory', timeZone: 'UTC', month: 'long', year: 'numeric' });

function lunarFormatter(locale, options) {
  try {
    const formatter = new Intl.DateTimeFormat(locale, { ...options, calendar: 'islamic-umalqura', timeZone: 'UTC' });
    return formatter.resolvedOptions().calendar === 'islamic-umalqura' ? formatter : null;
  } catch {
    return null;
  }
}

const lunarNumbers = lunarFormatter('en', { day: 'numeric', month: 'numeric', year: 'numeric' });
const lunarFull = lunarFormatter('ar-SA', { day: 'numeric', month: 'long', year: 'numeric', era: 'short' });
const lunarShort = lunarFormatter('ar-SA', { day: 'numeric', month: 'long' });
const lunarMonth = lunarFormatter('ar-SA', { month: 'long' });

export function lunarDate(day) {
  const result = {};
  const date = atNoon(day);
  if (!lunarNumbers || !Number.isFinite(date.getTime())) return result;
  for (const { type, value } of lunarNumbers.formatToParts(date)) {
    if (type === 'day' || type === 'month' || type === 'year') result[type] = Number(value);
  }
  return result;
}

export function hijriLabel(day, compact = false) {
  const date = atNoon(day);
  return Number.isFinite(date.getTime()) ? (compact ? lunarShort : lunarFull)?.format(date) ?? '' : '';
}

export const monthCalendarLabel = day => monthTitle.format(atNoon(day));

export function shiftMonth(day, amount) {
  const result = atNoon(day);
  const dayOfMonth = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + amount + 1, 0);
  result.setUTCDate(Math.min(dayOfMonth, result.getUTCDate()));
  return result.toISOString().slice(0, 10);
}

export function monthCalendarRange(day, weekStart) {
  const first = `${day.slice(0, 7)}-01`;
  const last = shiftDate(shiftMonth(first, 1), -1);
  const start = weekStartFor(first, weekStart);
  const lastWeek = weekStartFor(last, weekStart);
  const length = Math.round((atNoon(lastWeek) - atNoon(start)) / dayMilliseconds) + 7;
  return { start, first, last, days: Array.from({ length }, (_, index) => shiftDate(start, index)) };
}

export function hijriMonthsLabel(first, last) {
  if (!lunarMonth) return '';
  const start = lunarMonth.format(atNoon(first));
  const end = lunarMonth.format(atNoon(last));
  return start === end ? start : `${start} / ${end}`;
}
