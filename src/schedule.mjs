import { religionCategoryId, religionWindows, religiousGoalIds } from './religion.mjs';
import { isRamadan, matchesHijri } from './hijri.mjs';
import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from 'adhan';
import { categoriesForTask, linksForTask, milestoneDateBounds, taskGoalWindow } from './task-links.mjs';
import { acceptsOrdinaryTaskOn, normalizeRecoveryDays } from './recovery-days.mjs';
import { compareTaskImportance, validImportance } from './task-priority.mjs';

export { milestoneDateBounds } from './task-links.mjs';

const dayMinutes = 1440;
const minuteMs = 60_000;
const dayMs = dayMinutes * minuteMs;
const horizonDays = 90;
const maxDays = 366;
const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const prayerNames = { fajr: 'صلاة الفجر', dhuhr: 'صلاة الظهر', asr: 'صلاة العصر', maghrib: 'صلاة المغرب', isha: 'صلاة العشاء' };
export const prayerMethods = ['UmmAlQura', 'MuslimWorldLeague', 'Egyptian', 'Karachi', 'Dubai', 'MoonsightingCommittee', 'NorthAmerica', 'Singapore', 'Turkey', 'Kuwait', 'Qatar'];
const protectedKinds = new Set(['prayer', 'sleep', 'family', 'meal', 'commute', 'quran', 'training', 'habit', 'muhasaba', 'taraweeh']);
const routineKinds = new Set(['quran', 'training', 'habit', 'muhasaba']);
const reserveKinds = new Set(['family', 'work', 'study', 'free', 'other']);
const formatters = new Map();
const nightFractions = { nightStart: 0, quarter: 0.25, half: 0.5, lastThird: 2 / 3, thirdQuarter: 0.75, lastSixth: 5 / 6, nightEnd: 1 };

export function builtInEveningPeriod(block) {
  const start = block.startAnchor ?? block.start;
  const end = block.endAnchor ?? block.end;
  if (block.id === 'android-sleep') return block.kind === 'sleep' && start?.night === 'half' && end?.prayer === 'fajr';
  if (block.kind !== 'family') return false;
  if (block.id === 'android-evening') return start?.prayer === 'maghrib' && end?.prayer === 'isha';
  if (block.id === 'android-first-quarter') return start?.prayer === 'isha' && end?.night === 'quarter';
  return block.id === 'android-second-quarter' && start?.night === 'quarter' && end?.night === 'half';
}

function usesNightSixths(date, config) {
  return validDate(config.nightSixthsFrom) && date >= config.nightSixthsFrom;
}

export const defaultMuhasaba = Object.freeze({ enabled: false, beforeFajr: 45, minutes: 10 });
export const automaticMuhasaba = Object.freeze({ enabled: true, beforeFajr: 60, minutes: 60 });
// Adhan → iqamah is Quran time; then about twenty minutes for the prayer and its adhkar.
export const iqamahMinutes = Object.freeze({ fajr: 25, dhuhr: 20, asr: 20, maghrib: 10, isha: 20 });
export const dailySleepMinutes = 7 * 60;
const maxQailula = 60;
export const automaticPrayerMinutes = Object.freeze(Object.fromEntries(prayers.map(prayer => [prayer, iqamahMinutes[prayer] + 20])));

export const defaultSettings = Object.freeze({
  weekStart: 6,
  workDays: Object.freeze([0, 1, 2, 3, 4]),
  location: null,
  prayerMinutes: Object.freeze({ fajr: 20, dhuhr: 20, asr: 20, maghrib: 15, isha: 20 }),
  schedules: Object.freeze({ work: Object.freeze([]), rest: Object.freeze([]) }),
  overrides: Object.freeze({}),
});

function numeric(value, fallback = 0) {
  if (value === '' || value == null || !Number.isFinite(Number(value))) return fallback;
  return Math.trunc(Number(value));
}

function bounded(value, lower, upper, fallback) {
  return Math.max(lower, Math.min(upper, numeric(value, fallback)));
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const startStamp = day => Date.parse(`${day}T00:00:00Z`);
const daysBetween = (first, second) => Math.round((startStamp(second) - startStamp(first)) / dayMs);

export function shiftDate(day, amount) {
  return new Date(startStamp(day) + amount * dayMs).toISOString().slice(0, 10);
}

export const weekday = day => new Date(startStamp(day)).getUTCDay();

export function weekStartFor(date, first = defaultSettings.weekStart) {
  return shiftDate(date, -((weekday(date) - bounded(first, 0, 6, defaultSettings.weekStart) + 7) % 7));
}

function wallFormatter(zone) {
  const target = zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (formatters.has(target)) return formatters.get(target);
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: target, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      numberingSystem: 'latn', calendar: 'gregory', hourCycle: 'h23',
    });
    if (formatters.size >= 48) formatters.delete(formatters.keys().next().value);
    formatters.set(target, formatter);
    return formatter;
  } catch (error) {
    if (!(error instanceof RangeError) || target === 'UTC') throw error;
    return wallFormatter('UTC');
  }
}

