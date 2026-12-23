
import test from 'node:test';
import assert from 'node:assert/strict';
import { appTourSteps } from '../src/help-content.mjs';
import { tourDay, tourExample } from '../src/tour-demo.mjs';

const scheduledTask = example => example.plan.tasks[example.taskId];

test('every tour action has a working isolated example', () => {
  assert.equal(new Set(appTourSteps.map(step => step.id)).size, appTourSteps.length);
  for (const step of appTourSteps) {
    assert.ok(step.selectors.length > 0);
    for (let stage = 0; stage < (step.actions?.length ?? 1); stage += 1) {
      assert.ok(tourExample(step.id, stage).kind, step.id);
    }
  }
});

test('the calendar gesture demo moves and extends a real booking', () => {
  const ranges = [0, 1, 2].map(stage => scheduledTask(tourExample('calendar-gestures', stage))
    .bookings.map(({ start, end }) => [start, end]));
  assert.deepEqual(ranges, [[[540, 565]], [[560, 585]], [[560, 595]]]);
});

test('tour scheduler examples display real goal cutoff, capacity limits, and splitting', () => {
  assert.equal(scheduledTask(tourExample('category')).unscheduled, 30);
  assert.equal(scheduledTask(tourExample('category', 1)).bookings.length, 1);
  const freeDeadline = scheduledTask(tourExample('goal'));
  const inheritedDeadline = scheduledTask(tourExample('goal', 1));
  assert.ok(freeDeadline.bookings.some(booking => booking.day > tourDay));
  assert.equal(inheritedDeadline.due, tourDay);
  assert.equal(inheritedDeadline.unscheduled, 15);
  assert.ok(inheritedDeadline.bookings.every(booking => booking.day <= tourDay));
  assert.deepEqual([0, 1, 2, 3].map(stage => scheduledTask(tourExample('capacity', stage)).unscheduled), [0, 60, 10, 90]);
  assert.equal(scheduledTask(tourExample('split')).bookings.length, 0);
  const split = scheduledTask(tourExample('split', 1)).bookings;
  assert.deepEqual(split.map(booking => booking.minutes), [60, 15]);
  assert.equal(new Set(split.map(booking => booking.blockId)).size, 2);
  const held = scheduledTask(tourExample('split', 2));
  assert.deepEqual(held.bookings.map(booking => [booking.start, booking.end, booking.wholePeriod]),
    [[540, 600, true], [940, 980, true]]);
  const moved = scheduledTask(tourExample('period-reflow', 1));
  assert.deepEqual(moved.bookings.map(booking => booking.minutes), [40, 50]);
  assert.ok(moved.bookings[1].day > tourDay);
  assert.equal(scheduledTask(tourExample('period-reflow', 2)).unscheduled, 50);
});

test('bookings remain outside protected prayer time and the finance examples preserve cash semantics', () => {
  const prayer = tourExample('prayer', 1);
  const protectedBlock = prayer.focusBlocks(prayer.days[0]).find(block => block.kind === 'prayer');
  assert.ok(protectedBlock.protected);
  assert.ok(scheduledTask(prayer).bookings.every(booking => booking.end <= protectedBlock.start || booking.start >= protectedBlock.end));
  assert.equal(tourExample('expense', 1).balance.availableSpending, 5750);
  const advanced = tourExample('debt', 1).balance;
  assert.deepEqual([advanced.cash, advanced.receivable, advanced.netPosition], [26000, 4000, 30000]);
  assert.equal(tourExample('debt', 2).balance.netPosition, 27000);
  assert.equal(tourExample('transfer', 2).fee, '2');
});

