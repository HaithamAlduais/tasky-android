import assert from 'node:assert/strict';
import test from 'node:test';
import { prayerLocationFromDevice } from '../src/device-location.mjs';
import { prayerTimesForDay } from '../src/schedule.mjs';
import { cityLocation } from '../src/state.mjs';

test('the device reports rounded local data, labels a nearby city, and preserves its calculation preferences', () => {
  const previous = { ...cityLocation('riyadh'), madhab: 'hanafi', adjustments: { fajr: 3 } };
  const reading = { latitude: 24.719202, longitude: 46.675319, timeZone: 'Europe/London' };
  const fix = prayerLocationFromDevice(reading, previous);
  assert.deepEqual(fix, { ...previous, key: 'device', latitude: 24.72, longitude: 46.68 });
  assert.equal(prayerLocationFromDevice(reading, fix), fix);
  assert.ok(Number.isInteger(prayerTimesForDay('2026-11-25', fix).fajr));
});

test('travel changes the known city and prayer method, and distant fixes avoid guessed city names', () => {
  const previous = { ...cityLocation('riyadh'), madhab: 'hanafi', adjustments: { fajr: 3 } };
  const cairo = prayerLocationFromDevice({ latitude: 30.08, longitude: 31.23, timeZone: 'Africa/Cairo' }, previous);
  assert.equal(cairo.title, 'القاهرة');
  assert.equal(cairo.method, 'Egyptian');
  assert.equal(cairo.adjustments, undefined);
  const remote = prayerLocationFromDevice({ latitude: 27.4, longitude: 42.4, timeZone: 'Asia/Riyadh' }, previous);
  assert.equal(remote.title, 'الموقع الحالي');
  assert.equal(remote.method, 'UmmAlQura');
  assert.equal(prayerLocationFromDevice({ latitude: 91, longitude: 42 }), null);
  assert.equal(prayerLocationFromDevice({ latitude: '', longitude: 42 }), null);
});
