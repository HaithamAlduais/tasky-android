import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, previewBlockTimes, timestampForMinute } from '../src/schedule.mjs';
import { quranAmountLabel, quranPortionSize, quranSlotConfigurations, timedQuranSlot } from '../src/quran-sessions.mjs';

test('hizb quarters count bundled markers from the saved ayah up to the track limit', () => {
  const track = { cursor: 0, limit: 6235, amountUnit: 'quarterHizb', amount: 2 };
  assert.equal(quranPortionSize(track), 50);
  assert.equal(quranPortionSize(track, 31, { ...track, amount: 1 }), 1);
  assert.equal(quranPortionSize(track, 31), 19);
  assert.equal(quranPortionSize(track, 31, { ...track, amount: 3 }), 35);
  assert.equal(quranPortionSize({ ...track, limit: 35 }, 31), 5);
  assert.equal(quranAmountLabel('quarterHizb', 2), 'نصف حزب');
  assert.equal(quranAmountLabel('quarterHizb', 3), 'ثلاثة أرباع حزب');
});

test('visual quarters keep whole ayahs and a one-ayah face does not spill onto another face', () => {
  const track = { cursor: 0, limit: 6235, amountUnit: 'quarterPage', amount: 2 };
  assert.equal(quranPortionSize(track), 5);
  assert.equal(quranPortionSize(track, 0, { ...track, amount: 4 }), 7);
  for (const amount of [1, 2, 4]) assert.equal(quranPortionSize(track, 288, { ...track, amount }), 1);
  assert.equal(quranAmountLabel('quarterPage', 1), 'ربع وجه');
  assert.equal(quranAmountLabel('quarterPage', 4), 'وجه');
});

test('prayer sessions use separate slots and the effective reserved prayer duration', () => {
  const date = '2026-11-22';
  const zone = 'Asia/Riyadh';
  const settings = {
    location: { latitude: 24.7136, longitude: 46.6753, timeZone: zone, method: 'UmmAlQura' },
    prayerMinutes: { dhuhr: 20 }, overrides: { [date]: { prayerMinutes: { dhuhr: 37 } } },
  };
  const track = {
    id: 'reading', startsOn: date, anchor: { prayer: 'dhuhr', offset: -15 }, phase: 'before',
    minutes: 15, amount: 2, amountUnit: 'quarterHizb', portionLimits: { minimum: 1, maximum: 3 },
    sessions: [{ id: 'dhuhr-after', anchor: { prayer: 'dhuhr', offset: 17 }, phase: 'after' }],
  };
  const [before, after] = quranSlotConfigurations(track);
  assert.notEqual(before.blockId, after.blockId);
  assert.deepEqual(after.portionLimits, { minimum: 1, maximum: 3 });
  const routineBlocks = [before, after].map(slot => ({
    id: slot.blockId, kind: 'quran', start: slot.anchor, prayerPhase: slot.phase, duration: slot.minutes,
  }));
  const options = { now: new Date(`${date}T06:00:00+03:00`), from: date, days: 1 };
  const plan = buildPlan({ settings, routineBlocks }, options);
  const day = plan.days[0];
  const toTime = minute => timestampForMinute(date, minute, zone);
  assert.equal(timedQuranSlot(before, date, plan).endsAt, toTime(day.prayers.dhuhr));
  assert.equal(timedQuranSlot(after, date, plan).startsAt, toTime(day.prayers.dhuhr + 37 + 17));
  assert.equal(previewBlockTimes(date, routineBlocks[1], settings).start, day.prayers.dhuhr + 37 + 17);
  const fallback = buildPlan({ settings }, options);
  assert.equal(timedQuranSlot(after, date, fallback).startsAt, toTime(day.prayers.dhuhr + 37 + 17));
  const withLegacyZeroReservation = buildPlan({ settings: { ...settings, overrides: { [date]: { prayerMinutes: { dhuhr: 0 } } } } }, options);
  assert.equal(timedQuranSlot(after, date, withLegacyZeroReservation).startsAt, toTime(day.prayers.dhuhr + 18));
  assert.equal(withLegacyZeroReservation.days[0].blocks.find(block => block.id === 'prayer:dhuhr').start, day.prayers.dhuhr);
  const noCity = buildPlan({ settings: { ...settings, location: null }, routineBlocks }, options);
  assert.equal(timedQuranSlot(after, date, noCity).startsAt, null);
  assert.equal(noCity.days[0].warnings.length, 0);
});

test('prayer-bound Quran sessions reserve space in family time without a false conflict', () => {
  const date = '2026-11-22';
  const settings = {
    location: { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' },
    prayerMinutes: { maghrib: 30 }, workDays: [], schedules: { rest: [
      { id: 'family', kind: 'family', start: { prayer: 'maghrib', offset: 30 }, end: { prayer: 'isha', offset: 0 } },
    ] },
  };
  const routineBlocks = [{ id: 'memory', kind: 'quran', prayerPhase: 'after', start: { prayer: 'maghrib', offset: 0 }, duration: 10 },
    { id: 'reading', kind: 'quran', prayerPhase: 'after', start: { prayer: 'maghrib', offset: 10 }, duration: 10 },
    { id: 'beforeIsha', kind: 'quran', prayerPhase: 'before', start: { prayer: 'isha', offset: -15 }, duration: 15 }];
  const plan = buildPlan({ settings, routineBlocks }, { from: date, days: 1, now: new Date(`${date}T06:00:00+03:00`) });
  const day = plan.days[0];
  assert.deepEqual(day.blocks.filter(block => block.kind === 'quran').map(block => [block.id, block.end - block.start]), [
    ['memory', 10], ['reading', 10], ['beforeIsha', 15],
  ]);
  const family = day.blocks.find(block => block.id === 'family');
  assert.equal(family.start, day.prayers.maghrib + 50);
  assert.equal(family.end, day.prayers.isha - 15);
  assert.equal(day.warnings.length, 0);
});
