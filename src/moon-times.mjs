/*! SunCalc v2.1.4, BSD-2-Clause. See /licenses/suncalc.txt. */
import { getMoonTimes } from 'suncalc';
import { shiftDate, timestampForMinute, todayKey } from './schedule.mjs';

export function moonTimesForDay(day, location) {
  if (location?.latitude == null || location?.longitude == null || location.latitude === '' || location.longitude === '') return null;
  const { timeZone } = location;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  let clock;
  try {
    clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch {
    return null;
  }
  const zone = clock.resolvedOptions().timeZone;
  const noon = timestampForMinute(day, 720, zone);
  if (noon == null) return null;

  // SunCalc scans a fixed 24-hour window with an offset. Scan UTC days, then
  // use the actual civil date of each event so DST changes cannot truncate it.
  const windows = [-1, 0, 1].map(offset => {
    const utcDate = shiftDate(day, offset);
    return [utcDate, getMoonTimes(new Date(`${utcDate}T00:00:00Z`), latitude, longitude, 0)];
  });
  const crossings = windows.flatMap(([, window]) => ['rise', 'set'].flatMap(kind => {
    const instant = window[kind];
    return instant && Number.isFinite(instant.getTime()) ? [{ kind, instant, date: todayKey(instant, zone) }] : [];
  })).sort((a, b) => a.instant - b.instant);
  const rise = crossings.find(item => item.date === day && item.kind === 'rise')?.instant ?? null;
  const set = crossings.find(item => item.date === day && item.kind === 'set')?.instant ?? null;
  if (rise || set) return { rise, set, riseLabel: rise && clock.format(rise), setLabel: set && clock.format(set), visibility: null };

  const before = crossings.findLast(item => item.date < day);
  const after = crossings.find(item => item.date > day);
  const noonUtcDay = new Date(noon).toISOString().slice(0, 10);
  const reference = windows.find(([utcDate]) => utcDate === noonUtcDay)?.[1];
  const above = before ? before.kind === 'rise' : after ? after.kind === 'set' : reference?.alwaysUp;
  const below = before ? before.kind === 'set' : after ? after.kind === 'rise' : reference?.alwaysDown;
  return { rise, set, riseLabel: null, setLabel: null, visibility: above ? 'above' : below ? 'below' : null };
}
