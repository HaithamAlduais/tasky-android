import assert from 'node:assert/strict';
import test from 'node:test';
import { automaticMuhasaba, buildPlan, defaultSettings, periodReferences, prayerScheduleForDay, previewBlockTimes, reviewPeriodPlacement, shiftDate, weekday } from '../src/schedule.mjs';
import { calendarPeriodClocks, datesForPeriod, getPeriodConflict, periodWeekEntries, periodWindowFor, previewWindow, relativePeriodAnchor } from '../src/period-preview.mjs';

const date = '2026-11-25';
const zone = 'Asia/Riyadh';
const location = { latitude: 24.7136, longitude: 46.6753, timeZone: zone, method: 'UmmAlQura' };
const settings = { ...defaultSettings, location };
const afterFajr = periodWindowFor('after:fajr');
const habit = { id: 'training', title: 'التمرين', kind: 'habit', start: afterFajr.start, duration: 60, days: [3] };
const reading = { id: 'reading', title: 'الأدب', kind: 'habit', start: afterFajr.start, duration: 120, days: [4] };

test('a calendar span produces fixed clock boundaries on the selected date, including 24:00', () => {
  assert.deepEqual(calendarPeriodClocks({ day: date, start: 810, end: 855 }), { day: date, start: '13:30', end: '14:15' });
  const midnight = calendarPeriodClocks({ day: date, start: 0, end: 1440 });
  assert.deepEqual(midnight, { day: date, start: '00:00', end: '24:00' });
  assert.equal(previewBlockTimes(date, { id: 'calendar-period', start: midnight.start, end: midnight.end }, settings).end, 1440);
  for (const slot of [
    { day: '2026-02-30', start: 0, end: 60 }, { day: date, start: -1, end: 60 },
    { day: date, start: 60, end: 60 }, { day: date, start: 0, end: 1441 }, { day: date, start: 0.5, end: 60 },
  ]) assert.equal(calendarPeriodClocks(slot), null);
});

test('a clock change is unavailable for a selected calendar span and its adjacent boundaries stay usable', () => {
  const bounds = { start: 0, end: 1440 };
  const plan = { days: [{ date, blocks: [], bookings: [], clockGap: { start: 120, end: 180 } }] };
  const entries = periodWeekEntries(plan, date, bounds, 'new', new Set(), [], true);
  assert.equal(getPeriodConflict({ start: 60, end: 120 }, entries, bounds), null);
  assert.equal(getPeriodConflict({ start: 155, end: 185 }, entries, bounds).other.type, 'clock-gap');
  assert.equal(getPeriodConflict({ start: 180, end: 200 }, entries, bounds), null);
  assert.deepEqual(periodWeekEntries(plan, date, bounds, 'new', new Set()), []);
});

test('the four night windows meet at prayer-derived boundaries and finish at the following dawn', () => {
  const windows = ['nightStart', 'quarter', 'half', 'thirdQuarter'].map(part => previewWindow(date, periodWindowFor(`night:${part}`), settings));
  for (let index = 1; index < windows.length; index += 1) assert.equal(windows[index - 1].end, windows[index].start);
  assert.ok(windows.every(item => item.end - item.start > 15 && item.end - item.start < 240));
  assert.equal(windows[3].end, previewWindow(date, periodWindowFor('after:isha'), settings).end);
  assert.ok(windows[3].end > 1440);
});

test('the morning handoff follows sunrise with the same 15-minute boundary in different seasons', () => {
  for (const day of ['2026-11-25', '2027-06-04']) {
    const { times, durations } = prayerScheduleForDay(day, settings);
    const activity = previewWindow(day, periodWindowFor('morning:after-fajr'), settings);
    const workWindow = periodWindowFor('morning:after-sunrise');
    const work = previewWindow(day, workWindow, settings);
    assert.equal(activity.start, times.fajr + durations.fajr);
    assert.equal(activity.end, times.sunrise + 15);
    assert.equal(work.start, activity.end);
    assert.equal(work.end, times.dhuhr);
    assert.deepEqual(relativePeriodAnchor({ window: workWindow, offset: 0 }), { prayer: 'sunrise', offset: 15 });
    assert.deepEqual(relativePeriodAnchor({ window: workWindow, offset: 10 }), { prayer: 'sunrise', offset: 25 });
  }
});

test('the last-third option uses the actual night boundary through dawn', () => {
  const third = previewWindow(date, periodWindowFor('night:lastThird'), settings);
  const half = previewWindow(date, periodWindowFor('night:half'), settings);
  const sunset = prayerScheduleForDay(date, settings).times.maghrib;
  const followingDawn = 1440 + prayerScheduleForDay(shiftDate(date, 1), settings).times.fajr;
  assert.equal(third.end, followingDawn);
  assert.ok(third.start > half.start && third.start < half.end);
  assert.ok(Math.abs(third.start - (sunset + (followingDawn - sunset) * 2 / 3)) <= 1);
});