function wallParts(date, zone) {
  const parts = {};
  for (const { type, value } of wallFormatter(zone).formatToParts(date)) parts[type] = value;
  return { date: `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function todayKey(date = new Date(), zone) {
  return wallParts(date instanceof Date ? date : new Date(date), zone).date;
}

function calendarZone(settings) {
  return settings?.location?.timeZone || settings?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function scheduleClock(settings, now, homeZone = calendarZone(settings)) {
  const date = now instanceof Date ? now : new Date(now);
  const home = wallParts(date, homeZone);
  const overrideZone = settings?.overrides?.[home.date]?.location?.timeZone;
  return overrideZone ? wallParts(date, overrideZone) : home;
}

export function scheduleToday(settings, now = new Date()) {
  return scheduleClock(settings, now).date;
}

export function clockLabel(value) {
  const minutes = ((numeric(value) % dayMinutes) + dayMinutes) % dayMinutes;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function timestampForMinute(day, minute, timeZone) {
  if (!validDate(day) || typeof minute !== 'number' || !Number.isFinite(minute)) return null;
  const wall = startStamp(day) + Math.trunc(minute) * minuteMs;
  let estimate = wall;
  const tried = new Set();
  for (let step = 0; step < 5 && !tried.has(estimate); step += 1) {
    tried.add(estimate);
    const actual = wallParts(new Date(estimate), timeZone);
    const delta = wall - (startStamp(actual.date) + actual.minute * minuteMs);
    if (delta === 0) return estimate;
    estimate += delta;
  }
  return null;
}

export function prayerTimesForDay(day, location) {
  if (!validDate(day) || !location || location.latitude === '' || location.longitude === '' || location.latitude == null || location.longitude == null) return null;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const method = prayerMethods.includes(location.method) ? location.method : 'MuslimWorldLeague';
  const params = CalculationMethod[method]();
  params.madhab = location.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  const keys = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  for (const key of keys) params.adjustments[key] += bounded(location.adjustments?.[key], -120, 120, 0);
  const [year, month, date] = day.split('-').map(Number);
  const input = new Date(2000, 0, 1, 12);
  input.setFullYear(year, month - 1, date);
  const times = new PrayerTimes(new Coordinates(latitude, longitude), input, params);
  if (keys.some(key => !Number.isFinite(times[key].getTime()))) return null;
  return Object.fromEntries(keys.map(key => {
    const local = wallParts(times[key], location.timeZone);
    return [key, daysBetween(day, local.date) * dayMinutes + local.minute];
  }));
}

function clockMinute(value) {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 || (hour === 24 && minute === 0) ? hour * 60 + minute : undefined;
}

function anchorMinute(anchor, times) {
  if (typeof anchor === 'number') return anchor >= 0 && anchor <= dayMinutes ? Math.trunc(anchor) : undefined;
  if (typeof anchor === 'string') return clockMinute(anchor);
  const value = times?.[anchor?.prayer];
  return Number.isFinite(value) ? value + bounded(anchor.offset, -720, 720, 0) : undefined;
}

function overnight(block) {
  if (block.overnight || block.kind === 'sleep') return true;
  if (typeof block.start !== 'object' && typeof block.end !== 'object') return true;
  const index = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  return index.includes(block.start?.prayer) && index.includes(block.end?.prayer) &&
    index.indexOf(block.start.prayer) >= 4 && index.indexOf(block.end.prayer) <= 1;
}

function appliesOn(block, day) {
  return (!validDate(block.startsOn) || day >= block.startsOn) && (!validDate(block.endsOn) || day <= block.endsOn) &&
    (!Array.isArray(block.days) || block.days.includes(weekday(day))) && !block.omitDays?.includes(day);
}

export function configuredPeriodsForDay(settings, day) {
  const override = settings.overrides?.[day];
  const workDays = Array.isArray(settings.workDays) ? settings.workDays : defaultSettings.workDays;
  const type = override?.type || (workDays.includes(weekday(day)) ? 'work' : 'rest');
  return (override?.blocks ?? settings.schedules?.[type] ?? []).filter(block => block?.id != null && appliesOn(block, day));
}

export const periodReferences = block => [...new Set([block?.start, block?.duration ? null : block?.end, block?.startFloor,
  ...Object.values(block?.weekdayAnchors ?? {})].filter(anchor => anchor?.period != null).map(anchor => String(anchor.period)))];

export function linkedPeriods(settings, periodId, date) {
  const periodLists = date ? [settings.overrides?.[date]?.blocks ?? []] :
    [...Object.values(settings.schedules ?? {}), ...Object.values(settings.overrides ?? {}).map(day => day.blocks ?? [])];
  return [...new Map(periodLists.flat().filter(block => block && (!date || appliesOn(block, date)) && periodReferences(block).includes(String(periodId)))
    .map(block => [String(block.id), block])).values()];
}

function blockLevel({ kind, reserveWorkWindow, prayerPhase, parentLevel, automaticMorning }) {
  if (automaticMorning) return 5;
  if (parentLevel != null) return Math.max(0.25, parentLevel - 0.1);
  if (kind === 'prayer') return 0;
  if (kind === 'muhasaba') return 0.5;
  if (kind === 'sleep') return 1;
  if (kind === 'quran' && prayerPhase) return 1.5;
  if (routineKinds.has(kind)) return 3;
  if (kind === 'work') return reserveWorkWindow ? 2 : 3.5;
  return protectedKinds.has(kind) ? 2 : 4;
}

function sortedDates(from, count) {
  return Array.from({ length: count }, (_, index) => shiftDate(from, index));
}

function subtract(interval, start, end) {
  if (start >= interval.end || end <= interval.start) return [interval];
  const pieces = [];
  if (interval.start < start) pieces.push({ ...interval, end: start });
  if (end < interval.end) pieces.push({ ...interval, start: end });
  return pieces;
}

function dayClockGap(date, zone) {
  const start = timestampForMinute(date, 0, zone);
  const end = timestampForMinute(date, dayMinutes, zone);
  if (start == null || end == null) return null;
  const skipped = dayMinutes - (end - start) / minuteMs;
  if (skipped <= 0) return null;
  let before = 0;
  let after = dayMinutes - skipped;
  while (after - before > 1) {
    const middle = (before + after) >>> 1;
    if (wallParts(new Date(start + middle * minuteMs), zone).minute === middle) before = middle;
    else after = middle;
  }
  return { start: after, end: after + skipped };
}

function calendarFor(state) {
  // Night quarters only open for booking when relationship follow-ups are waiting for them.
  const nightBookable = (state.categories ?? []).some(category => String(category.id) === nightCategoryIds.first);
  const religionBookable = (state.categories ?? []).some(category => String(category.id) === religionCategoryId);
  const config = state.settings ?? {};
  const recoveryDays = new Set(normalizeRecoveryDays(config.recoveryDays));
  const baseZone = calendarZone(config);
  const rawByDay = new Map();
  const prayerByDay = new Map();

  function dayConfig(day) {
    const override = (config.overrides ?? {})[day] ?? {};
    const workDays = Array.isArray(config.workDays) ? config.workDays : defaultSettings.workDays;
    const type = override.type || (workDays.includes(weekday(day)) ? 'work' : 'rest');
    const location = override.location ?? config.location;
    return { override, location, type, zone: location?.timeZone || baseZone };
  }

  function prayersAt(day, location) {
    if (!prayerByDay.has(day)) prayerByDay.set(day, prayerTimesForDay(day, location ?? dayConfig(day).location));
    return prayerByDay.get(day);
  }

  function configuredAt(date) {
    return configuredPeriodsForDay(config, date);
  }

  function schedulesMorning(date) {
    return validDate(config.automaticMorningFrom) && date >= config.automaticMorningFrom;
  }

  function nightMoments(date) {
    const tomorrow = shiftDate(date, 1);
    const sunset = timestampForMinute(date, prayersAt(date)?.maghrib, dayConfig(date).zone);
    const dawn = timestampForMinute(tomorrow, prayersAt(tomorrow)?.fajr, dayConfig(tomorrow).zone);
    return sunset != null && dawn != null && dawn > sunset ? { sunset, dawn } : null;
  }

  function minuteFor(date, anchor, durations) {
    if (typeof anchor !== 'object' || !anchor) return anchorMinute(anchor);
    const times = prayersAt(date);
    const fraction = Object.hasOwn(nightFractions, anchor.night) ? nightFractions[anchor.night] : null;
    if (fraction == null) {
      const minute = anchorMinute(anchor, times);
      return minute != null && anchor.edge === 'end' && prayers.includes(anchor.prayer)
        ? minute + (durations ?? prayerDurations(date, dayConfig(date).override))[anchor.prayer] : minute;
    }
    const night = nightMoments(anchor.previousNight === true ? shiftDate(date, -1) : date);
    if (!night) return undefined;
    const { zone } = dayConfig(date);
    const { sunset, dawn } = night;
    const local = wallParts(new Date(Math.round((sunset + (dawn - sunset) * fraction) / minuteMs) * minuteMs), zone);
    return daysBetween(date, local.date) * dayMinutes + local.minute + bounded(anchor.offset, -720, 720, 0);
  }

  function prayerDurations(date, override) {
    const values = config.automaticSchedule ? automaticPrayerMinutes :
      { ...defaultSettings.prayerMinutes, ...config.prayerMinutes, ...override.prayerMinutes };
    const times = prayersAt(date);
    const nextFajr = times && prayersAt(shiftDate(date, 1))?.fajr;
    return Object.fromEntries(prayers.map((key, index) => {
      const next = prayers[index + 1] ? times?.[prayers[index + 1]] : nextFajr + dayMinutes;
      const limit = Number.isFinite(next) && Number.isFinite(times?.[key]) ? Math.min(180, Math.max(1, next - times[key])) : 180;
      return [key, bounded(values[key], 1, limit, defaultSettings.prayerMinutes[key])];
    }));
  }

  function blockTimes(date, block, durations, resolveAnchor) {
    let startAnchor = block.weekdayAnchors?.[weekday(date)] ?? block.start;
    const prayer = startAnchor?.prayer;
    if (prayers.includes(prayer) && block.kind === 'quran' && (block.prayerPhase === 'after' || block.afterPrayer)) {
      startAnchor = { ...startAnchor, edge: 'end', offset: block.prayerPhase === 'after' ? bounded(startAnchor.offset, 0, 180, 0) : 0 };
    }
    if (prayers.includes(prayer) && block.kind === 'habit' && block.afterPrayer) {
      startAnchor = { ...startAnchor, edge: 'end' };
    }
    const primary = resolveAnchor(startAnchor);
    const floor = block.startFloor ? resolveAnchor(block.startFloor) : undefined;
    const start = block.startFloor ? (Number.isFinite(primary) && Number.isFinite(floor) ? Math.max(primary, floor) : undefined) : primary;
    const duration = bounded(block.duration, 0, dayMinutes, 0);
    if (duration && start != null) return { start, end: start + duration, startAnchor };
    let end = resolveAnchor(block.end);
    if (block.end?.period == null && (block.endNextDay === true || (start != null && end != null && end < start && overnight(block)))) {
      const next = minuteFor(shiftDate(date, 1), block.end);
      end = next == null ? undefined : next + dayMinutes;
    }
    return { start, end, startAnchor };
  }

  function periodTiming(date, configured, durations, routines) {
    const periods = new Map([...routines, ...configured].map(block => [String(block.id), block]));
    const memo = new Map();
    const visiting = new Set();
    function timing(block) {
      if (memo.has(block)) return memo.get(block);
      if (visiting.has(block)) return { reason: 'period-cycle' };
      visiting.add(block);
      let reason;
      const resolveAnchor = anchor => {
        if (anchor?.period == null) return minuteFor(date, anchor, durations);
        const reference = periods.get(String(anchor.period));
        const parent = reference ? timing(reference) : null;
        if (parent?.reason === 'period-cycle') reason = 'period-cycle';
        if (!parent || parent.reason || parent.start == null || parent.end == null || parent.end <= parent.start) {
          const absent = !parent || parent.reason === 'linked-period-inactive';
          reason ??= absent && block.followPeriodDays ? 'linked-period-inactive' : 'linked-period-unavailable';
          return undefined;
        }
        const edge = anchor.edge === 'end' ? parent.end : parent.start;
        return edge + bounded(anchor.offset, -720, 720, 0);
      };
      let boundaries;
      if (block.kind === 'habit' && block.periodId != null) {
        const reference = periods.get(String(block.periodId));
        const parent = reference ? timing(reference) : null;
        const after = block.periodEdge === 'end';
        const start = (after ? parent?.end : parent?.start) + bounded(block.periodOffset, 0, dayMinutes, 0);
        const end = start + bounded(block.duration, 0, dayMinutes, 0);
        if (parent?.reason === 'period-cycle') reason = 'period-cycle';
        else if (!parent || parent.reason || !(parent.end > parent.start) || !Number.isFinite(start) || (!after && end > parent.end)) {
          reason = 'linked-period-inactive';
        }
        boundaries = { start, end, startAnchor: parent?.startAnchor };
      } else boundaries = blockTimes(date, block, durations, resolveAnchor);
      visiting.delete(block);
      const { start, end } = boundaries;
      if (start < -dayMinutes || end > dayMinutes * 2 || end - start > dayMinutes) reason ??= 'invalid-block';
      const result = reason ? { ...boundaries, reason } : boundaries;
      memo.set(block, result);
      return result;
    }
    return { periods, timing };
  }

  function withNight(date, configured, override, location) {
    const fixed = config.automaticSchedule;
    const previous = shiftDate(date, -1);
    const sunsetTemplate = usesNightSixths(date, config) && nightMoments(date);
    const qiyamTemplate = usesNightSixths(previous, config) && nightMoments(previous);
    const periods = sunsetTemplate ? [
      ...(config.familyQuarters ? [
        {id:'immediate-family',title:'أسرتي',kind:'family',nightPhase:'relationships',categoryIds:[nightCategoryIds.first],start:{night:'nightStart'},end:{night:'quarter'}},
        {id:'extended-family',title:'عائلتي وعلاقاتي',kind:'family',nightPhase:'relationships',categoryIds:[nightCategoryIds.second],start:{night:'quarter'},end:{night:'half'}},
      ] : [
      // The first half of the night is one period for relationships and rest; people the user adds are booked inside it.
      { id: 'night-sixths-relationships', title: 'العلاقات والراحة', kind: 'family', nightPhase: 'relationships',
        categoryIds: nightBookable ? [nightCategoryIds.first, nightCategoryIds.second] : [], start: { night: 'nightStart' }, end: { night: 'half' } },
      ]),
      { id: 'night-sixths-sleep', title: 'النوم', kind: 'sleep', nightPhase: 'sleep',
        start: { night: 'half' }, end: { night: 'lastSixth' } },
      ...configured.filter(period => !builtInEveningPeriod(period)),
    ] : configured;
    if (!location || (!qiyamTemplate && !fixed && (override.skipRoutines || !config.muhasaba?.enabled))) return periods;
    const legacy = (fixed || qiyamTemplate) && periods.find(period => period.id === 'android-qiyam');
    const id = legacy?.id ?? 'muhasaba';
    if (qiyamTemplate) return [
      { id, title: 'القيام والمحاسبة', kind: 'muhasaba', nightPhase: 'qiyam',
        start: { night: 'lastSixth', previousNight: true }, end: { prayer: 'fajr' } },
      ...periods.filter(period => period.id !== id),
    ];
    const muhasaba = fixed ? automaticMuhasaba : config.muhasaba;
    const beforeFajr = bounded(muhasaba.beforeFajr, 5, 180, defaultMuhasaba.beforeFajr);
    const reflection = { id, title: 'محاسبة القيام', kind: 'muhasaba', start: { prayer: 'fajr', offset: -beforeFajr },
      duration: bounded(muhasaba.minutes, 5, fixed ? beforeFajr : Math.min(30, beforeFajr), defaultMuhasaba.minutes) };
    return [reflection, ...periods.filter(period => period.id !== id)];
  }

  // Seven hours of sleep a day. The night gives what lies between its middle and its last sixth; the app books
  // the rest only where sleep is allowed: the qailula after Dhuhr, then after sunrise. Never Fajr → sunrise,
  // after Asr, or Maghrib → Isha.
  function daytimeSleep(date, times) {
    const previous = shiftDate(date, -1);
    if (!usesNightSixths(previous, config)) return [];
    const night = minuteFor(previous, { night: 'lastSixth' }) - minuteFor(previous, { night: 'half' });
    if (!Number.isFinite(night)) return [];
    const missing = Math.max(0, dailySleepMinutes - night);
    const qailula = Math.min(missing, maxQailula, Math.max(0, times.asr - (times.dhuhr + automaticPrayerMinutes.dhuhr) - 30));
    const morning = Math.min(missing - qailula, Math.max(0, times.dhuhr - (times.sunrise + 15) - 30));
    return [
      ...(morning >= 15 ? [{ id: 'automatic-sleep-morning', title: 'نوم بعد الشروق', kind: 'sleep', dailySleep: true, nightSleep: night,
        start: { prayer: 'sunrise', offset: 15 }, duration: morning }] : []),
      ...(qailula >= 15 ? [{ id: 'automatic-sleep-qailula', title: 'القيلولة', kind: 'sleep', dailySleep: true, nightSleep: night,
        start: { prayer: 'dhuhr', edge: 'end' }, duration: qailula }] : []),
    ];
  }

  function configuredWithDefaults(date, override, location) {
    const configured = withNight(date, configuredAt(date), override, location);
    const times = prayersAt(date, location);
    if (!schedulesMorning(date) || override.skipRoutines || override.closed || !times ||
        !Number.isFinite(times.sunrise) || !Number.isFinite(times.fajr)) return configured;
    // Fajr → sunrise+15 rotates: تمرين، أدب، علم شرعي. Training days cycle full body, full body, run.
    const offset = daysBetween(config.automaticMorningFrom, date);
    const turn = ((offset % 3) + 3) % 3;
    const session = ['full', 'full', 'run'][Math.floor(offset / 3) % 3];
    const morning = [
      { id: 'automatic-morning-training', title: session === 'run' ? 'تمرين: جري' : 'تمرين: جسم كامل', kind: 'training' },
      { id: 'automatic-morning-adab', title: 'أدب', kind: 'study' },
      { id: 'automatic-morning-study', title: 'علم شرعي', kind: 'study', ...(religionBookable && { categoryIds: [religionCategoryId] }) },
    ][turn];
    // Ramadan: taraweeh after Isha is kept like a prayer.
    const ramadan = isRamadan(date) ? [{ id: 'ramadan-taraweeh', title: 'التراويح', kind: 'taraweeh',
      start: { prayer: 'isha', edge: 'end' }, duration: 60 }] : [];
    return [...configured, ...ramadan, ...daytimeSleep(date, times), {
      ...morning,
      start: { prayer: 'fajr', edge: 'end' }, end: { prayer: 'sunrise', offset: 15 },
      automaticMorning: true, alarm: false, skipIfEmpty: true,
    }];
  }

  function previewTimes(date, block) {
    const { override, location } = dayConfig(date);
    const configured = configuredWithDefaults(date, override, location).filter(entry => String(entry.id) !== String(block.id));
    const routines = override.skipRoutines ? [] : (state.routineBlocks ?? []).filter(entry => entry?.id != null && appliesOn(entry, date));
    return periodTiming(date, [...configured, block], undefined, routines).timing(block);
  }

  function originalBlocks(date) {
    if (rawByDay.has(date)) return rawByDay.get(date);
    const { override, location } = dayConfig(date);
    const times = prayersAt(date, location);
    const durations = prayerDurations(date, override);
    const configured = configuredWithDefaults(date, override, location);
    if(typeof state.morningForDay==='function' && !override.closed && !override.skipRoutines && !override.blocks){
      configured.push(state.morningForDay(date));
    }
    const routines = override.skipRoutines ? [] : (state.routineBlocks ?? []).filter(entry => entry?.id != null && appliesOn(entry, date));
    const { timing: resolveTiming, periods } = periodTiming(date, configured, durations, routines);
    const meals = !override.skipRoutines && location ? state.worshipMealBlocks?.(date, durations) ?? [] : [];
    const seen = new Set();
    const warnings = [];
    const raw = [];
    if (location && !times) warnings.push({ reason: 'prayer-unavailable' });
    if (times) {
      for (const key of prayers) {
        const duration = durations[key];
        raw.push({ id: `prayer:${key}`, title: prayerNames[key], kind: 'prayer', start: times[key], end: times[key] + duration, prayer: key,
          quranUntil: times[key] + Math.min(bounded(config.iqamahOverrides?.[key], 1, 60, iqamahMinutes[key]), Math.max(0, duration - 10)),
          startAnchor: { prayer: key }, endAnchor: { prayer: key, offset: duration }, anchorBasis: 'prayer' });
      }
    }
    for (const block of [...configured, ...routines, ...meals]) {
      if (!block || block.id == null || seen.has(String(block.id)) || !appliesOn(block, date)) continue;
      seen.add(String(block.id));
      const kind = block.kind || 'free';
      if (kind === 'quran' && block.prayerPhase && !times) continue;
      const parent = kind === 'habit' && block.periodId != null && block.periodEdge !== 'end' ? periods.get(String(block.periodId)) : null;
      const timing = resolveTiming(block);
      const { start, end, startAnchor, reason } = timing;
      if (reason === 'linked-period-inactive') continue;
      if (!reason && block.skipIfEmpty && start != null && end != null && end <= start) continue;
      if (reason || start == null || end == null || end <= start) {
        warnings.push({ reason: reason || (start == null || end == null ? 'anchor-unavailable' : 'invalid-block'), blockId: String(block.id), title: block.title });
        continue;
      }
      raw.push({ id: String(block.id), title: block.title || block.label || '', kind, start, end,
        startAnchor, endAnchor: block.end, startFloor: block.startFloor, anchorBasis: typeof startAnchor === 'object' ? 'prayer' : 'clock',
        ...(block.nightPhase && { nightPhase: block.nightPhase }),

        ...(block.automaticMorning && { automaticMorning: true }),
        ...(block.dailySleep && { dailySleep: true, nightSleep: block.nightSleep }),
        ...(block.alarm === false && { alarm: false }),
        ...(parent && { parentPeriodId: String(parent.id), parentLevel: blockLevel({ ...parent, kind: parent.kind ?? 'free' }) }),
        ...(kind === 'quran' && block.prayerPhase && { prayerPhase: block.prayerPhase }),
        ...(kind === 'work' && block.reserveWorkWindow === true && { reserveWorkWindow: true }),
        flexibleCue: kind === 'quran' && state.settings?.flexibleTime === true && block.flexibleCue !== false,
        categoryIds: Array.isArray(block.categoryIds) ? block.categoryIds.map(String) : [],
        fallback: block.fallback === true && reserveKinds.has(kind) });
    }
    const source = { warnings, raw, times, durations };
    rawByDay.set(date, source);
    return source;
  }

  function buildDay(date) {
    const { override, type, zone, location } = dayConfig(date);
    const { warnings, times, durations } = originalBlocks(date);
    const gap = dayClockGap(date, zone);
    const clipped = [-1, 0, 1].flatMap(offset => {
      const from = shiftDate(date, offset);
      const fromZone = dayConfig(from).zone;
      const inDisplayDay = (minute, useInstant) => {
        if (!useInstant || fromZone === zone) return minute + offset * dayMinutes;
        const timestamp = timestampForMinute(from, minute, fromZone);
        if (timestamp == null) return NaN;
        const local = wallParts(new Date(timestamp), zone);
        return daysBetween(date, local.date) * dayMinutes + local.minute;
      };
      return originalBlocks(from).raw.map(block => {
        const start = inDisplayDay(block.start, Boolean(block.nightPhase));
        const end = inDisplayDay(block.end, Boolean(block.nightPhase));
        return { ...block, anchorStart: start, start: Math.max(0, start), end: Math.min(dayMinutes, end), origin: from };
      });
    }).filter(block => block.end > block.start);
    // The relationships half of the night is elastic: it fills what the user's own periods and prayers leave.
    // Daytime sleep too: it gives way to the person's own periods.
    const elastic = block => block.nightPhase === 'relationships' || block.dailySleep === true;
    clipped.sort((a, b) => Number(elastic(a)) - Number(elastic(b)) || blockLevel(a) - blockLevel(b) || a.start - b.start || a.origin.localeCompare(b.origin));
    const blocks = [];
    const conflicts = [...warnings];
    const deferredCues = [];
    const displacedWork = [];
    const flexible = state.settings?.flexibleTime === true;
    for (const block of clipped) {
      // A default cue leaves a personally planned morning activity intact.
      if (block.automaticMorning && blocks.some(accepted => accepted.start < block.end && accepted.end > block.start)) continue;
      let pieces = gap ? subtract(block, gap.start, gap.end) : [block];
      const protectedBlock = Boolean(block.automaticMorning) || protectedKinds.has(block.kind);
      const blocked = [];
      for (const accepted of blocks) {
        if (protectedBlock || !accepted.protected) {
          for (const piece of pieces) {
            const start = Math.max(piece.start, accepted.start);
            const end = Math.min(piece.end, accepted.end);
            if (start < end && !(accepted.prayerPhase && block.kind === 'family') &&
                !elastic(block) && !nestedHabit(block, accepted)) {
              blocked.push({ id: accepted.id, title: accepted.title, start, end });
            }
          }
        }
        pieces = pieces.flatMap(piece => subtract(piece, accepted.start, accepted.end));
      }
      if (blocked.length && block.flexibleCue) {
        deferredCues.push({ id: block.id, title: block.title, blocked, start: block.start, end: block.end, origin: block.origin });
      } else if (blocked.length) {
        conflicts.push({ reason: 'overlap', blockId: block.id, title: block.title, blocked });
      }
      if (flexible && ['work', 'study', 'free'].includes(block.kind) && block.categoryIds.length && !block.reserveWorkWindow && !block.fallback) {
        const minutes = size(block) - pieces.reduce((sum, piece) => sum + size(piece), 0);
        if (minutes > 0) displacedWork.push({ block, minutes });
      }
      blocks.push(...pieces.map(piece => ({ ...piece, day: date, protected: protectedBlock })));
    }
    if (flexible && !override.closed) {
      const automaticDay = schedulesMorning(date) && times;
      const wake = automaticDay ? times.sunrise + 15 : blocks.some(block => block.kind === 'sleep' && block.start === 0) ? 0 : times?.sunrise;
      const stop = automaticDay ? times.maghrib : blocks.some(block => block.kind === 'sleep' && block.end === dayMinutes) ? dayMinutes : times?.isha;
      if (Number.isFinite(wake) && Number.isFinite(stop) && stop > wake) {
        let gaps = [{ start: wake, end: stop }];
        for (const block of gap ? [...blocks, gap] : blocks) gaps = gaps.flatMap(piece => subtract(piece, block.start, block.end));
        for (const { block, minutes } of displacedWork) {
          let remaining = minutes;
          for (const free of gaps) {
            if (!remaining) break;
            const start = Math.max(free.start, block.end);
            if (start >= free.end) continue;
            const end = Math.min(free.end, start + remaining);
            blocks.push({ ...block, id: `shifted:${block.id}`, day: date, start, end, anchorStart: start,
              startAnchor: clockLabel(start), endAnchor: clockLabel(end), anchorBasis: 'clock', protected: false });
            remaining -= end - start;
            gaps = gaps.flatMap(piece => subtract(piece, start, end));
          }
        }
        // Sunrise+15 → Maghrib is the work period («فترة العمل»), for every task including family errands;
        // on rest days it is the time for other tasks or compensation.
        const periodTitle = !automaticDay ? 'وقت متاح' : recoveryDays.has(weekday(date)) ? 'مهام أخرى وتعويض' : 'فترة العمل';
        for (const { start, end } of gaps) if (end - start >= 5) blocks.push({ id: `open:${date}:${start}`, day: date, start, end,
          title: periodTitle, kind: 'free', general: true, ...(automaticDay && { workPeriod: true }), anchorBasis: 'clock', anchorStart: start, protected: false });
      }
    }
    blocks.sort((a, b) => a.start - b.start);
    const unrestricted = (state.categories ?? []).filter(category => category.generalAccess && !category.linkedOnly).map(category => String(category.id));
    const supportsGeneral = block => !block.protected && ['work', 'study', 'free'].includes(block.kind) && unrestricted.length;
    const open = blocks.filter(block => !override.closed && (block.fallback || block.general || block.automaticMorning && block.categoryIds?.length ||
      ((!block.protected || block.kind === 'family') && (block.categoryIds?.length || flexible && block.kind === 'free' || supportsGeneral(block)))))
      .map(({ day, start, end, id: blockId, title, kind, categoryIds, fallback, general, anchorStart, anchorBasis }) =>
        ({ day, start, end, blockId, title, kind, categoryIds: general || (flexible && kind === 'free' && !categoryIds?.length && !fallback)
          ? (state.categories ?? []).filter(category => category.linkedOnly !== true).map(category => String(category.id)) :
          !fallback && ['work', 'study', 'free'].includes(kind) && !categoryIds?.length ? unrestricted : categoryIds ?? [],
        fallback: Boolean(fallback), general: Boolean(general || flexible && kind === 'free' && !categoryIds?.length && !fallback), anchorStart, anchorBasis }));
    if (religionBookable && !override.closed) {
      open.push(...religionWindows(config.qiyamOnly ? blocks.filter(b => b.kind === 'muhasaba') : blocks, date));
      open.sort((a, b) => a.start - b.start);
    }
    return { date, weekday: weekday(date), type, timeZone: zone, flexible, closed: Boolean(override.closed), skipRoutines: Boolean(override.skipRoutines),
      ...(location?.provisional === true && { provisionalLocation: true }),
      ...(recoveryDays.has(weekday(date)) && { recovery: true }),
      blocks, bookings: [], free: [], prayers: times, prayerMinutes: durations, warnings: conflicts, deferredCues, gap, open };
  }

  return { baseZone, buildDay, previewTimes, originalBlocks, minuteFor };
}

export function nightSixthsBoundaries(date, settings) {
  if (!validDate(date)) return null;
  const { minuteFor } = calendarFor({ settings });
  const [sunset, midpoint, lastSixth, dawn] = ['nightStart', 'half', 'lastSixth', 'nightEnd']
    .map(night => minuteFor(date, { night }));
  return [sunset, midpoint, lastSixth, dawn].every(Number.isFinite) ? { sunset, midpoint, lastSixth, dawn } : null;
}

function nestedHabit(block, other) {
  return block.origin === other.origin && (block.parentPeriodId === other.id || other.parentPeriodId === block.id);
}

export function reviewPeriodPlacement(state, periodId, from, days = 366, { requireAnchors = false, dates } = {}) {
  if (!validDate(from)) return { reason: 'date' };
  const affectedIds = new Set((Array.isArray(periodId) ? periodId : [periodId]).map(String));
  for (const id of affectedIds) {
    for (const child of linkedPeriods(state.settings ?? {}, id)) affectedIds.add(String(child.id));
    for (const habit of state.routineBlocks ?? []) {
      if (habit.kind === 'habit' && habit.periodEdge === 'end' && String(habit.periodId) === id) affectedIds.add(String(habit.id));
    }
  }
  const { originalBlocks } = calendarFor(state);
  for (const date of dates ?? sortedDates(from, days)) {
    const { raw, warnings } = originalBlocks(date);
    const invalid = warnings.find(warning => affectedIds.has(warning.blockId) &&
      (['invalid-block', 'period-cycle', 'linked-period-unavailable'].includes(warning.reason) ||
        requireAnchors && warning.reason === 'anchor-unavailable'));
    if (invalid) return { ...invalid, date };
    for (const period of raw.filter(block => affectedIds.has(block.id))) {
      for (const offset of [-1, 0, 1]) {
        const otherDate = shiftDate(date, offset);
        const others = originalBlocks(otherDate).raw;
        for (const other of others) {
          if (other.automaticMorning && !period.automaticMorning) continue;
          if (offset === 0 && (other.id === period.id || nestedHabit(period, other))) continue;
          if (period.start < other.end + offset * dayMinutes && period.end > other.start + offset * dayMinutes) {
            return { reason: 'overlap', date, other, period, start: period.start, end: period.end };
          }
        }
      }
    }
  }
  return null;
}

export function previewBlockTimes(date, block, settings, routineBlocks = []) {
  if (!validDate(date)) return { reason: 'date' };
  const { start, end, reason } = calendarFor({ settings, routineBlocks }).previewTimes(date, block);
  if (reason) return { start, end, reason };
  if (start == null || end == null) return { start, end, reason: 'anchor-unavailable' };
  if (block.skipIfEmpty && end <= start) return { start, end, skipped: true };
  if (end <= start || end - start > dayMinutes) return { start, end, reason: 'invalid-block' };
  return { start, end };
}

export function prayerScheduleForDay(date, settings) {
  if (!validDate(date)) return null;
  const { times, durations } = calendarFor({ settings }).originalBlocks(date);
  return times ? { times, durations } : null;
}

function periodHasStarted(day, start, now) {
  const startsAt = timestampForMinute(day.date, start, day.timeZone);
  return startsAt == null || startsAt < now.getTime();
}

export const protectedWorshipBlock = block => block?.kind === 'prayer' || block?.kind === 'muhasaba' || block?.kind === 'taraweeh' || block?.prayer != null;
export const protectedBookingBlock = block => protectedWorshipBlock(block) || block?.nightPhase === 'sleep';

export function wholePeriodOptions(state, date, { now = new Date(), categories = [] } = {}) {
  if (!validDate(date)) return [];
  const day = calendarFor(state).buildDay(date);
  const clock = new Date(now);
  const slots = (state.categories ?? []).filter(category => categories.includes(String(category.id)))
    .flatMap(category => availableSlots([day], date, date, null, category));
  return day.blocks.filter(block => !protectedBookingBlock(block) && (!categories.length ||
    slots.some(slot => slot.blockId === block.id && slot.start === block.start && slot.end === block.end)))
    .map(block => ({ ...block, started: periodHasStarted(day, block.start, clock) }));
}

export const hasPeriodReservation = slot => Boolean(slot?.period || slot?.periods != null);

export function reservedPeriods(slot) {
  if (slot?.periods != null) return Array.isArray(slot.periods) && !slot.period ? slot.periods : [];
  return slot?.period ? [{ ...slot.period, start: slot.start }] : [];
}

function validWholePeriods(task, slot) {
  if (!validDate(slot.day)) return [];
  const periods = reservedPeriods(slot);
  if (!periods.length || periods.some(part => part?.blockId == null || !Number.isInteger(part.start) ||
    !Number.isInteger(part.end) || part.start < 0 || part.end > dayMinutes || part.end <= part.start ||
    (part.partial != null && typeof part.partial !== 'boolean'))) return [];
  const ordered = periods.slice().sort((a, b) => a.start - b.start);
  return slot.start === ordered[0].start && !ordered.some((part, index) => index && part.start < ordered[index - 1].end) &&
    ordered.reduce((minutes, part) => minutes + size(part), 0) === task.minutes ? ordered : [];
}

function matchesWholePeriod(block, { blockId, start, end }) {
  return String(block.id ?? block.blockId) === String(blockId) && block.start === start && block.end === end;
}

function matchesReservedPeriod(block, period) {
  if (!period.partial) return matchesWholePeriod(block, period);
  return String(block.id ?? block.blockId) === String(period.blockId) && block.start <= period.start && period.end <= block.end;
}

function remainingWholePeriods(chosen, doneMinutes) {
  let credited = Math.max(0, numeric(doneMinutes));
  return chosen.flatMap(period => {
    const start = Math.min(period.end, period.start + credited);
    credited -= start - period.start;
    return start < period.end ? [{ period, start }] : [];
  });
}

function activeDuration(task) {
  if (task.completed) return 0;
  const minutes = bounded(task.minutes, 0, dayMinutes * 60, 0);
  return minutes - bounded(task.doneMinutes, 0, minutes, 0);
}

function nowPriority(task) {
  return task.priority === 0 || task.priority === '0';
}

function validNowPriority(task) {
  return nowPriority(task) && validDate(task.priorityDay) && !task.repeat && !task.habit && !task.urgentSlot;
}

function currentNowPriority(task, today) {
  return task.priorityDay === today && validNowPriority(task);
}

function urgentReservation(task) {
  if (nowPriority(task)) return undefined;
  if (hasPeriodReservation(task.urgentSlot) && (task.urgentSlot.allDay || task.urgentSlot.overflow || task.repeat || task.habit)) return undefined;
  if (task.urgentSlot?.overflow) return task.contiguous && !task.repeat?.days?.length ? task.urgentSlot : undefined;
  if (task.urgentSlot?.allDay && task.repeat?.days?.length) return undefined;
  return [1, 3].includes(Number(task.priority)) ? task.urgentSlot : undefined;
}

export function taskPriority(task) {
  return nowPriority(task) ? 0 : bounded(task.priority, 1, 4, 3);
}

const legacyImportantUrgent = task => !validImportance(task.importance) && Number(task.priority) === 1;

export function datePriorityBoost(task) {
  if (validImportance(task.importance) || ![1, 2].includes(Number(task.priority)) || task.calendarSlot || urgentReservation(task) || !validDate(task.earliest)) return 0;
  if (!validDate(task.due)) return 1;
  return task.earliest <= task.due ? 2 : 0;
}

function firstCategoryStart(categories) {
  return categories.length && categories.every(category => validDate(category.startDate))
    ? categories.map(category => category.startDate).sort()[0] : undefined;
}

function taskDates(task, window, categories, today) {
  const urgent = urgentReservation(task);
  const priorityDay = nowPriority(task) && validDate(task.priorityDay) ? task.priorityDay : undefined;
  const chosenDay = task.occurrenceDay ?? task.calendarSlot?.day ?? task.fixedDay;
  const notBefore = [task.earliest, !urgent && firstCategoryStart(categories), window.start].filter(validDate).sort().at(-1);
  const starts = [today, notBefore, urgent ? urgent.day : chosenDay, priorityDay].filter(validDate);
  const deadlines = [task.due, !urgent && chosenDay, (urgent?.allDay || hasPeriodReservation(urgent)) && urgent.day, window.end, priorityDay].filter(validDate);
  return { earliest: starts.sort().at(-1), due: deadlines.sort()[0], notBefore };
}

function seriesEntries(tasks, planningDates, categories, goals) {
  const entries = new Map();
  const series = new Map();
  for (const [id, task] of tasks) {
    const days = task.repeat?.days;
    if (nowPriority(task) || !Array.isArray(days) || !days.some(day => Number.isInteger(day) && day >= 0 && day <= 6)) {
      entries.set(id, task);
      continue;
    }
    const window = taskGoalWindow(task, goals);
    const allowed = categoriesForTask(task).map(id => categories.get(id)).filter(Boolean);
    const starts = [task.repeat.from, task.earliest, task.calendarSlot?.day, task.fixedDay,
      firstCategoryStart(allowed), window.start].filter(validDate);
    const ends = [task.repeat.until, task.due, window.end].filter(validDate);
    const from = starts.sort().at(-1);
    const until = ends.sort()[0];
    const occurrences = new Map();
    const skipped = new Set(task.skippedOccurrences ?? []);
    series.set(id, { occurrences, from, until, days });
    for (const day of planningDates) {
      if ((from && day < from) || (until && day > until) || skipped.has(day) || !days.includes(weekday(day)) ||
        (task.repeat.hijri && !matchesHijri(task.repeat.hijri, day))) continue;
      const key = `${id}\u0000${day}`;
      const progress = task.occurrenceProgress?.[day];
      entries.set(key, { ...task, id: key, seriesId: task.id, occurrenceDay: day, minutes: progress?.estimateMinutes ?? task.minutes,
        doneMinutes: progress?.doneMinutes ?? 0,
        urgentSlot: task.urgentSlot?.day === day ? task.urgentSlot : undefined,
        completed: Boolean(task.completed), approvedSlot: task.approvedSlot?.day === day ? task.approvedSlot : undefined });
      occurrences.set(day, key);
    }
  }
  return { entries, series };
}

function availableSlots(days, earliest, due, lowerBound, category, fallback = false) {
  const candidates = [];
  for (const date of days) {
    if (date.date < earliest || (due && date.date > due) || (lowerBound && date.date < lowerBound.day)) continue;
    if (validDate(category.startDate) && date.date < category.startDate) continue;
    if (!fallback && (!date.flexible || category.daysOnly) && Array.isArray(category.days) && !category.days.includes(date.weekday)) continue;
    for (const slot of date.open) {
      if (fallback !== slot.fallback || (!fallback && !slot.categoryIds.includes(String(category.id))) ||
          (fallback && slot.categoryIds.length && !slot.categoryIds.includes(String(category.id)))) continue;
      const start = date.date === lowerBound?.day ? Math.max(slot.start, lowerBound.end) : slot.start;
      if (slot.end > start) candidates.push({ ...slot, start });
    }
  }
  return candidates.sort((a, b) => a.day.localeCompare(b.day) || Number(a.general) - Number(b.general) || a.start - b.start);
}

function size(slot) { return slot.end - slot.start; }

function booking(slot, amount) {
  return { ...slot, end: slot.start + amount };
}

function findRemainder(capacities, low, high, minPart) {
  const sorted = capacities.filter(length => length >= minPart).sort((a, b) => b - a);
  let total = 0;
  let best = Infinity;
  for (let index = 0; index < sorted.length && (index + 1) * minPart <= high; index += 1) {
    total += sorted[index];
    const candidate = Math.max(low, (index + 1) * minPart);
    if (candidate <= Math.min(total, high)) best = Math.min(best, candidate);
    if (best === low) break;
  }
  return best;
}

function pickParts(slots, minutes, split, minPart) {
  const whole = slots.find(slot => size(slot) >= minutes);
  if (!split || minutes <= minPart) return whole ? { parts: [booking(whole, minutes)], unscheduled: 0 } : { parts: [], unscheduled: minutes };
  const sized = slots.filter(slot => size(slot) >= minPart);
  const lengths = sized.map(size);
  let remaining = minutes;
  const parts = [];
  for (const [index, slot] of sized.entries()) {
    if (size(slot) >= remaining) return { parts: [...parts, booking(slot, remaining)], unscheduled: 0 };
    const tail = findRemainder(lengths.slice(index + 1), Math.max(minPart, remaining - size(slot)), remaining - minPart, minPart);
    if (Number.isFinite(tail)) {
      parts.push(booking(slot, remaining - tail));
      remaining = tail;
    }
  }
  if (parts.length) return { parts, unscheduled: remaining };
  for (const slot of sized) {
    if (remaining < minPart) break;
    const take = Math.min(remaining, size(slot));
    parts.push(booking(slot, take));
    remaining -= take;
  }
  return { parts, unscheduled: remaining };
}

function minuteLimit(value) {
  return Math.max(0, numeric(value)) || Infinity;
}

function planningCeiling(target) {
  return Math.min(dayMinutes, target + (target <= 15 ? 5 : target <= 35 ? 15 : 30));
}

export function taskTimeLimits(task = {}) {
  const total = bounded(task.minutes, 1, dayMinutes, 30);
  const manualMinimum = numeric(task.minimumMinutes);
  const manualTarget = numeric(task.dailyTargetMinutes);
  const manualMaximum = task.dailyMaxMinutes != null && task.dailyMaxMinutes !== '' && numeric(task.dailyMaxMinutes, -1) >= 0;
  const hardMaximum = manualMaximum ? minuteLimit(task.dailyMaxMinutes) : Infinity;
  const automaticTarget = Math.max(manualMinimum, Math.min(total, automaticDailyMinutes));
  const preferred = manualTarget > 0 ? manualTarget : manualMaximum && hardMaximum < Infinity ? hardMaximum : automaticTarget;
  const target = Math.min(total, hardMaximum, preferred);
  const maximum = manualMaximum ? hardMaximum : planningCeiling(target);
  const automaticMinimum = Math.max(5, Math.min(25, Math.round(total / 20) * 5));
  return {
    minimum: Math.min(target, manualMinimum > 0 ? manualMinimum : automaticMinimum),
    target,
    maximum,
    custom: manualMaximum || manualTarget > 0 || manualMinimum > 0,
    hardMaximum,
    usesPreferredTarget: manualTarget > 0 || !manualMaximum,
  };
}

// On a reduced («مخفّف») day every task still gets its minimum share — never zero, never the full ideal.
export function reducedDayShare(task = {}) {
  const full = Math.max(1, Number(task.minutes) || 30);
  if (Number.isInteger(task.reducedPlanMinutes) && task.reducedPlanMinutes >= 1) return Math.min(full, task.reducedPlanMinutes);
  return Math.min(full, Math.max(15, Math.ceil(full / 2 / 5) * 5));
}

function bookingUsage(tasks, weekStart, today, reducedDays = new Set(), weeklyLimits) {
  const byCategoryDay = new Map();
  const byCategoryWeek = new Map();
  const byTaskDay = new Map();
  const weeks = new Map();
  const key = (id, day) => `${day}\u0000${id}`;
  const first = weekStartFor(today, weekStart);

  function week(day) {
    if (!weeks.has(day)) weeks.set(day, weekStartFor(day, weekStart));
    return weeks.get(day);
  }

  function charge(task, day, minutes, categoryId = task.categoryId) {
    const keys = [key(categoryId, day), key(categoryId, week(day)), key(task.id, day)];
    for (const [index, map] of [byCategoryDay, byCategoryWeek, byTaskDay].entries()) {
      map.set(keys[index], (map.get(keys[index]) ?? 0) + minutes);
    }
  }

  for (const task of tasks) {
    const histories = [[task, task.progressLog ?? []], ...Object.entries(task.occurrenceProgress ?? {}).map(([day, row]) =>
      [{ id: `${task.id}\u0000${day}`, categoryId: task.categoryId }, row?.progressLog ?? []])];
    for (const [owner, entries] of histories) {
      for (const entry of entries) {
        if (!validDate(entry?.day) || entry.day < first || entry.day > today) continue;
        const minutes = Math.max(0, numeric(entry.minutes));
        if (minutes) charge(owner, entry.day, minutes, entry.categoryId ?? owner.categoryId);
      }
    }
  }

  function taskDayMinutes(task, day) {
    return byTaskDay.get(key(task.id, day)) ?? 0;
  }

  function dayLeft(category, day, task) {
    const categoryRoom = minuteLimit(category.dailyMaxMinutes) - (byCategoryDay.get(key(category.id, day)) ?? 0);
    const taskRoom = task ? minuteLimit(task.dailyMaxMinutes) - taskDayMinutes(task, day) : Infinity;
    const reducedRoom = task && reducedDays.has(day) && !task.calendarSlot && !task.urgentSlot ?
      reducedDayShare(task) - taskDayMinutes(task, day) : Infinity;
    return Math.max(0, Math.min(categoryRoom, taskRoom, reducedRoom));
  }

  function weekLeft(category, day) {
    const firstDay = week(day);
    const cap = weeklyLimits?.(firstDay)?.[category.id] ?? minuteLimit(category.weeklyMaxMinutes);
    return Math.max(0, cap - (byCategoryWeek.get(key(category.id, firstDay)) ?? 0));
  }

  return { charge, dayLeft, weekLeft, week, taskDayMinutes, enforced: (category, task) => reducedDays.size > 0 ||
    weeklyLimits?.(first)?.[category.id] != null ||
    [category.dailyMaxMinutes, category.weeklyMaxMinutes, task?.dailyMaxMinutes].some(value => minuteLimit(value) < Infinity) };
}

function addedRanges(left, right, limit) {
  const possible = [];
  for (const a of left) for (const b of right) {
    const low = a[0] + b[0];
    if (low <= limit) possible.push([low, Math.min(limit, a[1] + b[1])]);
  }
  possible.sort((a, b) => a[0] - b[0]);
  const combined = [];
  for (const pair of possible) {
    const last = combined.at(-1);
    if (last && pair[0] <= last[1] + 1) last[1] = Math.max(last[1], pair[1]);
    else combined.push(pair);
  }
  return combined;
}

function allocationGroup(children, limit) {
  const suffix = Array(children.length + 1);
  suffix[children.length] = [[0, 0]];
  for (let i = children.length - 1; i >= 0; i -= 1) suffix[i] = addedRanges(children[i].ranges, suffix[i + 1], limit);
  return { children, suffix, ranges: suffix[0] };
}

function distribute(group, total, parts) {
  if (!total) return;
  if (group.slot) { parts.push(booking(group.slot, total)); return; }
  let remaining = total;
  for (const [index, child] of group.children.entries()) {
    if (!remaining) break;
    let amount = 0;
    for (const [low, high] of child.ranges) for (const [afterLow, afterHigh] of group.suffix[index + 1]) {
      const take = Math.min(remaining - afterLow, high);
      if (take >= Math.max(low, remaining - afterHigh)) amount = Math.max(amount, take);
    }
    distribute(child, amount, parts);
    remaining -= amount;
  }
}

function cappedParts(slots, minutes, split, minPart, category, task, usage) {
  const dailyMinimum = Math.ceil(Math.max(0, numeric(task.minimumMinutes)));
  if (!dailyMinimum && !usage.enforced(category, task)) return pickParts(slots, minutes, split, minPart);
  const single = !split || minutes <= minPart;
  const byWeek = new Map();
  for (const slot of slots) {
    const max = Math.min(minutes, size(slot), usage.dayLeft(category, slot.day, task), usage.weekLeft(category, slot.day));
    if (single && max >= minutes) return { parts: [booking(slot, minutes)], unscheduled: 0 };
    if (single || max < minPart) continue;
    const week = usage.week(slot.day);
    if (!byWeek.has(week)) byWeek.set(week, new Map());
    const days = byWeek.get(week);
    if (!days.has(slot.day)) days.set(slot.day, []);
    days.get(slot.day).push({ slot, ranges: [[0, 0], [minPart, max]] });
  }
  const weeks = [];
  let earlierWeeks = [[0, 0]];
  for (const [week, days] of byWeek) {
    const weekLimit = Math.min(minutes, usage.weekLeft(category, week));
    const groups = [];
    let earlierDays = [[0, 0]];
    for (const [day, slots] of days) {
      const group = allocationGroup(slots, Math.min(minutes, usage.dayLeft(category, day, task)));
      const minimum = Math.max(0, dailyMinimum - usage.taskDayMinutes(task, day));
      if (dailyMinimum) {
        // A short day is allowed when it finishes the task. Earlier days still need to meet the floor.
        const completingWeek = addedRanges(earlierDays, group.ranges, weekLimit);
        if (addedRanges(earlierWeeks, completingWeek, minutes).at(-1)[1] === minutes) {
          weeks.push(allocationGroup([...groups, group], weekLimit));
          const parts = [];
          distribute(allocationGroup(weeks, minutes), minutes, parts);
          return { parts, unscheduled: 0 };
        }
        if (minimum > 0) group.ranges = [[0, 0], ...group.ranges.filter(([, high]) => high >= minimum)
          .map(([low, high]) => [Math.max(low, minimum), high])];
        earlierDays = addedRanges(earlierDays, group.ranges, weekLimit);
      }
      groups.push(group);
    }
    const weekGroup = allocationGroup(groups, weekLimit);
    if (dailyMinimum) earlierWeeks = addedRanges(earlierWeeks, weekGroup.ranges, minutes);
    weeks.push(weekGroup);
  }
  const group = allocationGroup(weeks, minutes);
  const projected = group.ranges.at(-1)[1];
  const parts = [];
  distribute(group, projected, parts);
  return { parts, unscheduled: minutes - projected };
}

function preferredParts(slots, minutes, split, minPart, category, task, usage, due, hasApproval, deadlinePredecessor = false) {
  const limits = taskTimeLimits(task);
  const planWith = cap => cappedParts(slots, minutes, split, minPart, category, {
    ...task, dailyMaxMinutes: Number.isFinite(cap) ? cap : undefined,
  }, usage);
  if (!limits.usesPreferredTarget || !split || deadlinePredecessor) return planWith(limits.hardMaximum);

  const withinTarget = planWith(limits.target);
  const advance = due && !task.occurrenceDay && !task.fixedDay && !nowPriority(task);
  if (!withinTarget.unscheduled && (!advance || slots[0]?.day === withinTarget.parts.at(-1)?.day)) return withinTarget;
  const withinMaximum = limits.target === limits.maximum ? withinTarget : planWith(limits.maximum);
  if (!withinTarget.unscheduled) {
    return !withinMaximum.unscheduled && withinMaximum.parts.at(-1)?.day < withinTarget.parts.at(-1)?.day ? withinMaximum : withinTarget;
  }
  if (!withinMaximum.unscheduled || limits.maximum === limits.hardMaximum) return withinMaximum;

  // A derived estimate should never create a broken fixed or dated booking.
  if (due || hasApproval) return planWith(limits.hardMaximum);
  return withinMaximum;
}

function mergeCandidateSlots(slots) {
  const intervals = [];
  for (const slot of slots.sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start)) {
    const previous = intervals.at(-1);
    if (previous && previous.day === slot.day && previous.blockId === slot.blockId && previous.end >= slot.start) previous.end = Math.max(previous.end, slot.end);
    else intervals.push({ ...slot });
  }
  return intervals;
}

function weekCapacity(rows, usage) {
  const graph = [[], []];
  const named = new Map();
  const node = key => {
    if (named.has(key)) return named.get(key);
    const id = graph.length;
    graph.push([]);
    named.set(key, id);
    return id;
  };
  function connect(from, to, capacity) {
    if (!(capacity > 0)) return;
    const direct = { to, capacity, reverse: graph[to].length };
    const reverse = { to: from, capacity: 0, reverse: graph[from].length };
    graph[from].push(direct);
    graph[to].push(reverse);
  }
  for (const [index, { slot, categories }] of rows.entries()) {
    const slotId = node(`slot:${index}`);
    connect(0, slotId, size(slot));
    for (const category of categories) {
      const daily = `daily:${slot.day}:${category.id}`;
      const weekly = `weekly:${category.id}`;
      if (!named.has(daily)) {
        if (!named.has(weekly)) connect(node(weekly), 1, usage.weekLeft(category, slot.day));
        connect(node(daily), node(weekly), usage.dayLeft(category, slot.day));
      }
      connect(slotId, node(daily), size(slot));
    }
  }
  let total = 0;
  for (;;) {
    const path = Array(graph.length);
    const queue = [0];
    path[0] = { from: -1 };
    for (let i = 0; i < queue.length && !path[1]; i += 1) {
      for (const edge of graph[queue[i]]) {
        if (edge.capacity <= 0 || path[edge.to]) continue;
        path[edge.to] = { from: queue[i], edge };
        queue.push(edge.to);
      }
    }
    if (!path[1]) return total;
    let amount = Infinity;
    for (let i = 1; i !== 0; i = path[i].from) amount = Math.min(amount, path[i].edge.capacity);
    for (let i = 1; i !== 0; i = path[i].from) {
      const { edge } = path[i];
      edge.capacity -= amount;
      graph[i][edge.reverse].capacity += amount;
    }
    total += amount;
  }
}

function pooledCapacity(days, eligible, usage) {
  const rows = days.flatMap(day => day.open.filter(slot => !slot.fallback).map(slot => ({ slot,
    categories: [...new Set(slot.categoryIds.map(id => eligible(id, day)).filter(Boolean))],
  })).filter(row => row.categories.length));
  if (!rows.some(row => row.categories.some(category => usage.enforced(category)))) {
    return rows.reduce((total, row) => total + size(row.slot), 0);
  }
  const weeks = new Map();
  for (const row of rows) {
    const week = usage.week(row.slot.day);
    if (!weeks.has(week)) weeks.set(week, []);
    weeks.get(week).push(row);
  }
  return [...weeks.values()].reduce((total, group) => total + weekCapacity(group, usage), 0);
}

function withDates(part, day) {
  const wallEnd = part.end === day.gap?.start ? day.gap.end : part.end;
  return { ...part, minutes: size(part), startsAt: timestampForMinute(part.day, part.start, day.timeZone), endsAt: timestampForMinute(part.day, wallEnd, day.timeZone) };
}

function urgentPeriodParts(day, start, end, task) {
  const parts = [];
  const add = (from, to, block) => {
    if (to <= from) return;
    const gap = block ? undefined : { id: `urgent:${task.seriesId ?? task.id}:${from}`, start: from, end: to,
      day: day.date, title: 'وقت محجوز لمهمة عاجلة', kind: 'urgent', protected: true };
    const period = block ?? gap;
    parts.push({ day: day.date, blockId: period.id, title: period.title, kind: period.kind, start: from, end: to, urgent: true, gap });
  };
  let next = start;
  for (const block of day.blocks) {
    if (block.end <= next) continue;
    if (block.start >= end) break;
    add(next, block.start);
    add(Math.max(next, block.start), Math.min(end, block.end), block);
    next = Math.min(end, block.end);
  }
  add(next, end);
  return parts;
}

function effectiveMilestones(task, indexes) {
  const positions = new Map();
  for (const link of linksForTask(task)) {
    const index = indexes.get(link.goalId)?.get(link.milestoneId);
    if (index != null && index < (positions.get(link.goalId) ?? Infinity)) positions.set(link.goalId, index);
  }
  return positions;
}

function milestoneIndexes(goals) {
  return new Map([...goals].map(([id, goal]) => [id,
    new Map((goal.milestones ?? []).map((stage, index) => [String(stage.id), index]))]));
}

function milestoneBarriers(tasks, goals, series, through) {
  const indexes = milestoneIndexes(goals);
  const groups = new Map([...goals].map(([id, goal]) => [id, (goal.milestones ?? []).map(() => [])]));
  for (const [id, task] of tasks) for (const [goalId, index] of effectiveMilestones(task, indexes)) {
    groups.get(goalId)[index].push(id);
  }
  const barriers = new Map();
  const behind = new Map();
  for (const stages of groups.values()) {
    let prior;
    for (const members of stages) {
      if (!members.length) continue;
      const refs = [];
      let unfinished;
      for (const id of members) {
        if (prior) {
          if (!behind.has(id)) behind.set(id, []);
          behind.get(id).push(prior);
        }
        const recurring = series.get(id);
        const task = tasks.get(id);
        if (!recurring || task.completed) refs.push(id);
        else {
          refs.push(...recurring.occurrences.values());
          if (!recurring.until || recurring.until > through) unfinished ??= { taskId: task.id };
        }
      }
      const node = Symbol('milestone');
      barriers.set(node, { prior, refs, unfinished });
      prior = node;
    }
  }
  return { barriers, behind };
}

function schedulePlan(state, options, { current, buildDay }, promoted = new Set(), protectedDeadlines = null) {
  const now = options.now;
  const from = validDate(options.from) ? options.from : current.date;
  const requestedDays = bounded(options.days, 1, maxDays, 14);
  const visibleDates = sortedDates(from, requestedDays);
  const taskBounds = (state.tasks ?? []).flatMap(task => {
    const urgent = urgentReservation(task);
    const through = validDate(urgent?.day) ? shiftDate(urgent.day, 1) : undefined;
    return [task.earliest, task.due, task.fixedDay, task.calendarSlot?.day, through, task.repeat?.from, task.repeat?.until];
  });
  const goalBounds = (state.goals ?? []).flatMap(goal => [goal.startDate, goal.due,
    ...(goal.milestones ?? []).flatMap(milestone => [milestone.startDate, milestone.due])]);
  const dated = [visibleDates.at(-1), ...taskBounds, ...goalBounds];
  const lastRelevant = dated.filter(validDate).sort().at(-1);
  const count = bounded(daysBetween(current.date, lastRelevant) + 1, horizonDays, maxDays, horizonDays);
  const planningDates = sortedDates(current.date, count);
  const daysByDate = new Map([...new Set([...planningDates, ...visibleDates])].map(date => [date, buildDay(date)]));
  const ledger = state.freedom?.ledger();
  const workingDays = planningDates.map(date => daysByDate.get(date));
  const limitedRecovery = normalizeRecoveryDays(state.settings?.recoveryDays).length > 0;
  const ordinaryDaysFor = (task, priorityNow) => limitedRecovery
    ? workingDays.filter(day => acceptsOrdinaryTaskOn(day, task, priorityNow)) : workingDays;
  const through = planningDates.at(-1);
  const firstAvailableMinute = current.minute + Number(now.getTime() % minuteMs !== 0);
  for (const date of daysByDate.values()) {
    if (date.date < current.date) date.open = [];
    if (date.date === current.date) date.open = date.open.map(slot => ({ ...slot, start: Math.max(slot.start, firstAvailableMinute) })).filter(slot => size(slot) > 0);
  }
  const categories = new Map((state.categories ?? []).map(category => [String(category.id), category]));
  const tasks = new Map((state.tasks ?? []).map(task => [String(task.id), task]));
  const goals = new Map((state.goals ?? []).map(goal => [String(goal.id), goal]));
  const { entries, series } = seriesEntries(tasks, planningDates, categories, goals);
  for (const [id, task] of entries) {
    if (task.occurrenceDay && String(task.seriesId) !== options.strictRecurringCalendarId && activeDuration(task) &&
        recordedCalendarWindow(task) && !appointmentFits(task, buildDay(task.occurrenceDay))) {
      entries.set(id, { ...task, calendarSlot: undefined });
    }
  }
  const weekStart = bounded(state.settings?.weekStart, 0, 6, defaultSettings.weekStart);
  const reducedDays = new Set(Object.entries(state.settings?.overrides ?? {}).filter(([, override]) => override?.reduced === true).map(([day]) => day));
  const usage = bookingUsage(tasks.values(), weekStart, current.date, reducedDays,
    options.weeklyLimits && (first => options.weeklyLimits(first, buildDay)));
  const definitions = new Map([...entries].map(([id, task]) => {
    const window = taskGoalWindow(task, goals);
    const allowed = categoriesForTask(task).map(id => categories.get(id)).filter(Boolean);
    const datedWork = state.settings?.deadlineRestBlockId && (task.categoryId === 'work'||state.settings.weeklyLife&&task.categoryId==='learning');
    const commitmentDue = [task.due, window.end, datedWork && (task.occurrenceDay || task.fixedDay || task.priorityDay)].filter(validDate).sort()[0];
    const milestone = window.milestones.find(item => item.due === commitmentDue);
    const goal = window.goals.find(item => item.due === commitmentDue);
    const deadlineSource = commitmentDue && (task.due === commitmentDue ? { kind: 'task', title: task.title } :
      milestone ? { kind: 'milestone', title: milestone.title, id: milestone.id } : goal && { kind: 'goal', title: goal.title, id: goal.id });
    const canUseReserve = commitmentDue && !task.habit && (datedWork || (!task.repeat && !task.fixedDay)) && !task.calendarSlot &&
      !urgentReservation(task) && !task.approvedSlot && String(task.id) !== String(state.activeFocus?.taskId);
    return [id, { task, category: allowed[0], allowed, dates: taskDates(task, window, allowed, current.date),
      dateBoost: datePriorityBoost(task), goalPriority: window.rank, commitmentDue, deadlineSource, canUseReserve,
      priorityNow: currentNowPriority(task, current.date) && Boolean(activeDuration(task)) }];
  }));
  const constrainedDemand = new Map();
  if (options.preferConstrained) for (const entry of definitions.values()) {
    if (entry.allowed.length !== 1 || !entry.commitmentDue) continue;
    const categoryId = entry.category.id;
    constrainedDemand.set(categoryId, (constrainedDemand.get(categoryId) ?? 0) + activeDuration(entry.task));
  }
  const hasNow = [...definitions.values()].some(entry => entry.priorityNow);
  function nowOrder(id, entry) {
    if (entry.task.calendarSlot && (entry.task.occurrenceDay ?? entry.task.calendarSlot.day) === current.date) return 3;
    if (entry.priorityNow) return 1;
    if (protectedDeadlines === true ? entry.dates.due : protectedDeadlines?.has(String(entry.task.seriesId ?? id))) return 2;
    return 0;
  }
  function compareEntries([idA, a], [idB, b]) {
    const urgentA = Boolean(urgentReservation(a.task));
    const urgentB = Boolean(urgentReservation(b.task));
    // A new exact appointment preserves an existing appointment's reservation order.
    if (urgentA || urgentB) return Number(urgentB) - Number(urgentA);
    if (hasNow) {
      const order = nowOrder(idB, b) - nowOrder(idA, a);
      if (order) return order;
      if (a.priorityNow && b.priorityNow) return (a.commitmentDue ?? '9999-12-31').localeCompare(b.commitmentDue ?? '9999-12-31') ||
        compareTaskImportance(a.task, b.task) || b.goalPriority - a.goalPriority;
    }
    return (state.settings?.flexibleTime && Number(Boolean(b.task.calendarSlot)) - Number(Boolean(a.task.calendarSlot))) ||
      Number(promoted.has(idB)) - Number(promoted.has(idA)) ||
      (a.dates.due ?? '9999-12-31').localeCompare(b.dates.due ?? '9999-12-31') ||
      // An urgent task takes its urgency from its date, then goes first among tasks due that same day.
      Number(b.task.urgent === true) - Number(a.task.urgent === true) ||
      Number(Boolean(b.task.calendarSlot)) - Number(Boolean(a.task.calendarSlot)) ||
      (state.freedom && (b.task.adaptiveRank||0)-(a.task.adaptiveRank||0)) ||
      compareTaskImportance(a.task, b.task) ||
      b.dateBoost - a.dateBoost || b.goalPriority - a.goalPriority ||
      (state.freedom && a.task.batchOrder-b.task.batchOrder) ||
      (a.task.agendaRank ?? Infinity) - (b.task.agendaRank ?? Infinity);
  }
  const { barriers, behind } = milestoneBarriers(tasks, goals, series, through);
  for (const barrier of barriers.values()) barrier.refs.sort((first, second) => {
    const a = definitions.get(first);
    const b = definitions.get(second);
    return a && b ? compareEntries([first, a], [second, b]) : 0;
  });
  const historicalPrerequisites = new Map();
  const recurrenceDates = new Map();
  function dependencyId(task) {
    if (task.dependsOn == null || task.dependsOn === '') return null;
    const parent = String(task.dependsOn);
    const recurring = series.get(parent);
    if (!recurring) return parent;
    if (!recurrenceDates.has(parent)) {
      const master = tasks.get(parent);
      const dates = [];
      for (const [day, record] of Object.entries(master.occurrenceProgress ?? {})) {
        if (!validDate(day) || day >= current.date || (recurring.from && day < recurring.from) ||
            (recurring.until && day > recurring.until) || !recurring.days.includes(weekday(day))) continue;
        const id = `${parent}\u0000${day}`;
        const instance = { ...master, id, seriesId: master.id, occurrenceDay: day,
          minutes: record?.estimateMinutes ?? master.minutes, doneMinutes: record?.doneMinutes ?? 0 };
        if (activeDuration(instance)) continue;
        historicalPrerequisites.set(id, instance);
        dates.push(day);
      }
      recurrenceDates.set(parent, [...dates.sort(), ...recurring.occurrences.keys()]);
    }
    const dates = recurrenceDates.get(parent);
    const fixedDay = [task.occurrenceDay, urgentReservation(task)?.day, task.calendarSlot?.day, task.fixedDay].find(validDate);
    const datesForTask = definitions.get(String(task.id))?.dates;
    const preferredDay = activeDuration(task) ? datesForTask?.earliest :
      [datesForTask?.notBefore, task.completedDay].filter(validDate).sort().at(-1);
    const day = fixedDay ?? preferredDay ?? current.date;
    const occurrence = dates.findLast(date => date <= day) ?? recurring.occurrences.keys().next().value;
    return occurrence ? `${parent}\u0000${occurrence}` : parent;
  }

  function prerequisiteTask(id) {
    const master = tasks.get(id);
    return definitions.get(id)?.task ?? historicalPrerequisites.get(id) ?? (master?.completed ? master : undefined);
  }

  function prerequisiteIds(id) {
    const barrier = barriers.get(id);
    if (barrier) return barrier.prior ? [barrier.prior, ...barrier.refs] : barrier.refs;
    const task = prerequisiteTask(id);
    if (!task) return [];
    const explicit = dependencyId(task);
    const stages = behind.get(String(task.seriesId ?? task.id)) ?? [];
    return explicit ? [explicit, ...stages] : stages;
  }

  function prerequisitesReady(id) {
    const visited = new Set();
    const checking = new Set([id]);
    function ready(next) {
      if (checking.has(next)) return false;
      if (visited.has(next)) return true;
      const barrier = barriers.get(next);
      const task = prerequisiteTask(next);
      if (barrier?.unfinished || !barrier && (!task || activeDuration(task))) return false;
      checking.add(next);
      if (!prerequisiteIds(next).every(ready)) return false;
      checking.delete(next);
      visited.add(next);
      return true;
    }
    return prerequisiteIds(id).every(ready);
  }

  const datedPrerequisites = new Set();
  for (const [id, { task, dates }] of definitions) {
    if (!activeDuration(task) || (!dates.due && !urgentReservation(task))) continue;
    const pending = [...prerequisiteIds(id)];
    while (pending.length) {
      const parent = pending.pop();
      if (datedPrerequisites.has(parent)) continue;
      datedPrerequisites.add(parent);
      for (const ref of prerequisiteIds(parent)) pending.push(ref);
    }
  }
  const results = new Map();
  const visiting = new Set();
  const approvalQueue = new Map();
  const approvalClaims = new Map();
  const approvedInOrder = [...definitions].filter(([, { task }]) => task.approvedSlot && !urgentReservation(task) &&
    (!nowPriority(task) || currentNowPriority(task, current.date)))
    .sort(([, a], [, b]) => (a.task.approvedSlot.approvedAt ?? a.task.createdAt ?? 0) - (b.task.approvedSlot.approvedAt ?? b.task.createdAt ?? 0));
  for (const [id, { task, allowed, dates }] of approvedInOrder) {
    const approval = task.approvedSlot;
    const start = numeric(approval.start, -1);
    const end = Math.min(numeric(approval.end, -1), start + activeDuration(task));
    if (start < 0 || end <= start) continue;
    if ([...approvalClaims.values()].some(claim => claim.day === approval.day && start < claim.end && end > claim.start)) continue;
    for (const category of allowed) {
      if (approval.categoryId != null && String(approval.categoryId) !== String(category.id) ||
          (task.contiguous || category.split === false) && end - start !== activeDuration(task)) continue;
      const available = availableSlots(workingDays, dates.earliest, dates.due, null, category, true).find(slot =>
        slot.day === approval.day && (!approval.blockId || String(approval.blockId) === slot.blockId) && slot.start <= start && slot.end >= end);
      if (!available || end - start > Math.min(usage.dayLeft(category, approval.day, task), usage.weekLeft(category, approval.day))) continue;
      approvalClaims.set(id, { ...available, start, end, categoryId: category.id });
      usage.charge(task, approval.day, end - start, category.id);
      break;
    }
  }

  function addPart(task, choice, accounted) {
    const day = daysByDate.get(choice.day);
    day.open = day.open.flatMap(slot => subtract(slot, choice.start, choice.end));
    const categoryId = choice.categoryId ?? task.categoryId;
    if (!accounted) usage.charge(task, day.date, size(choice), categoryId);
    const result = withDates({ ...choice, taskId: task.seriesId ?? task.id, taskTitle: task.title, categoryId,
      ...(task.occurrenceDay && { occurrenceDay: task.occurrenceDay }) }, day);
    ledger?.commit(task,choice);
    day.bookings.push(result);
    return result;
  }

  function spareDeadlineSlots(date, followRecoveryPolicy = true) {
    if (date.closed) return [];
    const after = date.date === current.date ? firstAvailableMinute : 0;
    const booked = [...date.bookings, ...[...approvalClaims.values()].filter(claim => claim.day === date.date)];
    if (limitedRecovery && followRecoveryPolicy) {
      const restId = state.settings?.deadlineRestBlockId;
      if (!date.recovery && !restId) return [];
      if(state.settings.weeklyLife){
        return date.open.filter(slot=>['midday-rest','afternoon-rest'].includes(slot.blockId)&&slot.end>after)
          .flatMap(slot=>booked.reduce((pieces,b)=>pieces.flatMap(piece=>subtract(piece,b.start,b.end)),
            [{...slot,start:Math.max(slot.start,after),categoryIds:['work','learning'],fallback:true}]));
      }
      const sharedBreak = slot => state.settings?.familyQuarters && restId && slot.blockId.startsWith(restId + '-');
      return date.open.filter(slot => (!restId || sharedBreak(slot) || slot.blockId === restId || (date.recovery && slot.categoryIds.includes('work'))) &&
        slot.end > after && (slot.fallback || slot.categoryIds?.length) &&
        date.blocks.some(block => block.id === slot.blockId && (!block.protected || sharedBreak(slot)) &&
        !protectedWorshipBlock(block) && block.start <= slot.start && block.end >= slot.end))
        .flatMap(slot => booked.reduce((pieces, booking) => pieces.flatMap(piece => subtract(piece, booking.start, booking.end)),
          [{ ...slot, ...(sharedBreak(slot) && { categoryIds: ['work'] }), start: Math.max(slot.start, after), fallback: true }]));
    }
    return date.blocks.filter(block => !protectedBookingBlock(block) && block.nightPhase !== 'relationships' && block.end > after).flatMap(block => {
      const { day, id: blockId, title, kind, end, anchorStart, anchorBasis } = block;
      const slot = { day, blockId, title, kind, start: Math.max(block.start, after), end, anchorStart, anchorBasis,
        categoryIds: [], fallback: true };
      return booked.reduce((pieces, booking) => pieces.flatMap(piece => subtract(piece, booking.start, booking.end)), [slot]);
    });
  }

  const active = state.activeFocus;
  const focusKey = active?.occurrenceDay ? `${active.taskId}\u0000${active.occurrenceDay}` : String(active?.taskId);
  const focusDefinition = definitions.get(focusKey);
  const focusDay = daysByDate.get(current.date);
  let focusPart;
  let focusCredit = 0;
  if (focusDefinition?.category && !urgentReservation(focusDefinition.task) &&
      (!nowPriority(focusDefinition.task) || currentNowPriority(focusDefinition.task, current.date)) && active.day === current.date &&
      active.dueAt > now.getTime() && activeDuration(focusDefinition.task) && prerequisitesReady(focusKey)) {
    const { task, allowed, dates } = focusDefinition;
    const focusEnd = wallParts(new Date(active.dueAt), focusDay.timeZone);
    const end = focusEnd.date > current.date ? dayMinutes : focusEnd.minute;
    const slot = allowed.flatMap(category => (active.automaticReserve ? reserveWindows(category, dates, null, null, [focusDay], false) :
      availableSlots([focusDay], dates.earliest, dates.due, null, category, Boolean(active.fallback)))
      .map(item => ({ ...item, categoryId: category.id }))).find(item => item.blockId === active.blockId && item.start <= firstAvailableMinute &&
        item.end >= end && (active.categoryId == null || String(active.categoryId) === String(item.categoryId)));
    if (slot && end > firstAvailableMinute) {
      focusCredit = Math.min(activeDuration(task), active.minutes);
      focusPart = addPart(task, { ...slot, start: firstAvailableMinute, end, focusing: true,
        ...(active.automaticReserve && { automaticReserve: true }) }, false);
    }
  }

  function calendarWindow(task, remaining, category, dates, lowerBound) {
    const slot = task.calendarSlot;
    const date = task.occurrenceDay ?? slot.day;
    const day = daysByDate.get(date);
    if (!day || date > through || !validDate(slot.day) || !Number.isInteger(slot.start)) return null;
    const options = availableSlots([day], dates.earliest, dates.due, lowerBound, category);
    const template = daysByDate.get(slot.day) ?? buildDay(slot.day);
    const source = template.blocks.find(block => block.id === String(slot.blockId) && block.start <= slot.start && block.end > slot.start);
    const offset = typeof slot.offset === 'number' ? slot.offset : slot.start - (source?.anchorStart ?? source?.start);
    const allowance = Math.min(usage.dayLeft(category, date, task), usage.weekLeft(category, date));
    const windowMinutes = slot.end > slot.start ? slot.end - slot.start : Infinity;
    const confirmed = Math.max(0, numeric(task.doneMinutes));
    for (const option of options) {
      if (option.blockId !== String(slot.blockId)) continue;
      const anchor = Number.isFinite(offset) && Number.isFinite(option.anchorStart) ? option.anchorStart + offset : slot.start;
      const start = anchor + confirmed;
      const underway = date === current.date && option.start === firstAvailableMinute && start < option.start && start + remaining > current.minute;
      if (!Number.isInteger(start) || (!underway && start < option.start)) continue;
      const limit = Math.min(option.end - start, allowance, windowMinutes - confirmed);
      if (limit > 0) return booking({ ...option, start }, limit);
    }
    return null;
  }

  function continuousWindow(slot, task, category) {
    const hard = taskTimeLimits(task).hardMaximum;
    const capped = { ...task, dailyMaxMinutes: Number.isFinite(hard) ? hard : undefined };
    return booking(slot, Math.min(size(slot), usage.dayLeft(category, slot.day, capped), usage.weekLeft(category, slot.day)));
  }

  function reserveWindows(category, dates, lowerBound, spareByDay, days = workingDays, followRecoveryPolicy = true) {
    const windows = [];
    for (const date of days) {
      if (date.date < dates.earliest || (dates.due && date.date > dates.due) || (lowerBound && date.date < lowerBound.day) ||
          validDate(category.startDate) && date.date < category.startDate ||
          (!date.flexible || category.daysOnly) && Array.isArray(category.days) && !category.days.includes(date.weekday)) continue;
      const spare = spareByDay?.get(date.date);
      if (spareByDay && !spare?.length) continue;
      for (const window of spareDeadlineSlots(date, followRecoveryPolicy)) {
        if (window.categoryIds?.length && !window.categoryIds.includes(String(category.id))) continue;
        const start = date.date === lowerBound?.day ? Math.max(window.start, lowerBound.end) : window.start;
        if (!spareByDay) {
          if (start < window.end) windows.push({ ...window, start });
          continue;
        }
        for (const previous of spare) {
          if (previous.blockId !== window.blockId) continue;
          const from = Math.max(start, previous.start);
          const end = Math.min(window.end, previous.end);
          if (from < end) windows.push({ ...window, start: from, end });
        }
      }
    }
    return mergeCandidateSlots(windows);
  }

  function projectWithReserve(task, category, normal, regularSlots, reserve, split, minPart) {
    if (!normal.unscheduled || !reserve.length) return normal;
    const available = reserve.flatMap(slot => regularSlots.filter(regular => slot.day === regular.day && slot.blockId === regular.blockId)
      .reduce((pieces, regular) => pieces.flatMap(piece => subtract(piece, regular.start, regular.end)), [slot]))
      .map(slot => ({ ...slot, automaticReserve: true }));
    if (!available.length) return normal;
    if (!normal.parts.length || normal.unscheduled >= minPart) {
      for (const part of normal.parts) usage.charge(task, part.day, size(part), category.id);
      const added = cappedParts(available, normal.unscheduled, split, minPart, category, task, usage);
      for (const part of normal.parts) usage.charge(task, part.day, -size(part), category.id);
      if (!added.unscheduled) return { parts: [...normal.parts, ...added.parts], unscheduled: 0 };
    }
    // Rebalance regular and borrowed minutes if a direct extension cannot honor the scheduling limits.
    const total = normal.parts.reduce((sum, part) => sum + size(part), normal.unscheduled);
    const mixed = [...regularSlots, ...available].sort((a, b) => a.day.localeCompare(b.day) ||
      Number(Boolean(a.automaticReserve)) - Number(Boolean(b.automaticReserve)) || a.start - b.start);
    return cappedParts(mixed, total, split, minPart, category, task, usage);
  }

  function reportContinuous(result, task, slot, remaining) {
    const credited = Math.max(0, numeric(task.doneMinutes));
    const room = slot ? size(slot) : 0;
    result.continuousLimit = credited + room;
    if (!task.occurrenceDay && !nowPriority(task) && room > 0 && remaining > room) {
      result.overflowOption = { day: slot.day, start: slot.start, overflow: { blockId: slot.blockId, end: slot.end, credited, until: slot.start + remaining,
        ...(slot.categoryId != null && String(slot.categoryId) !== String(task.categoryId) && { categoryId: slot.categoryId }) } };
    }
  }

  // A saved exact-time appointment keeps its place even inside the automatic sleep sixth; a new one can't be put there,
  // and prayer time stays closed to both.
  function reservationConflicts(id, day, start, end, exactTime = false) {
    const overlaps = entry => entry.day === day.date && start < entry.end && end > entry.start;
    const closed = block => exactTime ? protectedWorshipBlock(block) : protectedBookingBlock(block);
    return day.blocks.some(block => closed(block) && overlaps(block)) || day.bookings.some(overlaps) ||
      [...approvalClaims].some(([owner, claim]) => owner !== id && overlaps(claim));
  }

  function allDayParts(id, task, slot, dates, lowerBound) {
    const day = daysByDate.get(slot.day);
    if (!day || slot.start !== 0 || slot.overflow || slot.day < dates.earliest || slot.day > through ||
        (dates.due && slot.day > dates.due)) return [];
    if (lowerBound && (lowerBound.day > slot.day || lowerBound.day === slot.day && lowerBound.end > 0)) return [];
    const barriers = day.blocks.filter(protectedBookingBlock);
    if (day.gap) barriers.push(day.gap);
    let windows = [{ start: 0, end: dayMinutes }];
    for (const barrier of barriers) windows = windows.flatMap(part => subtract(part, barrier.start, barrier.end));
    for (const window of windows) {
      const end = window.end === day.gap?.start ? day.gap.end : window.end;
      const startsAt = timestampForMinute(slot.day, window.start, day.timeZone);
      const endsAt = timestampForMinute(slot.day, end, day.timeZone);
      if (startsAt == null || endsAt == null || endsAt <= startsAt || reservationConflicts(id, day, window.start, window.end)) return [];
    }
    return windows.flatMap(window => urgentPeriodParts(day, window.start, window.end, task).map(part => ({ ...part, allDay: true })));
  }

  function heldPeriodParts(id, task, slot, dates, lowerBound, allowed) {
    const day = daysByDate.get(slot.day);
    if (!day || slot.day < dates.earliest || slot.day > through || (dates.due && slot.day > dates.due) || lowerBound?.day > slot.day) return [];
    const chosen = validWholePeriods(task, slot);
    if (!chosen.length) return [];
    const template = buildDay(slot.day);
    const categorySlots = allowed.flatMap(category => availableSlots([template], dates.earliest, dates.due, null, category)
      .map(part => ({ ...part, categoryId: category.id })));
    const categorized = categoriesForTask(task).length > 0;
    return remainingWholePeriods(chosen, task.doneMinutes).flatMap(({ period, start }) => {
      if (lowerBound?.day === slot.day && lowerBound.end > start) return [];
      const block = day.blocks.find(block => !protectedBookingBlock(block) && matchesReservedPeriod(block, period));
      const category = categorySlots.find(part => matchesReservedPeriod(part, period));
      if (!block || categorized && !category || reservationConflicts(id, day, start, period.end)) return [];
      const wallEnd = period.end === day.gap?.start ? day.gap.end : period.end;
      const startsAt = timestampForMinute(slot.day, start, day.timeZone);
      const endsAt = timestampForMinute(slot.day, wallEnd, day.timeZone);
      if (startsAt == null || endsAt == null || endsAt <= now.getTime() || endsAt - startsAt !== (period.end - start) * minuteMs) return [];
      return [{ day: slot.day, blockId: block.id, title: block.title, kind: block.kind, start, end: period.end,
        urgent: true, wholePeriod: true, ...(period.partial && { partialPeriod: true }), ...(category && { categoryId: category.categoryId }) }];
    });
  }

  function urgentParts(id, task, slot, remaining, dates, lowerBound, category, allowed) {
    if (slot.allDay) return allDayParts(id, task, slot, dates, lowerBound);
    if (hasPeriodReservation(slot)) return heldPeriodParts(id, task, slot, dates, lowerBound, allowed);
    const confirmed = Math.max(0, numeric(task.doneMinutes));
    const overflow = slot.overflow;
    const credited = overflow ? numeric(overflow.credited, -1) : 0;
    const worked = confirmed - credited;
    const total = worked + remaining;
    if (!validDate(slot.day) || !Number.isInteger(slot.start) || slot.start < 0 || slot.start >= dayMinutes || total > dayMinutes ||
        worked < 0 || credited < 0 || (dates.notBefore && slot.day < dates.notBefore)) return [];
    const first = slot.start + worked;
    const end = slot.start + total;
    const firstDay = shiftDate(slot.day, Math.floor(first / dayMinutes));
    const lastDay = shiftDate(slot.day, Math.floor((end - 1) / dayMinutes));
    if (lastDay < current.date || lastDay > through || (dates.due && lastDay > dates.due) || (lowerBound &&
        (lowerBound.day > firstDay || lowerBound.day === firstDay && lowerBound.end > first % dayMinutes))) return [];

    let prefix;
    if (overflow) {
      if (!category || !Number.isInteger(overflow.end) || overflow.end <= slot.start || overflow.end > dayMinutes ||
          Number.isInteger(overflow.until) && end > overflow.until) return [];
      const sourceDay = daysByDate.get(slot.day);
      const source = sourceDay?.blocks.find(block => block.id === overflow.blockId && block.start <= slot.start && block.end >= overflow.end);
      const prefixEnd = Math.min(overflow.end, end);
      if (slot.day >= current.date && first < prefixEnd) {
        if (!source) return [];
        const start = Math.max(first, slot.day === current.date ? firstAvailableMinute : 0);
        if (prefixEnd > start && !availableSlots([sourceDay], dates.earliest, dates.due, null, category).some(option =>
          option.blockId === overflow.blockId && option.start <= start && continuousWindow({ ...option, start }, task, category).end >= prefixEnd)) return [];
      }
      if (first < prefixEnd && !source) return [];
      if (first < prefixEnd) prefix = { day: slot.day, blockId: source.id, title: source.title, kind: source.kind,
        start: first, end: prefixEnd, urgent: true, overflowPrefix: true };
    }

    const parts = [];
    let endsAt;
    for (let offset = Math.floor(first / dayMinutes); offset * dayMinutes < end; offset += 1) {
      const date = shiftDate(slot.day, offset);
      if (!daysByDate.has(date)) daysByDate.set(date, { ...buildDay(date), open: [] });
      const day = daysByDate.get(date);
      const start = Math.max(0, first - offset * dayMinutes);
      const finish = Math.min(dayMinutes, end - offset * dayMinutes);
      const currentStart = timestampForMinute(date, start, day.timeZone);
      const currentEnd = timestampForMinute(date, finish === day.gap?.start ? day.gap.end : finish, day.timeZone);
      if (currentStart == null || currentEnd == null || currentEnd - currentStart !== (finish - start) * minuteMs ||
          (endsAt != null && endsAt !== currentStart) || reservationConflicts(id, day, start, finish, String(options.newReservationId) !== String(task.seriesId ?? id))) return [];
      endsAt = currentEnd;
      if (prefix?.day === date) parts.push(prefix);
      const tailStart = overflow && date === slot.day ? Math.max(start, overflow.end) : start;
      if (tailStart < finish) parts.push(...urgentPeriodParts(day, tailStart, finish, task));
    }
    if (endsAt <= now.getTime()) return [];
    return parts;
  }

  const prerequisiteResults = new Map();

  function combinedPrerequisites(id) {
    const barrier = barriers.get(id);
    const result = {};
    for (const parent of prerequisiteIds(id)) {
      const next = resolvePrerequisite(parent);
      result.waitingOn ??= next.waitingOn;
      if (next.waitingForMilestone || barriers.has(parent) && next.waitingOn) result.waitingForMilestone = true;
      if (next.reason === 'cycle') result.reason = 'cycle';
      else result.reason ??= next.reason;
      const end = next.lowerBound;
      if (end && (!result.lowerBound || end.endsAt > result.lowerBound.endsAt)) result.lowerBound = end;
    }
    if (barrier?.unfinished) {
      result.waitingOn ??= barrier.unfinished;
      result.reason ??= 'dependency';
    }
    return result;
  }

  function resolvePrerequisite(id) {
    if (prerequisiteResults.has(id)) return prerequisiteResults.get(id);
    if (visiting.has(id)) return { reason: 'cycle' };
    const task = prerequisiteTask(id);
    let result;
    if (task && activeDuration(task)) {
      const placed = place(id);
      result = { lowerBound: placed.bookings.at(-1),
        reason: placed.reason === 'cycle' ? 'cycle' : placed.unscheduled ? 'dependency' : undefined,
        waitingForMilestone: placed.waitingForMilestone,
        waitingOn: placed.waitingOn ?? { taskId: task.seriesId ?? task.id, ...(task.occurrenceDay && { occurrenceDay: task.occurrenceDay }) } };
    } else if (task || barriers.has(id)) {
      // Early completion does not remove earlier unfinished prerequisites.
      visiting.add(id);
      result = combinedPrerequisites(id);
      visiting.delete(id);
    } else result = { reason: 'dependency' };
    prerequisiteResults.set(id, result);
    return result;
  }

  function place(id) {
    if (results.has(id)) return results.get(id);
    const { task, category, allowed, dates, priorityNow, canUseReserve } = definitions.get(id);
    const urgent = urgentReservation(task);
    const remaining = activeDuration(task);
    const result = { bookings: [], remaining, unscheduled: remaining, earliest: dates.earliest,
      due: dates.due ?? (validDate(urgent?.day) ? urgent.day : undefined), alternatives: [] };
    if (remaining && nowPriority(task) && !priorityNow) {
      result.reason = 'priority-day';
      results.set(id, result);
      return result;
    }
    if (visiting.has(id)) return { ...result, reason: 'cycle' };
    visiting.add(id);
    const { reason: dependencyReason, waitingOn, waitingForMilestone, lowerBound } = remaining ? combinedPrerequisites(id) : {};
    if (waitingOn) result.waitingOn = waitingOn;
    if (waitingForMilestone) result.waitingForMilestone = true;
    const claimed = approvalClaims.get(id);
    const approved = claimed && !dependencyReason && (!lowerBound || lowerBound.day < claimed.day ||
      (lowerBound.day === claimed.day && lowerBound.end <= claimed.start)) ? claimed : null;
    if (claimed && !approved) usage.charge(task, claimed.day, -size(claimed), claimed.categoryId);
    const ongoing = id === focusKey && focusPart;
    if (remaining) {
      if (options.blockedWholePeriodTaskId === id || hasPeriodReservation(task.urgentSlot) && !urgent) result.reason = 'urgent-slot';
      else if (!category && !urgent) result.reason = 'category';
      else if (dependencyReason) result.reason = dependencyReason;
      else if (dates.due && dates.due < dates.earliest) result.reason = 'deadline';
      else if (state.freedom && task.anchor) {
        const fixed=state.freedom.fixed(task,daysByDate,remaining,lowerBound);
        if(!fixed.length)result.reason='fixed-conflict';
        else {
          result.bookings=fixed.map(part=>addPart(task,part,false));
          result.unscheduled=0;
        }
      }
      else if (urgent) {
        const overflowCategory = urgent.overflow?.categoryId == null ? category :
          allowed.find(item => String(item.id) === String(urgent.overflow.categoryId));
        const parts = urgentParts(id, task, urgent, remaining, dates, lowerBound, overflowCategory, allowed);
        if (parts.length) {
          result.bookings = parts.map(({ gap, ...part }) => {
            if (gap) {
              const day = daysByDate.get(part.day);
              day.blocks = [...day.blocks, gap].sort((first, second) => first.start - second.start);
            }
            return addPart(task, urgent.overflow ? { ...part, categoryId: overflowCategory.id } : part, Boolean(urgent.allDay));
          });
          if (urgent.allDay) result.remaining = parts.reduce((minutes, part) => minutes + size(part), 0);
          result.unscheduled = hasPeriodReservation(urgent) ? Math.max(0, remaining - parts.reduce((minutes, part) => minutes + size(part), 0)) : 0;
          if (result.unscheduled) result.reason = 'urgent-slot';
        } else result.reason = 'urgent-slot';
      }
      else if (task.calendarSlot) {
        const windows = allowed.map(option => {
          const window = calendarWindow(task, remaining, option, dates, lowerBound);
          return window && { ...window, categoryId: option.id };
        }).filter(Boolean);
        const window = windows.find(item => size(item) >= remaining) || windows.sort((a, b) => size(b) - size(a))[0];
        if (!ongoing) reportContinuous(result, task, window, remaining);
        const part = ongoing || (window && size(window) >= remaining ? booking(window, remaining) : null);
        if (part) { result.bookings = [ongoing || addPart(task, part, false)]; result.unscheduled = 0; }
        else result.reason = 'calendar-slot';
      }
      else {
        const preference = priorityNow ? undefined : task.preferredSlot;
        const preferred = slot => slot.day === preference?.day && slot.blockId === preference.blockId;
        const approvedMinutes = approved ? size(approved) : 0;
        const plannedFocus = ongoing ? focusCredit : 0;
        const lockedCategory = new Set([approved?.categoryId, ongoing?.categoryId].filter(value => value != null).map(String));
        const normalDays = ordinaryDaysFor(task, priorityNow);
        const choices = allowed.filter(option => !lockedCategory.size || lockedCategory.has(String(option.id))).map(category => {
          const split = !task.contiguous && category.split !== false;
          const minPart = bounded(category.minPart, 1, dayMinutes, 1);
          const normal = availableSlots(normalDays, dates.earliest, dates.due, ongoing || lowerBound, category);
          // An urgent flexible work item can use the first eligible day's midday
          // break before carrying work forward. Keep its actual deadline intact.
          const restId = state.settings?.deadlineRestBlockId;
          if (restId && (category.id === 'work'||state.settings.weeklyLife&&category.id==='learning') && task.urgent === true && !approved && !task.approvedSlot && !task.habit) {
            const first = daysByDate.get(dates.earliest);
            if (first) {
              const extra = reserveWindows(category, dates, ongoing || lowerBound, null, [first])
                .filter(slot => slot.blockId === restId || slot.blockId.startsWith(restId + '-') || state.settings.weeklyLife&&slot.blockId==='afternoon-rest')
                .map(slot => ({ ...slot, automaticReserve: true }));
              if (extra.length) {
                normal.push(...extra);
                normal.sort((a,b) => a.day.localeCompare(b.day) || a.start - b.start);
              }
            }
          }
          if (priorityNow) normal.sort((a, b) => a.start - b.start);
          const parts = approved ? [approved] : [];
          const toPlace = remaining - approvedMinutes - plannedFocus;
          if (toPlace > 0 && !(ongoing && !split)) {
            const project = slots => preferredParts(slots, toPlace, split, minPart, category, task, usage, dates.due, Boolean(approved), datedPrerequisites.has(id));
            const ordered = preference && normal.some(preferred) ? normal.filter(slot => slot.day >= preference.day)
              .sort((a, b) => a.day.localeCompare(b.day) || Number(preferred(b)) - Number(preferred(a))) : null;
            const nearDay = !priorityNow && state.settings?.flexibleTime && category.days?.length < 7 && !category.daysOnly && normal[0] && shiftDate(normal[0].day, 1);
            const favored = nearDay && normal.filter(slot => slot.day <= nearDay && category.days.includes(weekday(slot.day)));
            const suggestion = ordered ? project(ordered) : favored?.length ? project(favored) : null;
            const regular = ledger ? ledger.fit(normal,task,project,dates.due,through,toPlace) : suggestion && !suggestion.unscheduled ? suggestion : project(normal);
            let projection = regular;
            const original = options.reservePlan?.tasks[task.seriesId ?? id];
            const shortage = task.occurrenceDay ? original?.occurrences?.[task.occurrenceDay]?.unscheduled : original?.unscheduled;
            if (regular.unscheduled && canUseReserve && shortage) {
              const reserves = reserveWindows(category, dates, ongoing || lowerBound, options.reservePlan.spare);
              const rescue = projectWithReserve(task, category, regular, normal, reserves, split, minPart);
              if (!rescue.unscheduled || (state.settings?.deadlineRestBlockId && rescue.unscheduled < regular.unscheduled)) projection = rescue;
            }
            parts.push(...projection.parts);
          }
          parts.sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
          const booked = parts.reduce((minutes, part) => minutes + size(part), 0);
          const reserveMinutes = parts.reduce((minutes, part) => minutes + (part.automaticReserve ? size(part) : 0), 0);
          const preferredFirst = Boolean(parts[0] && preferred(parts[0]));
          const start = parts[0] ? timestampForMinute(parts[0].day, parts[0].start, daysByDate.get(parts[0].day).timeZone) : Infinity;
          return { category, split, minPart, normal, parts, booked, reserveMinutes, preferredFirst, start };
        });
        const selected = choices.sort((a, b) => b.booked - a.booked || a.reserveMinutes - b.reserveMinutes ||
          Number(b.preferredFirst) - Number(a.preferredFirst) || (constrainedDemand.get(a.category.id) ?? 0) - (constrainedDemand.get(b.category.id) ?? 0) ||
          a.start - b.start)[0];
        const { parts, split, minPart } = selected;
        if (!split && !approved && !ongoing) {
          const windows = choices.flatMap(option => option.normal.map(slot =>
            ({ ...continuousWindow(slot, task, option.category), categoryId: option.category.id }))).filter(slot => size(slot) > 0);
          const first = parts[0];
          const placed = first && windows.find(slot => slot.day === first.day && slot.blockId === first.blockId && slot.start === first.start &&
            String(slot.categoryId) === String(selected.category.id));
          const preferred = preference && windows.filter(slot => slot.day === preference.day && slot.blockId === preference.blockId);
          const limit = (preferred?.length ? preferred : windows).reduce((longest, slot) => !longest || size(slot) > size(longest) ? slot : longest, null);
          reportContinuous(result, task, (first?.automaticReserve && first) || placed || limit, remaining);
        }
        result.bookings = [...(ongoing ? [ongoing] : []), ...parts.map(part => addPart(task, { ...part, categoryId: selected.category.id }, part === approved))];
        result.unscheduled = Math.max(0, remaining - plannedFocus - selected.booked);
        if (result.unscheduled) {
          result.reason = task.approvedSlot && !approved ? 'approval' : dates.earliest > through ? 'horizon' : 'capacity';
          if (!approved && !ongoing) approvalQueue.set(id, { task, parts, category: selected.category, dates, split, minPart, lowerBound });
        }
      }
    }
    visiting.delete(id);
    results.set(id, result);
    return result;
  }

  const sorted = [...definitions].sort(compareEntries);
  for (const [id] of sorted) place(id);
  let order = 0;
  for (const entry of results.values()) entry.order = order++;

  for (const [id, { task, parts, category, dates, split, minPart, lowerBound }] of options.includeAlternatives === false ? [] : approvalQueue) {
    const result = results.get(id);
    const amount = split && result.remaining >= minPart ? Math.max(result.unscheduled, minPart) : result.unscheduled;
    const regular = mergeCandidateSlots([...parts, ...availableSlots(ordinaryDaysFor(task), dates.earliest, dates.due, lowerBound, category)]);
    for (const part of parts) usage.charge(task, part.day, -size(part));
    for (const slot of availableSlots(workingDays, dates.earliest, dates.due, lowerBound, category, true)) {
      if (result.alternatives.length >= 3) break;
      if (amount > Math.min(size(slot), usage.dayLeft(category, slot.day, task), usage.weekLeft(category, slot.day))) continue;
      usage.charge(task, slot.day, amount);
      const remainder = result.remaining - amount;
      const fits = !remainder || !preferredParts(regular, remainder, split, minPart, category, task, usage, dates.due, true).unscheduled;
      usage.charge(task, slot.day, -amount);
      if (fits) result.alternatives.push(withDates(booking(slot, amount), daysByDate.get(slot.day)));
    }
    for (const part of parts) usage.charge(task, part.day, size(part));
  }

  function deadlineForecast() {
    if (!options.deadlineForecast) return undefined;
    const warnings = [];
    for (const [id, { task, commitmentDue, deadlineSource, canUseReserve, dates, allowed }] of definitions) {
      const result = results.get(id);
      if (!commitmentDue || commitmentDue > through || task.habit || !result?.remaining) continue;
      const context = { taskId: task.seriesId ?? task.id, due: dates.due, deadlineSource,
        ...(task.occurrenceDay && { occurrenceDay: task.occurrenceDay }) };
      const reserved = result.bookings.filter(part => part.automaticReserve);
      if (result.unscheduled) {
        warnings.push({ ...context, kind: 'shortfall', minutes: result.unscheduled,
          ...(result.waitingOn && { waitingOn: result.waitingOn }) });
        continue;
      }
      if (reserved.length) {
        warnings.push({ ...context, kind: 'reserve', minutes: reserved.reduce((sum, part) => sum + size(part), 0), reserve: reserved[0] });
        continue;
      }
      const booking = result.bookings.find(part => part.startsAt >= now.getTime() &&
        !(part.day === current.date && part.start === firstAvailableMinute &&
          daysByDate.get(part.day).blocks.some(block => block.id === part.blockId && block.start < part.start)));
      if (!canUseReserve || !booking || booking.startsAt - now.getTime() > 2 * dayMs) continue;
      for (const part of result.bookings) usage.charge(task, part.day, -size(part), part.categoryId);
      function checkSpace(minutes, after, includeReserve) {
        let best = { unscheduled: minutes };
        for (const category of allowed) {
          const split = !task.contiguous && category.split !== false;
          const minPart = bounded(category.minPart, 1, dayMinutes, 1);
          const next = [...availableSlots(ordinaryDaysFor(task), dates.earliest, dates.due, after, category),
            ...result.bookings.filter(part => String(part.categoryId) === String(category.id) && (!after || part.day >= after.day))
              .map(part => part.day === after?.day ? { ...part, start: Math.max(part.start, after.end) } : part)
              .filter(part => size(part) > 0)];
          const regularSlots = mergeCandidateSlots(next);
          const regular = cappedParts(regularSlots, minutes, split, minPart, category, task, usage);
          if (!regular.unscheduled) return { unscheduled: 0 };
          const attempted = includeReserve
            ? projectWithReserve(task, category, regular, regularSlots, reserveWindows(category, dates, after), split, minPart)
            : regular;
          if (!attempted.unscheduled) {
            const borrowed = attempted.parts.filter(part => part.automaticReserve);
            if (!borrowed.length) return { unscheduled: 0 };
            const reserveMinutes = borrowed.reduce((sum, part) => sum + size(part), 0);
            if (best.unscheduled || reserveMinutes < best.reserveMinutes) {
              best = { unscheduled: 0, reserve: withDates(borrowed[0], daysByDate.get(borrowed[0].day)), reserveMinutes };
            }
          } else {
            if (attempted.unscheduled < best.unscheduled) best = { unscheduled: attempted.unscheduled };
          }
        }
        return best;
      }
      const ifMissed = checkSpace(result.remaining, booking, true);
      if (ifMissed.unscheduled) warnings.push({ ...context, kind: 'miss-deadline', minutes: ifMissed.unscheduled, booking });
      else if (ifMissed.reserve) warnings.push({ ...context, kind: 'miss-reserve', minutes: ifMissed.reserveMinutes, booking, reserve: ifMissed.reserve });
      else {
        const buffer = Math.min(30, Math.max(5, Math.ceil(result.remaining / 25) * 5));
        const projected = checkSpace(result.remaining + buffer, null, false);
        if (projected.unscheduled) warnings.push({ ...context, kind: 'overrun', minutes: projected.unscheduled, booking });
      }
      for (const part of result.bookings) usage.charge(task, part.day, size(part), part.categoryId);
    }
    return warnings;
  }

  function eligibleForDay(id, day) {
    const category = categories.get(id);
    return category && (!validDate(category.startDate) || day.date >= category.startDate) &&
      (!Array.isArray(category.days) || (day.flexible && !category.daysOnly) || category.days.includes(day.weekday)) ? category : undefined;
  }

  const taskResults = new Map([...tasks.keys()].map(id => {
    const recurring = series.get(id);
    if (!recurring) return [id, results.get(id)];
    const occurrences = Object.fromEntries([...recurring.occurrences].map(([day, key]) => [day, results.get(key)]));
    const all = Object.values(occurrences);
    const next = all.find(result => result.remaining);
    return [id, { remaining: next?.remaining ?? 0, unscheduled: next?.unscheduled ?? 0,
      reason: next?.reason, waitingOn: next?.waitingOn, waitingForMilestone: next?.waitingForMilestone,
      due: recurring.until, order: next?.order ?? all[0]?.order,
      continuousLimit: next?.continuousLimit, alternatives: [],
      bookings: all.flatMap(result => result.bookings), occurrences }];
  }));

  function workStatus(goal, milestone) {
    const goalId = String(goal.id);
    const items = [...tasks].filter(([, task]) => linksForTask(task).some(link => link.goalId === goalId &&
      (!milestone || link.milestoneId === String(milestone.id))));
    const projections = items.map(([id]) => taskResults.get(id));
    const fields = new Set([goal.categoryId, ...items.flatMap(([, task]) => categoriesForTask(task))].filter(value => value != null).map(String));
    const due = [goal.due, milestone?.due].filter(validDate).sort()[0];
    const fromDate = [current.date, goal.startDate, milestone?.startDate].filter(validDate).sort().at(-1);
    const end = due && due < through ? due : through;
    const inWindow = workingDays.filter(date => !date.recovery && date.date >= fromDate && date.date <= end);
    const available = pooledCapacity(inWindow, (id, day) => !fields.size || fields.has(id) ? eligibleForDay(id, day) : undefined, usage);
    return { completed: projections.filter(item => !item.remaining).length, total: projections.length,
      remaining: projections.reduce((sum, item) => sum + item.remaining, 0),
      unscheduled: projections.reduce((sum, item) => sum + item.unscheduled, 0), available, due, through: end };
  }

  const goalStatus = Object.fromEntries([...goals].map(([id, goal]) => [id, { ...workStatus(goal),
    milestones: Object.fromEntries((goal.milestones ?? []).map(item => [item.id, workStatus(goal, item)])) }]));
  const deadlineWarnings = deadlineForecast();
  const days = visibleDates.map(date => {
    const record = daysByDate.get(date);
    const { open, gap, ...day } = record;
    const free = open.filter(slot => !slot.fallback);
    return { ...day, ...(gap && { clockGap: gap }), bookings: day.bookings.sort((a, b) => a.start - b.start), free,
      availableMinutes: pooledCapacity([record], eligibleForDay, usage) };
  });
  const reserves = options.includeReserves ? workingDays.flatMap(day => day.open.filter(slot => slot.fallback).map(slot => withDates(slot, day))) : [];
  const spareReserve = options.collectSpare ? new Map(workingDays.map(day => [day.date, spareDeadlineSlots(day)])) : undefined;
  return { days, tasks: Object.fromEntries(taskResults), goals: goalStatus, today: current.date, through,
    weekStart, ...(deadlineWarnings && { deadlineWarnings }), ...(spareReserve && { spareReserve }), ...(options.includeReserves && { reserves }) };
}

function deadlineShortfall(before, after) {
  if (after?.occurrences) return Object.entries(after.occurrences).reduce((minutes, [day, instance]) =>
    minutes + deadlineShortfall(before?.occurrences?.[day], instance), 0);
  return after?.due ? Math.max(0, after.unscheduled - (before?.due ? before.unscheduled : 0)) : 0;
}

function taskInstances(projection) {
  if (!projection) return [];
  return projection.occurrences ? Object.entries(projection.occurrences) : [[undefined, projection]];
}

export function taskDeadlineRisks(tasks, plan) {
  return tasks.flatMap(task => taskInstances(plan.tasks[task.id]).flatMap(([day, status]) => validDate(status.due) && status.unscheduled > 0
    ? [{ task, day, due: status.due, shortfall: status.unscheduled, alternative: status.alternatives?.[0] }]
    : []));
}

export function planDisplacements(tasks, previous, plan, excludedId, { protectFlexible = false } = {}) {
  return tasks.flatMap(task => {
    if (String(task.id) === String(excludedId)) return [];
    const before = previous.tasks[task.id];
    const after = plan.tasks[task.id];
    if (!before || !after) return [];
    const shortfall = taskInstances(before).reduce((minutes, [day, instance]) => {
      const next = day ? after.occurrences?.[day] : after;
      if (!next && (task.repeat?.until || task.due || instance.bookings.some(part => part.urgent || task.calendarSlot))) {
        return minutes + instance.remaining - instance.unscheduled;
      }
      if (protectFlexible && next) return minutes + Math.max(0, next.unscheduled - instance.unscheduled);
      return minutes + (instance.due ? deadlineShortfall(instance, next) : 0);
    }, 0);
    const lostApproval = task.approvedSlot && before.bookings.some(prior => prior.fallback && !after.bookings.some(part =>
      part.fallback && part.day === prior.day && part.start === prior.start && part.end === prior.end));
    const lostFocus = before.bookings.some(prior => prior.focusing && !after.bookings.some(part =>
      part.focusing && part.day === prior.day && part.start === prior.start && part.end === prior.end));
    return shortfall || lostApproval || lostFocus ? [{ task, shortfall }] : [];
  });
}

function movableDeadlineSlots(tasks, plan, originalDays, categories) {
  const shared = [];
  const windows = new Map();
  for (const task of tasks) {
    if (nowPriority(task) || legacyImportantUrgent(task) || task.calendarSlot || task.fixedDay || urgentReservation(task)) continue;
    for (const [, status] of taskInstances(plan.tasks[task.id])) {
      if (!status.due) continue;
      const parts = status.bookings.filter(part => !part.fallback && !part.focusing);
      if (!parts.length) continue;
      const category = categories.get(String(parts[0].categoryId));
      if (!category) continue;
      if (task.approvedSlot || task.dependsOn) {
        shared.push(...parts);
        continue;
      }
      const key = `${category.id}\u0000${status.earliest}\u0000${status.due}`;
      if (!windows.has(key)) windows.set(key, { category, start: status.earliest, end: status.due, parts: [] });
      windows.get(key).parts.push(...parts);
    }
  }
  for (const { category, start, end, parts } of windows.values()) {
    const eligible = availableSlots(originalDays, start, end, null, category);
    // Tasks that jointly occupy every eligible minute must keep that time before the deadline.
    if (eligible.reduce((minutes, slot) => minutes + size(slot), 0) > parts.reduce((minutes, part) => minutes + size(part), 0)) {
      shared.push(...parts);
    }
  }
  return shared;
}

function planCalendar(rawState, now) {
  const state = withGeneralCategory(rawState, { calendar: true });
  const calendar = calendarFor(state);
  const current = scheduleClock(state.settings, now, calendar.baseZone);
  const days = new Map();
  return {
    current, days,
    buildDay(date) {
      if (!days.has(date)) {
        const base=calendar.buildDay(date);
        days.set(date,state.freedom?state.freedom.shape(base,calendar.buildDay):base);
      }
      return { ...days.get(date), bookings: [] };
    },
  };
}

function releaseExpiredAppointments(state, calendar) {
  const { current, buildDay } = calendar;
  let changed = false;
  const tasks = state.tasks?.map(task => {
    if (!activeDuration(task) || task.repeat || task.habit || task.occurrenceDay || task.urgentSlot || nowPriority(task) ||
        String(task.id) === String(state.activeFocus?.taskId)) return task;
    const slot = task.calendarSlot;
    const fixedExpired = validDate(task.fixedDay) && task.fixedDay < current.date;
    let slotExpired = validDate(slot?.day) && slot.day < current.date;
    if (slot?.day === current.date && Number.isInteger(slot.start)) {
      const source = Number.isFinite(slot.offset) && buildDay(slot.day).blocks.find(block => block.id === String(slot.blockId));
      const start = Number.isFinite(source?.anchorStart) ? source.anchorStart + slot.offset : slot.start;
      const capacity = slot.end > slot.start ? slot.end - slot.start : dayMinutes;
      const minutes = Math.min(capacity, bounded(task.minutes, 0, dayMinutes, 0));
      slotExpired = minutes > 0 && current.minute >= start + minutes;
    }
    if (!slotExpired && !fixedExpired) return task;
    changed = true;
    return { ...task, ...(slotExpired && { calendarSlot: undefined }), ...(fixedExpired && { fixedDay: undefined }) };
  });
  return changed ? { ...state, tasks } : state;
}

function recordedCalendarWindow(task) {
  const slot = task.calendarSlot;
  return Number.isInteger(slot?.windowStart) && Number.isInteger(slot.start) &&
    slot.start >= slot.windowStart && slot.end >= slot.start + task.minutes;
}

function appointmentFits(task, day) {
  const slot = task.calendarSlot;
  const categories = categoriesForTask(task);
  const duration = bounded(task.minutes, 0, dayMinutes * 60, 0);
  return day.open.some(period => {
    if (period.fallback || period.blockId !== String(slot.blockId) || !period.categoryIds.some(id => categories.includes(id))) return false;
    const start = Number.isFinite(slot.offset) && Number.isFinite(period.anchorStart) ? period.anchorStart + slot.offset : slot.start;
    return start >= period.start && start + duration <= period.end;
  });
}

function reflowCalendarAppointments(state, calendar, previousCalendar = null) {
  let changed = false;
  const tasks = state.tasks?.map(task => {
    const slot = task.calendarSlot;
    if (!validDate(slot?.day) || slot.day < calendar.current.date || !Number.isInteger(slot.start) ||
        !activeDuration(task) || task.repeat || task.habit || task.occurrenceDay || task.urgentSlot || task.approvedSlot ||
        nowPriority(task) || String(task.id) === String(state.activeFocus?.taskId)) return task;
    // Existing installs already hold the original bounds when the task was placed from the calendar.
    const bookedBefore = previousCalendar ? appointmentFits(task, previousCalendar.buildDay(slot.day)) : recordedCalendarWindow(task);
    if (!bookedBefore || appointmentFits(task, calendar.buildDay(slot.day))) return task;
    changed = true;
    return { ...task, calendarSlot: undefined, earliest: [task.earliest, slot.day].filter(validDate).sort().at(-1) };
  });
  return changed ? { ...state, tasks } : state;
}

export function reflowPeriodAppointments(state, next, now = new Date()) {
  if (!state.tasks?.some(task => task.calendarSlot)) return state.tasks;
  return reflowCalendarAppointments(next, planCalendar(next, now), planCalendar(state, now)).tasks;
}

// A task keeps going on the same day up to a normal deep-work stretch instead of spreading into small daily pieces.
const automaticDailyMinutes = 180;

export const generalCategoryId = '__general';
// Relationship follow-ups carry a nightPeriod; these built-in categories book them into the matching night quarter only.
export const nightCategoryIds = Object.freeze({ first: '__night-first', second: '__night-second' });

// Tasks the user did not file under a category still get placed automatically in open, unprotected time.
export function withGeneralCategory(state = {}, { calendar = false } = {}) {
  const tasks = state.tasks ?? [];
  const nightTask = task => !task.urgentSlot && !task.calendarSlot && ['first', 'second', 'any'].includes(task.nightPeriod);
  const needsGeneral = task => !task.habit && !task.urgentSlot && !nightTask(task) && !categoriesForTask(task).length;
  const religious = religiousGoalIds(state);
  const religiousTask = task => religious.size > 0 && !task.habit && !task.urgentSlot && !task.calendarSlot && !nightTask(task) &&
    linksForTask(task).some(link => religious.has(link.goalId));
  // The calendar always offers the general category, so a draft that is not saved yet still finds open time.
  if (!calendar && !tasks.some(needsGeneral) && !tasks.some(nightTask) && !tasks.some(religiousTask)) return state;
  const categories = (state.categories ?? []).some(category => String(category.id) === generalCategoryId) ? state.categories :
    [...(state.categories ?? []), // No piece shorter than 25 minutes unless it finishes the task, so a short errand stays in one sitting.
    { id: generalCategoryId, title: 'عام', name: 'عام', generalAccess: true, builtIn: true, minPart: 25 }];
  // Like relationships, religious tasks live in their own windows only: adhan → iqama, qiyam and the «علم شرعي» morning.
  const religion = tasks.some(religiousTask) ? [{ id: religionCategoryId, title: 'الدين', linkedOnly: true, builtIn: true, minPart: 5 }] : [];
  const night = tasks.some(nightTask) ? [{ id: nightCategoryIds.first, title: 'وقت الأسرة', linkedOnly: true, builtIn: true },
    { id: nightCategoryIds.second, title: 'العلاقات', linkedOnly: true, builtIn: true }] : [];
  return { ...state, categories: [...categories, ...[...night, ...religion].filter(item => !categories.some(category => String(category.id) === item.id))],
    tasks: tasks.map(task => religiousTask(task) ? { ...task, categoryId: religionCategoryId, categoryIds: [] } : nightTask(task) ? { ...task, categoryId: task.nightPeriod === 'second' ? nightCategoryIds.second : nightCategoryIds.first,
      categoryIds: task.nightPeriod === 'any' ? [nightCategoryIds.second] : [] } : !needsGeneral(task) ? task : { ...task, categoryId: generalCategoryId }) };
}

export function buildPlan(rawState = {}, options = {}) {
  const state = withGeneralCategory(rawState);
  const now = new Date(options.now ?? Date.now());
  const calendar = planCalendar(state, now);
  // Recover appointments changed in earlier versions as well as appointments whose time has passed.
  const available = reflowCalendarAppointments(releaseExpiredAppointments(state, calendar), calendar);
  return planWithCalendar(available, { ...options, now, deadlineForecast: options.deadlineForecast !== false }, calendar);
}

function planWithCalendar(state, clock, templates) {
  if ((!state.settings?.automaticSchedule && !state.settings?.deadlineRestBlockId) || !state.settings.flexibleTime) {
    return rankedPlanWithCalendar(state, { ...clock, deadlineForecast: false }, templates);
  }
  const tasks = state.tasks ?? [];
  const goals = new Map((state.goals ?? []).map(goal => [String(goal.id), goal]));
  const realDeadlines = tasks.filter(task => validDate(task.due) || taskGoalWindow(task, goals).end ||
    (state.settings?.deadlineRestBlockId && ['work','learning'].includes(task.categoryId) && (task.fixedDay || task.priorityDay || task.repeat?.days?.length)));
  if (!realDeadlines.some(activeDuration)) return rankedPlanWithCalendar(state, clock, templates);
  const scheduling = { ...clock, collectSpare: true };
  const shortages = plan => realDeadlines.filter(task => taskInstances(plan.tasks[task.id]).some(([, item]) => validDate(item.due) && item.unscheduled));
  const improves = (before, after) => !planDisplacements(tasks, before, after).length &&
    shortages(before).some(task => deadlineShortfall(after.tasks[task.id], before.tasks[task.id]) > 0);
  let plan = rankedPlanWithCalendar(state, scheduling, templates);
  if (shortages(plan).length && tasks.some(task => categoriesForTask(task).length > 1 && activeDuration(task))) {
    const alternative = rankedPlanWithCalendar(state, { ...scheduling, preferConstrained: true }, templates);
    if (improves(plan, alternative)) plan = alternative;
  }
  if (shortages(plan).length && [...plan.spareReserve.values()].some(slots => slots.length > 0)) {
    const rescued = rankedPlanWithCalendar(state, { ...scheduling, preferConstrained: true,
      reservePlan: { spare: plan.spareReserve, tasks: plan.tasks } }, templates);
    if (improves(plan, rescued)) plan = rescued;
  }
  const { spareReserve, ...visible } = plan;
  return visible;
}

// Every entry point (plans, task and goal reviews, period placement) gets the same automatic categories,
// so a task or draft without a category is placed in open time everywhere, not only in buildPlan.
function rankedPlanWithCalendar(rawState, clock, templates) {
  const state = withGeneralCategory(rawState);
  const { current, days } = templates;
  const tasks = state.tasks ?? [];
  const activeNow = tasks.filter(task => currentNowPriority(task, current.date) && activeDuration(task));
  const otherTasks = tasks.filter(task => !nowPriority(task));
  function schedule(promoted) {
    const ranked = schedulePlan(state, clock, templates, promoted);
    if (!activeNow.some(task => ranked.tasks[task.id]?.bookings.length) || !otherTasks.some(task =>
      taskInstances(ranked.tasks[task.id]).some(([, instance]) => instance.due && instance.unscheduled))) return ranked;

    // Give existing deadline work an uncontested plan to measure the cost of advancing today's first choices.
    const deadlinesFirst = schedulePlan(state, clock, templates, promoted, true);
    const displaced = planDisplacements(otherTasks, deadlinesFirst, ranked);
    if (!displaced.length) return ranked;

    const protect = new Set(displaced.map(({ task }) => String(task.id)));
    const guarded = schedulePlan(state, clock, templates, promoted, protect);
    return planDisplacements(otherTasks, deadlinesFirst, guarded).length ? deadlinesFirst : guarded;
  }
  const baseline = schedule();
  if (!state.settings?.flexibleTime) return baseline;
  const importantUrgent = tasks.filter(legacyImportantUrgent);
  const highestPriority = [...activeNow, ...importantUrgent];
  const urgent = importantUrgent.filter(task => !task.calendarSlot && !task.fixedDay &&
    !task.repeat?.days?.length && !urgentReservation(task) && String(task.id) !== String(state.activeFocus?.taskId) &&
    baseline.tasks[task.id]?.remaining && !baseline.tasks[task.id].due);
  if (!urgent.length) return baseline;

  const today = days.get(baseline.today);
  const minute = current.minute + Number(clock.now.getTime() % minuteMs !== 0);
  const originalDays = [...days.values()].filter(day => day.date >= baseline.today && day.date <= baseline.through)
    .map(day => day !== today ? day : { ...day, open: day.open.map(slot => ({ ...slot, start: Math.max(slot.start, minute) })) });
  const categories = new Map((state.categories ?? []).map(category => [String(category.id), category]));
  const sharedSlots = movableDeadlineSlots(tasks, baseline, originalDays, categories);
  const startAt = task => task.bookings[0]?.startsAt ?? Infinity;
  const candidates = urgent.filter(task => {
    const booking = baseline.tasks[task.id];
    const categoryIds = categoriesForTask(task);
    return sharedSlots.some(slot => slot.day >= booking.earliest && slot.startsAt < startAt(booking) &&
      slot.categoryIds.some(id => categoryIds.includes(id)));
  }).sort((a, b) => baseline.tasks[a.id].order - baseline.tasks[b.id].order);
  if (!candidates.length) return baseline;

  const ids = candidates.map(task => String(task.id));
  const protectsPriority = (previous, next) => highestPriority.every(task => taskInstances(previous.tasks[task.id]).every(([day, before]) => {
    const after = day ? next.tasks[task.id]?.occurrences?.[day] : next.tasks[task.id];
    return after && startAt(after) <= startAt(before) && after.unscheduled <= before.unscheduled;
  }));
  const protectedPlan = (next, previous) => !planDisplacements(tasks, baseline, next).length && protectsPriority(previous, next);
  const advances = (next, previous, id) => startAt(next.tasks[id]) < startAt(previous.tasks[id]);
  const first = schedule(new Set(ids));
  if (protectedPlan(first, baseline) && ids.some(id => advances(first, baseline, id))) return first;

  // If promoting the whole group costs a deadline, keep only safe individual promotions.
  let chosen = baseline;
  const promoted = new Set();
  if (ids.length > 1) for (const id of ids) {
    const trial = schedule(new Set([...promoted, id]));
    if (protectedPlan(trial, chosen) && advances(trial, chosen, id)) {
      promoted.add(id);
      chosen = trial;
    }
  }
  return chosen;
}

export function reviewGoalChange(state, draft, options = {}) {
  const clock = { ...options, now: new Date(options.now ?? Date.now()) };
  const calendar = planCalendar(state, clock.now);
  const original = state.goals ?? [];
  const match = goal => String(goal.id) === String(draft.id);
  const prior = original.find(match);
  const goals = prior ? original.map(goal => match(goal) ? draft : goal) : [...original, draft];
  const previous = planWithCalendar(state, clock, calendar);
  const goalBoundsChanged = draft.due !== prior?.due || draft.startDate !== prior?.startDate;
  const invalidGoal = goalBoundsChanged && validDate(draft.due) && validDate(draft.startDate) && draft.due < draft.startDate;
  const invalidStage = (draft.milestones ?? []).find(stage => {
    const saved = prior?.milestones?.find(item => String(item.id) === String(stage.id));
    const bounds = milestoneDateBounds(draft, stage.id);
    const previousBounds = milestoneDateBounds(prior, stage.id);
    const changed = goalBoundsChanged || saved?.due !== stage.due || saved?.startDate !== stage.startDate ||
      previousBounds.min !== bounds.min || previousBounds.max !== bounds.max;
    return changed && (dateOutside(stage.due, bounds.min, bounds.max) || dateOutside(stage.startDate, draft.startDate, draft.due));
  });
  if (invalidGoal || invalidStage) {
    return { goals: original, plan: previous, conflict: 'bounds', affected: [], message: invalidGoal ?
      'اختر موعدًا للهدف بعد بدايته.' : `راجع موعد «${invalidStage.title}». يجب أن يوافق ترتيب المراحل ومدة الهدف.` };
  }
  const plan = planWithCalendar({ ...state, goals }, clock, calendar);
  const affected = planDisplacements(state.tasks ?? [], previous, plan, undefined, { protectFlexible: true }).map(({ task }) => task);
  const insufficient = (state.tasks ?? []).filter(task => linksForTask(task).some(link => link.goalId === String(draft.id)) &&
    deadlineShortfall(previous.tasks[task.id], plan.tasks[task.id]));
  return { goals, plan, conflict: affected.length ? 'displaced' : insufficient.length ? 'capacity' : null,
    affected: [...new Set([...affected, ...insufficient])] };
}

function dateOutside(date, start, end) {
  return validDate(date) && (validDate(start) && date < start || validDate(end) && date > end);
}

export function taskInheritedWindow(state, task) {
  const goals = new Map((state.goals ?? []).map(goal => [String(goal.id), goal]));
  return taskGoalWindow(task, goals);
}

export function canSetTaskDependency(tasks, taskId, parentId, goals = []) {
  const byId = new Map(tasks.map(item => [String(item.id), item]));
  const goalMap = new Map(goals.map(goal => [String(goal.id), goal]));
  const { behind, barriers } = milestoneBarriers(byId, goalMap, new Map(), undefined);
  const root = String(taskId);
  const visiting = new Set([root]);
  const verified = new Set();
  const taskRefs = (id, explicit) => [...(behind.get(id) ?? []), ...(explicit != null && explicit !== '' ? [String(explicit)] : [])];
  function acyclic(id) {
    if (visiting.has(id)) return false;
    if (verified.has(id)) return true;
    const gate = barriers.get(id);
    const task = byId.get(id);
    if (!gate && !task) return false;
    const refs = gate ? [...(gate.prior ? [gate.prior] : []), ...gate.refs] : taskRefs(id, task.dependsOn);
    visiting.add(id);
    if (!refs.every(acyclic)) return false;
    visiting.delete(id);
    verified.add(id);
    return true;
  }
  return taskRefs(root, parentId).every(acyclic);
}

function fitsTaskWindow(draft, projection) {
  if (!activeDuration(draft)) return true;
  const instances = taskInstances(projection);
  return instances.length > 0 && instances.every(([, instance]) => !instance.unscheduled);
}

function taskPlanReview(state, draft, previous, options, calendar) {
  const stored = state.tasks ?? [];
  const original = stored.find(item => String(item.id) === String(draft.id));
  const tasks = original ? stored.map(item => item === original ? draft : item) : [...stored, draft];
  const urgent = urgentReservation(draft);
  const originalUrgent = original?.urgentSlot;
  const wantsWholePeriod = hasPeriodReservation(draft.urgentSlot);
  const chosen = wantsWholePeriod && urgent ? validWholePeriods(draft, urgent) : [];
  const priorPeriods = originalUrgent?.day === urgent?.day ? reservedPeriods(originalUrgent) : [];
  const added = chosen.filter(part => !priorPeriods.some(prior => prior && Boolean(prior.partial) === Boolean(part.partial) &&
    matchesWholePeriod(prior, part)));
  const day = added.length ? calendar.buildDay(urgent.day) : null;
  const otherBookings = added.some(part => part.partial) ? Object.entries(previous.tasks).flatMap(([id, task]) =>
    id === String(draft.id) ? [] : task.bookings.filter(booking => booking.day === urgent.day)) : [];
  // Minute-granularity selections can be saved during their first minute.
  const minuteStart = new Date(Math.floor(options.now.getTime() / minuteMs) * minuteMs);
  const invalidPeriod = wantsWholePeriod && (!chosen.length || added.some(part => {
    const block = day.blocks.find(block => !protectedBookingBlock(block) && matchesReservedPeriod(block, part));
    if (!block || periodHasStarted(day, part.start, part.partial ? minuteStart : options.now)) return true;
    return part.partial && (day.closed || !periodHasStarted(day, block.start, options.now) ||
      otherBookings.some(booking => booking.start < part.end && part.start < booking.end));
  }));
  const newSeriesPin = draft.repeat?.days?.length && draft.calendarSlot &&
    (draft.minutes !== original?.minutes || JSON.stringify(draft.calendarSlot) !== JSON.stringify(original?.calendarSlot));
  const plan = planWithCalendar({ ...state, tasks }, { ...options,
    ...(invalidPeriod && { blockedWholePeriodTaskId: String(draft.id) }),
    ...(newSeriesPin && { strictRecurringCalendarId: String(draft.id) }),
  }, calendar);
  const task = plan.tasks[draft.id];
  const baseline = previous.tasks[draft.id];
  const changedId = key => String(original?.[key] ?? '') !== String(draft[key] ?? '');
  const changed = key => JSON.stringify(original?.[key]) !== JSON.stringify(draft[key]);
  const wantsNow = nowPriority(draft);
  const changedNow = wantsNow && (changedId('priority') || changedId('priorityDay'));
  const invalidNow = wantsNow && (!validNowPriority(draft) || changedNow && !currentNowPriority(draft, calendar.current.date));
  const incompleteNow = wantsNow && changedNow && !fitsTaskWindow(draft, task);
  const assignmentChanged = changedId('goalId') || changedId('milestoneId') || changed('goalLinks');
  const dependencyChanged = changedId('dependsOn');
  const scheduleChanged = original && ['categoryId', 'categoryIds', 'earliest', 'due', 'fixedDay', 'calendarSlot', 'urgentSlot', 'preferredSlot', 'approvedSlot',
    'repeat', 'minutes', 'priority', 'importance', 'priorityDay', 'contiguous', 'minimumMinutes', 'dailyTargetMinutes', 'dailyMaxMinutes'].some(changed);
  const allowed = categoriesForTask(draft).map(id => state.categories?.find(item => String(item.id) === id)).filter(Boolean);
  const continuousChanged = (draft.contiguous || allowed.length && allowed.every(category => category.split === false)) &&
    (!original || scheduleChanged || assignmentChanged || dependencyChanged);
  const strict = Boolean(options.checkAssignment || assignmentChanged || dependencyChanged || scheduleChanged || continuousChanged ||
    draft.urgentSlot?.overflow || draft.urgentSlot?.allDay || wantsWholePeriod || wantsNow);
  const displacement = planDisplacements(tasks, previous, plan, draft.id, { protectFlexible: strict });
  const affected = displacement.map(({ task }) => task);
  const links = linksForTask(draft);
  const checkAssignment = options.checkAssignment || assignmentChanged && (links.length || draft.milestoneId);
  const window = taskInheritedWindow(state, draft);
  const boundChanged = checkAssignment || ['earliest', 'due', 'repeat', 'urgentSlot', 'calendarSlot', 'fixedDay', 'priorityDay'].some(changed);
  const outsideParent = boundChanged && [draft.earliest, draft.due, draft.repeat?.from, draft.repeat?.until,
    draft.urgentSlot?.day, draft.calendarSlot?.day, draft.fixedDay, wantsNow && draft.priorityDay].some(date => dateOutside(date, window.start, window.end));
  const repeatEnd = [draft.repeat?.until, draft.due].filter(validDate).sort()[0];
  const lostSeries = checkAssignment && repeatEnd && taskInstances(baseline).some(([day, instance]) =>
    day && instance.bookings.length && !task.occurrences?.[day] && day <= repeatEnd);
  const emptyWindow = validDate(window.start) && validDate(window.end) && window.start > window.end;
  const invalidAssignment = outsideParent || checkAssignment && (!links.length || window.invalid || emptyWindow || lostSeries || !fitsTaskWindow(draft, task));
  const invalidDependency = (dependencyChanged || checkAssignment) && !canSetTaskDependency(tasks, draft.id, draft.dependsOn, state.goals);
  const blockedByDependency = dependencyChanged && taskInstances(task).some(([day, instance]) =>
    instance.reason === 'cycle' || instance.reason === 'dependency' && instance.unscheduled > (day ? baseline?.occurrences?.[day]?.unscheduled ?? 0 : baseline?.unscheduled ?? 0));
  const lostOwnReservation = strict && activeDuration(draft) && baseline?.bookings.some(prior =>
    (prior.focusing || prior.fallback && draft.approvedSlot && !changed('approvedSlot')) && !task.bookings.some(part =>
      part.focusing === prior.focusing && part.fallback === prior.fallback && part.day === prior.day && part.start === prior.start));
  const lostWork = strict && taskInstances(task).some(([day, instance]) => {
    const prior = day ? baseline?.occurrences?.[day] : baseline;
    return prior?.bookings.length && instance.unscheduled > prior.unscheduled;
  });
  const urgentChanged = urgent && (urgent.day !== originalUrgent?.day || urgent.start !== originalUrgent?.start || changed('urgentSlot'));
  const urgentProjection = urgentChanged && (task.occurrences ? task.occurrences[urgent.day] : task);
  const retainedShortfall = wantsWholePeriod && originalUrgent?.day === urgent?.day && urgentProjection?.unscheduled <= (baseline?.unscheduled ?? 0) &&
    remainingWholePeriods(chosen, draft.doneMinutes).every(({ period, start }) => !added.includes(period) ||
      urgentProjection.bookings.some(part => matchesWholePeriod(part, { ...period, start })));
  const invalidUrgent = invalidPeriod || urgentChanged && (!urgentProjection || urgentProjection.unscheduled > 0 && !retainedShortfall) ||
    draft.urgentSlot?.allDay && !urgent;
  const invalidContinuous = continuousChanged && !fitsTaskWindow(draft, task) || draft.urgentSlot?.overflow && !urgent;
  const conflict = invalidDependency || blockedByDependency ? 'dependency' : affected.length ? 'displaced' : invalidAssignment ? 'assignment' :
    deadlineShortfall(baseline, task) || lostWork || lostOwnReservation || invalidUrgent || invalidContinuous || invalidNow || incompleteNow ? 'capacity' : null;
  let assignmentConflict = conflict;
  if (options.checkAssignment && conflict === 'assignment' && links.length && !window.invalid) {
    const blocked = !outsideParent && !emptyWindow && !lostSeries &&
      taskInstances(task).find(([, instance]) => instance.unscheduled > 0)?.[1];
    if (!blocked) assignmentConflict = 'date-window';
    else if (blocked.reason === 'dependency' && blocked.waitingForMilestone) assignmentConflict = 'milestone-order';
    else assignmentConflict = blocked.reason ?? 'capacity';
  }
  return { plan, task, conflict, assignmentConflict, affected, displacement, strict, allowed, window };
}

export function reviewTaskAssignments(state, draft, options = {}) {
  const clock = { ...options, now: new Date(options.now ?? Date.now()), includeAlternatives: false, checkAssignment: true };
  const goals = state.goals ?? [];
  if (!goals.length) return { goals: {} };
  const calendar = planCalendar(state, clock.now);
  const previous = planWithCalendar(state, clock, calendar);
  const windows = new Map();
  const byId = new Map(goals.map(goal => [String(goal.id), goal]));
  const indexes = milestoneIndexes(byId);
  function conflictForLink(goal, milestone) {
    const link = { goalId: goal.id, milestoneId: milestone?.id ?? '' };
    const candidate = options.appendLinks ? { ...draft, goalLinks: [...(draft.goalLinks ?? []), link] } : { ...draft, ...link };
    const window = taskGoalWindow(candidate, byId);
    const positions = [...effectiveMilestones(candidate, indexes)].sort();
    const key = JSON.stringify([window.rank, window.start, window.end, window.invalid, positions]);
    if (!windows.has(key)) {
      windows.set(key, taskPlanReview(state, candidate, previous, clock, calendar).assignmentConflict);
    }
    return windows.get(key);
  }
  return { goals: Object.fromEntries(goals.map(goal => {
    const conflicts = { direct: conflictForLink(goal),
      milestones: Object.fromEntries((goal.milestones ?? []).map(item => [item.id, conflictForLink(goal, item)])) };
    const direct = conflicts.direct === null;
    const milestones = Object.fromEntries(Object.entries(conflicts.milestones).map(([id, conflict]) => [id, conflict === null]));
    return [goal.id, { direct, available: direct || Object.values(milestones).includes(true), milestones, conflicts }];
  })) };
}

export function reviewTaskChange(state, draft, options = {}) {
  const clock = { ...options, now: new Date(options.now ?? Date.now()), newReservationId: draft?.id };
  const calendar = planCalendar(state, clock.now);
  const previous = planWithCalendar(state, { ...clock, includeReserves: true }, calendar);
  const { plan, task, conflict, affected, displacement, strict, allowed, window } = taskPlanReview(state, draft, previous, clock, calendar);
  const fixed = draft.calendarSlot || urgentReservation(draft);
  if (conflict === 'displaced' && !fixed && !draft.repeat && !draft.approvedSlot && previous.reserves.length) {
    const category = allowed[0];
    const bounds = taskDates(draft, window, allowed, previous.today);
    const lost = displacement.reduce((count, item) => count + item.shortfall, 0);
    const minimum = Math.min(task.remaining, Math.max(lost + task.unscheduled, bounded(category?.minPart, 1, dayMinutes, 1)));
    const amounts = !draft.contiguous && category?.split !== false && minimum < task.remaining ? [minimum, task.remaining] : [task.remaining];
    const alternatives = [];
    let attempts = 0;
    for (const slot of previous.reserves) {
      if (alternatives.length >= 3 || attempts >= 12) break;
      if (slot.day < bounds.earliest || (bounds.due && slot.day > bounds.due) ||
          (slot.categoryIds.length && !allowed.some(category => slot.categoryIds.includes(String(category.id))))) continue;
      for (const amount of amounts) {
        if (amount <= 0 || slot.minutes < amount) continue;
        attempts += 1;
        const approvedSlot = { day: slot.day, start: slot.start, end: slot.start + amount, blockId: slot.blockId };
        const trial = taskPlanReview(state, { ...draft, approvedSlot }, previous, { ...clock, includeAlternatives: false }, calendar);
        const accepted = trial.task.bookings.find(part => part.fallback);
        if (accepted && !trial.task.unscheduled && !trial.conflict) {
          alternatives.push(accepted);
          break;
        }
      }
    }
    task.alternatives = alternatives;
  }
  return { plan, task, conflict, affected, strict };
}

export function suggestTaskExtension(state, taskOrId, options = {}) {
  const task = taskOrId && typeof taskOrId === 'object' ? taskOrId :
    state.tasks?.find(item => String(item.id) === String(taskOrId));
  if (!task) return null;
  const planned = numeric(task.minutes);
  const noted = (task.progressLog ?? []).reduce((sum, entry) => sum + Math.max(0, numeric(entry?.minutes)), 0);
  const confirmed = bounded(task.doneMinutes, 0, planned, task.completed ? planned : noted);
  const manual = options.extraMinutes != null && options.extraMinutes !== '';
  const percentage = Number(options.outputPercent);
  const extra = manual ? Number(options.extraMinutes) : percentage > 0 && percentage < 100 && confirmed > 0 ?
    Math.ceil(confirmed * 100 / percentage) - planned : 0;
  const projectedMinutes = planned + extra;
  if (!Number.isInteger(extra) || extra <= 0 || planned <= 0 || projectedMinutes > dayMinutes) return null;
  const draft = { ...task, minutes: projectedMinutes, doneMinutes: confirmed, completed: false, completedDay: undefined };
  return { draft, extraMinutes: extra, projectedMinutes, ...reviewTaskChange(state, draft, options) };
}
