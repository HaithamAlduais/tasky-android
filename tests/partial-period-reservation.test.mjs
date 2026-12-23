import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, protectedWorshipBlock, reviewTaskChange } from '../src/schedule.mjs';

const day = '2026-11-26';
const now = `${day}T09:00:25Z`;
const work = { id: 'work', title: 'العمل', kind: 'work', start: '08:00', end: '12:00', categoryIds: ['sales'] };
const evening = { ...work, id: 'evening', start: '16:00', end: '17:00' };
const fixture = (tasks = [], blocks = [work, evening]) => ({
  tasks, goals: [], categories: [{ id: 'sales', linkedOnly: true }, { id: 'other', linkedOnly: true }],
  settings: { timeZone: 'UTC', workDays: [0, 1, 2, 3, 4, 5, 6], schedules: { work: blocks, rest: [] } },
});
const slot = (start, end, blockId = work.id) => ({ blockId, start, end, partial: true });
const selection = (periods, date = day) => ({
  id: 'selected', title: 'المهمة', categoryId: 'sales', priority: 1,
  minutes: periods.reduce((total, part) => total + part.end - part.start, 0),
  urgentSlot: { day: date, start: Math.min(...periods.map(part => part.start)), periods },
});
const fixed = { id: 'fixed', title: 'حجز سابق', categoryId: 'sales', priority: 3, minutes: 20, urgentSlot: { day, start: 560 } };
const pinned = { id: 'pinned', title: 'حجز من التقويم', categoryId: 'sales', priority: 4, minutes: 20,
  calendarSlot: { day, blockId: work.id, start: 600, end: 620, offset: 120 } };
const range = ({ start, end }) => [start, end];
const review = (state, task, current = now) => reviewTaskChange(state, task, { now: current, from: day, days: 1 });

test('several remaining slots from one started period can be booked around fixed reservations', () => {
  const state = fixture([fixed, pinned]);
  const draft = selection([slot(620, 720), slot(540, 560), slot(580, 600)]);
  const checked = review(state, draft);
  assert.equal(checked.conflict, null);
  assert.deepEqual(checked.task.bookings.map(range), [[540, 560], [580, 600], [620, 720]]);
  assert.ok(checked.task.bookings.every(booking => booking.urgent && booking.wholePeriod && booking.partialPeriod));
  assert.deepEqual(checked.plan.tasks.fixed.bookings.map(range), [[560, 580]]);
  assert.deepEqual(checked.plan.tasks.pinned.bookings.map(range), [[600, 620]]);
  const restored = JSON.parse(JSON.stringify({ ...state, tasks: [...state.tasks, draft] }));
  const fromDisk = buildPlan(restored, { now: `${day}T09:05:00Z`, from: day, days: 1 });
  assert.deepEqual(fromDisk.tasks.selected.bookings.map(range), checked.task.bookings.map(range));
});

test('a new partial range cannot overlap an existing booking or leave its category and period', () => {
  const state = fixture([fixed, pinned]);
  const accepted = slot(580, 600);
  for (const part of [slot(550, 575), slot(605, 610), slot(700, 730), slot(650, 690, 'missing'),
    slot(950, 980, evening.id), slot(590, 605)]) {
    const checked = review(state, selection([accepted, part]));
    assert.equal(checked.conflict, 'capacity');
    assert.deepEqual(checked.task.bookings, []);
    assert.deepEqual(checked.plan.tasks.fixed.bookings.map(range), [[560, 580]]);
    assert.deepEqual(checked.plan.tasks.pinned.bookings.map(range), [[600, 620]]);
  }
  assert.deepEqual(review(state, { ...selection([accepted]), categoryId: 'other' }).task.bookings, []);
  const flexible = { id: 'flexible', title: 'عمل مجدول', categoryId: 'sales', priority: 4, minutes: 30 };
  const occupied = review(fixture([flexible]), selection([slot(560, 570)]));
  assert.equal(occupied.conflict, 'capacity');
  assert.deepEqual(occupied.plan.tasks.flexible.bookings.map(range), [[541, 571]]);
});

test('new starts accept the current minute and reject it once elapsed while saved slots keep their times', () => {
  const partial = slot(540, 570);
  const whole = { blockId: evening.id, start: 960, end: 1020 };
  const draft = selection([partial, whole]);
  const state = fixture();
  assert.equal(review(state, draft).conflict, null);
  assert.equal(review(state, draft, `${day}T09:01:00Z`).conflict, 'capacity');
  const saved = fixture([draft]);
  const edited = review(saved, { ...draft, title: 'تعديل', doneMinutes: 10 }, `${day}T09:05:00Z`);
  assert.equal(edited.conflict, null);
  assert.deepEqual(edited.task.bookings.map(range), [[550, 570], [960, 1020]]);
  assert.equal(edited.task.remaining, 80);
});

test('partial selections cannot consume worship blocks or span a clock gap', () => {
  const allDayWork = { ...work, start: '00:00', end: '24:00' };
  const riyadh = fixture([], [allDayWork]);
  riyadh.settings.location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
  riyadh.settings.automaticSchedule = true;
  const time = `${day}T00:05:00+03:00`;
  const prayers = buildPlan(riyadh, { now: time, from: day, days: 1 }).days[0].blocks.filter(protectedWorshipBlock);
  assert.ok(prayers.some(block => block.kind === 'muhasaba'));
  for (const block of prayers.filter(block => block.start > 5 && block.end + 1 < 1440)) {
    for (const part of [slot(block.start, block.end, block.id), slot(block.start - 1, block.end + 1)]) {
      assert.equal(review(riyadh, selection([part]), time).conflict, 'capacity');
    }
  }
  const dstDay = '2026-03-08';
  const dst = fixture([], [allDayWork]);
  dst.settings.timeZone = 'America/New_York';
  const clock = { now: `${dstDay}T06:00:00Z`, from: dstDay, days: 1 };
  assert.equal(reviewTaskChange(dst, selection([slot(75, 120)], dstDay), clock).conflict, null);
  assert.equal(reviewTaskChange(dst, selection([slot(75, 185)], dstDay), clock).conflict, 'capacity');
});
