import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeWorshipPeriod, prayerSessionPhases, recordWorshipFast, recordWorshipMeal, recordWorshipPhase, recordWorshipPrayer, recordWorshipRemembrance, recordWorshipWard, saveWorshipPreferences,
  validWorshipDate, worshipDay, worshipFast, worshipItemsForScope, worshipMealBlocks, worshipMealSlots, worshipMealTotals, worshipPhaseDone, worshipPrayers,
} from '../src/worship.mjs';
import { buildPlan, shiftDate } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const monday = '2026-11-23';
const tuesday = '2026-11-24';

test('worship starts empty and daily prayer toggles preserve each date', () => {
  assert.deepEqual(worshipDay(undefined, monday), {});
  assert.deepEqual(worshipMealBlocks(undefined, monday), []);
  assert.equal(validWorshipDate('2026-02-30'), false);
  let state = recordWorshipPrayer(undefined, monday, 'fajr', true);
  state = recordWorshipPrayer(state, tuesday, 'qiyam', true);
  assert.equal(worshipDay(state, monday).prayers.fajr, true);
  assert.equal(worshipDay(state, tuesday).prayers.fajr, undefined);
  const revised = recordWorshipPrayer(state, monday, 'fajr', false);
  assert.equal(worshipDay(revised, monday).prayers.fajr, false);
  assert.equal(worshipDay(revised, tuesday).prayers.qiyam, true);
  assert.equal(worshipDay(state, monday).prayers.fajr, true);
  assert.throws(() => recordWorshipPrayer(state, monday, 'unknown', true));
});

test('the ward checklist records each of the five prayers separately by date', () => {
  const prayed = recordWorshipPrayer(undefined, monday, 'fajr', true);
  const firstWard = recordWorshipWard(prayed, monday, 'fajr', true);
  assert.deepEqual(worshipDay(firstWard, monday), { prayers: { fajr: true }, ward: { fajr: true } });
  const allWards = worshipPrayers.reduce((record, [key]) => recordWorshipWard(record, monday, key, true), firstWard);
  const saved = JSON.parse(JSON.stringify(recordWorshipWard(allWards, tuesday, 'asr', true)));
  assert.deepEqual(worshipDay(saved, monday).ward, Object.fromEntries(worshipPrayers.map(([key]) => [key, true])));
  assert.deepEqual(worshipDay(saved, tuesday).ward, { asr: true });
  const undone = recordWorshipWard(saved, monday, 'fajr', false);
  assert.equal(worshipDay(undone, monday).ward.fajr, false);
  assert.equal(worshipDay(undone, monday).prayers.fajr, true);
  assert.throws(() => recordWorshipWard(saved, monday, 'qiyam', true));
  assert.throws(() => recordWorshipWard(saved, '2026-02-30', 'fajr', true));
});

test('each prayer holds its tasks only, in order, with no written texts', () => {
  const phaseIds = prayer => prayerSessionPhases(prayer).map(phase => phase.id);
  assert.deepEqual(phaseIds('fajr'), ['adhan', 'sunnah-before', 'prayer', 'adhkar', 'morning']);
  assert.deepEqual(phaseIds('dhuhr'), ['adhan', 'sunnah-before', 'prayer', 'adhkar', 'sunnah-after']);
  assert.deepEqual(phaseIds('asr'), ['adhan', 'prayer', 'adhkar', 'evening']);
  for (const prayer of ['maghrib', 'isha']) assert.deepEqual(phaseIds(prayer), ['adhan', 'prayer', 'adhkar', 'sunnah-after']);
  assert.deepEqual(phaseIds('qiyam'), ['prayer', 'muhasaba']);
  assert.deepEqual(prayerSessionPhases('dhuhr').filter(phase => phase.rakahs).map(phase => [phase.id, phase.rakahs]), [['sunnah-before', 4], ['sunnah-after', 2]]);
  assert.equal(prayerSessionPhases('fajr')[1].label, 'السنّة القبلية، ركعتان');
  assert.deepEqual(worshipItemsForScope('fajr'), []);
  assert.equal(worshipPhaseDone(undefined, monday, 'fajr', 'adhkar'), false);
  assert.deepEqual(phaseIds('constructor'), []);
  assert.throws(() => prayerSessionPhases('fajr')[0].label = 'قابل للتعديل');
});

