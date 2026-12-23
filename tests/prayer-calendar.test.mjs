import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, defaultSettings, prayerTimesForDay, previewBlockTimes, shiftDate } from '../src/schedule.mjs';
import { cityLocation, localDay, prepareNightSchedule } from '../src/state.mjs';

const riyadh = cityLocation('riyadh');
const monday = '2026-11-23';
const midnight = day => `${day}T00:00:00+03:00`;
const start = { prayer: 'fajr', offset: 30 };
const work = { id: 'work', kind: 'work', start, end: { prayer: 'dhuhr', offset: 0 }, categoryIds: ['job'] };
const family = { id: 'family', kind: 'family', start: { prayer: 'maghrib', offset: 30 }, end: { prayer: 'isha', offset: 0 },
  categoryIds: ['family'], days: [0, 6] };
const sleep = { id: 'sleep', kind: 'sleep', start: { prayer: 'isha', offset: 60 }, end: { prayer: 'fajr', offset: -30 } };

test('the selected calendar day and planner share the saved city, legacy timezone and day override', () => {
  const now = new Date('2026-11-29T01:25:00Z');
  const previous = '2026-11-28';
  const current = '2026-11-29';
  const west = 'America/New_York';
  const legacy = { ...defaultSettings, timeZone: west };
  const fixed = { ...legacy, location: riyadh };
  const travel = { ...fixed, overrides: { [current]: { location: { timeZone: west } } } };
  for (const [settings, day] of [[legacy, previous], [fixed, current], [travel, previous]]) {
    assert.equal(localDay(settings, now), day);
    assert.equal(buildPlan({ settings }, { now, days: 2 }).today, day);
  }
});

test('starting work only on selected weekdays leaves the other days for their own prayer-based routine', () => {
  const settings = { ...defaultSettings, location: riyadh, workDays: [1, 3],
    schedules: { work: [sleep, work, family], rest: [sleep, family] } };
  const state = { settings,
    categories: [{ id: 'job' }, { id: 'family' }],
    tasks: [{ id: 'meeting', title: 'Meeting', categoryId: 'job', minutes: 60 },
      { id: 'visit', title: 'Family', categoryId: 'family', minutes: 30 }] };
  const plan = buildPlan(state, { from: monday, now: midnight(monday), days: 7 });
  assert.deepEqual(plan.days.filter(day => day.blocks.some(block => block.id === 'work')).map(day => day.date), [monday, '2026-11-25']);
  assert.deepEqual(plan.days.filter(day => day.blocks.some(block => block.id === 'family')).map(day => day.date), ['2026-11-28', '2026-11-29']);
  assert.equal(plan.tasks.meeting.bookings[0].day, monday);
  assert.equal(plan.tasks.visit.bookings[0].day, '2026-11-28');
  assert.ok(plan.days.every(day => day.blocks.some(block => block.id === 'sleep' && block.start === 0 && block.end === day.prayers.fajr - 30)));
  for (const day of plan.days) {
    assert.ok(day.bookings.every(booking => !day.blocks.some(block => ['sleep', 'prayer'].includes(block.kind) && booking.start < block.end && block.start < booking.end)));
  }
});

test('weekday work bookings carry the pre-prayer-window origin so a calendar slot can follow seasons', () => {
  const overlap = { ...work, start: { prayer: 'fajr', offset: 5 } };
  const settings = { ...defaultSettings, location: riyadh, workDays: [0, 1, 2, 3, 4, 5, 6], schedules: {
    work: [{ id: 'general', kind: 'free', start: '00:00', end: '12:00', categoryIds: ['personal'] }, overlap], rest: [],
  } };
  const previews = [monday, '2026-06-22'].map(day => buildPlan({ settings }, { from: day, now: midnight(day), days: 1 }).days[0]);
  for (const day of previews) {
    const actual = day.blocks.find(block => block.id === 'work');
    assert.equal(actual.anchorBasis, 'prayer');
    assert.equal(actual.anchorStart, day.prayers.fajr + 5);
    assert.equal(actual.start, day.prayers.fajr + defaultSettings.prayerMinutes.fajr);
    const free = day.free.find(block => block.blockId === 'work');
    assert.equal(free.anchorStart, actual.anchorStart);
    assert.equal(free.anchorBasis, 'prayer');
    assert.equal(free.start, actual.start);
    assert.ok(day.free.filter(block => block.blockId === 'general').every(block => block.end <= actual.start || block.start >= actual.end));
  }
  assert.notEqual(previews[0].free.find(block => block.blockId === 'work').anchorStart, previews[1].free.find(block => block.blockId === 'work').anchorStart);
});

