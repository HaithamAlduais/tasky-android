import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, defaultSettings, linkedPeriods, prayerTimesForDay, previewBlockTimes, reviewPeriodPlacement } from '../src/schedule.mjs';
import { routineBlocks, saveHabit } from '../src/routines.mjs';

const date = '2026-11-24';
const riyadh = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const options = { now: new Date(`${date}T00:00:00+03:00`), from: date, days: 1 };
const afterFajr = { id: 'work', title: 'وقت العمل', kind: 'free', start: { prayer: 'fajr', edge: 'end' }, duration: 60, categoryIds: ['work'] };

test('relative periods follow the end of prayer, including changes to a specific day', () => {
  const settings = { ...defaultSettings, location: riyadh, prayerMinutes: { fajr: 30 },
    overrides: { [date]: { prayerMinutes: { fajr: 45 } } } };
  for (const [day, minutes] of [[date, 45], ['2027-06-16', 30]]) {
    const start = prayerTimesForDay(day, riyadh).fajr + minutes;
    assert.deepEqual(previewBlockTimes(day, afterFajr, settings), { start, end: start + 60 });
  }
});

test('relative period validation finds a later seasonal clash while allowing adjacent periods', () => {
  const settings = { ...defaultSettings, location: riyadh, schedules: {
    work: [afterFajr, { id: 'next', title: 'الفترة التالية', start: { prayer: 'fajr', edge: 'end', offset: 60 }, duration: 10 }], rest: [],
  } };
  assert.equal(reviewPeriodPlacement({ settings }, afterFajr.id, date), null);
  settings.schedules.work.push({ id: 'summer', title: 'موعد ثابت', start: '04:55', end: '05:05' });
  const conflict = reviewPeriodPlacement({ settings }, afterFajr.id, date);
  assert.equal(conflict.reason, 'overlap');
  assert.equal(conflict.other.id, 'summer');
  assert.ok(conflict.date > date);
});

test('relative period validation catches crossing midnight from the previous day', () => {
  const sleep = { id: 'sleep', kind: 'sleep', start: '23:00', end: '02:00', days: [1] };
  const study = { id: 'study', kind: 'study', start: '01:30', end: '02:30', days: [2] };
  const state = { settings: { ...defaultSettings, schedules: { work: [sleep, study], rest: [] } } };
  const issue = reviewPeriodPlacement(state, study.id, date, 1);
  assert.equal(issue.other.id, 'sleep');
  assert.equal(issue.date, date);
});

test('a habit nests inside its named period and follows its boundaries without a false overlap', () => {
  const parent = { ...afterFajr, kind: 'family' };
  const habits = [{ id: 'adab', kind: 'habit', periodId: parent.id, periodOffset: 10, duration: 15 },
    { id: 'outside', kind: 'habit', periodId: parent.id, periodOffset: 55, duration: 15 }];
  const settings = { ...defaultSettings, location: riyadh, schedules: { work: [parent], rest: [] } };
  const state = { settings, routineBlocks: habits };
  assert.equal(reviewPeriodPlacement(state, parent.id, date, 1), null);
  const day = buildPlan(state, options).days[0];
  const start = day.prayers.fajr + day.prayerMinutes.fajr;
  assert.deepEqual(day.blocks.filter(block => [parent.id, ...habits.map(habit => habit.id)].includes(block.id))
    .map(block => [block.id, block.start, block.end]), [[parent.id, start, start + 10], ['adab', start + 10, start + 25], [parent.id, start + 25, start + 60]]);
  assert.equal(day.warnings.length, 0);
  const deleted = { ...state, settings: { ...settings, schedules: { work: [], rest: [] } } };
  assert.ok(!buildPlan(deleted, options).days[0].blocks.some(block => block.kind === 'habit'));
});

