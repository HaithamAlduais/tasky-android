import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptsOrdinaryTaskOn, normalizeRecoveryDays, recoveryDayPreset } from '../src/recovery-days.mjs';
import { buildPlan, defaultSettings } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';
import { agendaBackupSnapshot, applyAgendaBackup, createAgendaBackup, readAgendaBackup } from '../src/agenda-backup.mjs';

const wednesday = '2026-12-09';
const thursday = '2026-12-10';
const sunday = '2026-12-13';
const work = { id: 'work', title: 'عمل', kind: 'work', start: '09:00', end: '10:00', categoryIds: ['work'] };
const family = { id: 'family', title: 'الأسرة', kind: 'family', start: '18:45', end: '20:00', categoryIds: ['personal'] };
const sleep = { id: 'sleep', title: 'نوم', kind: 'sleep', start: '13:00', end: '14:00', categoryIds: ['work'] };
const errands = { id: 'other', title: 'أخرى', kind: 'free', start: '15:50', end: '16:50', categoryIds: ['personal'] };
// A work task linked to a goal: rest days only take it as compensation. Errands with no goal may use them.
const task = { id: 'draft', title: 'المسودة', minutes: 30, categoryId: 'work', priority: 3, goalId: 'goal' };
const goals = [{ id: 'goal', title: 'هدف عملي', milestones: [] }];

function project(tasks, { recoveryDays = recoveryDayPreset, now = `${wednesday}T08:00:00+03:00`, overrides = {}, periods = [work, family, sleep, errands] } = {}) {
  return buildPlan({ tasks, goals, settings: { ...defaultSettings, location: cityLocation('riyadh'), automaticSchedule: true,
    flexibleTime: true, recoveryDays, schedules: { work: periods, rest: periods }, overrides },
  categories: [{ id: 'work', linkedOnly: true, minPart: 5 }, { id: 'personal', linkedOnly: true, minPart: 5 }] },
  { now, from: wednesday, days: 5 });
}

test('recovery selection is opt-in and keeps only deliberately dated ordinary tasks on selected days', () => {
  assert.deepEqual(normalizeRecoveryDays([6, 4, null, '5', 4, 7, -1, 5]), [4, 5, 6]);
  assert.deepEqual(normalizeRecoveryDays(undefined), []);
  const day = { date: thursday, recovery: true };
  assert.equal(acceptsOrdinaryTaskOn(day, task), false);
  assert.equal(acceptsOrdinaryTaskOn(day, { ...task, fixedDay: thursday }), true);
  assert.equal(acceptsOrdinaryTaskOn(day, { ...task, occurrenceDay: thursday }), true);
  assert.equal(acceptsOrdinaryTaskOn(day, { ...task, preferredSlot: { day: thursday } }), true);
  assert.equal(acceptsOrdinaryTaskOn(day, { ...task, priorityDay: thursday }, true), true);
  assert.equal(acceptsOrdinaryTaskOn(day, { ...task, due: thursday }), false);
  const { goalId, ...errand } = task;
  assert.equal(acceptsOrdinaryTaskOn(day, errand), true);
});

test('an errand with no goal uses a rest day as «مهام أخرى»', () => {
  const { goalId, ...errand } = task;
  const plan = project([{ ...errand, id: 'groceries', categoryId: 'personal', earliest: thursday }]);
  assert.equal(plan.tasks.groceries.bookings[0].day, thursday);
});

test('a normal task skips selected days, while explicitly dated errands still use them', () => {
  const floating = { ...task, earliest: thursday };
  const fixed = { ...task, id: 'errand', categoryId: 'personal', fixedDay: thursday };
  const legacy = project([floating], { recoveryDays: [] });
  assert.equal(legacy.tasks.draft.bookings[0].day, thursday);
  assert.ok(legacy.days.every(day => !day.recovery));

  const plan = project([floating, fixed]);
  assert.equal(plan.tasks.draft.bookings[0].day, sunday);
  assert.equal(plan.tasks.errand.bookings[0].day, thursday);
  const recovery = plan.days.find(day => day.date === thursday);
  assert.equal(recovery.recovery, true);
  assert.equal(recovery.closed, false);
  assert.ok(recovery.free.some(slot => slot.blockId === 'work'));
});

test('a real shortage can borrow only eligible, unprotected recovery minutes before the deadline', () => {
  const plan = project([{ ...task, minutes: 90, due: thursday }]);
  const view = plan.tasks.draft;
  assert.equal(view.unscheduled, 0);
  assert.deepEqual(view.bookings.map(part => [part.day, part.blockId, part.minutes, Boolean(part.automaticReserve)]),
    [[wednesday, 'work', 60, false], [thursday, 'work', 30, true]]);
  assert.equal(plan.deadlineWarnings.find(item => item.taskId === task.id)?.kind, 'reserve');

  const noFit = project([{ ...task, minutes: 95, due: thursday }], { now: `${wednesday}T09:30:00+03:00` });
  assert.ok(noFit.tasks.draft.unscheduled > 0);
  assert.ok(noFit.tasks.draft.bookings.every(part => !part.automaticReserve));
});

test('ordinary capacity wins before rescue, and a closed or late recovery day stays unavailable', () => {
  const fits = project([{ ...task, minutes: 55, due: thursday }]);
  assert.ok(fits.tasks.draft.bookings.every(part => part.day === wednesday && !part.automaticReserve));
  const closed = project([{ ...task, minutes: 85, due: thursday }], { overrides: { [thursday]: { closed: true } } });
  assert.ok(closed.tasks.draft.unscheduled > 0);
  assert.ok(closed.tasks.draft.bookings.every(part => part.day !== thursday));
  const deadline = project([{ ...task, minutes: 85, due: wednesday }]);
  assert.ok(deadline.tasks.draft.unscheduled > 0);
  assert.ok(deadline.tasks.draft.bookings.every(part => !part.automaticReserve));
});

test('agenda backups retain selected recovery days', () => {
  const base = freshState();
  const profile = { ...base, settings: { ...base.settings, recoveryDays: [...recoveryDayPreset] } };
  const now = new Date(`${wednesday}T08:00:00+03:00`);
  const saved = readAgendaBackup(createAgendaBackup(profile, now));
  const restored = applyAgendaBackup(base, saved.agenda, agendaBackupSnapshot(base), now);
  assert.deepEqual(restored.settings.recoveryDays, recoveryDayPreset);
});
