import { clockLabel, previewBlockTimes, shiftDate, weekday } from './schedule.mjs';
import { validTaskDate } from './task-links.mjs';

const prayerOrder = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const prayerTitles = ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'];
const nightEdges = ['nightStart', 'quarter', 'half', 'thirdQuarter', 'nightEnd'];
const nightTitles = ['الربع الأول من الليل', 'الربع الثاني من الليل', 'الربع الثالث من الليل', 'الربع الرابع من الليل'];

export const periodWindows = [
  ...prayerOrder.map((prayer, index) => ({ id: `after:${prayer}`, title: `بعد صلاة ${prayerTitles[index]}`, group: 'الصلاة',
    start: { prayer, edge: 'end' }, end: prayerOrder[index + 1] ? { prayer: prayerOrder[index + 1] } : { night: 'nightEnd' } })),
  ...nightTitles.map((title, index) => ({ id: `night:${nightEdges[index]}`, title, group: 'أرباع الليل', start: { night: nightEdges[index] },
    end: { night: nightEdges[index + 1] }, startFloor: { prayer: index === 0 ? 'maghrib' : 'isha', edge: 'end' } })),
  { id: 'morning:after-fajr', title: 'صباحًا بعد صلاة الفجر', group: 'الصباح',
    start: { prayer: 'fajr', edge: 'end' }, end: { prayer: 'sunrise', offset: 15 }, endTitle: 'بعد الشروق بربع ساعة' },
  { id: 'morning:after-sunrise', title: 'بعد الشروق بربع ساعة', group: 'الصباح',
    start: { prayer: 'sunrise', offset: 15 }, end: { prayer: 'dhuhr' } },
  { id: 'night:lastThird', title: 'بداية الثلث الأخير', group: 'حدود الليل', start: { night: 'lastThird' }, end: { night: 'nightEnd' } },
];

export function periodWindowFor(key) {
  const match = periodWindows.find(item => item.id === key);
  if (match) return match;
  const prayer = key?.startsWith('before:') && key.slice('before:'.length);
  if (!prayerOrder.includes(prayer)) return null;
  const index = prayerOrder.indexOf(prayer);
  return { id: key, title: `قبل أذان ${prayerTitles[index]}`, reverse: true,
    start: { prayer, offset: -180 }, end: { prayer } };
}

export function previewWindow(date, window, settings) {
  if (!window) return null;
  const { start, end, startFloor, endNextDay } = window;
  const preview = previewBlockTimes(date, { id: ':period-window', start, end, startFloor, endNextDay, skipIfEmpty: true }, settings);
  return preview.reason ? null : preview;
}

const sameDay = (entry, date) => !entry.origin || entry.origin === date;
const overlaps = (a, b) => a.start < b.end && a.end > b.start;

export function calendarPeriodClocks(slot) {
  const { day, start, end } = slot ?? {};
  if (!validTaskDate(day) || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1440 || start >= end) return null;
  return { day, start: clockLabel(start), end: end === 1440 ? '24:00' : clockLabel(end) };
}

export function periodWeekEntries(plan, date, bounds, periodId, anchorIds, omitPeriods = [], includeClockGaps = false) {
  const selected = new Set([String(periodId), ...omitPeriods.map(String)]);
  const days = new Map(plan.days.map(day => [day.date, day]));
  const entries = [];
  for (const offset of [-1, 0, 1]) {
    const source = days.get(shiftDate(date, offset));
    if (!source) continue;
    const shift = offset * 1440;
    if (includeClockGaps && source.clockGap) {
      const gap = { start: source.clockGap.start + shift, end: source.clockGap.end + shift, type: 'clock-gap' };
      if (overlaps(gap, bounds)) entries.push(gap);
    }
    for (const block of source.blocks) {
      if (block.general || selected.has(String(block.id)) || selected.has(String(block.parentPeriodId))) continue;
      const clean = { ...block, start: block.start + shift, end: block.end + shift, type: 'period',
        link: sameDay(block, date) && (anchorIds.has(String(block.id)) || block.kind === 'habit') };
      if (overlaps(clean, bounds)) entries.push(clean);
    }
    for (const booking of source.bookings) {
      if (selected.has(String(booking.blockId))) continue;
      const clean = { ...booking, id: String(booking.taskId), start: booking.start + shift, end: booking.end + shift,
        title: booking.taskTitle || 'مهمة محجوزة', type: 'booking', kind: 'task', link: true };
      if (overlaps(clean, bounds)) entries.push(clean);
    }
  }
  entries.sort((a, b) => a.start - b.start || (a.type === b.type ? 0 : a.type === 'booking' ? -1 : 1) || b.end - a.end);
  return entries.reduce((merged, entry) => {
    const previous = merged.findLast(item => item.type === 'period' && entry.type === 'period' && item.end === entry.start &&
      item.id === entry.id && item.origin === entry.origin);
    if (previous) previous.end = entry.end;
    else merged.push(entry);
    return merged;
  }, []);
}

export function datesForPeriod(from, days) {
  const included = new Set(days);
  return Array.from({ length: 7 }, (_, index) => shiftDate(from, index)).filter(date => included.has(weekday(date)));
}

export function getPeriodConflict(proposal, entries, bounds) {
  if (proposal?.skipped) return null;
  if (!proposal || proposal.reason) return { reason: proposal?.reason ?? 'unavailable' };
  const conflict = entries.find(entry => overlaps(proposal, entry));
  if (conflict) return { reason: 'overlap', other: conflict };
  if (proposal.start < bounds.start || proposal.end > bounds.end) return { reason: 'window' };
  return null;
}

export function relativePeriodAnchor({ window, reference, position, duration, offset, bounds }) {
  if (reference?.type === 'period') return { period: reference.id, edge: position === 'before' ? 'start' : 'end',
    offset: position === 'before' ? -offset - duration : offset };
  if (reference?.type === 'booking') {
    const start = position === 'before' ? reference.start - offset - duration : reference.end + offset;
    return bounds ? { ...window.start, offset: start - bounds.start + (window.start.offset ?? 0) } : undefined;
  }
  if (window.reverse) return { ...window.end, offset: -offset - duration };
  return { ...window.start, offset: (window.start.offset ?? 0) + offset };
}