test('a habit after a period follows changes to its end and revalidates overlaps', () => {
  const study = { id: 'study', title: 'الدراسة', start: '09:00', duration: 60 };
  const fixed = { id: 'fixed', title: 'موعد ثابت', start: '10:35', duration: 20 };
  const settings = { ...defaultSettings, schedules: { work: [study, fixed], rest: [] } };
  const habits = saveHabit({}, { id: 'stretch', name: 'تمدد', simple: true, unit: 'check', startsOn: date, days: [2],
    periodId: study.id, periodEdge: 'end', minutes: 10 }, date);
  const habit = routineBlocks({ habits })[0];
  const state = { settings, routineBlocks: [habit] };
  assert.equal(reviewPeriodPlacement(state, study.id, date, 1), null);
  assert.deepEqual(buildPlan(state, options).days[0].blocks.filter(block => block.id === habit.id || block.id === study.id)
    .map(({ id, start, end }) => [id, start, end]), [[study.id, 540, 600], [habit.id, 600, 610]]);
  const adjusted = { ...settings, overrides: { [date]: { blocks: [{ ...study, duration: 90 }, fixed] } } };
  assert.deepEqual(previewBlockTimes(date, habit, adjusted, [habit]), { start: 630, end: 640 });
  assert.equal(reviewPeriodPlacement({ ...state, settings: adjusted }, study.id, date, 1).other.id, fixed.id);
});

test('simple habits can use sunrise and night boundaries', () => {
  const settings = { ...defaultSettings, location: riyadh };
  const base = { name: 'قراءة', simple: true, unit: 'check', startsOn: date, days: [2], minutes: 5 };
  for (const anchor of [{ prayer: 'sunrise' }, { night: 'half' }]) {
    const habits = saveHabit({}, { ...base, id: 'reading', anchor }, date);
    const [habit] = routineBlocks({ habits });
    const timing = previewBlockTimes(date, habit, settings, [habit]);
    assert.ok(timing.start > 0);
    assert.equal(timing.end - timing.start, 5);
  }
});

test('a habit can start after a prayer without reserving any of its protected minutes', () => {
  const settings = { ...defaultSettings, location: riyadh };
  const routineBlocks = [{ id: 'water', kind: 'habit', start: { prayer: 'maghrib' }, afterPrayer: true, duration: 10 }];
  const day = buildPlan({ settings, routineBlocks }, options).days[0];
  const prayer = day.blocks.find(block => block.id === 'prayer:maghrib');
  const habit = day.blocks.find(block => block.id === 'water');
  assert.equal(habit.start, prayer.end);
  assert.equal(day.warnings.length, 0);
});

test('an oversized imported prayer duration leaves room for the next mandatory prayer', () => {
  const settings = { ...defaultSettings, location: riyadh, prayerMinutes: { maghrib: 180, isha: 0 } };
  const day = buildPlan({ settings }, options).days[0];
  const maghrib = day.blocks.find(block => block.id === 'prayer:maghrib');
  const isha = day.blocks.find(block => block.id === 'prayer:isha');
  assert.equal(maghrib.end, isha.start);
  assert.equal(isha.end - isha.start, 1);
  assert.equal(day.warnings.length, 0);
});

test('periods can start at the end of and finish at the start of another period', () => {
  const study = { ...afterFajr, duration: 75 };
  const warmup = { id: 'prep', title: 'استعداد', start: { period: study.id, edge: 'start', offset: -10 }, duration: 10 };
  const play = { id: 'play', title: 'لعب', start: { period: study.id, edge: 'end' }, duration: 30 };
  const rest = { id: 'rest', start: { period: play.id, edge: 'end', offset: 5 }, duration: 15 };
  const settings = { ...defaultSettings, location: riyadh, prayerMinutes: { fajr: 30 },
    schedules: { work: [rest, play, { ...study, start: { ...study.start, offset: 10 } }, warmup], rest: [] } };
  for (const day of [date, '2027-06-16']) {
    const start = prayerTimesForDay(day, riyadh).fajr + 40;
    assert.deepEqual(previewBlockTimes(day, warmup, settings), { start: start - 10, end: start });
    assert.deepEqual(previewBlockTimes(day, play, settings), { start: start + 75, end: start + 105 });
    assert.deepEqual(previewBlockTimes(day, rest, settings), { start: start + 110, end: start + 125 });
  }
  const shorter = { ...settings, schedules: { work: settings.schedules.work.map(block =>
    block.id === study.id ? { ...block, duration: 35 } : block), rest: [] } };
  assert.equal(previewBlockTimes(date, play, settings).start - previewBlockTimes(date, play, shorter).start, 40);
  assert.deepEqual(linkedPeriods(shorter, study.id).map(block => block.id), ['play', 'prep']);
  assert.equal(reviewPeriodPlacement({ settings: shorter }, study.id, date, 1), null);
});

