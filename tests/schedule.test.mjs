import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, clockLabel, datePriorityBoost, defaultSettings, prayerTimesForDay, reviewTaskChange, suggestTaskExtension, taskTimeLimits, timestampForMinute, todayKey, weekStartFor } from '../src/schedule.mjs';

const date = '2026-11-21';
const now = '2026-11-21T01:00:00Z';
const allDays = [0, 1, 2, 3, 4, 5, 6];
const riyadh = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const block = (id, start, end, more = {}) => ({ id, start, end, title: id, kind: 'work', categoryIds: ['study'], ...more });
const task = (id, minutes, more = {}) => ({ id, title: id, categoryId: 'study', minutes, ...more });

function state(blocks, tasks = [], more = {}) {
  return { categories: [{ id: 'study', title: 'دراسة', days: allDays, split: true, minPart: 30 }], tasks, goals: [],
    settings: { ...defaultSettings, timeZone: 'UTC', workDays: allDays, schedules: { work: blocks, rest: [] }, overrides: {} }, ...more };
}

function arrange(data, options = {}) {
  return buildPlan(data, { from: date, days: 4, now, ...options });
}

function periods(result, id) {
  return result.tasks[id].bookings.map(({ day, start, end }) => [day, start, end]);
}

test('duration automatically gives short and long legacy tasks distinct limits without changing stored records', () => {
  const limits = minutes => {
    const { minimum, target, maximum } = taskTimeLimits({ minutes });
    return [minimum, target, maximum];
  };
  assert.deepEqual(limits(3), [3, 3, 8]);
  assert.deepEqual(limits(30), [10, 30, 45]);
  assert.deepEqual(limits(120), [25, 120, 150]);
  const longer = task('legacy', 120);
  const input = state([block('study', '09:00', '12:00')], [longer]);
  const original = structuredClone(input.tasks);
  assert.deepEqual(periods(arrange(input), 'legacy'), [[date, 540, 660]]);
  assert.deepEqual(input.tasks, original);
});

test('preserves each manually chosen field and an explicit unlimited legacy cap', () => {
  const custom = task('legacy', 120, { minimumMinutes: 70 });
  const limits = taskTimeLimits(custom);
  assert.deepEqual([limits.minimum, limits.target, limits.maximum, limits.custom], [70, 120, 150, true]);
  const selected = task('chosen', 120, { minimumMinutes: 12, dailyTargetMinutes: 45, dailyMaxMinutes: 75 });
  const selection = taskTimeLimits(selected);
  assert.deepEqual([selection.minimum, selection.target, selection.maximum, selection.custom], [12, 45, 75, true]);
  const unrestricted = state([block('study', '09:00', '12:00')], [task('uncapped', 120, { dailyMaxMinutes: 0 })]);
  assert.deepEqual(periods(arrange(unrestricted), 'uncapped'), [[date, 540, 660]]);
});

test('dated or fixed commitments can use truly available time above automatic suggestions', () => {
  for (const constraint of ['due', 'fixedDay']) {
    const input = state([block('study', '09:00', '12:00')], [task('delivery', 120, { [constraint]: date })]);
    assert.deepEqual(periods(arrange(input), 'delivery'), [[date, 540, 660]]);
    input.tasks[0].dailyMaxMinutes = 60;
    assert.deepEqual(periods(arrange(input), 'delivery'), [[date, 540, 600]]);
    input.tasks[0].dailyTargetMinutes = 30;
    delete input.tasks[0].dailyMaxMinutes;
    input.categories[0].dailyMaxMinutes = 90;
    const plan = arrange(input);
    assert.deepEqual(periods(plan, 'delivery'), [[date, 540, 630]]);
    assert.equal(plan.tasks.delivery.unscheduled, 30);
  }
});

