import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, defaultSettings, protectedWorshipBlock } from '../src/schedule.mjs';
import { cityLocation } from '../src/state.mjs';

const day = '2026-11-26';
const tomorrow = '2026-11-27';
const work = { id: 'work', kind: 'work', title: 'عمل', start: '09:00', end: '10:00', categoryIds: ['work'] };
const later = { ...work, id: 'later', start: '10:05', end: '10:40' };
const family = { id: 'family', kind: 'family', title: 'العائلة', start: { night: 'quarter' }, duration: 25, categoryIds: ['family'] };
const task = { id: 'report', title: 'البحث', minutes: 55, categoryId: 'work', priority: 1, goalId: 'goal', milestoneId: 'submission' };
const withDate = time => `${day}T${time}:00+03:00`;

function fixture({ periods = [work, later, family], tasks = [task], categories = ['work', 'family'], extra = {} } = {}) {
  return { tasks, categories: categories.map(id => ({ id, linkedOnly: true, minPart: 5 })),
    goals: [{ id: 'goal', title: 'نشر البحث', due: tomorrow, milestones: [{ id: 'submission', title: 'تسليم المسودة', due: day }] }],
    settings: { ...defaultSettings, location: cityLocation('riyadh'), automaticSchedule: true, flexibleTime: true,
      schedules: { work: periods, rest: periods }, ...extra } };
}

const project = (state, time = '08:00') => buildPlan(state, { now: withDate(time), from: day, days: 2 });
const warningFor = plan => plan.deadlineWarnings.find(warning => warning.taskId === task.id);
const reservation = plan => plan.tasks[task.id].bookings.filter(part => part.automaticReserve);

test('a milestone-bound task warns before the critical booking and borrows spare minutes after ordinary windows fall short', () => {
  const familyCommitment = { id: 'phone', title: 'اتصال بالعائلة', minutes: 10, categoryId: 'family' };
  const state = fixture({ tasks: [task, familyCommitment] });
  const morning = project(state);
  assert.equal(morning.tasks.report.due, day);
  assert.deepEqual(reservation(morning), []);
  assert.equal(warningFor(morning).kind, 'miss-reserve');
  assert.equal(warningFor(morning).minutes, 15);
  assert.equal(warningFor(morning).booking.startsAt, Date.parse(withDate('09:00')));
  assert.deepEqual(warningFor(morning).deadlineSource, { kind: 'milestone', title: 'تسليم المسودة', id: 'submission' });

  const recovered = project(state, '09:55');
  assert.equal(recovered.tasks.report.unscheduled, 0);
  assert.equal(warningFor(recovered).kind, 'reserve');
  assert.equal(warningFor(recovered).minutes, 15);
  assert.deepEqual(reservation(recovered).map(part => [part.title, part.start, part.minutes]),
    [['وقت متاح', 600, 5], ['وقت متاح', 640, 10]]);
  assert.deepEqual(recovered.tasks.phone.bookings, morning.tasks.phone.bookings);
  assert.equal(state.tasks[0], task);

  const tooLate = project(state, '23:00');
  assert.equal(warningFor(tooLate).kind, 'shortfall');
  assert.ok(warningFor(tooLate).minutes > 0);
  assert.deepEqual(reservation(tooLate), []);
});

test('rescue can combine three evening family windows while avoiding prayer and Qiyam', () => {
  const evening = [
    { ...family, id: 'maghrib-family', start: { prayer: 'maghrib', edge: 'end' }, end: { prayer: 'isha' }, duration: undefined },
    { ...family, id: 'isha-family', start: { prayer: 'isha', edge: 'end' }, duration: 15 },
    { ...family, id: 'night-family', start: { prayer: 'isha', edge: 'end', offset: 15 }, duration: 25 },
  ];
  const state = fixture({ periods: evening, tasks: [{ ...task, minutes: 80 }] });
  const plan = project(state, '17:10');
  assert.equal(plan.tasks.report.unscheduled, 0);
  assert.deepEqual(reservation(plan).map(part => [part.blockId, part.minutes]),
    [['maghrib-family', 60], ['isha-family', 15], ['night-family', 5]]);
  const worship = plan.days[0].blocks.filter(protectedWorshipBlock);
  assert.equal(worship.length, 6);
  assert.ok(reservation(plan).every(part => worship.every(block => part.end <= block.start || part.start >= block.end)));
});

test('a marked family reserve remains usable for a deadline without double-booking its minutes', () => {
  const tagged = { ...family, fallback: true, categoryIds: ['work', 'family'] };
  const model = fixture({ periods: [tagged] });
  assert.equal(warningFor(project(model, '18:34')).kind, 'shortfall');
  assert.deepEqual(reservation(project(model, '18:34')), []);
  const small = { ...task, minutes: 20 };
  const scoped = project(fixture({ periods: [{ ...tagged, categoryIds: ['family'] }], tasks: [small] }), '18:34');
  assert.equal(scoped.tasks.report.unscheduled, 0);
  assert.deepEqual(reservation(scoped).map(part => [part.blockId, part.minutes]), [['family', 20]]);
});