test('a task pinned inside a linked period keeps its offset as the reference changes duration', () => {
  const study = { id: 'study', title: 'شرح', start: '09:00', duration: 60 };
  const play = { id: 'play', title: 'لعب', start: { period: study.id, edge: 'end' }, duration: 30,
    kind: 'free', categoryIds: ['play'] };
  const settings = { ...defaultSettings, location: riyadh, schedules: { work: [study, play], rest: [] } };
  const task = { id: 'task', title: 'مهمة في اللعب', categoryId: 'play', minutes: 15,
    calendarSlot: { day: date, blockId: play.id, start: 605, end: 630, offset: 5 } };
  const state = { settings, tasks: [task], categories: [{ id: 'play' }] };
  const booking = input => buildPlan(input, options).tasks[task.id].bookings.map(part => [part.blockId, part.start, part.end]);
  assert.deepEqual(booking(state), [[play.id, 605, 620]]);
  const changed = { ...state, settings: { ...settings, schedules: { work: [{ ...study, duration: 35 }, play], rest: [] } } };
  assert.deepEqual(booking(changed), [[play.id, 580, 595]]);
});

test('period links follow active weekday rules and same-date overrides', () => {
  const study = { id: 'study', title: 'شرح', start: '09:00', duration: 60, days: [2] };
  const play = { id: 'play', title: 'لعب', start: { period: study.id, edge: 'end' }, duration: 30, followPeriodDays: true };
  const breakTime = { id: 'break', start: { period: play.id, edge: 'end' }, duration: 15, followPeriodDays: true };
  const tomorrow = '2026-11-25';
  const settings = { ...defaultSettings, schedules: { work: [study, play, breakTime], rest: [play, breakTime] },
    overrides: { [date]: { blocks: [{ ...study, start: '10:20', duration: 35 }, play, breakTime] } } };
  const plan = buildPlan({ settings }, { ...options, days: 2 });
  const today = plan.days.find(day => day.date === date);
  const next = plan.days.find(day => day.date === tomorrow);
  assert.equal(today.blocks.find(block => block.id === play.id).start, 655);
  assert.equal(today.blocks.find(block => block.id === breakTime.id).start, 685);
  assert.ok(!next.blocks.some(block => [play.id, breakTime.id].includes(block.id)));
  assert.equal(next.warnings.length, 0);
  const fixedDays = { ...settings, schedules: { ...settings.schedules, work: [study, { ...play, followPeriodDays: false, days: [3] }] } };
  assert.equal(reviewPeriodPlacement({ settings: fixedDays }, play.id, tomorrow, 1).reason, 'linked-period-unavailable');
});

test('cycles and indirect collisions are checked when changing a reference period', () => {
  const study = { id: 'study', title: 'شرح', start: '09:00', duration: 60 };
  const play = { id: 'play', title: 'لعب', start: { period: study.id, edge: 'end' }, duration: 30 };
  const rest = { id: 'break', title: 'راحة', start: { period: play.id, edge: 'end' }, duration: 15 };
  const school = { id: 'school', title: 'مدرسة', start: '10:35', duration: 45 };
  const settings = { ...defaultSettings, schedules: { work: [study, play, rest, school], rest: [] } };
  const conflict = reviewPeriodPlacement({ settings }, study.id, date, 1);
  assert.equal(conflict.reason, 'overlap');
  assert.equal(conflict.period.id, rest.id);
  assert.equal(conflict.other.id, school.id);
  const cyclic = { ...settings, schedules: { work: [{ ...study, start: { period: rest.id, edge: 'end' } }, play, rest], rest: [] } };
  assert.equal(reviewPeriodPlacement({ settings: cyclic }, study.id, date, 1).reason, 'period-cycle');
  assert.equal(buildPlan({ settings: cyclic }, options).days[0].warnings[0].reason, 'period-cycle');
});

test('a period that crosses midnight keeps its links on the originating date', () => {
  const work = { id: 'late-work', start: '23:00', end: '00:15', days: [2] };
  const play = { id: 'play', start: { period: work.id, edge: 'end' }, duration: 30, followPeriodDays: true };
  const settings = { ...defaultSettings, schedules: { work: [work, play], rest: [] } };
  assert.deepEqual(previewBlockTimes(date, play, settings), { start: 1455, end: 1485 });
  const next = buildPlan({ settings }, { ...options, days: 2 }).days[1];
  const visible = next.blocks.find(block => block.id === play.id);
  assert.deepEqual([visible.origin, visible.start, visible.end], [date, 15, 45]);
});