test('an unsplittable task and prerequisite of a dated task can retain a complete continuous booking', () => {
  const input = state([block('study', '09:00', '12:00')], [task('first', 120), task('submitted', 30, { due: date, dependsOn: 'first' })]);
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'first'), [[date, 540, 660]]);
  assert.deepEqual(periods(plan, 'submitted'), [[date, 660, 690]]);
  input.tasks = [task('meeting', 120, { contiguous: true })];
  assert.deepEqual(periods(arrange(input), 'meeting'), [[date, 540, 660]]);
});

test('clean data starts without tasks, spending, prayer times or commitments', () => {
  const plan = arrange({});
  assert.deepEqual(plan.tasks, {});
  assert.deepEqual(plan.goals, {});
  assert.ok(plan.days.every(day => !day.bookings.length && !day.blocks.length && !day.prayers));
});

test('reserved work remains bookable and defers flexible Quran cues while retaining prayer and sleep', () => {
  const isha = offset => ({ prayer: 'isha', offset });
  const work = block('night-work', isha(0), isha(120));
  const sleep = block('sleep', isha(95), isha(130), { kind: 'sleep', categoryIds: [] });
  const input = state([work, sleep], [task('work-task', 30, { due: date })], {
    routineBlocks: [block('ward', isha(30), isha(60), { kind: 'quran', categoryIds: [] })],
  });
  input.settings.location = riyadh;
  input.settings.flexibleTime = true;
  input.categories[0].linkedOnly = true;
  const ordinary = arrange(input).days[0];
  assert.ok(ordinary.blocks.some(item => item.id === 'ward'));

  work.reserveWorkWindow = true;
  const reserved = arrange(input).days[0];
  const prayer = reserved.blocks.find(item => item.id === 'prayer:isha');
  const restoredSleep = reserved.blocks.find(item => item.id === 'sleep');
  assert.deepEqual([reserved.blocks.find(item => item.id === work.id).start, reserved.blocks.find(item => item.id === work.id).end], [prayer.end, restoredSleep.start]);
  assert.ok(reserved.deferredCues.some(item => item.id === 'ward'));
  assert.ok(reserved.bookings.some(item => item.blockId === work.id && item.start >= prayer.end && item.end <= restoredSleep.start));
});

test('week start and date utilities honor the chosen timezone', () => {
  assert.equal(weekStartFor('2026-11-23', 6), '2026-11-21');
  assert.equal(weekStartFor('2026-11-23', 0), '2026-11-22');
  assert.equal(weekStartFor('2026-11-23', 1), '2026-11-23');
  assert.equal(todayKey('2026-11-21T22:00:00Z', 'Asia/Riyadh'), '2026-11-22');
  assert.equal(clockLabel(293), '04:53');
});

test('task availability respects actual local time down to the next available minute', () => {
  const input = state([block('work', '09:00', '11:00')], [task('draft', 50)]);
  input.settings.location = riyadh;
  const plan = arrange(input, { now: '2026-11-21T06:15:35Z' });
  assert.deepEqual(periods(plan, 'draft'), [[date, 556, 606]]);
  assert.equal(plan.tasks.draft.bookings[0].startsAt, Date.parse('2026-11-21T06:16:00Z'));
});

test('prayers use offline seasonal times with specific offsets and reservations', () => {
  const winter = prayerTimesForDay(date, riyadh);
  const summer = prayerTimesForDay('2026-06-21', riyadh);
  assert.ok(winter.fajr > summer.fajr);
  assert.ok(winter.asr > winter.dhuhr);
  assert.equal(prayerTimesForDay(date, { ...riyadh, adjustments: { asr: 7 } }).asr, winter.asr + 7);
  const input = state([block('focus', { prayer: 'dhuhr' }, { prayer: 'asr', offset: 30 })], [task('first', 30)]);
  input.settings.location = riyadh;
  const plan = arrange(input);
  assert.equal(plan.days[0].prayers.dhuhr, winter.dhuhr);
  assert.deepEqual(periods(plan, 'first'), [[date, winter.dhuhr + 20, winter.dhuhr + 50]]);
  assert.ok(plan.days[0].blocks.some(item => item.id === 'prayer:asr' && item.protected));
});

