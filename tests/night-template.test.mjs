import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directPeriodTime, urgentCalendarTime } from '../src/calendar-availability.mjs';
import { changeNightTemplate } from '../src/night-template.mjs';
import { prayerSessionAt } from '../src/prayer-context.mjs';
import { automaticPrayerMinutes, buildPlan, defaultSettings, nightSixthsBoundaries, prayerScheduleForDay,
  reviewTaskChange, shiftDate, timestampForMinute } from '../src/schedule.mjs';

const location = { title: 'Riyadh', latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const from = '2026-12-09';
const tomorrow = shiftDate(from, 1);
const actual = value => new Date(`${value}T10:00:00+03:00`);
const profile = (settings = {}) => ({ settings: { ...defaultSettings, location, automaticSchedule: true, flexibleTime: true, ...settings },
  categories: [{ id: 'job', title: 'العمل', generalAccess: true }], tasks: [], goals: [], modules: [], routines: {} });
const planFor = (state, date = from) => buildPlan(state, { now: actual(date), from: date, days: 2 });

test('opt-in night uses seasonal Maghrib and next Fajr for each fraction and does not duplicate Qiyam', () => {
  const durations = ['2026-12-09', '2027-06-06'].map(date => {
    const next = shiftDate(date, 1);
    const state = profile({ nightSixthsFrom: date });
    const bounds = nightSixthsBoundaries(date, state.settings);
    const { sunset, midpoint, lastSixth, dawn } = bounds;
    assert.equal(sunset, prayerScheduleForDay(date, state.settings).times.maghrib);
    assert.equal(dawn, 1440 + prayerScheduleForDay(next, state.settings).times.fajr);
    assert.equal(midpoint, Math.round(sunset + (dawn - sunset) / 2));
    assert.equal(lastSixth, Math.round(sunset + (dawn - sunset) * 5 / 6));
    const plan = planFor(state, date);
    const nights = plan.days.flatMap((day, index) => day.blocks.map(block => ({ ...block, start: block.start + index * 1440,
      end: block.end + index * 1440 })));
    const relationships = nights.filter(block => block.nightPhase === 'relationships' && block.origin === date);
    assert.equal(relationships[0].start, sunset + automaticPrayerMinutes.maghrib);
    assert.equal(relationships.at(-1).end, midpoint);
    const sleep = nights.filter(block => block.nightPhase === 'sleep' && block.origin === date);
    assert.equal(sleep[0].start, midpoint);
    assert.equal(sleep[0].end, 1440);
    assert.equal(sleep[1].start, 1440);
    assert.equal(sleep.at(-1).end, lastSixth);
    const qiyam = nights.filter(block => block.kind === 'muhasaba' && block.origin === next);
    assert.equal(qiyam.length, 1);
    assert.equal(qiyam[0].nightPhase, 'qiyam');
    assert.equal(qiyam[0].start, lastSixth);
    assert.equal(qiyam[0].end, dawn);
    assert.equal(prayerSessionAt(plan, timestampForMinute(next, qiyam[0].start - 1440 + 2, location.timeZone)).day, next);
    assert.ok([...relationships, ...sleep, ...qiyam].every(block => block.protected));
    assert.equal(plan.days[0].warnings.some(warning => warning.blockId === relationships[0].id), false);
    return dawn - sunset;
  });
  assert.notEqual(durations[0], durations[1]);
});

test('legacy and pre-activation Qiyam keep their original duration and opt-out restores the default', () => {
  const state = profile();
  const legacy = planFor(state).days.map(day => day.blocks.find(block => block.kind === 'muhasaba'));
  assert.ok(legacy.every(block => block.end - block.start === 60 && !block.nightPhase));
  const enabled = changeNightTemplate(state, true, actual(from));
  assert.equal(state.settings.nightSixthsFrom, undefined);
  assert.equal(enabled.settings.nightSixthsFrom, from);
  assert.equal(planFor(enabled).days[0].blocks.find(block => block.kind === 'muhasaba').end - legacy[0].start, 60);
  assert.equal(changeNightTemplate(enabled, false, actual(from)).settings.nightSixthsFrom, false);
});

test('manual relationship booking is possible while template sleep and Qiyam stay closed to reservations', () => {
  const state = profile({ nightSixthsFrom: from });
  const plan = planFor(state);
  const evening = plan.days[0];
  const morning = plan.days[1];
  const relationship = evening.blocks.find(block => block.nightPhase === 'relationships');
  assert.equal(evening.free.some(slot => slot.blockId === relationship.id), false);
  assert.deepEqual(directPeriodTime(evening, relationship, 0, []), [{ start: relationship.start, end: relationship.end }]);
  const sleep = morning.blocks.find(block => block.nightPhase === 'sleep');
  const qiyam = morning.blocks.find(block => block.nightPhase === 'qiyam');
  assert.deepEqual(directPeriodTime(morning, sleep, 0, []), []);
  const selectable = urgentCalendarTime(morning, 0);
  assert.ok(selectable.every(slot => slot.start >= qiyam.end || slot.end <= sleep.start));
  const make = (id, day, start) => ({ id, title: id, priority: 3, minutes: 10, urgentSlot: { day, start } });
  const check = task => reviewTaskChange(state, task, { now: actual(from), from, days: 2 }).task;
  assert.equal(check(make('visit', from, relationship.start)).bookings[0].blockId, relationship.id);
  assert.equal(check(make('sleep', tomorrow, sleep.start)).bookings.length, 0);
  assert.equal(check(make('qiyam', tomorrow, qiyam.start)).bookings.length, 0);
});

test('opt-in requires a projectable night and keeps a custom evening period inside the relationships half', () => {
  assert.throws(() => changeNightTemplate(profile({ location: null }), true, actual(from)), /المدينة/);
  const custom = { id: 'custom-evening', kind: 'other', title: 'اجتماع مسائي', start: '21:00', end: '22:00' };
  const state = profile({ schedules: { work: [custom], rest: [custom] } });
  const enabled = changeNightTemplate(state, true, actual(from));
  assert.equal(enabled.settings.nightSixthsFrom, from);
  assert.ok(planFor(enabled).days[0].blocks.some(block => block.id === custom.id && block.start === 1260 && block.end === 1320));
});

test('the known legacy periods are overlaid without editing the saved periods', () => {
  const legacySleep = { id: 'android-sleep', kind: 'sleep', title: 'نوم', start: { night: 'half' }, end: { prayer: 'fajr', offset: -60 }, endNextDay: true };
  const legacyFamily = { id: 'android-evening', kind: 'family', title: 'أسرة', start: { prayer: 'maghrib', edge: 'end' }, end: { prayer: 'isha' } };
  const state = profile({ schedules: { work: [legacySleep, legacyFamily], rest: [legacySleep, legacyFamily] } });
  const enabled = changeNightTemplate(state, true, actual(from));
  assert.strictEqual(enabled.settings.schedules, state.settings.schedules);
  assert.ok(planFor(enabled).days[0].blocks.some(block => block.nightPhase === 'sleep'));
  assert.ok(planFor(state).days[0].blocks.some(block => block.id === legacySleep.id));

  const custom = { ...legacyFamily, start: '21:00', end: '22:00' };
  const customState = profile({ schedules: { work: [custom], rest: [custom] } });
  const withCustom = changeNightTemplate(customState, true, actual(from));
  assert.ok(planFor(withCustom).days[0].blocks.some(block => block.id === custom.id && block.start === 1260));
});