test('starting a task in automatically assigned family time preserves the active focus reservation', () => {
  const model = fixture({ periods: [family], tasks: [{ ...task, doneMinutes: 40 }] });
  const plan = project(model, '18:34');
  const [booking] = reservation(plan);
  const activeFocus = { taskId: task.id, categoryId: booking.categoryId, blockId: booking.blockId, day,
    minutes: booking.minutes, startedAt: booking.startsAt, dueAt: booking.endsAt, fallback: true, automaticReserve: true };
  const active = buildPlan({ ...model, activeFocus }, { now: booking.startsAt, from: day, days: 1 });
  assert.equal(active.tasks.report.unscheduled, 0);
  assert.equal(active.tasks.report.bookings.length, 1);
  assert.equal(active.tasks.report.bookings[0].focusing, true);
  assert.equal(active.tasks.report.bookings[0].automaticReserve, true);
});

test('undated tasks, calendar pins, and intentionally closed days preserve their original scheduling constraints', () => {
  const unscheduled = [{ ...task, goalId: undefined, milestoneId: undefined },
    { ...task, id: 'fixed', fixedDay: day }, { ...task, id: 'closed', due: day }];
  const daytime = { ...family, id: 'day-family', start: '13:20', duration: 60 };
  const plan = project(fixture({ periods: [daytime, family], tasks: unscheduled, extra: { overrides: { [day]: { closed: true } } } }));
  assert.ok(Object.values(plan.tasks).every(task => task.bookings.length === 0));
  const daytimePlan = project(fixture({ periods: [daytime] }), '13:21');
  assert.equal(warningFor(daytimePlan).kind, 'reserve');
  assert.deepEqual(reservation(daytimePlan).map(part => [part.blockId, part.start, part.minutes]), [['day-family', 801, 55]]);
});

test('different non-prayer period types are available to save a deadline without touching an exact booking', () => {
  const periods = [
    { id: 'meal', title: 'وجبة', kind: 'meal', start: '12:45', duration: 40, categoryIds: ['family'] },
    { id: 'play', title: 'لعب', kind: 'other', start: '13:25', duration: 40, categoryIds: ['play'] },
    { id: 'study', title: 'دراسة', kind: 'study', start: '14:05', duration: 25, categoryIds: ['learn'] },
  ];
  const pinned = { id: 'appointment', title: 'حجز ثابت', minutes: 40, categoryId: 'play', urgentSlot: { day, start: 805 } };
  const plan = project(fixture({ periods, tasks: [task, pinned], categories: ['work', 'family', 'play', 'learn'] }), '12:45');
  assert.deepEqual(plan.tasks.appointment.bookings.map(part => [part.blockId, part.start, part.end]), [['play', 805, 845]]);
  assert.equal(plan.tasks.report.unscheduled, 0);
  assert.deepEqual(reservation(plan).map(part => [part.blockId, part.start, part.end]), [
    ['meal', 765, 805], ['study', 845, 860],
  ]);
  const lastMinute = project(fixture({ periods, tasks: [{ ...task, dailyMaxMinutes: 50 }, pinned],
    categories: ['work', 'family', 'play', 'learn'] }), '12:45');
  assert.equal(warningFor(lastMinute).kind, 'shortfall');
  assert.deepEqual(reservation(lastMinute), []);
});

test('borrowing deadline time rebalances an ordinary booking to respect the minimum segment length', () => {
  const periods = [
    { ...work, start: '12:45', end: '13:15' },
    { id: 'play', title: 'لعب', kind: 'other', start: '13:15', duration: 30, categoryIds: [] },
  ];
  const model = fixture({ periods, tasks: [{ ...task, minutes: 45 }] });
  model.categories[0].minPart = 20;
  const plan = project(model, '12:45');
  assert.equal(plan.tasks.report.unscheduled, 0);
  assert.deepEqual(plan.tasks.report.bookings.map(part => [part.blockId, part.minutes, Boolean(part.automaticReserve)]),
    [['work', 25, false], ['play', 20, true]]);
});

test('scarcity retry preserves a feasible regular plan before borrowing reserve time', () => {
  const alternativeWork = { ...later, start: '10:00', end: '11:00', categoryIds: ['other'] };
  const tasks = [{ ...task, minutes: 60, categoryIds: ['other'] }, { ...task, id: 'limited', minutes: 60, priority: 2 }];
  const model = fixture({ periods: [work, alternativeWork, family], categories: ['work', 'other', 'family'], tasks });
  const plan = project(model);
  assert.equal(plan.tasks.report.bookings[0].blockId, 'later');
  assert.equal(plan.tasks.limited.bookings[0].blockId, 'work');
  assert.ok(Object.values(plan.tasks).every(task => task.unscheduled === 0 && task.bookings.every(part => !part.automaticReserve)));
});
