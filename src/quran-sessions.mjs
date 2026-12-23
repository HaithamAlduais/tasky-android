import boundaries from './quran-boundaries.json' with { type: 'json' };
import { defaultSettings, shiftDate, timestampForMinute } from './schedule.mjs';

export const quranUnits = { verses: 'آيات', page: 'صفحة', halfPage: 'نصف صفحة', halfHizb: 'نصف حزب', quarterHizb: 'ربع حزب', quarterPage: 'ربع وجه' };
const verseCount = 6236;
const prayerOrder = { fajr: 300, dhuhr: 720, asr: 900, maghrib: 1080, isha: 1200 };
export const mainQuranSlot = 'main';
export const flexibleQuranSlot = 'flex';

const quarterLabels = {
  quarterHizb: ['', 'ربع حزب', 'نصف حزب', 'ثلاثة أرباع حزب', 'حزب'],
  quarterPage: ['', 'ربع وجه', 'نصف وجه', 'ثلاثة أرباع وجه', 'وجه'],
};
const numbers = new Intl.NumberFormat('ar-SA');

export function quranAmountLabel(unit, amount) {
  if (!Number.isFinite(amount) || amount < 1) return '';
  const label = quranUnits[unit] ?? quranUnits.verses;
  return quarterLabels[unit]?.[amount] || (amount === 1 && label !== quranUnits.verses ? label : `${numbers.format(amount)} ${label}`);
}

export function quranPortionSize(track, cursor = track.cursor, slot = track) {
  const end = Math.min(track.limit + 1, verseCount);
  const left = Math.max(0, end - cursor);
  const starts = boundaries[slot.amountUnit];
  if (!starts) return Math.min(slot.amount, left);
  if (left && (slot.amountUnit === 'quarterHizb' || slot.amountUnit === 'quarterPage')) {
    // Each new session starts at the saved ayah, then ends at the corresponding mushaf marker. Face checkpoints use the
    // native mushaf's printed positions rounded to whole ayahs. Repeated markers keep a long ayah's share of a face intact.
    const first = starts.findLastIndex(start => start <= cursor);
    return Math.max(0, Math.min(end, starts[first + slot.amount] ?? verseCount) - cursor);
  }
  let count = 0;
  let portions = slot.amount;
  for (let index = starts.findLastIndex(start => start <= cursor); index >= 0 && cursor < end && portions > 1e-9; index++) {
    const boundary = starts[index + 1] ?? verseCount;
    const width = boundary - starts[index];
    const actual = Math.min(end - cursor, boundary - cursor, Math.ceil(portions * width - 1e-9));
    count += actual;
    cursor += actual;
    portions -= actual / width;
  }
  return count;
}

export function quranSlotConfigurations(track) {
  const base = { slotId: mainQuranSlot, startsOn: track.startsOn, anchor: track.anchor, minutes: track.minutes, amount: track.amount,
    amountUnit: track.amountUnit ?? 'verses', blockId: 'quran-' + track.id,
    ...(track.portionLimits && { portionLimits: track.portionLimits }),
    ...(track.sharedPlan && !track.phase && { afterPrayer: true }) };
  const original = track.phase ? { ...base, phase: track.phase } : base;
  return [original, ...(track.sessions ?? []).map(session => ({
    ...base, anchor: session.anchor, slotId: session.id, blockId: base.blockId + '-' + session.id,
    startsOn: session.startsOn > track.startsOn ? session.startsOn : track.startsOn,
    minutes: session.minutes ?? base.minutes, amount: session.amount ?? base.amount, amountUnit: session.amountUnit ?? base.amountUnit,
    ...(session.phase && { phase: session.phase }),
  }))];
}

export const quranAssignedSlot = (entry, slotId) => (entry.slotId ?? mainQuranSlot) === (slotId ?? mainQuranSlot);

