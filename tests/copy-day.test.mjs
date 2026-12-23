import assert from 'node:assert/strict';
import test from 'node:test';
import { listCopyableDayPeriods, reviewCopyDay, reviewRepeatDayOverride } from '../src/copy-day.mjs';
import { planningProfile } from '../src/profile.mjs';
import { buildPlan, defaultSettings, previewBlockTimes, weekday } from '../src/schedule.mjs';

const sourceDate = '2026-11-25';
const thursday = '2026-11-26';
const friday = '2026-11-27';
const saturday = '2026-11-28';
const summerFriday = '2027-06-04';
const summerSaturday = '2027-06-05';
const now = new Date(sourceDate + 'T00:00:00+03:00');
const location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const fajrEnd = { prayer: 'fajr', edge: 'end' };
const work = (id, fields) => ({ id, title: id, kind: 'work', categoryIds: ['work'], ...fields });
const source = work('قراءة', { days: [3], start: fajrEnd, duration: 45 });
const trial = (state, weekdays) => reviewCopyDay(state, { sourceDate, weekdays, today: sourceDate, now });

function fixture(workPeriods, restPeriods = [], extras = {}) {
  const { settings, ...profile } = extras;
  return {
    tasks: [], modules: ['habits', 'worship'], routines: {}, categories: [{ id: 'work', title: 'العمل', generalAccess: true }],
    ...profile,
    settings: {
      ...defaultSettings, location, flexibleTime: true, automaticSchedule: true,
      schedules: { work: workPeriods, rest: restPeriods }, ...settings,
    },
  };
}

function dayPlan(state, date) {
  return buildPlan(planningProfile(state, sourceDate), { now, from: date, days: 1 }).days[0];
}

test('copy reads the effective source day and filters exceptions, generated periods and routines', () => {
  const genuine = work('خاص', { start: '08:00', end: '09:00', alarm: false });
  const overrides = { [sourceDate]: { type: 'rest', closed: true, blocks: [
    genuine,
    work('مؤجل', { start: '09:00', end: '09:30', startsOn: thursday }),
    work('محذوف لهذا اليوم', { start: '09:00', end: '09:30', omitDays: [sourceDate] }),
    work('يوم آخر', { start: '09:00', end: '09:30', days: [5] }),
    work('صلاة', { kind: 'prayer', start: '06:00', end: '06:30' }),
    work('قيام', { kind: 'muhasaba', start: '04:00', end: '04:20' }),
    work('عادة', { kind: 'habit', start: '10:00', end: '10:30' }),
  ] } };
  const state = fixture([source], [], { settings: { overrides } });
  assert.deepEqual(listCopyableDayPeriods(state.settings, sourceDate).map(period => period.id), [genuine.id]);
  const result = trial(state, [5]);
  assert.equal(result.issue, null);
  assert.equal(result.changed, true);
  assert.deepEqual(result.settings.overrides, overrides);
  const target = dayPlan({ ...state, settings: result.settings }, friday);
  assert.deepEqual(target.blocks.filter(block => block.title === genuine.title).map(({ start, end }) => [start, end]), [[480, 540]]);
  assert.equal(target.blocks.find(block => block.title === genuine.title).alarm, false);
  assert.equal(target.blocks.filter(block => block.kind === 'prayer').length, 5);
  assert.equal(target.blocks.filter(block => block.kind === 'muhasaba').length, 1);
  assert.equal(target.blocks.filter(block => block.kind === 'habit').length, 0);
});

