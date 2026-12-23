import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaRows } from '../src/agenda-scope.mjs';
import { buildPlan, defaultSettings } from '../src/schedule.mjs';

const today = '2026-11-25';
const tomorrow = '2026-11-26';
const beforeWeek = '2026-11-20';
const afterWeek = '2026-11-29';
const scope = view => ({ view, date: today, today, weekStart: 6 });
const task = (id, fields = {}) => ({ id, title: id, minutes: 30, ...fields });
const reservation = day => ({ day, start: 500, end: 530 });

test('the same task grouping can select today or Saturday-first week without surfacing future goals', () => {
  const tasks = [task('today'), task('tomorrow'), task('later')];
  const plan = { tasks: { today: { bookings: [reservation(today)] }, tomorrow: { bookings: [reservation(tomorrow)] },
    later: { bookings: [reservation(afterWeek)] } } };
  assert.deepEqual(agendaRows(tasks, plan, scope('day')).scheduled.map(row => row.task.id), ['today']);
  assert.deepEqual(agendaRows(tasks, plan, scope('week')).scheduled.map(row => row.task.id), ['today', 'tomorrow']);
  assert.deepEqual(agendaRows(tasks, plan, scope('day')).withoutTime, []);
});

test('missed reservations and unscheduled portions stay actionable without modifying the task', () => {
  const missed = task('missed', { categoryId: 'work', priority: 1, due: beforeWeek });
  const part = task('part');
  const future = task('future', { earliest: afterWeek });
  const tasks = [missed, part, future];
  const plan = { tasks: { missed: { bookings: [], reason: 'deadline', unscheduled: 30 },
    part: { bookings: [reservation(today)], remaining: 30, unscheduled: 10 }, future: { bookings: [], unscheduled: 30 } } };
  const rows = agendaRows(tasks, plan, scope('day'));
  assert.deepEqual(rows.scheduled.map(row => row.task.id), ['part']);
  assert.deepEqual(rows.withoutTime.map(row => row.task), [missed, part]);
  assert.equal(rows.withoutTime[0].task.priority, 1);
  assert.equal(rows.withoutTime[1].projection.bookings.length, 0);
  assert.equal(rows.withoutTime[1].projection.remaining, 10);
});

test('completed recurring rows use actual completion days and retain distinct scheduled occurrences', () => {
  const repeat = task('repeat', { repeat: { days: [3, 4] }, occurrenceProgress: { '2026-11-18': { doneMinutes: 30, completedDay: today } } });
  const plan = { tasks: { repeat: { occurrences: { [today]: { bookings: [reservation(today)] },
    [tomorrow]: { bookings: [reservation(tomorrow)] } } } } };
  const rows = agendaRows([repeat], plan, scope('week'));
  assert.deepEqual(rows.completed.map(row => [row.occurrenceDay, row.day]), [['2026-11-18', today]]);
  assert.deepEqual(rows.scheduled.map(row => row.occurrenceDay), [today, tomorrow]);
});

test('all tasks includes untimed and far-future work, one row per series, and legacy completions', () => {
  const series = task('series', { repeat: { days: [1, 3] }, occurrenceProgress: { [beforeWeek]: { doneMinutes: 30, completedDay: beforeWeek } } });
  const next = { ...reservation(afterWeek), occurrenceDay: afterWeek };
  const untimed = task('untimed');
  const distant = task('distant', { earliest: '2027-02-01' });
  const old = task('old', { completed: true });
  const plan = { tasks: { series: { bookings: [next], occurrences: { [afterWeek]: { bookings: [next] } } },
    untimed: { bookings: [], remaining: 30, unscheduled: 30 } } };

  const rows = agendaRows([untimed, distant, series, old], plan, scope('all'));

  assert.deepEqual(rows.scheduled.map(({ task: item }) => item.id), ['untimed', 'distant', 'series']);
  assert.equal(rows.scheduled[2].placement, next);
  assert.equal(rows.scheduled[2].occurrenceDay, afterWeek);
  assert.deepEqual(rows.completed.map(({ task: item, day }) => [item.id, day]), [['series', beforeWeek], ['old', undefined]]);
  assert.deepEqual(rows.withoutTime, []);
});

test('a general category can use unassigned work but stays out of explicitly assigned periods', () => {
  const blocks = [{ id: 'work', title: 'عمل', kind: 'work', start: '08:00', end: '09:00', categoryIds: ['linked'] },
    { id: 'family', title: 'أسرة', kind: 'family', start: '09:00', end: '10:00', categoryIds: ['family'] },
    { id: 'open-work', title: 'عمل متاح', kind: 'work', start: '10:00', end: '11:00' }];
  const plan = buildPlan({ settings: { ...defaultSettings, flexibleTime: true, schedules: { work: blocks, rest: blocks } },
    categories: [{ id: 'linked', linkedOnly: true }, { id: 'general', generalAccess: true }, { id: 'family', linkedOnly: true }],
    tasks: [task('a', { categoryId: 'linked' }), task('b', { categoryId: 'general' }), task('c', { categoryId: 'family' })] },
  { now: new Date(`${today}T00:00:00Z`), from: today, days: 1 });
  assert.equal(plan.tasks.a.bookings[0].blockId, 'work');
  assert.equal(plan.tasks.b.bookings[0].blockId, 'open-work');
  assert.equal(plan.tasks.c.bookings[0].blockId, 'family');
});
