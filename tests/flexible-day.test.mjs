import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, shiftDate } from '../src/schedule.mjs';
import { deadlineRiskFor, focusFor } from '../src/today-flow.mjs';
import { cityLocation } from '../src/state.mjs';

const today = '2026-11-21';
const tomorrow = shiftDate(today, 1);
const now = new Date(`${today}T09:00:00+03:00`);
const slot = (id, start, end, kind = 'free', categoryIds = []) => ({ id, title: id, kind, start, end, categoryIds });
const task = (id, minutes, values = {}) => ({ id, title: id, categoryId: 'study', minutes, doneMinutes: 0, ...values });
const model = (blocks, tasks = [], categories = [{ id: 'study', split: true, minPart: 5 }], settings = {}) => ({
  tasks, categories, settings: { flexibleTime: true, timeZone: 'Asia/Riyadh', weekStart: 6, workDays: [], schedules: { work: [], rest: blocks }, ...settings },
});
const build = (state, instant = now) => buildPlan(state, { from: today, days: 2, now: instant });

test('flexible time uses open daylight around prayer, sleep and family; strictly linked categories stay linked', () => {
  const state = model([slot('family', '09:00', '10:00', 'family'), slot('nap', '11:00', '11:30', 'sleep')],
    [task('ready', 25), task('strict', 20, { categoryId: 'strict' })], [{ id: 'study' }, { id: 'strict', linkedOnly: true }],
    { location: cityLocation('riyadh') });
  const plan = build(state);
  assert.equal(plan.tasks.ready.bookings[0].start, 600);
  assert.equal(plan.tasks.strict.unscheduled, 20);
  const day = plan.days[0];
  assert.ok(day.blocks.filter(block => block.general).every(gap => !day.blocks.some(block => block.protected && gap.start < block.end && gap.end > block.start)));
  assert.ok(day.blocks.filter(block => block.general).every(gap => gap.start >= day.prayers.sunrise && gap.end <= day.prayers.isha));
});

test('a selected period can move with capacity while the exact appointment keeps its time', () => {
  const schedule = [slot('choice', '09:00', '10:00'), slot('later', '12:00', '12:45')];
  const state = model(schedule, [task('urgent', 60, { due: today }),
    task('pin', 30, { calendarSlot: { day: today, blockId: 'choice', start: 555 } }),
    task('soft', 20, { preferredSlot: { day: tomorrow, blockId: 'later' } })]);
  const plan = build(state);
  assert.deepEqual(plan.tasks.pin.bookings.map(part => [part.day, part.start]), [[today, 555]]);
  assert.equal(plan.tasks.urgent.unscheduled, 0);
  assert.deepEqual(plan.tasks.soft.bookings.map(part => [part.day, part.start]), [[tomorrow, 720]]);
  const moved = build({ ...state, settings: { ...state.settings, overrides: { [tomorrow]: { closed: true } } } });
  assert.notEqual(moved.tasks.soft.bookings[0].day, tomorrow);
  assert.equal(moved.tasks.pin.bookings[0].start, 555);
});

test('a real shortfall stays visible and part progress frees genuine capacity', () => {
  const state = model([], [task('deadline', 90, { due: tomorrow })], undefined, { overrides: {
    [today]: { blocks: [slot('first', '09:00', '09:40')] }, [tomorrow]: { blocks: [slot('second', '09:00', '09:35')] },
  } });
  const original = build(state);
  assert.deepEqual(original.tasks.deadline.bookings.map(part => part.minutes), [40, 35]);
  assert.equal(deadlineRiskFor(state, original, today).shortfall, 15);
  const progress = { ...state, tasks: [task('deadline', 90, { due: tomorrow, doneMinutes: 25 })] };
  const revised = build(progress);
  assert.equal(revised.tasks.deadline.remaining, 65);
  assert.equal(revised.tasks.deadline.unscheduled, 0);
});

test('Home offers feasible alternatives, never an unfinished dependency, and reserves the chosen focus', () => {
  const state = model([slot('open', '09:00', '11:00')], [task('first', 25, { due: today, priority: 1 }),
    task('dependent', 25, { dependsOn: 'first' }), task('alternate', 30)]);
  const initial = build(state);
  const recommendation = focusFor(state, initial, today, now);
  assert.equal(recommendation.task.id, 'first');
  assert.deepEqual(recommendation.alternatives.map(action => action.task.id), ['alternate']);
  const duration = recommendation.alternatives[0].budget;
  const chosen = { ...state, activeFocus: { taskId: 'alternate', blockId: 'open', day: today, startedAt: now.getTime(),
    dueAt: now.getTime() + duration * 60_000, minutes: duration } };
  const after = build(chosen);
  assert.equal(after.days[0].bookings[0].taskId, 'alternate');
  assert.equal(after.days[0].bookings[0].focusing, true);
  assert.equal(after.tasks.first.unscheduled, 0);
});
