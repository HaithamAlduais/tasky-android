import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewTaskChange } from '../src/schedule.mjs';
import { compareTaskImportance, taskImportance, validImportance } from '../src/task-priority.mjs';

const today = '2026-12-09';
const tomorrow = '2026-12-10';
const weekdays = [0, 1, 2, 3, 4, 5, 6];
const clock = { now: `${today}T07:00:00Z`, from: today, days: 2 };
const task = (id, extra = {}) => ({ id, title: id, categoryId: 'work', minutes: 30, priority: 4, ...extra });

function fixture(tasks) {
  const work = { id: 'work', title: 'وقت العمل', kind: 'work', start: '08:00', end: '11:00', categoryIds: ['work'] };
  return { tasks, categories: [{ id: 'work', days: weekdays }],
    settings: { timeZone: 'UTC', flexibleTime: true, workDays: weekdays, schedules: { work: [work], rest: [] } } };
}

test('legacy bands still sort in order and explicit numeric importance is independent of the band', () => {
  const legacy = [task('regular'), task('urgent-legacy', { priority: '3' }), task('important', { priority: 2 }), task('high', { priority: 1 })];
  assert.deepEqual(legacy.map(taskImportance), [2, 3, 4, 5]);
  assert.deepEqual([...legacy].sort(compareTaskImportance).map(item => item.id), ['high', 'important', 'urgent-legacy', 'regular']);
  for (const invalid of [0, 6, Infinity, 2.5, '3', undefined]) assert.equal(validImportance(invalid), false);
  const low = task('low', { priority: 1, importance: 1, due: tomorrow });
  const high = task('highest', { importance: 5, due: tomorrow });
  const oldMiddle = task('old-middle', { priority: 3, due: tomorrow });
  const { tasks } = buildPlan(fixture([low, oldMiddle, high]), clock);
  assert.deepEqual([tasks.highest, tasks['old-middle'], tasks.low].map(item => item.bookings[0].start), [480, 510, 540]);
});

test('numeric importance keeps deadlines, exact urgent appointments and the separate today control', () => {
  const high = task('high', { importance: 5, due: tomorrow });
  const earlier = task('earlier-date', { importance: 1, due: today });
  const urgent = task('urgent-at-eight', { priority: 3, importance: 1, urgentSlot: { day: today, start: 480 } });
  const state = fixture([high, earlier, urgent]);
  const before = buildPlan(state, clock);
  assert.deepEqual([before.tasks[urgent.id], before.tasks[earlier.id], before.tasks[high.id]].map(item => item.bookings[0].start),
    [480, 510, 540]);
  const firstToday = task('today-control', { priority: 0, importance: 1, priorityDay: today });
  const review = reviewTaskChange(state, firstToday, clock);
  assert.equal(review.conflict, null);
  assert.equal(review.plan.tasks[urgent.id].bookings[0].start, 480);
  assert.equal(review.task.bookings[0].start, 510);
  assert.equal(review.plan.tasks[earlier.id].bookings[0].start, 540);
});