test('time previews use tomorrow’s real prayer, night fraction or fixed end as configured', () => {
  const tomorrow = shiftDate(monday, 1);
  const followingFajr = prayerTimesForDay(tomorrow, riyadh).fajr;
  const prayers = prayerTimesForDay(monday, riyadh);
  const settings = { ...defaultSettings, location: riyadh };
  assert.deepEqual(previewBlockTimes(monday, sleep, settings), { start: prayers.isha + 60, end: 1440 + followingFajr - 30 });
  assert.deepEqual(previewBlockTimes(monday, { kind: 'sleep', start: '22:00', end: '06:00' }, defaultSettings), { start: 1320, end: 1800 });
  const mixed = { kind: 'work', start: { prayer: 'isha' }, end: '01:30' };
  assert.equal(previewBlockTimes(monday, mixed, settings).reason, 'invalid-block');
  assert.deepEqual(previewBlockTimes(monday, { ...mixed, endNextDay: true }, settings), { start: prayers.isha, end: 1530 });
  const lastThird = Math.round(prayers.maghrib + (1440 + followingFajr - prayers.maghrib) * 2 / 3);
  assert.equal(previewBlockTimes(monday, { ...sleep, start: { night: 'lastThird' } }, settings).start, lastThird);
  assert.equal(previewBlockTimes(monday, work, defaultSettings).reason, 'anchor-unavailable');
});

test('configured qiyam reflection stays protected before fajr, follows the season and respects a skipped routine day', () => {
  const view = (day, options = {}) => buildPlan({ settings: { ...defaultSettings, location: riyadh,
    schedules: { work: [sleep], rest: [sleep] }, ...options } }, { from: day, now: midnight(day), days: 1 }).days[0];
  assert.equal(view(monday).blocks.some(block => block.id === 'muhasaba'), false);
  const muhasaba = { enabled: true, beforeFajr: 45, minutes: 10 };
  const winter = view(monday, { muhasaba });
  const summer = view('2026-06-22', { muhasaba });
  const windows = [winter, summer].map(day => {
    const block = day.blocks.find(block => block.id === 'muhasaba');
    assert.equal(block.start, day.prayers.fajr - 45);
    assert.equal(block.end, block.start + 10);
    assert.equal(block.protected, true);
    assert.equal(day.free.some(slot => slot.blockId === block.id), false);
    assert.ok(day.blocks.filter(other => other.kind === 'sleep').every(sleep => sleep.end <= block.start || sleep.start >= block.end));
    return block;
  });
  assert.notEqual(windows[0].start, windows[1].start);
  assert.equal(view(monday, { muhasaba, overrides: { [monday]: { skipRoutines: true } } }).blocks.some(block => block.id === 'muhasaba'), false);
});

test('flexible Quran cues give way to family and expose the exact blocked interval without a calendar warning', () => {
  const protectedTime = { ...family, title: 'الأسرة', days: undefined };
  const ward = { id: 'review', title: 'مراجعة', kind: 'quran', start: { prayer: 'maghrib', offset: 30 }, duration: 15 };
  const view = flexibleTime => buildPlan({ settings: { ...defaultSettings, location: riyadh, flexibleTime,
    schedules: { work: [protectedTime], rest: [protectedTime] } }, routineBlocks: [ward] }, { from: monday, now: midnight(monday), days: 1 }).days[0];
  const day = view(true);
  const start = day.prayers.maghrib + 30;
  assert.deepEqual(day.warnings, []);
  assert.deepEqual(day.deferredCues[0].blocked, [{ id: 'family', title: 'الأسرة', start, end: start + 15 }]);
  assert.deepEqual(day.blocks.find(block => block.id === 'family').startAnchor, protectedTime.start);
  assert.equal(day.blocks.some(block => block.id === ward.id), false);
  assert.equal(view(false).warnings[0].reason, 'overlap');
});