test('phase tracking preserves legacy records, survives reload and validates its dates and phases', () => {
  const prayed = recordWorshipPrayer(undefined, monday, 'fajr', true);
  const read = recordWorshipWard(prayed, monday, 'asr', true);
  const skipped = recordWorshipFast(read, monday, 'skipped');
  const recorded = recordWorshipPhase(skipped, monday, 'fajr', 'adhan', true);
  const saved = JSON.parse(JSON.stringify(recorded));
  assert.equal(worshipPhaseDone(saved, monday, 'fajr', 'prayer'), true);
  assert.equal(worshipPhaseDone(saved, monday, 'fajr', 'adhan'), true);
  assert.equal(worshipPhaseDone(saved, monday, 'isha', 'adhan'), false);
  assert.equal(worshipPhaseDone(saved, tuesday, 'fajr', 'adhan'), false);
  assert.equal(worshipDay(saved, monday).fasting, 'skipped');
  assert.equal(recordWorshipPhase(saved, monday, 'fajr', 'adhan', true), saved);
  const next = recordWorshipPhase(saved, monday, 'fajr', 'adhan', false);
  assert.equal(worshipPhaseDone(next, monday, 'fajr', 'adhan'), false);
  assert.equal(worshipPhaseDone(saved, monday, 'fajr', 'adhan'), true);
  const qiyam = recordWorshipPhase(next, monday, 'qiyam', 'prayer', true);
  const ward = recordWorshipPhase(qiyam, monday, 'fajr', 'morning', true);
  assert.equal(worshipDay(ward, monday).prayers.qiyam, true);
  assert.equal(worshipPhaseDone(ward, monday, 'fajr', 'morning'), true);
  assert.throws(() => recordWorshipPhase(ward, monday, 'dhuhr', 'ward', true));
  assert.throws(() => recordWorshipPhase(ward, monday, 'asr', 'sunnah-after', true));
  assert.throws(() => recordWorshipPhase(ward, monday, 'constructor', 'adhan', true));
  assert.throws(() => recordWorshipPhase(ward, monday, 'fajr', 'adhan', 'true'));
  assert.throws(() => recordWorshipPhase(ward, '2026-02-30', 'fajr', 'adhan', false));
});

test('fasting plans are automatic, actuals override the suggested meal pattern and prior meals remain visible', () => {
  assert.deepEqual(worshipFast(undefined, monday), { kind: 'weekly', result: null, meals: true });
  assert.deepEqual(worshipFast(undefined, shiftDate(monday, 3)), { kind: 'weekly', result: null, meals: true });
  assert.deepEqual(worshipFast(undefined, tuesday), { kind: 'ordinary', result: null, meals: false });
  assert.deepEqual(worshipDay(undefined, monday), {});
  const preference = saveWorshipPreferences(undefined, { fasting: true, mondayThursday: true, meals: true, protectMeals: true });
  assert.deepEqual(worshipFast(preference, monday), { kind: 'weekly', result: null, meals: true });
  assert.equal(worshipFast(preference, tuesday).kind, 'ordinary');
  assert.deepEqual(worshipMealSlots(preference, monday), ['suhoor', 'iftar', 'snack']);
  assert.equal(worshipMealBlocks(preference, monday, { maghrib: 20 }).at(-1).start.offset, 20);
  assert.equal(worshipMealBlocks(preference, tuesday).length, 0);
  const saved = recordWorshipMeal(preference, monday, 'suhoor', { name: 'تمر', time: '04:32', eaten: true });
  const skipped = recordWorshipFast(saved, monday, 'skipped');
  assert.equal(worshipFast(skipped, monday).meals, false);
  assert.ok(worshipMealSlots(skipped, monday).includes('suhoor'));
  assert.equal(worshipMealBlocks(skipped, monday).length, 0);
  assert.equal(worshipDay(skipped, monday).meals.suhoor.name, 'تمر');
});

test('old defaults opt in to regular fasting, saved opt-outs and their previous entries survive reload', () => {
  const legacy = { preferences: { fasting: false, mondayThursday: false, ramadan: true }, days: { [monday]: { fasting: 'skipped' } } };
  assert.deepEqual(worshipFast(legacy, monday), { kind: 'weekly', result: 'skipped', meals: false });
  const off = JSON.parse(JSON.stringify(saveWorshipPreferences(legacy, { fasting: false, mondayThursday: false })));
  assert.deepEqual(worshipFast(off, monday), { kind: 'ordinary', result: 'skipped', meals: false });
  const resume = saveWorshipPreferences(off, { fasting: true });
  assert.equal(worshipFast(resume, monday).kind, 'ordinary');
  assert.equal(worshipFast(resume, '2027-02-09').kind, 'ramadan');
  assert.equal(worshipFast({ preferences: { ramadan: false } }, '2027-02-09').kind, 'ordinary');
});

test('Umm al-Qura Ramadan supersedes weekdays and the Eid pauses supersede both', () => {
  assert.deepEqual(worshipFast(undefined, '2027-02-08'), { kind: 'ramadan', result: null, meals: true });
  assert.equal(worshipFast(undefined, '2027-02-09').kind, 'ramadan');
  for (const day of ['2027-03-09', '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19']) {
    assert.deepEqual(worshipFast({ preferences: { whiteDays: true } }, day), { kind: 'pause', result: null, meals: false });
  }
});

