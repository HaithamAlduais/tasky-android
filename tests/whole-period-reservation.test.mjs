import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewTaskChange, wholePeriodOptions } from '../src/schedule.mjs';

const day = '2026-11-24';
const tomorrow = '2026-11-25';
const now = `${day}T07:00:00Z`;
const allDays = [0, 1, 2, 3, 4, 5, 6];
const work = { id: 'work', title: 'عمل', kind: 'work', start: '08:00', end: '10:00', categoryIds: ['work'] };
const family = { id: 'family', title: 'أسرة', kind: 'family', start: '10:00', end: '12:00' };
const sleep = { id: 'sleep', title: 'نوم', kind: 'sleep', start: '22:00', end: '06:00' };
const task = (id, change = {}) => ({ id, title: id, categoryId: 'work', minutes: 30, priority: 4, ...change });
const reserve = (date = day, start = 480, end = 600, blockId = 'work') => task('whole', {
  categoryId: '', priority: 3, minutes: end - start, urgentSlot: { day: date, start, period: { blockId, end } },
});
const fixture = (tasks = [], blocks = [work, family, sleep]) => ({
  tasks, goals: [], categories: [{ id: 'work', days: allDays }], settings: {
    timeZone: 'UTC', workDays: allDays, schedules: { work: blocks, rest: [] },
  },
});
const options = { now, from: day, days: 2 };
const times = view => view.bookings.map(({ day, start, end, blockId }) => [day, start, end, blockId]);
const selected = (blockId, start, end) => ({ blockId, start, end });
const several = (...periods) => task('whole', { categoryId: '', priority: 3,
  minutes: periods.reduce((total, period) => total + period.end - period.start, 0),
  urgentSlot: { day, start: Math.min(...periods.map(period => period.start)), periods } });

test('whole period reserves the precise normalized family or work block', () => {
  for (const [start, end, block] of [[480, 600, 'work'], [600, 720, 'family'], [1320, 1440, 'sleep']]) {
    const draft = reserve(day, start, end, block);
    const review = reviewTaskChange(fixture(), draft, options);
    assert.equal(review.conflict, null);
    assert.deepEqual(times(review.task), [[day, start, end, block]]);
    assert.equal(review.task.remaining, end - start);
    assert.equal(review.task.bookings[0].wholePeriod, true);
    assert.equal(review.task.bookings[0].urgent, true);
  }
});

test('period options use local normalized segments and exclude prayer without using the task plan', () => {
  const location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
  const profile = fixture([reserve()]);
  profile.settings.location = location;
  const clock = { now: `${day}T00:01:00Z`, from: day, days: 1 };
  const rendered = buildPlan({ ...profile, tasks: [] }, clock).days[0];
  const listed = wholePeriodOptions(profile, day, clock);
  assert.deepEqual(listed.map(({ id, start, end }) => [id, start, end]), rendered.blocks.filter(block => block.kind !== 'prayer')
    .map(({ id, start, end }) => [id, start, end]));
  assert.ok(listed.some(block => block.id === 'sleep' && block.start === 0 && block.started));
  const beforePrayer = rendered.blocks.find(block => block.kind === 'prayer' && block.start > 180);
  const draft = reserve(day, beforePrayer.start, beforePrayer.end, beforePrayer.id);
  assert.equal(reviewTaskChange(profile, draft, clock).task.reason, 'urgent-slot');
  assert.deepEqual(wholePeriodOptions(profile, 'invalid', clock), []);
});

test('a new whole period does not consume the partial remainder of a started block', () => {
  const draft = reserve();
  const late = { ...options, now: `${day}T08:19:00Z` };
  const bad = reviewTaskChange(fixture(), draft, late);
  assert.equal(bad.conflict, 'capacity');
  assert.deepEqual(bad.task.bookings, []);
  assert.equal(bad.task.reason, 'urgent-slot');
  assert.equal(wholePeriodOptions(fixture(), day, late).find(block => block.id === 'work').started, true);
  const held = { ...draft, doneMinutes: 25 };
  const review = reviewTaskChange(fixture([held]), { ...held, title: 'عدّل الاسم' }, late);
  assert.equal(review.conflict, null);
  assert.deepEqual(times(review.task), [[day, 505, 600, 'work']]);
  assert.equal(review.task.remaining, 95);
});

