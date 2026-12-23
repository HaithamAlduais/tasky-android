import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyHealthFor, recordDailyHealth, recordDailyMeal } from '../src/daily-health.mjs';
import { freshState } from '../src/state.mjs';
import { recordWorshipPrayer, worshipDay, worshipMealBlocks, worshipMealTotals } from '../src/worship.mjs';

const today = '2026-12-09';
const yesterday = '2026-12-08';

test('health logs store actual sleep and energy on independent days without editing the schedule', () => {
  const original = freshState();
  const first = recordDailyHealth(original, today, today, { sleepHours: '7.5', quality: 'high' });
  const second = recordDailyHealth(first, yesterday, today, { sleepHours: '0', energy: 'low' });
  assert.deepEqual(dailyHealthFor(second, today), { sleepMinutes: 450, quality: 'high' });
  assert.deepEqual(dailyHealthFor(second, yesterday), { sleepMinutes: 0, energy: 'low' });
  const cleared = recordDailyHealth(second, yesterday, today, { sleepHours: '', energy: '' });
  assert.deepEqual(dailyHealthFor(cleared, yesterday), {});
  assert.deepEqual(dailyHealthFor(cleared, today), { sleepMinutes: 450, quality: 'high' });
  assert.equal(cleared.settings, original.settings);
  assert.equal(cleared.tasks, original.tasks);
  assert.equal(cleared.routines.worship, original.routines.worship);
});

test('meals share the existing eaten-nutrition record and preserve prayer and another day', () => {
  const original = freshState();
  const prayer = recordWorshipPrayer(undefined, today, 'fajr', true);
  let profile = { ...original, routines: { worship: prayer } };
  profile = recordDailyMeal(profile, today, today, 'breakfast', {
    name: ' وجبة عادية ', time: '08:30', eaten: true, nutrition: { calories: '250', protein: '0' },
  });
  profile = recordDailyMeal(profile, yesterday, today, 'lunch', { eaten: true, nutrition: { calories: '420' } });
  const record = worshipDay(profile.routines.worship, today);
  assert.equal(record.prayers.fajr, true);
  assert.deepEqual(record.meals.breakfast, { name: 'وجبة عادية', time: '08:30', eaten: true, nutrition: { calories: 250, protein: 0 } });
  assert.deepEqual(worshipMealTotals(profile.routines.worship, today).map(line => [line.key, line.amount]), [['calories', 250], ['protein', 0]]);
  assert.equal(worshipMealTotals(profile.routines.worship, yesterday)[0].amount, 420);
  assert.deepEqual(worshipMealBlocks(profile.routines.worship, today), worshipMealBlocks(prayer, today));
  assert.equal(profile.settings, original.settings);
});

test('future, invalid and out-of-range actuals are rejected', () => {
  const profile = freshState();
  assert.throws(() => recordDailyHealth(profile, '2026-12-10', today, { sleepHours: '7' }), /تاريخًا سابقًا/);
  assert.throws(() => recordDailyHealth(profile, '2026-02-31', today, {}), /تاريخًا سابقًا/);
  assert.throws(() => recordDailyHealth(profile, today, today, { sleepHours: '-3' }), /مدة نوم/);
  assert.throws(() => recordDailyHealth(profile, today, today, { sleepHours: '25' }), /مدة نوم/);
  assert.throws(() => recordDailyMeal(profile, today, today, 'lunch', { eaten: true, time: '99:00' }), /وقت/);
});

test('the user picks 2 or 3 meals and the day stays open until each is logged', async () => {
  const { mealDayStatus, mealPlanFor, saveMealPlan } = await import('../src/daily-health.mjs');
  const original = freshState();
  assert.deepEqual(mealPlanFor(original), { count: 3, slots: ['breakfast', 'lunch', 'dinner'], chosen: false });
  const two = saveMealPlan(original, { count: 2, slots: ['breakfast', 'dinner'] });
  assert.deepEqual(mealPlanFor(two), { count: 2, slots: ['breakfast', 'dinner'], chosen: true });
  assert.equal(saveMealPlan(original, { count: '2' }).routines.mealPlan.slots.length, 2);
  assert.throws(() => saveMealPlan(original, { count: 4 }), /وجبتين أو ثلاثًا/);
  assert.throws(() => saveMealPlan(original, { count: 2, slots: ['lunch', 'lunch'] }), /مختلفتين/);
  assert.throws(() => saveMealPlan(original, { count: 3, slots: ['lunch', 'dinner', 'iftar'] }), /مختلفة/);
  let profile = two;
  assert.deepEqual(mealDayStatus(profile, today).missing, ['breakfast', 'dinner']);
  profile = recordDailyMeal(profile, today, today, 'breakfast', { eaten: true });
  profile = recordDailyMeal(profile, today, today, 'lunch', { eaten: true });
  assert.equal(mealDayStatus(profile, today).closed, false);
  profile = recordDailyMeal(profile, today, today, 'dinner', { eaten: false });
  assert.deepEqual(mealDayStatus(profile, today), { required: ['breakfast', 'dinner'], logged: ['breakfast', 'dinner'], missing: [], fasting: false, closed: true });
  assert.equal(mealDayStatus(profile, yesterday).closed, false);
});