test('each target has editable independent IDs and prayer-relative links track winter and summer', () => {
  const setup = work('تهيئة', {
    days: [3], start: { period: 'مرجع سابق', edge: 'end' }, duration: 50, weekdayAnchors: { 3: fajrEnd, 5: '03:30' },
    simplePeriod: true,
    relativePlacement: { window: 'after:fajr', position: 'after', reference: { id: 'مرجع سابق', type: 'period' } },
  });
  const close = work('إغلاق المذاكرة', { days: [3], start: { prayer: 'dhuhr', offset: -30 }, duration: 30 });
  const learn = work('مذاكرة', {
    days: [3], start: { period: setup.id, edge: 'end' }, end: { period: close.id, edge: 'start' },
    relativePlacement: { window: 'after:fajr', position: 'after', reference: { id: setup.id, type: 'period', title: setup.title } },
  });
  const state = fixture([learn, close, setup]);
  const result = trial(state, [6, 5, 5]);
  assert.equal(result.issue, null);
  assert.equal(result.changed, true);
  assert.deepEqual(result.targetDays.map(target => target.weekday).sort(), [5, 6]);
  const copied = { ...state, settings: result.settings };
  const templates = result.settings.schedules.rest;
  const fridaySetup = templates.find(period => period.title === setup.title && period.days?.includes(5));
  const saturdaySetup = templates.find(period => period.title === setup.title && period.days?.includes(6));
  assert.ok(fridaySetup);
  assert.ok(saturdaySetup);
  assert.notEqual(fridaySetup.id, setup.id);
  assert.notEqual(fridaySetup.id, saturdaySetup.id);
  assert.deepEqual(fridaySetup.start, fajrEnd);
  assert.equal(fridaySetup.relativePlacement?.reference, undefined);
  const fridayLearn = templates.find(period => period.title === learn.title && period.days?.includes(5));
  assert.equal(fridayLearn.relativePlacement.reference.id, fridaySetup.id);
  for (const date of [friday, saturday, summerFriday, summerSaturday]) {
    const day = dayPlan(copied, date);
    const opening = day.blocks.find(block => block.title === setup.title);
    const studying = day.blocks.find(block => block.title === learn.title);
    const ending = day.blocks.find(block => block.title === close.title);
    assert.equal(opening.start, day.prayers.fajr + day.prayerMinutes.fajr);
    assert.equal(studying.start, opening.end);
    assert.equal(studying.end, ending.start);
    assert.equal(ending.end, day.prayers.dhuhr);
    assert.deepEqual(studying.categoryIds, ['work']);
    assert.equal(day.warnings.length, 0);
  }
  assert.equal(dayPlan(copied, thursday).blocks.some(block => block.title === setup.title), false);
  assert.deepEqual(state.settings.schedules.work.map(period => period.id), [learn.id, close.id, setup.id]);
});

test('equivalent linked copies deduplicate and nonoverlapping existing target periods stay in place', () => {
  const other = work('موعد محفوظ', { days: [5], start: '09:00', end: '09:30' });
  const state = fixture([source, work('نهاية القراءة', { days: [3], start: { period: source.id, edge: 'end' }, duration: 10 })], [other]);
  const copied = trial(state, [5]);
  assert.equal(copied.issue, null);
  const next = { ...state, settings: copied.settings };
  assert.ok(next.settings.schedules.rest.includes(other));
  const repeated = trial(next, [5]);
  assert.equal(repeated.changed, false);
  assert.deepEqual(repeated.settings, next.settings);
  assert.equal(dayPlan(next, friday).blocks.filter(block => ['قراءة', 'نهاية القراءة', other.title].includes(block.title)).length, 3);
});

test('a copied child can link to an equivalent existing parent with a different ID', () => {
  const existing = { ...source, id: 'قراءة الجمعة', days: [5] };
  const child = work('متابعة', { days: [3], start: { period: source.id, edge: 'end' }, duration: 30 });
  const state = fixture([child, source], [existing]);
  const result = trial(state, [5]);
  assert.equal(result.issue, null);
  assert.equal(result.changed, true);
  const variants = result.settings.schedules.rest;
  assert.equal(variants.filter(period => period.title === source.title).length, 1);
  assert.equal(variants.find(period => period.title === child.title)?.start.period, existing.id);
  assert.deepEqual(state.settings.schedules.rest, [existing]);
});

test('a copied period cannot silently vanish when its source habit does not occur on the target', () => {
  const habitId = 'reading-habit';
  const follow = work('مراجعة بعد العادة', {
    days: [3], followPeriodDays: true, start: { period: `habit-${habitId}-${sourceDate}`, edge: 'end' }, duration: 15,
  });
  const state = fixture([follow], [], { routines: { habits: { items: [
    { id: habitId, name: 'قراءة خاصة', plans: [
      { from: sourceDate, startsOn: sourceDate, days: [3], anchor: fajrEnd, minutes: 30, unit: 'check', target: 1 },
    ] },
  ] } } });
  assert.ok(dayPlan(state, sourceDate).blocks.some(block => block.id === follow.id));
  const result = trial(state, [5]);
  assert.ok(result.issue);
  assert.equal(result.changed, false);
  assert.deepEqual(result.settings, state.settings);
});

test('one overlap blocks the entire selection and keeps the other destination untouched', () => {
  const existing = work('وقت سابق', { days: [5], start: fajrEnd, duration: 20 });
  const state = fixture([source], [existing]);
  const result = trial(state, [5, 6]);
  assert.ok(result.issue);
  assert.equal(result.changed, false);
  assert.deepEqual(result.settings, state.settings);
  assert.equal(dayPlan(state, saturday).blocks.some(block => block.title === source.title), false);
});