test('overnight true sleep covers both days and splits around prayer and family without scheduling a clash', () => {
  const input = state([
    block('sleep', '22:00', '07:00', { kind: 'sleep', fallback: true }),
    block('family', '07:00', '08:00', { kind: 'family', categoryIds: [] }),
    block('open', '04:00', '10:00'),
  ], [task('first', 60)]);
  input.settings.location = riyadh;
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'first'), [[date, 480, 540]]);
  assert.ok(plan.days[0].blocks.some(item => item.kind === 'sleep' && item.start === 0));
  assert.ok(plan.days[0].blocks.some(item => item.kind === 'sleep' && item.end === 1440 && !item.fallback));
  for (const day of plan.days) assert.ok(day.blocks.every((part, index) => part.start >= (day.blocks[index - 1]?.end ?? 0)));
});

test('overnight prayer-to-prayer blocks use the following day’s real prayer time', () => {
  const input = state([block('night', { prayer: 'isha', offset: 20 }, { prayer: 'fajr', offset: -30 }, { kind: 'sleep' })]);
  input.settings.location = riyadh;
  const plan = arrange(input, { from: '2026-05-23', now: '2026-05-23T00:00:00Z' });
  for (const day of plan.days) {
    const sleep = day.blocks.find(item => item.id === 'night' && item.start === 0);
    assert.equal(sleep?.end, day.prayers.fajr - 30);
  }
});

test('seasonal quarter and half mark fractions of the real night and overnight sleep ends before the following Fajr', () => {
  const input = state([block('household', { night: 'quarter', offset: 0 }, { night: 'half', offset: 0 }, { kind: 'family', categoryIds: [] }),
    block('overnight', { night: 'half', offset: 0 }, { prayer: 'fajr', offset: -60 }, { kind: 'sleep' })]);
  input.settings.location = riyadh;
  const result = arrange(input);
  const [first, second] = result.days;
  const sunset = first.prayers.maghrib;
  const night = 1440 + second.prayers.fajr - sunset;
  const household = first.blocks.find(item => item.id === 'household');
  assert.deepEqual([household.start, household.end], [Math.round(sunset + night / 4), Math.round(sunset + night / 2)]);
  assert.ok(first.blocks.some(item => item.id === 'overnight' && item.start === household.end && item.end === 1440));
  assert.ok(second.blocks.some(item => item.id === 'overnight' && item.origin === first.date && item.start === 0 && item.end === second.prayers.fajr - 60));
});

test('recurring day-specific blocks respect both the chosen weekday and the active work/rest type', () => {
  const input = state([block('weekdays', '09:00', '10:00', { days: [6, 1, 4] })], [task('study', 150)]);
  input.settings.workDays = [6, 0, 1, 2, 3];
  input.settings.schedules.rest = [block('rest-only', '10:00', '11:00', { days: [4] })];
  const result = arrange(input, { days: 9 });
  assert.deepEqual(result.days.filter(day => day.blocks.some(item => item.id === 'weekdays')).map(day => day.date),
    [date, '2026-11-23', '2026-11-28']);
  assert.deepEqual(result.days.filter(day => day.blocks.some(item => item.id === 'rest-only')).map(day => day.date), ['2026-11-26']);
  assert.deepEqual(periods(result, 'study'), [[date, 540, 600], ['2026-11-23', 540, 600], ['2026-11-26', 600, 630]]);
});

