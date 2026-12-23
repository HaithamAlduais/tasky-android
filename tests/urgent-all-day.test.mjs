import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, protectedWorshipBlock, reviewTaskChange, wholePeriodOptions } from '../src/schedule.mjs';

const day = '2026-11-22';
const tomorrow = '2026-11-23';
const options = { now: `${day}T01:00:00Z`, from: day, days: 2 };
const days = [0, 1, 2, 3, 4, 5, 6];
const work = { id: 'work', kind: 'work', title: 'عمل', start: '08:00', end: '10:00', categoryIds: ['work'] };
const sleep = { id: 'sleep', kind: 'sleep', title: 'نوم', start: '22:00', end: '07:00' };
const location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const task = (id, fields = {}) => ({ id, title: id, categoryId: 'work', minutes: 30, priority: 4, ...fields });
const event = (fields = {}) => task('tournament', { categoryId: '', minutes: 1440, priority: 3, urgentSlot: { day, start: 0, allDay: true }, ...fields });
const state = tasks => ({ tasks, goals: [], categories: [{ id: 'work', days }], settings: {
  location, workDays: days, schedules: { work: [work, sleep], rest: [] },
} });

test('an unclassified all-day event reserves all times except actual prayer blocks', () => {
  const profile = state([event()]);
  const plan = buildPlan(profile, options);
  const booking = plan.tasks.tournament;
  const prayers = plan.days[0].blocks.filter(block => block.kind === 'prayer');
  assert.equal(prayers.length, 5);
  assert.ok(booking.bookings.some(part => part.blockId === sleep.id));
  assert.ok(booking.bookings.every(part => part.allDay && part.urgent && part.taskId === 'tournament' && part.day === day));
  assert.equal(booking.unscheduled, 0);
  assert.equal(booking.remaining, 1440 - prayers.reduce((minutes, prayer) => minutes + prayer.end - prayer.start, 0));
  assert.equal(booking.remaining, booking.bookings.reduce((minutes, part) => minutes + part.minutes, 0));
  for (let minute = 0; minute < 1440; minute++) {
    const prayer = prayers.some(block => block.start <= minute && minute < block.end);
    assert.equal(booking.bookings.filter(part => part.start <= minute && minute < part.end).length, prayer ? 0 : 1, `minute ${minute}`);
  }
  assert.equal(profile.tasks[0].minutes, 1440);
});

test('a categorized full-day event still covers play and sleep while protecting prayers and Qiyam', () => {
  const workshop = event({ categoryId: 'work' });
  const profile = state([workshop]);
  profile.settings.automaticSchedule = true;
  const play = { id: 'play', title: 'لعب', kind: 'study', start: '10:00', end: '11:00', categoryIds: ['other'] };
  profile.settings.schedules.work = [work, play, sleep];
  const plan = buildPlan(profile, options);
  const booking = plan.tasks.tournament;
  const worship = plan.days[0].blocks.filter(protectedWorshipBlock);
  assert.equal(worship.length, 6);
  assert.ok(booking.bookings.some(part => part.blockId === play.id));
  assert.ok(booking.bookings.some(part => part.blockId === sleep.id));
  assert.ok(booking.bookings.every(part => part.categoryId === 'work' &&
    worship.every(block => part.end <= block.start || part.start >= block.end)));
  assert.equal(booking.remaining, 1440 - worship.reduce((minutes, block) => minutes + block.end - block.start, 0));
  assert.equal(booking.due, day);
});

test('partial logs retain the current day hold without exhausting category time on other days', () => {
  const current = event({ doneMinutes: 60 });
  const ordinary = task('ordinary', { due: tomorrow });
  const profile = state([current, ordinary]);
  profile.categories[0].weeklyMaxMinutes = 30;
  const plan = buildPlan(profile, options);
  assert.equal(plan.tasks.tournament.bookings[0].start, 0);
  assert.equal(plan.tasks.tournament.bookings.at(-1).end, 1440);
  assert.deepEqual(plan.tasks.ordinary.bookings.map(part => [part.day, part.start, part.end]), [[tomorrow, 480, 510]]);

  const completed = buildPlan({ ...profile, tasks: [{ ...current, completed: true }, ordinary] }, options);
  assert.deepEqual(completed.tasks.tournament.bookings, []);
  assert.equal(completed.tasks.ordinary.bookings[0].day, day);
});

