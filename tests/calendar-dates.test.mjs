import assert from 'node:assert/strict';
import test from 'node:test';
import { hijriLabel, lunarDate, monthCalendarRange, shiftMonth } from '../src/calendar-dates.mjs';
import { moonTimesForDay } from '../src/moon-times.mjs';
import { todayKey } from '../src/schedule.mjs';

test('month navigation preserves available day numbers across short and leap months and across years', () => {
  assert.equal(shiftMonth('2024-01-31', 1), '2024-02-29');
  assert.equal(shiftMonth('2026-01-31', -1), '2025-12-31');
  assert.equal(shiftMonth('2026-12-18', 1), '2027-01-18');
});

test('month range pads with complete weeks using the configured week start', () => {
  const november = monthCalendarRange('2026-11-25', 6);
  assert.equal(november.first, '2026-11-01');
  assert.equal(november.last, '2026-11-30');
  assert.equal(november.start, '2026-10-31');
  assert.equal(november.days.at(-1), '2026-12-04');
  assert.equal(monthCalendarRange('2026-02-10', 0).days.length, 28);
  assert.equal(monthCalendarRange('2026-08-18', 0).days.length, 42);
});

test('Umm al-Qura day parts match the Hijri date shown in the calendar', () => {
  assert.deepEqual(lunarDate('2026-11-25'), { month: 6, day: 15, year: 1448 });
  assert.match(hijriLabel('2026-11-25'), /١٥.+١٤٤٨/);
  assert.equal(hijriLabel('invalid'), '');
});

test('moon events belong to the location’s civil day even when they cross a UTC date or DST boundary', () => {
  const newYork = { latitude: 40.71, longitude: -74.01, timeZone: 'America/New_York' };
  const autumn = moonTimesForDay('2026-11-01', newYork);
  assert.equal(autumn.riseLabel, '23:13');
  assert.equal(autumn.rise.toISOString().slice(0, 10), '2026-11-02');
  assert.equal(todayKey(autumn.rise, newYork.timeZone), '2026-11-01');
  assert.equal(autumn.setLabel, '13:07');

  const spring = moonTimesForDay('2026-03-08', newYork);
  assert.equal(spring.rise, null);
  assert.equal(spring.setLabel, '09:22');
  assert.equal(spring.visibility, null);
});

test('days with continuous lunar visibility are distinguished from days with none', () => {
  const polar = { latitude: 78.22, longitude: 15.65, timeZone: 'Arctic/Longyearbyen' };
  const above = moonTimesForDay('2026-11-25', polar);
  assert.deepEqual([above.rise, above.set, above.visibility], [null, null, 'above']);
  const below = moonTimesForDay('2026-11-11', polar);
  assert.deepEqual([below.rise, below.set, below.visibility], [null, null, 'below']);
  assert.equal(moonTimesForDay('2026-11-25', null), null);
});