test('a daily override does not rewrite recurring calendars and preserves next-morning sleep', () => {
  const input = state([block('study', '09:00', '11:00'), block('night', '22:00', '06:00', { kind: 'sleep' })], [task('reading', 60)]);
  input.settings.schedules.rest = [block('home', '07:00', '09:00', { kind: 'family' })];
  input.settings.overrides[date] = { type: 'rest', closed: true };
  const plan = arrange(input);
  assert.equal(plan.days[0].type, 'rest');
  assert.ok(plan.days[0].blocks.some(item => item.id === 'night' && item.end === 360));
  assert.equal(plan.days[1].type, 'work');
  assert.deepEqual(periods(plan, 'reading'), [['2026-11-22', 540, 600]]);
});

test('routine commitments reserve eligible dates and do not run before their own start', () => {
  const input = state([block('study', '09:00', '11:00')], [task('reading', 90, { earliest: '2026-11-22' })]);
  input.routineBlocks = [{ id: 'quran', title: 'الورد', kind: 'quran', start: '09:00', duration: 30, days: [0], startsOn: '2026-11-22' },
    { id: 'gym', title: 'النادي', kind: 'training', start: '09:30', duration: 30, days: [0], startsOn: '2026-11-29' }];
  const plan = arrange(input);
  assert.equal(plan.days[0].blocks.some(item => item.kind === 'quran'), false);
  assert.equal(plan.days[1].blocks.some(item => item.kind === 'training'), false);
  assert.ok(plan.days[1].blocks.find(item => item.kind === 'quran').protected);
  assert.deepEqual(periods(plan, 'reading'), [['2026-11-22', 570, 660]]);
});

test('categories use both their start date and weekly availability', () => {
  const input = state([block('study', '09:00', '10:00')], [task('reading', 60)]);
  input.categories[0].startDate = '2026-11-22';
  input.categories[0].days = [6, 2];
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'reading'), [['2026-11-24', 540, 600]]);
});

test('minimum-piece split uses genuine free time and avoids an orphaned tail', () => {
  const input = state([block('study', '09:00', '10:00')], [task('reading', 75)]);
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'reading'), [[date, 540, 585], ['2026-11-22', 540, 570]]);
  assert.equal(plan.tasks.reading.unscheduled, 0);
  assert.equal(plan.days[0].free[0].end - plan.days[0].free[0].start, 15);
  const contiguous = arrange({ ...input, tasks: [task('reading', 75, { contiguous: true })] });
  assert.equal(contiguous.tasks.reading.unscheduled, 75);
});

test('urgent tasks progress before later priority and dependencies use the final scheduled part', () => {
  const input = state([block('study', '09:00', '10:00')], [task('normal', 60, { priority: 3 }),
    task('urgent', 90, { priority: 1 }), task('after', 30, { priority: 2, dependsOn: 'urgent' })]);
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'urgent'), [[date, 540, 600], ['2026-11-22', 540, 570]]);
  assert.deepEqual(periods(plan, 'after'), [['2026-11-22', 570, 600]]);
  assert.deepEqual(periods(plan, 'normal'), [['2026-11-23', 540, 600]]);
});

test('an explicit start lifts an equally important task without using days before that start', () => {
  const tomorrow = '2026-11-22';
  const input = state([block('study', '09:00', '10:00')], [task('undated', 120, { priority: 2 }),
    task('started', 60, { priority: 2, earliest: tomorrow })]);
  const previous = structuredClone(input.tasks);
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'started'), [[tomorrow, 540, 600]]);
  assert.deepEqual(periods(plan, 'undated'), [[date, 540, 600], ['2026-11-23', 540, 600]]);
  assert.deepEqual(input.tasks, previous);
});

test('an important execution window wins at the same deadline while an earlier deadline remains first', () => {
  const tomorrow = '2026-11-22';
  const input = state([block('study', '09:00', '10:00')], [task('deadline-only', 60, { priority: 1, due: tomorrow }),
    task('window', 60, { priority: 1, earliest: date, due: tomorrow }), task('earlier', 30, { priority: 4, due: date })]);
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'earlier'), [[date, 540, 570]]);
  assert.deepEqual(periods(plan, 'window'), [[date, 570, 600], [tomorrow, 540, 570]]);
  assert.deepEqual(periods(plan, 'deadline-only'), [[tomorrow, 570, 600]]);
  assert.equal(plan.tasks['deadline-only'].unscheduled, 30);
});