test('an all-day event spans its local date across the spring-forward gap', () => {
  const date = '2026-03-08';
  const profile = { tasks: [event({ urgentSlot: { day: date, start: 0, allDay: true } })], settings: { timeZone: 'America/New_York' } };
  const { bookings, remaining, unscheduled } = buildPlan(profile, { now: `${date}T06:00:00Z`, from: date, days: 1 }).tasks.tournament;
  assert.deepEqual(bookings.map(part => [part.day, part.start, part.end]), [[date, 0, 120], [date, 180, 1440]]);
  assert.equal(bookings[0].endsAt, bookings[1].startsAt);
  assert.equal(remaining, 1380);
  assert.equal(unscheduled, 0);
});

test('an all-day event cannot be saved over a prior exact reservation', () => {
  const earlier = task('earlier', { priority: 3, urgentSlot: { day, start: 480 } });
  const result = reviewTaskChange(state([earlier]), event(), options);
  assert.equal(result.conflict, 'capacity');
  assert.equal(result.task.reason, 'urgent-slot');
  assert.deepEqual(result.task.bookings, []);
  assert.deepEqual(result.plan.tasks.earlier.bookings.map(part => [part.start, part.end]), [[480, 510]]);
});

test('an all-day event needs its full date window and its prerequisite before the date', () => {
  const linked = event({ dependsOn: 'setup', goalId: 'goal', milestoneId: 'stage', urgentSlot: { day: tomorrow, start: 0, allDay: true } });
  const prerequisite = task('setup');
  const profile = state([prerequisite]);
  profile.goals = [{ id: 'goal', milestones: [{ id: 'stage', due: day }] }];
  assert.ok(reviewTaskChange(profile, linked, options).conflict);

  profile.goals[0].milestones[0].due = tomorrow;
  assert.equal(reviewTaskChange(profile, linked, options).conflict, null);
  profile.tasks[0].earliest = tomorrow;
  const failed = reviewTaskChange(profile, linked, options);
  assert.ok(failed.conflict);
  assert.equal(failed.task.reason, 'urgent-slot');
});

test('a manually timed urgent span and a continuous overflow both preserve prayer', () => {
  const base = state([]);
  const prayer = buildPlan(base, options).days[0].blocks.find(block => block.id === 'prayer:dhuhr');
  const exact = task('exact', { priority: 3, urgentSlot: { day, start: prayer.start - 5 } });
  const reviewExact = reviewTaskChange(base, exact, options);
  assert.ok(reviewExact.conflict);
  assert.equal(reviewExact.task.reason, 'urgent-slot');
  assert.equal(reviewTaskChange(base, { ...exact, urgentSlot: { day, start: prayer.end } }, options).conflict, null);

  base.settings.schedules.work = [{ ...work, start: prayer.start - 60, end: prayer.start }];
  const continuous = task('continuous', { minutes: 90, contiguous: true, due: day });
  const overflow = reviewTaskChange(base, continuous, options).task.overflowOption;
  assert.deepEqual(overflow, { day, start: prayer.start - 60,
    overflow: { blockId: work.id, end: prayer.start, credited: 0, until: prayer.start + 30 } });
  const reviewOverflow = reviewTaskChange(base, { ...continuous, urgentSlot: overflow }, options);
  assert.ok(reviewOverflow.conflict);
  assert.equal(reviewOverflow.task.reason, 'urgent-slot');
});

test('automatic qiyam is protected from exact, whole-period and all-day urgent reservations', () => {
  const profile = state([]);
  profile.settings.automaticSchedule = true;
  const blocks = buildPlan(profile, options).days[0].blocks;
  const qiyam = blocks.find(block => block.kind === 'muhasaba');
  assert.ok(qiyam?.protected);
  assert.equal(qiyam.end - qiyam.start, 60);
  assert.ok(wholePeriodOptions(profile, day, options).every(block => !protectedWorshipBlock(block)));
  const exact = task('exact-qiyam', { minutes: 15, priority: 3, urgentSlot: { day, start: qiyam.start + 5 } });
  const whole = task('whole-qiyam', { minutes: 60, priority: 3, urgentSlot: { day, start: qiyam.start,
    period: { blockId: qiyam.id, end: qiyam.end } } });
  for (const draft of [exact, whole]) {
    const result = reviewTaskChange(profile, draft, options);
    assert.ok(result.conflict);
    assert.deepEqual(result.task.bookings, []);
  }
  const allDay = buildPlan({ ...profile, tasks: [event()] }, options).tasks.tournament.bookings;
  assert.ok(allDay.length > 0);
  assert.ok(allDay.every(booking => blocks.filter(protectedWorshipBlock)
    .every(block => booking.start >= block.end || booking.end <= block.start)));
  assert.ok(allDay.some(booking => booking.end === qiyam.start));
});
