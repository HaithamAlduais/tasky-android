import assert from 'node:assert/strict';
import test from 'node:test';
import { plannedSleep, readingDone, readingTask, withReadingQuota } from '../src/daily-quotas.mjs';
import { planningProfile, prepareAppAgenda, prepareProfile } from '../src/profile.mjs';
import { buildPlan, dailySleepMinutes } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const withCity = (state = freshState()) => ({ ...state, settings: { ...state.settings, location: cityLocation('riyadh') } });

for (const [season, day] of [['winter', '2026-12-21'], ['summer', '2026-06-21']]) {
  test(`seven hours of sleep every day in ${season}, only where sleep is allowed`, () => {
    const now = new Date(`${day}T01:00:00+03:00`);
    const state = prepareProfile(withCity(), now);
    const plan = buildPlan(planningProfile(state, day), { from: day, days: 3, now });
    for (const entry of plan.days.slice(1)) {
      assert.ok(Math.abs(plannedSleep(plan, entry.date) - dailySleepMinutes) <= 2, `${entry.date}: ${plannedSleep(plan, entry.date)}`);
      const { fajr, sunrise, dhuhr, asr, maghrib, isha } = entry.prayers;
      for (const block of entry.blocks.filter(item => item.dailySleep)) {
        assert.ok(block.start >= sunrise + 15, 'never Fajr → sunrise');
        assert.ok(block.end <= asr, 'never after Asr');
        if (block.title === 'القيلولة') assert.ok(block.start >= dhuhr);
        assert.ok(!(block.start < isha && block.end > maghrib) && block.start > fajr);
      }
    }
  });
}

test('the app adds one mandatory daily reading task, in pages, and only once', () => {
  const now = new Date('2026-12-12T09:00:00+03:00');
  const state = prepareAppAgenda(withCity(), now);
  const reading = readingTask(state.tasks);
  assert.equal(reading.pages, 10);
  assert.equal(reading.minutes, 20);
  assert.deepEqual(reading.repeat.days, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(prepareAppAgenda(state, now).tasks.filter(task => task.quota === 'reading').length, 1);
  const removed = { ...state, tasks: [] };
  assert.equal(withReadingQuota(removed, '2026-12-12'), removed, 'a deleted reading task is not brought back');
  const plan = buildPlan(planningProfile(state, '2026-12-12'), { from: '2026-12-12', days: 2, now });
  assert.ok(plan.days.every(day => day.bookings.some(part => part.taskId === reading.id)));
  assert.equal(readingDone(reading, '2026-12-12'), false);
  assert.equal(readingDone({ ...reading, occurrenceProgress: { '2026-12-12': { doneMinutes: 20, estimateMinutes: 20 } } }, '2026-12-12'), true);
});
