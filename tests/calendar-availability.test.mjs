import test from 'node:test';
import assert from 'node:assert/strict';
import { directPeriodTime, unallocatedCalendarTime, urgentCalendarTime } from '../src/calendar-availability.mjs';

const prayer = { kind: 'prayer', start: 701, end: 746 };
const work = { kind: 'work', start: 746, end: 883 };
const family = { kind: 'family', protected: true, start: 1202, end: 1380 };
const day = { blocks: [prayer, work, family], bookings: [{ start: 776, end: 821 }], prayers: { dhuhr: 701 } };

test('categoryless work exposes unused time starting after Dhuhr', () => {
  assert.deepEqual(directPeriodTime(day, work, 741, []), [{ start: 746, end: 776 }, { start: 821, end: 883 }]);
  assert.deepEqual(directPeriodTime(day, work, 825, []), [{ start: 825, end: 883 }]);
  assert.deepEqual(directPeriodTime(day, { ...work, categoryIds: ['sales'] }, 741, []), []);
  assert.deepEqual(directPeriodTime(day, family, 741, []), []);
  assert.deepEqual(directPeriodTime({ ...day, closed: true }, work, 741, []), []);
});

test('the calendar distinguishes unallocated space from explicitly reserved periods', () => {
  assert.deepEqual(unallocatedCalendarTime(day, 741), [{ start: 883, end: 1202 }, { start: 1380, end: 1440 }]);
  assert.deepEqual(unallocatedCalendarTime({ ...day, closed: true }, 741), []);
  assert.deepEqual(urgentCalendarTime({ ...day, clockGap: { start: 900, end: 960 } }, 741), [
    { start: 746, end: 776 }, { start: 821, end: 900 }, { start: 960, end: 1440 },
  ]);
});
