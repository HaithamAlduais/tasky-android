import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reducedDayShare } from '../src/schedule.mjs';
import { isReducedDay, setReducedDay } from '../src/reduced-day.mjs';

const day = '2026-11-24';
const week = [0, 1, 2, 3, 4, 5, 6];
const study = { id: 'study', title: 'دراسة', kind: 'study', start: '08:00', end: '14:00', categoryIds: ['study'] };
const state = (tasks, overrides = {}) => ({ tasks, goals: [], categories: [{ id: 'study', days: week }],
  settings: { timeZone: 'UTC', workDays: week, schedules: { work: [study], rest: [] }, overrides } });
const options = { now: `${day}T07:00:00Z`, from: day, days: 2 };
const booked = (plan, id, date) => plan.tasks[id].bookings.filter(part => part.day === date).reduce((sum, part) => sum + part.minutes, 0);

test('a reduced day books each task its minimum share, never zero, and the rest moves on', () => {
  const tasks = [{ id: 'a', title: 'a', categoryId: 'study', minutes: 120, importance: 4 },
    { id: 'b', title: 'b', categoryId: 'study', minutes: 60, importance: 3, reducedPlanMinutes: 20 }];
  const normal = buildPlan(state(tasks), options);
  assert.equal(booked(normal, 'a', day), 120);
  assert.equal(booked(normal, 'b', day), 60);
  const light = setReducedDay(state(tasks), day, true);
  assert.equal(isReducedDay(light, day), true);
  const plan = buildPlan(light, options);
  assert.equal(booked(plan, 'a', day), reducedDayShare(tasks[0]));
  assert.equal(booked(plan, 'b', day), 20);
  assert.ok(booked(plan, 'a', '2026-11-25') > 0);
  assert.equal(isReducedDay(setReducedDay(light, day, false), day), false);
});
