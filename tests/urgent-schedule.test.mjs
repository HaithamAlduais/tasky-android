import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewTaskChange } from '../src/schedule.mjs';

const day = '2026-11-22';
const tomorrow = '2026-11-23';
const now = `${day}T01:00:00Z`;
const allDays = [0, 1, 2, 3, 4, 5, 6];
const sleep = { id: 'sleep', title: 'النوم', kind: 'sleep', start: '22:00', end: '07:00' };
const work = { id: 'work', title: 'العمل', kind: 'work', start: '08:00', end: '10:00', categoryIds: ['work'] };
const task = (id, more = {}) => ({ id, title: id, categoryId: 'work', minutes: 30, priority: 4, ...more });
const urgent = (id, start, more = {}) => task(id, { priority: 3, urgentSlot: { day, start }, ...more });
const settings = blocks => ({ timeZone: 'UTC', workDays: allDays, schedules: { work: blocks, rest: [] }, overrides: {} });
const fixture = (tasks, blocks = [sleep, work]) => ({ tasks, settings: settings(blocks), categories: [{ id: 'work', days: allDays, split: false }] });
const options = { now, from: day, days: 2 };
const planFor = (data, changes) => buildPlan(data, { ...options, ...changes });
const bookings = (plan, id) => plan.tasks[id].bookings.map(({ day, start, end, blockId }) => [day, start, end, blockId]);

test('a manual urgent appointment can reserve protected sleep without opening it to automatic placement', () => {
  const data = fixture([urgent('urgent', 120, { categoryId: '' }), task('automatic', { priority: 1 }),
    urgent('not-urgent', 180, { priority: 2 })]);
  const plan = planFor(data);
  assert.deepEqual(bookings(plan, 'urgent'), [[day, 120, 150, 'sleep']]);
  assert.equal(plan.tasks.urgent.bookings[0].urgent, true);
  assert.deepEqual(bookings(plan, 'automatic'), [[day, 480, 510, 'work']]);
  assert.deepEqual(bookings(plan, 'not-urgent'), [[day, 510, 540, 'work']]);
  assert.ok(plan.days[0].blocks.some(block => block.id === 'sleep' && block.end === 420));
  assert.ok(plan.days.every(date => date.free.every(slot => slot.blockId !== 'sleep')));
});

test('the contiguous manual booking spans midnight and is visible while already underway', () => {
  const data = fixture([urgent('delivery', 1430, { minutes: 45 })]);
  assert.deepEqual(bookings(planFor(data), 'delivery'), [[day, 1430, 1440, 'sleep'], [tomorrow, 0, 35, 'sleep']]);
  const running = planFor(data, { now: `${tomorrow}T00:12:00Z`, from: tomorrow });
  assert.equal(running.tasks.delivery.unscheduled, 0);
  assert.equal(running.days[0].bookings[0].startsAt, Date.parse(`${tomorrow}T00:00:00Z`));
  assert.equal(running.days[0].bookings[0].endsAt, Date.parse(`${tomorrow}T00:35:00Z`));
  const elapsed = planFor(data, { now: `${tomorrow}T00:35:00Z`, from: tomorrow });
  assert.equal(elapsed.tasks.delivery.reason, 'urgent-slot');
});

test('unplanned gaps get a protected display period and an adjacent appointment continues in the real period', () => {
  const draft = urgent('delivery', 475, { minutes: 20 });
  const plan = planFor(fixture([draft, task('automatic')]));
  assert.deepEqual(bookings(plan, 'delivery'), [[day, 475, 480, 'urgent:delivery:475'], [day, 480, 495, 'work']]);
  assert.deepEqual(bookings(plan, 'automatic'), [[day, 495, 525, 'work']]);
  assert.ok(plan.days[0].blocks.some(block => block.kind === 'urgent' && block.protected && block.start === 475));
  assert.equal(reviewTaskChange(fixture([]), draft, options).conflict, null);
});

test('a later explicit urgent appointment cannot take an approved or earlier urgent slot', () => {
  const earlier = urgent('earlier', 120);
  const later = urgent('later', 135, { priority: 1 });
  const review = reviewTaskChange(fixture([earlier]), later, options);
  assert.equal(review.conflict, 'capacity');
  assert.equal(review.task.reason, 'urgent-slot');
  assert.deepEqual(bookings(review.plan, 'earlier'), [[day, 120, 150, 'sleep']]);

  const reserve = { id: 'reserve', title: 'احتياط', kind: 'family', start: '10:00', end: '12:00', fallback: true };
  const approved = task('approved', { approvedSlot: { day, blockId: 'reserve', start: 600, end: 630 } });
  const reserved = reviewTaskChange(fixture([approved], [reserve]), urgent('later', 620), options);
  assert.equal(reserved.task.reason, 'urgent-slot');
  assert.deepEqual(bookings(reserved.plan, 'approved'), [[day, 600, 630, 'reserve']]);
});

test('an explicit urgent appointment that would displace a pinned or due task is flagged before saving', () => {
  const pinned = task('pinned', { calendarSlot: { day, blockId: 'work', start: 480, end: 540, offset: 0 } });
  const review = reviewTaskChange(fixture([pinned]), urgent('delivery', 480), options);
  assert.equal(review.conflict, 'displaced');
  assert.deepEqual(review.affected.map(item => item.id), ['pinned']);
  const due = task('deadline', { minutes: 120, due: day });
  assert.equal(reviewTaskChange(fixture([due]), urgent('delivery', 495), options).conflict, 'displaced');
  const active = { taskId: 'pinned', day, blockId: 'work', startedAt: Date.parse(`${day}T08:00:00Z`), dueAt: Date.parse(`${day}T08:30:00Z`), minutes: 30 };
  const focusReview = reviewTaskChange({ ...fixture([pinned]), activeFocus: active }, urgent('delivery', 495), { ...options, now: `${day}T08:10:00Z` });
  assert.equal(focusReview.task.reason, 'urgent-slot');
  assert.equal(focusReview.plan.tasks.pinned.bookings[0].focusing, true);
});

test('an exact urgent slot bypasses category rules but honors prerequisites and task and goal limits', () => {
  const data = fixture([urgent('delivery', 120)]);
  data.categories[0] = { id: 'work', startDate: tomorrow, days: [1], dailyMaxMinutes: 5, weeklyMaxMinutes: 5 };
  assert.deepEqual(bookings(planFor(data), 'delivery'), [[day, 120, 150, 'sleep']]);
  data.tasks[0].earliest = tomorrow;
  assert.equal(planFor(data).tasks.delivery.reason, 'urgent-slot');

  const dependency = fixture([task('before'), urgent('delivery', 490, { dependsOn: 'before' })]);
  assert.equal(reviewTaskChange({ ...dependency, tasks: dependency.tasks.slice(0, 1) }, dependency.tasks[1], options).conflict, 'capacity');
  assert.deepEqual(bookings(planFor(fixture([task('before'), urgent('delivery', 510, { dependsOn: 'before' })])), 'delivery'),
    [[day, 510, 540, 'work']]);
  const goals = [{ id: 'goal', milestones: [{ id: 'step', due: day }] }];
  const crossesDeadline = { ...fixture([urgent('delivery', 1430, { goalId: 'goal', milestoneId: 'step' })]), goals };
  assert.equal(planFor(crossesDeadline).tasks.delivery.reason, 'urgent-slot');
});