test('date priority uses only valid explicitly set starts on important tasks', () => {
  assert.equal(datePriorityBoost({ priority: 1, earliest: date }), 1);
  assert.equal(datePriorityBoost({ priority: '2', earliest: date, due: date }), 2);
  assert.equal(datePriorityBoost({ priority: 3, earliest: date, due: date }), 0);
  assert.equal(datePriorityBoost({ priority: 4, earliest: date }), 0);
  assert.equal(datePriorityBoost({ priority: 1, due: date }), 0);
  assert.equal(datePriorityBoost({ priority: 1, earliest: '2026-11-31' }), 0);
  assert.equal(datePriorityBoost({ priority: 1, earliest: '2026-11-22', due: date }), 0);
  assert.equal(datePriorityBoost({ priority: 1, earliest: date, urgentSlot: { day: date, start: 540 } }), 0);
  assert.equal(datePriorityBoost({ priority: 1, earliest: date, calendarSlot: { day: date, start: 540 } }), 0);
});

test('cycles and missing prerequisites stay out of the timetable', () => {
  const plan = arrange(state([block('open', '09:00', '10:00')], [task('a', 30, { dependsOn: 'b' }),
    task('b', 30, { dependsOn: 'a' }), task('c', 30, { dependsOn: 'missing' })]));
  assert.equal(plan.tasks.a.reason, 'cycle');
  assert.equal(plan.tasks.b.reason, 'cycle');
  assert.equal(plan.tasks.c.reason, 'dependency');
  assert.equal(plan.days.flatMap(day => day.bookings).length, 0);
});

test('done minutes release their capacity for the next task and completion frees the whole remainder', () => {
  const input = state([block('open', '09:00', '10:00')], [task('a', 60, { doneMinutes: 45 }), task('b', 30)]);
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'a'), [[date, 540, 555]]);
  assert.deepEqual(periods(plan, 'b'), [[date, 555, 585]]);
  input.tasks[0].completed = true;
  assert.deepEqual(periods(arrange(input), 'b'), [[date, 540, 570]]);
});

test('dated milestone reports reserved and available minutes and explicit family fallback', () => {
  const goal = { id: 'goal', title: 'هدف', due: '2026-11-24', milestones: [{ id: 'stage', title: 'مرحلة', due: date }] };
  const first = task('already', 60, { goalId: goal.id, milestoneId: 'stage' });
  const extra = task('extra', 30, { goalId: goal.id, milestoneId: 'stage' });
  const input = state([block('study', '09:00', '10:00'), block('family', '19:00', '20:00', { kind: 'family', fallback: true, categoryIds: [] })], [first]);
  input.goals = [goal];
  const result = reviewTaskChange(input, extra, { now });
  assert.equal(result.conflict, 'assignment');
  assert.equal(result.strict, true);
  const chosen = result.task.alternatives[0];
  assert.deepEqual([chosen.day, chosen.start, chosen.end, chosen.kind], [date, 1140, 1170, 'family']);
  const approved = reviewTaskChange(input, { ...extra, approvedSlot: chosen }, { now });
  assert.equal(approved.conflict, null);
  assert.deepEqual(periods(approved.plan, 'already'), [[date, 540, 600]]);
  assert.deepEqual(periods(approved.plan, 'extra'), [[date, 1140, 1170]]);
  assert.equal(approved.plan.goals.goal.milestones.stage.available, 0);
  assert.equal(approved.plan.goals.goal.milestones.stage.remaining, 90);
  assert.equal(approved.plan.goals.goal.milestones.stage.total, 2);
  assert.equal(approved.task.due, date);
});

