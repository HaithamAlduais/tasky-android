import test from 'node:test';
import assert from 'node:assert/strict';
import { nextPrayerBoundary, prayerSessionAt, upcomingPrayer } from '../src/prayer-context.mjs';
import { buildPlan, defaultSettings, timestampForMinute } from '../src/schedule.mjs';
import { cityLocation } from '../src/state.mjs';

const date = '2026-11-25';
const now = new Date(`${date}T00:00:00+03:00`);
const plan = buildPlan({ settings: { ...defaultSettings, automaticSchedule: true, location: cityLocation('riyadh') } }, { from: date, now, days: 2 });
const [today, tomorrow] = plan.days;

test('fixed checklist is available during the protected prayer, including its first instant only', () => {
  const dhuhr = today.blocks.find(block => block.prayer === 'dhuhr');
  const startAt = timestampForMinute(date, dhuhr.start, today.timeZone);
  const endAt = timestampForMinute(date, dhuhr.end, today.timeZone);

  assert.equal(prayerSessionAt(plan, startAt - 1), null);
  assert.deepEqual(prayerSessionAt(plan, startAt), { prayer: 'dhuhr', day: date, startAt, endAt });
  assert.equal(prayerSessionAt(plan, endAt - 1)?.prayer, 'dhuhr');
  assert.equal(prayerSessionAt(plan, endAt), null);
  assert.equal(nextPrayerBoundary(plan, startAt - 1), startAt);
  assert.equal(nextPrayerBoundary(plan, startAt), endAt);
});

test('Qiyam hands off to Fajr at their shared boundary', () => {
  const fajr = timestampForMinute(date, today.prayers.fajr, today.timeZone);

  assert.equal(prayerSessionAt(plan, fajr - 1)?.prayer, 'qiyam');
  assert.equal(nextPrayerBoundary(plan, fajr - 1), fajr);
  assert.equal(prayerSessionAt(plan, fajr)?.prayer, 'fajr');
});

test('upcoming prayer uses the timetable in the schedule timezone and crosses midnight', () => {
  const dhuhr = timestampForMinute(date, today.prayers.dhuhr, today.timeZone);
  const isha = timestampForMinute(date, today.prayers.isha, today.timeZone);

  assert.deepEqual(upcomingPrayer(plan, dhuhr - 1), { key: 'dhuhr', day: date, minute: today.prayers.dhuhr });
  assert.deepEqual(upcomingPrayer(plan, dhuhr), { key: 'asr', day: date, minute: today.prayers.asr });
  assert.deepEqual(upcomingPrayer(plan, isha), { key: 'fajr', day: tomorrow.date, minute: tomorrow.prayers.fajr });
  assert.equal(upcomingPrayer({ days: [{ ...today, prayers: null }] }, now), null);
});
