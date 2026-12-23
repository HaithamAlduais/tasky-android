import assert from 'node:assert/strict';
import test from 'node:test';
import { makeTaskyLocalFixture, taskyTestTime } from '../scripts/tasky-local-fixture.mjs';
import { checkAvailability, describeAvailability, describeOpenings, findOpenings } from '../src/task-availability.mjs';

const now = new Date(taskyTestTime); // 2026-12-09 09:30 Riyadh
const day = '2026-12-09';
const profile = makeTaskyLocalFixture(now);
const at = (hour, minute = 0) => hour * 60 + minute;

test('a night out inside the relationships half of the night is free and says so', () => {
  const result = checkAvailability(profile, { day, start: at(21), minutes: 120, now });
  assert.equal(result.verdict, 'free');
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.relationshipsMinutes, 120);
  assert.equal(result.suggestion, null);
  assert.match(describeAvailability(result, { today: day }), /^نعم، اليوم 21:00–23:00/);
});

test('protected prayer is a collision inside the relationships time, with the nearest clear window suggested', () => {
  const result = checkAvailability(profile, { day, start: at(18, 30), minutes: 90, now });
  assert.equal(result.verdict, 'conflict');
  assert.deepEqual(new Set(result.conflicts.map(item => item.kind)), new Set(['prayer']));
  assert.ok(result.conflicts.find(item => item.kind === 'prayer').title.includes('العشاء'));
  assert.equal(result.suggestion.day, day);
  assert.equal(result.suggestion.verdict, 'free');
  assert.ok(result.suggestion.start >= result.conflicts.at(-1).end);
  const text = describeAvailability(result, { today: day });
  assert.match(text, /صلاة محمية/);
  assert.match(text, /اقتراح: اليوم/);
});

test('booked tasks are named, and a booking whose deadline has no spare time is a deadline at risk', () => {
  const tight = checkAvailability(profile, { day, start: at(10), minutes: 60, now });
  assert.equal(tight.verdict, 'tight');
  assert.deepEqual(tight.booked.map(item => [item.taskId, item.minutes, item.atRisk]), [['fixture-task', 60, false]]);

  const due = { ...profile, tasks: [...profile.tasks, { id: 'report', title: 'تقرير اليوم', minutes: 255, doneMinutes: 0, priority: 3, due: day, categoryId: '' }] };
  // 12:30 is the qailula now; the free afternoon starts after it.
  const free = checkAvailability(due, { day, start: at(13, 30), minutes: 60, now });
  const report = free.booked.find(item => item.taskId === 'report');
  assert.ok(report, 'the free afternoon is booked for the report');
  assert.equal(report.due, day);
  assert.equal(report.atRisk, true);
  assert.equal(free.verdict, 'conflict');
  assert.match(describeAvailability(free, { today: day }), /موعدها 2026-12-09 في خطر/);
});

test('past windows, sleep after midnight and days outside the plan are reported plainly', () => {
  assert.equal(checkAvailability(profile, { day, start: at(8), minutes: 30, now }).verdict, 'past');
  const late = checkAvailability(profile, { day, start: at(23), minutes: 120, now });
  assert.equal(late.verdict, 'conflict');
  assert.ok(late.conflicts.some(item => item.kind === 'sleep' && item.day === '2026-12-10'));
  assert.equal(checkAvailability(profile, { day: '2027-03-01', start: at(9), minutes: 30, now }).verdict, 'unknown');
});

test('«متى أقدر» lists the nearest open windows of the requested length', () => {
  const result = findOpenings(profile, { minutes: 90, now });
  assert.equal(result.openings.length, 3);
  // The qailula shortens the time after dhuhr, so: after asr, the relationships time after isha, then tomorrow after asr.
  assert.deepEqual(result.openings.map(slot => [slot.day, slot.start, slot.end, slot.relationships]),
    [[day, 925, 1025, false], [day, 1155, 1384, true], ['2026-12-10', 925, 1025, false]]);
  assert.ok(result.openings.every(slot => slot.end - slot.start >= 90));
  const tomorrow = findOpenings(profile, { minutes: 60, day: '2026-12-10', now });
  assert.ok(tomorrow.openings.every(slot => slot.day === '2026-12-10'));
  assert.match(describeOpenings(result, { today: day }), /اليوم 19:15–23:04 \(وقت العلاقات\)/);
  assert.match(describeOpenings(findOpenings(profile, { minutes: 1000, now }), { today: day }), /لا أجد/);
});
