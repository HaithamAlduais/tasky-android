import assert from 'node:assert/strict';
import test from 'node:test';
import { wholePeriodAlternatives, wholePeriodPicker } from '../src/whole-period-help.mjs';
import { protectedWorshipBlock, reviewTaskChange } from '../src/schedule.mjs';

const day = '2026-11-26';
const nextDay = '2026-11-27';
const now = new Date(`${day}T09:00:00Z`);
const titled = (id, kind, start, end, categoryIds = []) => ({ id, title: id, kind, start, end, categoryIds });
const work = titled('office', 'work', '08:00', '10:00', ['sales']);
const later = titled('studio', 'work', '11:00', '12:00', ['sales']);
const family = titled('family', 'family', '12:00', '14:00');
const appointment = { id: 'fixed', title: 'Fixed', minutes: 30, priority: 3, urgentSlot: { day, start: 670 } };
const task = { id: 'draft', title: 'Draft', categoryId: 'sales', minutes: 30, priority: 1 };
const options = { now, categories: ['sales'], taskId: task.id };
const fixture = (blocks, tasks = []) => ({
  tasks, goals: [], categories: [{ id: 'sales', linkedOnly: true }],
  settings: { timeZone: 'UTC', workDays: [0, 1, 2, 3, 4, 5, 6], schedules: { work: blocks, rest: [] } },
});

test('started and fixed bookings explain which full periods cannot be held', () => {
  const state = fixture([work, later, family], [appointment]);
  const picker = wholePeriodPicker(state, day, options);
  assert.deepEqual(picker.periods.map(block => [block.id, block.started, Boolean(block.fixed)]),
    [['office', true, false], ['studio', false, true]]);
  const alternatives = wholePeriodAlternatives(state, task, picker, { now, minutes: 30 });
  assert.deepEqual(alternatives.timed, { day, start: 540, end: 570, slotStart: 540 });
  assert.deepEqual(alternatives.next, { day: nextDay, title: work.title, start: 480, end: 600 });
  assert.equal(wholePeriodAlternatives(state, task, picker, { now, minutes: 30, max: day }).next, undefined);
});

test('unlinked ordinary time supports the timed option while family stays out of the suggestion', () => {
  const busyFamily = titled('family', 'family', '09:00', '12:00');
  const open = titled('unlinked', 'other', '12:00', '13:00');
  const profile = fixture([busyFamily, open]);
  const picker = wholePeriodPicker(profile, day, options);
  assert.equal(picker.reason, 'category');
  assert.deepEqual(picker.periods, []);
  const alternatives = wholePeriodAlternatives(profile, task, picker, { now, minutes: 30 });
  assert.deepEqual(alternatives.timed, { day, start: 720, end: 750, slotStart: 720 });
  assert.equal(alternatives.next, undefined);
});

test('a day with a structurally matching period is skipped when already booked', () => {
  const occupiedTomorrow = { ...appointment, urgentSlot: { day: nextDay, start: 480 } };
  const state = fixture([work], [occupiedTomorrow]);
  const picker = wholePeriodPicker(state, day, options);
  assert.equal(wholePeriodAlternatives(state, task, picker, { now, minutes: 30 }).next.day, '2026-11-28');
});

test('a started period shows separate upcoming openings around booked work', () => {
  const first = { ...appointment, id: 'fixed-1', minutes: 15, urgentSlot: { day, start: 555 } };
  const second = { ...appointment, id: 'fixed-2', minutes: 10, urgentSlot: { day, start: 580 } };
  const clock = new Date(`${day}T09:00:10Z`);
  const state = fixture([work, later, family], [first, second]);
  const picker = wholePeriodPicker(state, day, { ...options, now: clock });
  const ranges = picker.remaining.map(({ id, start, end, partial }) => [id, start, end, partial]);
  assert.deepEqual(ranges, [
    [work.id, 540, 555, true],
    [work.id, 570, 580, true],
    [work.id, 590, 600, true],
  ]);
  assert.deepEqual(wholePeriodPicker(state, nextDay, options).remaining, []);

  const periods = picker.remaining.slice(0, 2).map(({ id: blockId, start, end, partial }) => ({
    blockId, start, end, partial,
  }));
  const review = reviewTaskChange(state, { ...task, minutes: 25, urgentSlot: { day, start: 540, periods } }, {
    now: clock, from: day, days: 1,
  });
  assert.equal(review.conflict, null);
  assert.deepEqual(review.task.bookings.map(({ start, end }) => [start, end]), [[540, 555], [570, 580]]);

  const withFlexible = fixture([work, later, family], [first, second, { ...task, id: 'flexible', minutes: 7 }]);
  const busy = wholePeriodPicker(withFlexible, day, { ...options, now: clock });
  const [projected] = busy.plan.tasks.flexible.bookings;
  assert.equal(projected.blockId, work.id);
  assert.ok(busy.remaining.every(slot => slot.start >= projected.end || slot.end <= projected.start));
  assert.equal(busy.remaining.reduce((total, slot) => total + slot.end - slot.start, 0), 28);
});

test('saved partial rows retain their exact bounds as current time advances', () => {
  const kept = { ...task, minutes: 16, urgentSlot: { day, start: 549, periods: [
    { blockId: work.id, start: 549, end: 565, partial: true },
  ] } };
  const picker = wholePeriodPicker(fixture([work], [kept]), day, {
    ...options, now: new Date(`${day}T09:15:32Z`),
  });
  assert.deepEqual(picker.remaining.map(({ start, end, saved }) => [start, end, saved]), [
    [549, 565, true], [565, 600, undefined],
  ]);

  const moved = wholePeriodPicker(fixture([{ ...work, end: '09:20' }], [kept]), day, options);
  assert.ok(moved.remaining.every(slot => !slot.saved));
});

test('remaining rows avoid worship and the spring-forward clock gap', () => {
  const busy = titled('work', 'work', '13:00', '16:30', ['sales']);
  const state = fixture([busy]);
  state.settings.location = { id: 'riyadh', latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh' };
  const riyadh = wholePeriodPicker(state, day, { ...options, now: new Date(`${day}T11:10:00Z`) });
  const protectedBlocks = riyadh.current.blocks.filter(protectedWorshipBlock);
  assert.ok(protectedBlocks.some(block => block.start > 840 && block.start < 900));
  assert.ok(riyadh.remaining.length);
  assert.ok(riyadh.remaining.every(slot => protectedBlocks.every(block => slot.end <= block.start || slot.start >= block.end)));

  const overnight = fixture([titled('overnight', 'work', '01:00', '04:00', ['sales'])]);
  overnight.settings.timeZone = 'America/New_York';
  const skipped = wholePeriodPicker(overnight, '2026-03-08', { ...options, now: new Date('2026-03-08T06:45:00Z') });
  assert.deepEqual(skipped.remaining.map(({ start, end }) => [start, end]), [[105, 120]]);
});