test('wholly scheduled work can be completed and its time becomes available', () => {
  const ordinary = task('ordinary');
  const held = reserve();
  const scheduled = buildPlan(fixture([held, ordinary]), options);
  assert.deepEqual(times(scheduled.tasks.ordinary), [[tomorrow, 480, 510, 'work']]);
  const completed = buildPlan(fixture([{ ...held, completed: true, doneMinutes: 120 }, ordinary]), options);
  assert.deepEqual(completed.tasks.whole.bookings, []);
  assert.deepEqual(times(completed.tasks.ordinary), [[day, 480, 510, 'work']]);
});

test('an occupied whole period is rejected instead of booking around a timed appointment', () => {
  const earlier = task('earlier', { priority: 3, urgentSlot: { day, start: 540 } });
  const review = reviewTaskChange(fixture([earlier]), reserve(), options);
  assert.equal(review.conflict, 'capacity');
  assert.deepEqual(review.task.bookings, []);
  assert.deepEqual(times(review.plan.tasks.earlier), [[day, 540, 570, 'work']]);

  const pinned = task('pinned', { calendarSlot: { day, blockId: 'work', start: 540, end: 600, offset: 60 } });
  const collision = reviewTaskChange(fixture([pinned]), reserve(), options);
  assert.equal(collision.conflict, 'displaced');
  assert.deepEqual(collision.affected.map(item => item.id), ['pinned']);
});

test('prerequisites and inherited dates can reject a full period', () => {
  const earliest = { ...reserve(), earliest: tomorrow };
  assert.ok(reviewTaskChange(fixture(), earliest, options).conflict);
  const occupiedBefore = fixture([task('before', { minutes: 30, due: day })]);
  assert.equal(reviewTaskChange(occupiedBefore, { ...reserve(), dependsOn: 'before' }, options).task.reason, 'urgent-slot');
  const finished = fixture([task('before', { completed: true, completedDay: day })]);
  assert.equal(reviewTaskChange(finished, { ...reserve(), dependsOn: 'before' }, options).conflict, null);

  finished.goals.push({ id: 'group', milestones: [{ id: 'step', due: day }] });
  const inherited = { ...reserve(tomorrow), goalId: 'group', milestoneId: 'step' };
  assert.ok(reviewTaskChange(finished, inherited, options).conflict);
});

test('tampered period length, start, id, priority, repeat and mixed reservation types are not accepted', () => {
  const draft = reserve();
  const badPeriod = [
    { minutes: 90 },
    { urgentSlot: { ...draft.urgentSlot, start: 485 }, minutes: 115 },
    { urgentSlot: { ...draft.urgentSlot, period: { blockId: 'missing', end: 600 } } },
    { urgentSlot: { ...draft.urgentSlot, allDay: true } },
    { priority: 2, categoryId: 'work' },
    { repeat: { days: allDays, from: day, until: day } },
    { urgentSlot: { ...draft.urgentSlot, overflow: { blockId: 'work', end: 600, credited: 0 } } },
    { minutes: 0, completed: true },
  ];
  for (const change of badPeriod) {
    const reviewed = reviewTaskChange(fixture(), { ...draft, ...change }, options);
    assert.notEqual(reviewed.conflict, null, JSON.stringify(change));
    assert.deepEqual(reviewed.task.bookings, [], JSON.stringify(change));
  }
});

test('a saved whole period does not silently follow a changed block clock', () => {
  const draft = reserve();
  const profile = fixture([draft], [{ ...work, end: '11:00' }]);
  const changed = buildPlan(profile, options).tasks.whole;
  assert.equal(changed.reason, 'urgent-slot');
  assert.deepEqual(changed.bookings, []);
});