function expectedMinute({ anchor, phase, afterPrayer }, planDay) {
  if (typeof anchor === 'string') {
    const [hour, minute] = anchor.split(':').map(Number);
    return hour * 60 + minute;
  }
  const { prayer, offset = 0 } = anchor;
  const prayerStart = planDay?.prayers?.[prayer] ?? prayerOrder[prayer];
  if (phase !== 'after' && !afterPrayer) return prayerStart + offset;
  const actualEnd = planDay?.blocks?.find(block => block.prayer === prayer)?.end;
  const prayerMinutes = planDay?.prayerMinutes?.[prayer];
  const prayerEnd = Number.isFinite(prayerMinutes) ? prayerStart + prayerMinutes : actualEnd ?? prayerStart + defaultSettings.prayerMinutes[prayer];
  return prayerEnd + (phase === 'after' ? offset : 0);
}

export function timedQuranSlot(slot, date, plan) {
  const planDay = plan?.days?.find(day => day.date === date);
  const zone = planDay?.timeZone ?? plan?.days?.[0]?.timeZone;
  const around = new Set([shiftDate(date, -1), date, shiftDate(date, 1)]);
  const nearby = (plan?.days ?? []).filter(day => around.has(day.date));
  const blocked = nearby.flatMap(day => (day.deferredCues ?? [])
    .filter(cue => cue.id === slot.blockId && (cue.origin ?? day.date) === date).flatMap(cue => cue.blocked));
  const parts = nearby.flatMap(day => (day.blocks ?? [])
    .filter(block => block.kind === 'quran' && block.id === slot.blockId && (block.origin ?? day.date) === date)
    .map(block => ({
      start: timestampForMinute(day.date, block.start, day.timeZone),
      end: timestampForMinute(day.date, block.end, day.timeZone),
    })).filter(part => part.start != null && part.end != null));
  const expected = slot.phase && !planDay?.prayers ? undefined : expectedMinute(slot, planDay);
  return { ...slot, date,
    startsAt: parts.length ? Math.min(...parts.map(part => part.start)) : timestampForMinute(date, expected, zone),
    endsAt: parts.length ? Math.max(...parts.map(part => part.end)) : timestampForMinute(date, expected + slot.minutes, zone),
    scheduled: parts.length > 0,
    availableMinutes: Math.round(parts.reduce((minutes, part) => minutes + (part.end - part.start) / 60_000, 0)),
    ...(blocked.length && { blocked }),
  };
}

export function quranReadingWindow(plan, date, now, ownBlocks, desiredMinutes) {
  const day = plan?.days?.find(item => item.date === date);
  const instant = now == null ? NaN : new Date(now).getTime();
  if (!day || day.skipRoutines || !Number.isFinite(instant)) return { minutes: 0 };
  const toTime = minute => timestampForMinute(date, minute, day.timeZone);
  const dayStart = toTime(0);
  const dayEnd = toTime(1440);
  if (instant < dayStart || instant >= dayEnd) return { minutes: 0 };
  const conflicts = [...(day.blocks ?? []).filter(item => item.protected && !ownBlocks.has(item.id)), ...(day.bookings ?? [])]
    .map(item => ({ start: toTime(item.start), end: toTime(item.end) })).filter(item => item.end > instant && item.end > item.start)
    .sort((first, second) => first.start - second.start);
  const before = instant + desiredMinutes * 60_000;
  const current = conflicts.find(item => item.start <= instant);
  const gapEnd = Math.min(dayEnd, before, conflicts[0]?.start ?? Infinity);
  const minutes = current ? 0 : Math.max(0, Math.floor((gapEnd - instant) / 60_000));
  let nextAt;
  if (!minutes) {
    let start = instant;
    for (const item of conflicts) {
      if (item.start - start >= 60_000) break;
      start = Math.max(start, item.end);
    }
    if (start > instant && dayEnd - start >= 60_000) nextAt = start;
  }
  return { minutes, nextAt, until: minutes ? gapEnd : undefined };
}
