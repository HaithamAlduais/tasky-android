import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, defaultSettings } from '../src/schedule.mjs';

const today = '2026-11-26';
const tomorrow = '2026-11-27';
const thirdDay = '2026-11-28';
const clock = { now: `${today}T07:00:00+03:00`, from: today, days: 4 };
const weekdays = [0, 1, 2, 3, 4, 5, 6];
const slot = (id, start, end) => ({ id, title: id, start, end, kind: 'study', categoryIds: ['study'] });

function project({ periods, task, goals = [], overrides = {} }) {
  return buildPlan({ tasks: [{ id: 'work', title: 'العمل', categoryId: 'study', priority: 3, ...task }], goals,
    categories: [{ id: 'study', days: weekdays, split: true, minPart: 5, linkedOnly: true }],
    settings: { ...defaultSettings, timeZone: 'Asia/Riyadh', workDays: weekdays,
      schedules: { work: periods, rest: [] }, overrides },
  }, clock).tasks.work;
}

const daily = plan => plan.bookings.map(({ day, minutes }) => [day, minutes]);

test('a manual minimum applies per day across its available fragments', () => {
  const morning = slot('morning', '09:00', '09:30');
  const afternoon = slot('afternoon', '14:00', '14:30');
  const task = { minutes: 60, minimumMinutes: 40, due: tomorrow };

  const tooShort = project({ periods: [morning], task });
  assert.equal(tooShort.unscheduled, 60);
  assert.deepEqual(tooShort.bookings, []);

  const fragments = project({ periods: [morning, afternoon], task });
  assert.equal(fragments.unscheduled, 0);
  assert.deepEqual(daily(fragments), [[today, 30], [today, 30]]);
});

test('recorded same-day work counts toward its minimum and a smaller final day may complete the task', () => {
  const morning = slot('morning', '09:00', '09:30');
  const plan = project({ periods: [morning], task: { minutes: 60, minimumMinutes: 40, due: tomorrow,
    doneMinutes: 10, progressLog: [{ day: today, minutes: 10 }] } });
  assert.equal(plan.unscheduled, 0);
  assert.deepEqual(daily(plan), [[today, 30], [tomorrow, 20]]);
});

test('an inherited milestone deadline finishes earlier within the daily maximum', () => {
  const periods = [slot('morning', '09:00', '12:00')];
  const task = { minutes: 180, dailyTargetMinutes: 60, dailyMaxMinutes: 90, goalId: 'goal', milestoneId: 'stage' };
  const goals = [{ id: 'goal', due: '2026-11-30', milestones: [{ id: 'stage', due: thirdDay }] }];

  const undated = project({ periods, task });
  assert.deepEqual(daily(undated), [[today, 60], [tomorrow, 60], [thirdDay, 60]]);

  const dated = project({ periods, task, goals });
  assert.equal(dated.due, thirdDay);
  assert.deepEqual(daily(dated), [[today, 90], [tomorrow, 90]]);

  const capped = project({ periods, task: { ...task, dailyMaxMinutes: 60, due: tomorrow }, goals });
  assert.equal(capped.unscheduled, 60);
  assert.deepEqual(daily(capped), [[today, 60], [tomorrow, 60]]);
});
