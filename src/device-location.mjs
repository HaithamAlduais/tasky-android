import { cities } from './state.mjs';

const toRadians = degrees => Math.PI * degrees / 180;
const cityRadiusKm = 60;
const timezoneMethods = new Map(cities.map(([, , , , zone, method]) => [zone, method]));

function kilometers(latitude, longitude, otherLatitude, otherLongitude) {
  const south = toRadians(latitude);
  const north = toRadians(otherLatitude);
  const east = toRadians(otherLongitude - longitude);
  const value = Math.sin((north - south) / 2) ** 2 + Math.cos(south) * Math.cos(north) * Math.sin(east / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, value)));
}

function validTimezone(value) {
  if (typeof value !== 'string' || !value) return null;
  try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone; }
  catch { return null; }
}

export function prayerLocationFromDevice(reading, previous) {
  if (!Number.isFinite(reading?.latitude) || !Number.isFinite(reading?.longitude) ||
      Math.abs(reading.latitude) > 90 || Math.abs(reading.longitude) > 180) return null;
  // A neighborhood-level fix is sufficient for prayer times. Keep only that precision on disk.
  const latitude = Math.round(reading.latitude * 100) / 100;
  const longitude = Math.round(reading.longitude * 100) / 100;
  let nearby;
  let nearest = cityRadiusKm;
  for (const city of cities) {
    const distance = kilometers(latitude, longitude, city[2], city[3]);
    if (distance <= nearest) { nearest = distance; nearby = city; }
  }
  const timeZone = validTimezone(nearby?.[4]) ?? validTimezone(reading.timeZone) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sameArea = previous && validTimezone(previous.timeZone) === timeZone && Number.isFinite(Number(previous.latitude)) &&
    Number.isFinite(Number(previous.longitude)) && kilometers(latitude, longitude, Number(previous.latitude), Number(previous.longitude)) <= cityRadiusKm;
  const name = nearby?.[1] ?? (sameArea ? previous.title : null) ?? 'الموقع الحالي';
  const result = { key: 'device', title: name, latitude, longitude, timeZone,
    method: (sameArea && previous.method) || nearby?.[5] || timezoneMethods.get(timeZone) || 'MuslimWorldLeague' };
  if (sameArea && previous.madhab) result.madhab = previous.madhab;
  if (sameArea && previous.adjustments) result.adjustments = previous.adjustments;
  if (previous && Object.keys(result).every(key => result[key] === previous[key])) return previous;
  return result;
}