test('a confirmed Ramadan start uses the selected duration with separate planned days and actual records', () => {
  const start = '2027-02-08';
  const plan = saveWorshipPreferences(undefined, { fasting: true, ramadanStart: start, ramadanLength: 29 });
  assert.equal(worshipFast(plan, start).kind, 'ramadan');
  assert.equal(worshipFast(plan, shiftDate(start, 28)).kind, 'ramadan');
  assert.deepEqual(worshipFast(plan, shiftDate(start, 29)), { kind: 'pause', result: null, meals: false });
  assert.notEqual(worshipFast(plan, shiftDate(start, -1)).kind, 'ramadan');
  assert.deepEqual(worshipDay(plan, start), {});
  assert.throws(() => saveWorshipPreferences(plan, { ramadanStart: '2027-02-30' }));
});

test('a confirmed local start replaces the calendar dates only for its Ramadan season', () => {
  const locallyConfirmed = saveWorshipPreferences(undefined, { ramadanStart: '2027-02-09', ramadanLength: 29 });
  assert.equal(worshipFast(locallyConfirmed, '2027-02-08').kind, 'weekly');
  assert.equal(worshipFast(locallyConfirmed, '2027-03-09').kind, 'ramadan');
  assert.equal(worshipFast(locallyConfirmed, '2027-03-10').kind, 'pause');
  assert.equal(worshipFast(locallyConfirmed, '2028-02-03').kind, 'ramadan');
  assert.equal(worshipFast(saveWorshipPreferences(locallyConfirmed, { ramadanStart: '' }), '2027-03-09').kind, 'pause');
});

test('meal sums count documented eaten nutrition alone and retain explicit zero values', () => {
  let state = recordWorshipMeal(undefined, monday, 'breakfast', { eaten: true, nutrition: { calories: '250.5', protein: '0' } });
  state = recordWorshipMeal(state, monday, 'lunch', { eaten: true });
  state = recordWorshipMeal(state, monday, 'dinner', { eaten: false, nutrition: { calories: '500', fat: '25' } });
  assert.deepEqual(worshipMealTotals(state, monday), [
    { key: 'calories', label: 'السعرات', known: 1, eaten: 2, amount: 250.5 },
    { key: 'protein', label: 'البروتين بالغرام', known: 1, eaten: 2, amount: 0 },
  ]);
  assert.equal(worshipMealTotals(state, tuesday).length, 0);
  assert.throws(() => recordWorshipMeal(state, monday, 'lunch', { time: '25:00' }));
  assert.throws(() => recordWorshipMeal(state, monday, 'lunch', { nutrition: { protein: '-3' } }));
});

test('the home prompt uses the exact active prayer or meal slot in the selected time zone', () => {
  const prayer = { id: 'prayer:maghrib', kind: 'prayer', prayer: 'maghrib', start: 18 * 60, end: 18 * 60 + 15 };
  const meal = { id: 'worship-iftar', kind: 'meal', start: 18 * 60 + 15, end: 18 * 60 + 40 };
  const day = { date: monday, timeZone: 'Asia/Riyadh', blocks: [prayer, meal] };
  assert.equal(activeWorshipPeriod(day, Date.parse(`${monday}T15:00:00Z`)), prayer);
  assert.equal(activeWorshipPeriod(day, Date.parse(`${monday}T15:15:00Z`)), meal);
  assert.equal(activeWorshipPeriod(day, Date.parse(`${monday}T15:40:00Z`)), null);
});

test('the planner anchors opted-in meal windows around the active prayers', () => {
  const prefs = saveWorshipPreferences(undefined, { fasting: true, mondayThursday: true, meals: true, protectMeals: true });
  const state = freshState();
  const location = cityLocation('riyadh');
  const plan = buildPlan({ ...state, settings: { ...state.settings, location },
    worshipMealBlocks: (day, prayerMinutes) => worshipMealBlocks(prefs, day, prayerMinutes) }, {
    now: new Date(`${monday}T01:00:00+03:00`), from: monday, days: 2,
  });
  const [first, second] = plan.days;
  const start = first.blocks.find(row => row.id === 'worship-suhoor');
  const end = first.blocks.find(row => row.id === 'worship-iftar');
  assert.deepEqual([start.start, start.end, end.start, end.end], [first.prayers.fajr - 30, first.prayers.fajr - 5,
    first.prayers.maghrib + state.settings.prayerMinutes.maghrib, first.prayers.maghrib + state.settings.prayerMinutes.maghrib + 25]);
  assert.equal(start.protected && end.protected, true);
  assert.equal(second.blocks.some(row => row.kind === 'meal'), false);
});
