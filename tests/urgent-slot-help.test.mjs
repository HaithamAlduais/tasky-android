import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewTaskChange, defaultSettings } from '../src/schedule.mjs';
import { cityLocation } from '../src/state.mjs';
import { urgentSlotHelp } from '../src/urgent-slot-help.mjs';

const day = '2026-11-26';
const now = new Date(`${day}T12:21:10+03:00`);
const settings = { ...defaultSettings, automaticSchedule: true, flexibleTime: true, location: cityLocation('riyadh') };
const task = (id, start, extra = {}) => ({ id, title: id, minutes: 30, doneMinutes: 0, categoryId: 'sales', priority: 3,
  urgentSlot: { day, start }, ...extra });
const draft = task('تصوير المقاطع', 12 * 60 + 15);
const state = { settings, tasks: [], goals: [], categories: [{ id: 'sales', title: 'SalesUp' }] };

function review(state, draft) {
  return reviewTaskChange(state, draft, { from: draft.urgentSlot.day, days: 1, now });
}

test('a timed appointment hitting Dhuhr explains the protected block and offers the first minute after it', () => {
  const blocked = review(state, draft);
  assert.equal(blocked.task.reason, 'urgent-slot');
  const advice = urgentSlotHelp(state, draft, blocked, now);
  assert.deepEqual(advice.conflict, { title: 'صلاة الظهر', end: 741 });
  assert.deepEqual(advice.next, { day, start: 742 });
  const approved = review(state, { ...draft, urgentSlot: advice.next });
  assert.equal(approved.conflict, null);
  assert.equal(approved.task.bookings.reduce((total, part) => total + part.minutes, 0), 30);
});

test('a suggestion skips later busy time and preserves the selected day and estimate', () => {
  const crowded = { ...state, tasks: [task('اجتماع محفوظ', 756)] };
  const advice = urgentSlotHelp(crowded, draft, review(crowded, draft), now);
  assert.deepEqual(advice.next, { day, start: 786 });
  const approved = review(crowded, { ...draft, urgentSlot: advice.next });
  assert.equal(approved.conflict, null);
  assert.equal(approved.task.remaining, draft.minutes);
  assert.equal(approved.plan.tasks['اجتماع محفوظ'].bookings[0].start, 756);
});

test('an appointment already accepted by the planner needs no alternative', () => {
  const available = task('تصوير المقاطع', 746);
  assert.equal(urgentSlotHelp(state, available, review(state, available), now), null);
});