test('a categorized whole-period reservation cannot occupy a period reassigned to another category', () => {
  const draft = { ...reserve(), categoryId: 'work' };
  const initial = fixture([draft]);
  assert.deepEqual(times(buildPlan(initial, options).tasks.whole), [[day, 480, 600, work.id]]);
  const changed = fixture([draft], [{ ...work, title: 'لعب', categoryIds: ['other'] }, family, sleep]);
  assert.deepEqual(wholePeriodOptions(changed, day, { now, categories: ['work'] }), []);
  assert.deepEqual(times(buildPlan(changed, options).tasks.whole), []);
  assert.equal(buildPlan(changed, options).tasks.whole.due, day);
});

test('one task holds two non-adjacent periods and credits progress across booked minutes only', () => {
  const draft = several(selected(sleep.id, 1320, 1440), selected(work.id, 480, 600));
  const review = reviewTaskChange(fixture(), draft, options);
  assert.equal(review.conflict, null);
  assert.deepEqual(times(review.task), [[day, 480, 600, work.id], [day, 1320, 1440, sleep.id]]);
  assert.equal(review.task.remaining, 240);
  assert.equal(review.task.due, day);
  assert.ok(review.task.bookings.every(part => part.wholePeriod && part.taskId === draft.id));

  const progressed = { ...draft, doneMinutes: 150, progressLog: [{ day, minutes: 150 }] };
  const plan = buildPlan(fixture([progressed]), options);
  assert.deepEqual(times(plan.tasks.whole), [[day, 1350, 1440, sleep.id]]);
  assert.equal(plan.tasks.whole.remaining, 90);
  assert.equal(plan.tasks.whole.unscheduled, 0);
});

test('multiple periods reject duplicates, prayer, and conflict with an existing exact booking', () => {
  const first = selected(work.id, 480, 600);
  const night = selected(sleep.id, 1320, 1440);
  const duplicate = reviewTaskChange(fixture(), several(first, first), options);
  assert.equal(duplicate.conflict, 'capacity');
  assert.deepEqual(duplicate.task.bookings, []);

  const prior = task('prior', { priority: 3, urgentSlot: { day, start: 1330 } });
  const conflict = reviewTaskChange(fixture([prior]), several(first, night), options);
  assert.equal(conflict.conflict, 'capacity');
  assert.deepEqual(times(conflict.plan.tasks.prior), [[day, 1330, 1360, sleep.id]]);

  const model = fixture();
  model.settings.location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
  model.settings.automaticSchedule = true;
  const morning = { ...options, now: `${day}T00:00:00Z` };
  const prayer = buildPlan(model, morning).days[0].blocks.find(block => block.prayer === 'fajr');
  const denied = reviewTaskChange(model, several(selected(prayer.id, prayer.start, prayer.end), night), morning);
  assert.equal(denied.conflict, 'capacity');
  assert.deepEqual(denied.task.bookings, []);
});

test('editing a saved set preserves future periods when an earlier period has elapsed', () => {
  const saved = several(selected(work.id, 480, 600), selected(family.id, 600, 720));
  const late = { ...options, now: `${day}T10:15:00Z` };
  const withNight = several(...saved.urgentSlot.periods, selected(sleep.id, 1320, 1440));
  const review = reviewTaskChange(fixture([saved]), withNight, late);
  assert.equal(review.conflict, null);
  assert.equal(review.task.unscheduled, 120);
  assert.deepEqual(times(review.task), [[day, 600, 720, family.id], [day, 1320, 1440, sleep.id]]);
});

test('a spring-forward period uses one of its normalized visible fragments', () => {
  const date = '2026-03-08';
  const profile = fixture([], [{ ...work, start: '00:00', end: '04:00' }]);
  profile.settings.timeZone = 'America/New_York';
  const clock = { now: '2026-03-07T23:00:00Z', from: date, days: 1 };
  assert.deepEqual(wholePeriodOptions(profile, date, clock).map(block => [block.start, block.end]), [[0, 120], [180, 240]]);
  const review = reviewTaskChange(profile, reserve(date, 0, 120), clock);
  assert.equal(review.conflict, null);
  assert.equal(review.task.bookings[0].endsAt - review.task.bookings[0].startsAt, 120 * 60_000);
  assert.ok(reviewTaskChange(profile, reserve(date, 0, 240), clock).conflict);
});