test('overlapping configured periods keep a warning with the actual paired times', () => {
  const planned = [
    { id: 'first', title: 'الأسرة', kind: 'family', start: '09:00', end: '10:00' },
    { id: 'second', title: 'التنقّل', kind: 'commute', start: '09:45', end: '10:15' },
  ];
  const day = buildPlan({ settings: { flexibleTime: true, location: riyadh,
    schedules: { work: planned, rest: planned } } }, { from: monday, now: midnight(monday), days: 1 }).days[0];
  assert.deepEqual(day.warnings, [{ reason: 'overlap', blockId: 'second', title: 'التنقّل',
    blocked: [{ id: 'first', title: 'الأسرة', start: 585, end: 600 }] }]);
  assert.deepEqual(day.deferredCues, []);
  assert.equal(day.blocks.find(block => block.id === 'second').start, 600);
});

test('overlapping flexible work recovers its lost time in the same day without taking protected time', () => {
  const planned = [
    { id: 'family', kind: 'family', start: '09:00', end: '09:30' },
    { id: 'work', kind: 'work', start: '09:00', end: '10:00', categoryIds: ['job'] },
    { id: 'second-family', kind: 'family', start: '10:00', end: '10:15' },
  ];
  const state = { settings: { ...defaultSettings, location: riyadh, flexibleTime: true, schedules: { work: planned, rest: planned } },
    categories: [{ id: 'job', split: true, linkedOnly: true }],
    tasks: [{ id: 'job', title: 'عمل', categoryId: 'job', minutes: 60, due: monday }] };
  const options = { from: monday, now: midnight(monday), days: 1 };
  const plan = buildPlan(state, options);
  assert.deepEqual(plan.tasks.job.bookings.map(part => [part.start, part.end]), [[570, 600], [615, 645]]);
  assert.equal(plan.tasks.job.unscheduled, 0);
  assert.deepEqual(plan.days[0].blocks.filter(part => planned.some(block => block.id === part.id && block.kind === 'family'))
    .map(part => [part.start, part.end]), [[540, 570], [600, 615]]);
  const fixed = buildPlan({ ...state, settings: { ...state.settings, flexibleTime: false } }, options);
  assert.equal(fixed.tasks.job.unscheduled, 30);
  const closed = buildPlan({ ...state, settings: { ...state.settings, overrides: { [monday]: { closed: true } } } }, options);
  assert.equal(closed.days[0].blocks.some(item => item.id === 'shifted:work'), false);
});

test('short summer nights keep Isha protected and omit only the empty imported quarter window', () => {
  const first = { id: 'android-first-quarter', kind: 'family', start: { prayer: 'isha', offset: 45 }, end: { night: 'quarter' } };
  const second = { id: 'android-second-quarter', kind: 'family', start: { night: 'quarter' }, end: { night: 'half' } };
  const revised = { ...second, start: { night: 'quarter', offset: 20 } };
  const settings = prepareNightSchedule({ ...defaultSettings, location: riyadh, prayerMinutes: { ...defaultSettings.prayerMinutes, isha: 45 },
    schedules: { work: [first, second], rest: [revised] } });
  assert.equal(settings.schedules.rest[0], revised);
  assert.deepEqual(prepareNightSchedule(settings), settings);
  const summer = '2027-06-21';
  const view = (date, cfg = settings) => buildPlan({ settings: cfg }, { from: date, now: midnight(date), days: 1 }).days[0];
  const day = view(summer);
  assert.equal(day.blocks.some(block => block.id === first.id), false);
  assert.equal(day.blocks.find(block => block.id === second.id).start, day.prayers.isha + 45);
  assert.deepEqual(day.warnings, []);
  const winter = view(monday);
  assert.equal(winter.blocks.find(block => block.id === first.id).end, winter.blocks.find(block => block.id === second.id).start);
});