test('urgent addition cannot displace a saved dated commitment', () => {
  const input = state([block('work', '09:00', '10:00')], [task('dated', 60, { due: date, priority: 3 })]);
  const result = reviewTaskChange(input, task('urgent', 60, { due: date, priority: 1 }), { now });
  assert.equal(result.conflict, 'displaced');
  assert.deepEqual(result.affected.map(item => item.id), ['dated']);
});

test('review offers a checked family reserve when urgent placement would overbook existing work', () => {
  const input = state([block('work', '09:00', '10:00'), block('family', '19:00', '19:30', { kind: 'family', fallback: true })],
    [task('first', 30, { due: date, priority: 3 })]);
  const draft = task('urgent', 60, { due: date, priority: 1 });
  const preview = reviewTaskChange(input, draft, { now });
  assert.equal(preview.conflict, 'displaced');
  assert.equal(preview.task.alternatives[0].minutes, 30);
  const approved = reviewTaskChange(input, { ...draft, approvedSlot: preview.task.alternatives[0] }, { now });
  assert.equal(approved.conflict, null);
  assert.deepEqual(periods(approved.plan, 'urgent'), [[date, 540, 570], [date, 1140, 1170]]);
  assert.deepEqual(periods(approved.plan, 'first'), [[date, 570, 600]]);
});

test('goal capacity counts a shared period once and omits category days before activation', () => {
  const input = state([block('open', '09:00', '10:00', { categoryIds: ['study', 'practice'] })], [task('a', 30)]);
  input.categories[0].startDate = '2026-11-22';
  input.categories.push({ id: 'practice', title: 'تمرين على مهارة', days: allDays, startDate: '2026-11-23' });
  input.goals = [{ id: 'goal', title: 'تطوير', due: '2026-11-23', milestones: [] }];
  const plan = arrange(input);
  assert.equal(plan.goals.goal.available, 90);
});

test('existing family approval stays fixed when a stale newcomer claims the same time', () => {
  const input = state([block('family', '19:00', '20:00', { kind: 'family', fallback: true, categoryIds: [] })]);
  const approvedSlot = { day: date, start: 1140, end: 1170, blockId: 'family' };
  input.tasks = [task('existing', 30, { due: date, approvedSlot, priority: 3 }), task('new', 30, { due: date, approvedSlot, priority: 1 })];
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'existing'), [[date, 1140, 1170]]);
  assert.equal(plan.tasks.new.reason, 'approval');
  assert.equal(plan.tasks.new.alternatives[0].start, 1170);
});

test('horizon follows dated tasks independently of which week is on screen', () => {
  const input = state([block('study', '09:00', '11:00')], [task('future', 30, { earliest: '2027-03-05', due: '2027-03-06' })]);
  assert.deepEqual(periods(arrange(input), 'future'), [['2027-03-05', 540, 570]]);
  assert.deepEqual(periods(arrange(input, { from: '2027-03-05' }), 'future'), [['2027-03-05', 540, 570]]);
});

test('daylight-saving gap is excluded and intervals carry valid absolute times', () => {
  const input = state([block('open', '01:00', '04:00')], [task('work', 120, { due: '2027-03-14' })]);
  input.settings.timeZone = 'America/New_York';
  const day = '2027-03-14';
  const plan = arrange(input, { from: day, now: '2027-03-14T00:00:00-05:00' });
  assert.deepEqual(periods(plan, 'work'), [[day, 60, 120], [day, 180, 240]]);
  assert.equal(plan.tasks.work.bookings[0].endsAt, plan.tasks.work.bookings[1].startsAt);
  assert.equal(timestampForMinute(day, 135, 'America/New_York'), null);
});