test('the Friday work interval starts at or after Isha even when the second quarter starts earlier', () => {
  const rules = { ...settings, automaticSchedule: true };
  const window = periodWindowFor('night:quarter');
  const period = { id: 'work', kind: 'work', days: [5], start: window.start, startFloor: window.startFloor,
    end: window.end, skipIfEmpty: true };
  const profile = { settings: { ...rules, schedules: { work: [period], rest: [period] } } };
  const winter = '2026-11-27';
  const summer = '2027-06-04';
  const natural = previewBlockTimes(summer, { id: 'natural', start: window.start, end: window.end }, rules);
  const { times, durations } = prayerScheduleForDay(summer, rules);
  const prayerEnd = times.isha + durations.isha;
  const startsAt = Math.max(natural.start, prayerEnd);
  assert.equal(previewWindow(summer, window, rules).start, startsAt);
  assert.equal(previewBlockTimes(summer, period, rules).start, startsAt);
  assert.equal(reviewPeriodPlacement(profile, period.id, winter), null);
});

test('a short first quarter is skipped and sleep stops at the next day’s Qiyam', () => {
  const rules = { ...settings, automaticSchedule: true };
  const summer = '2027-06-04';
  const afterIsha = periodWindowFor('after:isha');
  // Starting half an hour after Isha leaves no time before the first quarter ends on a short summer night.
  const familyWindow = { ...afterIsha, start: { ...afterIsha.start, offset: 30 }, end: { night: 'quarter' } };
  const bounds = previewWindow(summer, familyWindow, rules);
  const proposal = previewBlockTimes(summer, { id: 'family', start: familyWindow.start, end: familyWindow.end, skipIfEmpty: true }, rules);
  assert.equal(bounds.skipped, true);
  assert.equal(proposal.skipped, true);
  assert.equal(getPeriodConflict(proposal, [{ start: proposal.end, end: proposal.start }], bounds), null);
  const sleeping = { id: 'sleep', kind: 'sleep', start: { night: 'half' },
    end: { night: 'nightEnd', offset: -automaticMuhasaba.beforeFajr } };
  const result = previewBlockTimes(summer, sleeping, rules);
  const nextFajr = prayerScheduleForDay(shiftDate(summer, 1), rules).times.fajr;
  assert.equal(result.end, 1440 + nextFajr - automaticMuhasaba.beforeFajr);
  assert.ok(result.end > result.start);
});

test('a period can follow the real planned habit and choose another habit only on its other weekday', () => {
  const start = relativePeriodAnchor({ window: afterFajr, reference: { ...habit, type: 'period' }, position: 'after', duration: 15, offset: 0 });
  const period = { id: 'new', title: 'فترة جديدة', start, duration: 15, days: [3, 4], weekdayAnchors: {
    4: { period: reading.id, edge: 'end', offset: 0 },
  } };
  const routines = [habit, reading];
  assert.equal(previewBlockTimes(date, period, settings, routines).start, previewWindow(date, afterFajr, settings).start + 60);
  const next = shiftDate(date, 1);
  assert.equal(previewBlockTimes(next, { ...period, weekdayAnchors: undefined }, settings, routines).reason, 'linked-period-unavailable');
  assert.equal(previewBlockTimes(next, period, settings, routines).start, previewWindow(next, afterFajr, settings).start + 120);
  assert.deepEqual(periodReferences(period), ['training', 'reading']);
  const profile = { settings: { ...settings, schedules: { work: [period], rest: [] } }, routineBlocks: routines };
  const days = buildPlan(profile, { now: new Date(`${date}T00:00:00+03:00`), from: date, days: 2 }).days;
  assert.ok(days.every(day => day.blocks.find(block => block.id === period.id)?.start === day.blocks.find(block => block.kind === 'habit').end));
  assert.equal(reviewPeriodPlacement(profile, period.id, date, 7), null);
});

test('a dated task booking seeds an exact relative offset and conflicts show the named booking', () => {
  const bounds = previewWindow(date, afterFajr, settings);
  const block = { id: 'existing', title: 'وقت محفوظ', kind: 'free', start: bounds.start, end: bounds.start + 10, origin: date };
  const booking = { taskId: 'assignment', title: '', taskTitle: 'مهمة محفوظة', start: bounds.start + 25, end: bounds.start + 55 };
  const plan = { days: [{ date, blocks: [block, { ...block, id: 'generic', general: true }], bookings: [booking] }] };
  const entries = periodWeekEntries(plan, date, bounds, 'new', new Set([block.id]));
  assert.deepEqual(entries.map(entry => [entry.title, entry.link]), [['وقت محفوظ', true], ['مهمة محفوظة', true]]);
  const start = relativePeriodAnchor({ window: afterFajr, reference: entries[1], position: 'before', duration: 12, offset: 1, bounds });
  const proposal = previewBlockTimes(date, { id: 'new', start, duration: 12 }, settings);
  assert.equal(proposal.end, booking.start - 1);
  assert.equal(getPeriodConflict(proposal, entries, bounds), null);
  assert.equal(getPeriodConflict({ start: proposal.start, end: booking.start + 1 }, entries, bounds).other.title, 'مهمة محفوظة');
  assert.deepEqual(datesForPeriod(date, [weekday(date), weekday(shiftDate(date, 3))]), [date, shiftDate(date, 3)]);
});
