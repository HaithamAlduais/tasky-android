import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewKey, saveWeeklyReview, weekSummary, weeklyReviewTask, withWeeklyReview } from '../src/weekly-review.mjs';

const base = { settings: { recoveryDays: [4, 5, 6] },
  workDomains: [{ id: 'religion', title: 'الدين' }, { id: 'adab', title: 'الأدب' }],
  workProjects: [{ id: 'quran', title: 'القرآن', domainId: 'religion' }],
  goals: [{ id: 'hifz', projectId: 'quran' }, { id: 'novel', domainId: 'adab' }],
  tasks: [
    { id: 'r', title: 'مراجعة', goalId: 'hifz', progressLog: [{ day: '2026-12-05', minutes: 20 }, { day: '2026-12-01', minutes: 99 }] },
    { id: 'w', title: 'كتابة', goalId: 'novel', progressLog: [{ day: '2026-12-07', minutes: 60 }],
      occurrenceProgress: { '2026-12-08': { progressLog: [{ day: '2026-12-08', minutes: 30 }] } } },
    { id: 'o', title: 'مشوار', progressLog: [{ day: '2026-12-09', minutes: 15 }] },
  ] };

test('the review is one mandatory task on the days off, keyed by their first day', () => {
  const state = withWeeklyReview(base, '2026-12-12');
  assert.deepEqual(weeklyReviewTask(state.tasks).repeat.days, [4, 5, 6]);
  assert.equal(withWeeklyReview(state, '2026-12-12'), state);
  assert.equal(reviewKey(state, '2026-12-12'), '2026-12-10'); // Saturday → Thursday
  assert.equal(reviewKey(state, '2026-12-10'), '2026-12-10');
  assert.equal(reviewKey(state, '2026-12-13'), null); // Sunday is a work day
});

test('the week before the days off is summed type by type', () => {
  const summary = weekSummary(base, '2026-12-10');
  assert.equal(summary.from, '2026-12-03');
  assert.equal(summary.to, '2026-12-09');
  assert.equal(summary.total, 125);
  assert.deepEqual(summary.types.map(type => [type.title, type.minutes]), [['الدين', 20], ['الأدب', 90], ['مهام أخرى', 15]]);
});

test('saving closes the whole run of days off and keeps the notes per type', () => {
  const state = withWeeklyReview(base, '2026-12-10');
  const saved = saveWeeklyReview(state, '2026-12-10', { types: { adab: { good: 'أنهيت المشهد', bad: 'تأخرت', next: 'الفصل الثاني' } } }, 1);
  assert.deepEqual(saved.weeklyReviews['2026-12-10'].types.adab, { good: 'أنهيت المشهد', bad: 'تأخرت', next: 'الفصل الثاني' });
  assert.deepEqual(weeklyReviewTask(saved.tasks).skippedOccurrences, ['2026-12-10', '2026-12-11', '2026-12-12']);
});