test('category quotas count completed and partial actual minutes once, reset on the chosen week, and roll rollover forward', () => {
  const sunday = '2026-11-22';
  const nextSaturday = '2026-11-28';
  const input = state([block('open', '09:00', '12:00')], [
    task('previous-week', 90, { completed: true, doneMinutes: 90, progressLog: [{ day: '2026-11-20', minutes: 90 }] }),
    task('previous-day', 60, { completed: true, doneMinutes: 60, progressLog: [{ day: date, minutes: 60 }] }),
    task('current', 95, { doneMinutes: 30, progressLog: [{ day: sunday, minutes: 30 }] }),
  ]);
  Object.assign(input.categories[0], { dailyMaxMinutes: 60, weeklyMaxMinutes: 120 });
  const plan = arrange(input, { from: sunday, now: `${sunday}T01:00:00Z` });
  assert.deepEqual(periods(plan, 'current'), [[sunday, 540, 570], [nextSaturday, 540, 575]]);
  assert.equal(plan.tasks.current.remaining, 65);
  assert.ok(plan.days.every(day => day.availableMinutes === 0));

  input.settings.weekStart = 0;
  const shiftedWeek = arrange(input, { from: sunday, now: `${sunday}T01:00:00Z` });
  assert.deepEqual(periods(shiftedWeek, 'current'), [[sunday, 540, 570], ['2026-11-23', 540, 575]]);
});

test('per-task daily cap shares category capacity with other tasks and never counts existing progress twice', () => {
  const input = state([block('open', '09:00', '14:00')], [task('priority', 100, { priority: 1, dailyMaxMinutes: 45,
    doneMinutes: 15, progressLog: [{ day: date, minutes: 15 }] }), task('normal', 100, { priority: 3, dailyMaxMinutes: 0 })]);
  input.categories[0].dailyMaxMinutes = 100;
  input.categories[0].minPart = 5;
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'priority'), [[date, 540, 570], ['2026-11-22', 540, 585], ['2026-11-23', 540, 550]]);
  assert.deepEqual(periods(plan, 'normal'), [[date, 570, 625], ['2026-11-22', 585, 630]]);
  assert.equal(plan.days[0].availableMinutes, 0);
});

test('capped allocation uses useful pieces instead of clipping a later feasible split or contiguous window', () => {
  const input = state([block('first', '09:00', '09:45'), block('second', '11:00', '12:00')], [task('split', 60, { due: date })]);
  input.categories[0].dailyMaxMinutes = 60;
  assert.deepEqual(periods(arrange(input), 'split'), [[date, 540, 570], [date, 660, 690]]);
  input.tasks = [task('continuous', 60, { due: date, contiguous: true })];
  assert.deepEqual(periods(arrange(input), 'continuous'), [[date, 660, 720]]);
});

test('normal family tasks require explicit categories and protected reserves remain a separate opt-in', () => {
  const input = state([
    block('family-work', '10:00', '11:00', { kind: 'family', categoryIds: ['practice'] }),
    block('family-only', '12:00', '13:00', { kind: 'family', categoryIds: [] }),
    block('family-reserve', '14:00', '15:00', { kind: 'family', categoryIds: ['study'], fallback: true }),
    block('protected-meal', '08:00', '09:00', { kind: 'meal', categoryIds: ['practice', 'study'], fallback: true }),
  ], [task('practice', 50, { due: date, categoryId: 'practice' }), task('other', 30, { due: date })]);
  input.categories.push({ id: 'practice', title: 'للأسرة', days: allDays });
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'practice'), [[date, 600, 650]]);
  assert.deepEqual(periods(plan, 'other'), []);
  assert.equal(plan.tasks.other.alternatives[0].blockId, 'family-reserve');
  assert.ok(plan.days[0].blocks.find(item => item.id === 'family-work').protected);
});