test('an existing dated exception stays in place and weekly copies begin on the following occurrence', () => {
  const existing = work('ترتيب الجمعة الخاص', { start: fajrEnd, duration: 10 });
  const overrides = { [friday]: { blocks: [existing] } };
  const state = fixture([source], [], { settings: { overrides } });
  const result = trial(state, [5]);
  assert.equal(result.issue, null);
  assert.equal(result.targetDays[0].date, '2026-12-04');
  assert.deepEqual(result.settings.overrides, overrides);
  const updated = { ...state, settings: result.settings };
  assert.equal(dayPlan(updated, friday).blocks.some(block => block.title === source.title), false);
  assert.ok(dayPlan(updated, '2026-12-04').blocks.some(block => block.title === source.title));
});

test('copy checks a later seasonal overlap even when the first week is clear', () => {
  const shifting = work('بعد الظهر', { days: [3], start: { prayer: 'dhuhr', edge: 'end' }, duration: 60 });
  const existing = work('موعد ثابت', { days: [5], start: '13:35', end: '13:45' });
  const state = fixture([shifting], [existing]);
  const nextFriday = previewBlockTimes(friday, shifting, state.settings);
  const laterFriday = previewBlockTimes('2027-02-12', shifting, state.settings);
  assert.ok(nextFriday.end <= 13 * 60 + 35);
  assert.ok(laterFriday.end > 13 * 60 + 35);
  const result = trial(state, [5]);
  assert.ok(result.issue);
  assert.deepEqual(result.settings, state.settings);
});

test('an overnight copy detects conflicts with the following day', () => {
  const night = work('مسائي', { days: [3], start: '23:30', end: '00:30', endNextDay: true });
  const early = work('صباح مبكر', { days: [6], start: '00:15', end: '00:45' });
  const state = fixture([night], [early]);
  const result = trial(state, [5]);
  assert.ok(result.issue);
  assert.equal(result.changed, false);
  assert.deepEqual(result.settings, state.settings);
});

test('a target task reservation is checked even when the calendar gap has no configured period', () => {
  const sleep = { id: 'نوم', title: 'نوم', kind: 'sleep', days: [3], start: '08:00', end: '09:00' };
  const state = fixture([sleep]);
  const open = dayPlan(state, friday).free.find(slot => slot.start <= 510 && slot.end >= 540);
  assert.ok(open);
  const task = { id: 'موعد', title: 'موعد مثبت', categoryId: 'work', minutes: 30, priority: 4,
    calendarSlot: { day: friday, blockId: open.blockId, start: 510, end: 540, offset: 510 - open.start } };
  const scheduled = { ...state, tasks: [task] };
  assert.equal(dayPlan(scheduled, friday).bookings[0].start, 510);
  const result = trial(scheduled, [5]);
  assert.ok(result.issue);
  assert.equal(result.changed, false);
  assert.deepEqual(result.settings, scheduled.settings);
  assert.deepEqual(scheduled.tasks, [task]);
});

test('a range of calendar dates receives dated variants of a one-day source period', () => {
  const oneDay = { ...source, startsOn: sourceDate, endsOn: sourceDate, extra: true };
  const overrides = { [sourceDate]: { blocks: [oneDay] } };
  const state = fixture([], [], { settings: { overrides } });
  const result = reviewRepeatDayOverride(state, sourceDate, friday, { today: sourceDate, now });
  assert.equal(result.issue, null);
  const updated = { ...state, settings: result.settings };
  const copied = [thursday, friday].map(date => {
    const period = updated.settings.overrides[date].blocks[0];
    assert.deepEqual(period.days, [weekday(date)]);
    assert.equal(period.startsOn, date);
    assert.equal(period.endsOn, date);
    const day = dayPlan(updated, date);
    assert.equal(day.blocks.find(block => block.id === period.id).start, day.prayers.fajr + day.prayerMinutes.fajr);
    return period.id;
  });
  assert.equal(new Set([...copied, oneDay.id]).size, 3);
  assert.deepEqual(state.settings.overrides, overrides);
});

test('copying across exact dates rolls back the range when a copied night overlaps an existing exception', () => {
  const night = work('مسائي', { days: [3], startsOn: sourceDate, endsOn: sourceDate, start: '23:30', end: '00:30', endNextDay: true });
  const early = work('ترتيب سابق', { start: '00:15', end: '00:45' });
  const overrides = { [sourceDate]: { blocks: [night] }, [saturday]: { blocks: [early] } };
  const state = fixture([], [], { settings: { overrides } });
  const result = reviewRepeatDayOverride(state, sourceDate, friday, { today: sourceDate, now });
  assert.ok(result.issue);
  assert.deepEqual(result.settings, state.settings);
});