test('fallback approvals reserve quota once and a spent daily or weekly limit cannot be bypassed', () => {
  const reserve = block('family', '19:00', '20:00', { kind: 'family', fallback: true });
  const approvedSlot = { day: date, start: 1140, end: 1170, blockId: 'family' };
  const input = state([block('open', '09:00', '11:00'), reserve], [
    task('approved', 30, { due: date, approvedSlot }), task('urgent', 60, { due: date, priority: 1 }),
  ]);
  Object.assign(input.categories[0], { dailyMaxMinutes: 60, weeklyMaxMinutes: 60 });
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'approved'), [[date, 1140, 1170]]);
  assert.deepEqual(periods(plan, 'urgent'), [[date, 540, 570]]);
  assert.equal(plan.tasks.urgent.unscheduled, 30);
  assert.deepEqual(plan.tasks.urgent.alternatives, []);
  assert.equal(plan.days[0].availableMinutes, 0);
  input.tasks = [task('already used', 60, { completed: true, doneMinutes: 60, progressLog: [{ day: date, minutes: 60 }] }), input.tasks[0]];
  const spent = arrange(input);
  assert.equal(spent.tasks.approved.unscheduled, 30);
  assert.equal(spent.tasks.approved.reason, 'approval');
  assert.deepEqual(spent.tasks.approved.alternatives, []);
});

test('capacity respects date-scoped due and prerequisite safety even when later days have uncapped space', () => {
  const input = state([block('open', '09:00', '14:00')], [task('first', 90, { dailyMaxMinutes: 45, due: date }), task('after', 30, { dependsOn: 'first' })]);
  input.categories[0].dailyMaxMinutes = 60;
  const plan = arrange(input);
  assert.deepEqual(periods(plan, 'first'), [[date, 540, 585]]);
  assert.equal(plan.tasks.first.unscheduled, 45);
  assert.equal(plan.tasks.after.reason, 'dependency');
});

test('shared free capacity honors real category budgets without double-booking time or starving an exclusive category space', () => {
  const input = state([block('shared', '09:00', '10:00', { categoryIds: ['study', 'practice'] }),
    block('exclusive', '11:00', '11:40', { categoryIds: ['study'] })]);
  input.categories[0].dailyMaxMinutes = 30;
  input.categories.push({ id: 'practice', days: allDays, dailyMaxMinutes: 60 });
  input.goals = [{ id: 'today', due: date, milestones: [] }];
  const plan = arrange(input);
  assert.equal(plan.days[0].availableMinutes, 90);
  assert.equal(plan.goals.today.available, 90);
});

test('extensions estimate from observed output, retain confirmed progress and explicitly re-review deadlines', () => {
  const input = state([block('open', '09:00', '11:00')], [task('target', 60, { due: date, doneMinutes: 30,
    progressLog: [{ day: date, minutes: 30 }], goalId: 'g', milestoneId: 'm', priority: 1 }), task('existing', 40, { due: date, priority: 3 })]);
  input.goals = [{ id: 'g', due: date, milestones: [{ id: 'm', due: date }] }];
  const first = suggestTaskExtension(input, 'target', { outputPercent: 25, now });
  assert.equal(first.extraMinutes, 60);
  assert.equal(first.projectedMinutes, 120);
  assert.equal(first.draft.doneMinutes, 30);
  assert.deepEqual(first.draft.progressLog, input.tasks[0].progressLog);
  assert.equal(first.draft.milestoneId, 'm');
  assert.equal(first.conflict, 'displaced');
  assert.deepEqual(first.affected.map(item => item.id), ['existing']);
  assert.equal(input.tasks[0].minutes, 60);
  const manual = suggestTaskExtension(input, input.tasks[0], { extraMinutes: 20, outputPercent: 10, now });
  assert.equal(manual.projectedMinutes, 80);
  assert.equal(manual.conflict, null);
  assert.equal(suggestTaskExtension(input, 'target', { outputPercent: 75, now }), null);
  assert.equal(suggestTaskExtension(input, 'target', { outputPercent: 0, now }), null);
  assert.equal(suggestTaskExtension(input, 'target', { extraMinutes: 2000, now }), null);
});
