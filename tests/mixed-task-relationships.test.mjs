import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlan, reviewGoalChange, reviewTaskAssignments, reviewTaskChange, taskInheritedWindow } from '../src/schedule.mjs';

const today = '2026-11-22';
const tomorrow = '2026-11-23';
const later = '2026-11-24';
const last = '2026-11-25';
const options = { from: today, now: `${today}T07:00:00Z`, days: 4 };
const days = [0, 1, 2, 3, 4, 5, 6];
const block = (id, start, end) => ({ id, start, end, title: id, kind: 'work', categoryIds: [id] });
const primary = block('primary', '09:00', '10:00');
const secondary = block('secondary', '10:00', '11:00');
const task = (id, extra = {}) => ({ id, title: id, priority: 2, minutes: 30, categoryId: primary.id, ...extra });
const phase = (id, startDate, due) => ({ id, title: id, startDate, due });
const goal = (id, startDate, due, milestones) => ({ id, title: id, startDate, due, milestones });

function state(tasks = [], goals = [], extra = {}) {
  return { tasks, goals, categories: [{ id: primary.id, days }, { id: secondary.id, days }],
    settings: { flexibleTime: false, timeZone: 'UTC', workDays: days, schedules: { work: [primary, secondary], rest: [] } }, ...extra };
}

const bookings = item => item.bookings.map(part => [part.day, part.start, part.end, part.categoryId]);

test('two goals with two linked phases intersect their windows and count the task once in each', () => {
  const first = goal('first', today, last, [phase('same-id', today, tomorrow)]);
  const second = goal('second', tomorrow, later, [phase('same-id', tomorrow, later)]);
  const draft = task('joined', { goalId: 'first', milestoneId: 'same-id', goalLinks: [
    { goalId: 'second', milestoneId: 'same-id' }, { goalId: 'first', milestoneId: 'same-id' },
  ] });
  const profile = state([], [first, second]);
  const window = taskInheritedWindow(profile, draft);
  assert.deepEqual([window.start, window.end, window.rank, window.invalid], [tomorrow, tomorrow, 2, false]);
  const review = reviewTaskChange(profile, draft, options);
  assert.equal(review.conflict, null);
  assert.deepEqual(bookings(review.task), [[tomorrow, 540, 570, primary.id]]);
  for (const id of ['first', 'second']) {
    assert.equal(review.plan.goals[id].total, 1);
    assert.equal(review.plan.goals[id].milestones['same-id'].total, 1);
  }
});

test('a proposed extra goal rejects disjoint phases and task dates outside the inherited window', () => {
  const first = goal('first', today, last, [phase('early', today, tomorrow)]);
  const second = goal('second', today, last, [phase('late', later, last), phase('open', tomorrow, later)]);
  const draft = task('checked', { goalId: 'first', milestoneId: 'early' });
  const profile = state([], [first, second]);
  const candidates = reviewTaskAssignments(profile, draft, { ...options, appendLinks: true });
  assert.deepEqual(candidates.goals.second.milestones, { late: false, open: true });
  assert.deepEqual(candidates.goals.second.conflicts, { direct: null, milestones: { late: 'date-window', open: null } });

  const disjoint = reviewTaskChange(profile, { ...draft, goalLinks: [{ goalId: 'second', milestoneId: 'late' }] }, options);
  assert.equal(disjoint.conflict, 'assignment');
  assert.deepEqual(disjoint.task.bookings, []);

  const compatible = { ...draft, goalLinks: [{ goalId: 'second', milestoneId: 'open' }] };
  assert.equal(reviewTaskChange(profile, compatible, options).conflict, null);
  for (const dates of [{ earliest: today }, { due: later }, { repeat: { days: [1], from: today, until: tomorrow } }]) {
    assert.equal(reviewTaskChange(profile, { ...compatible, ...dates }, options).conflict, 'assignment');
  }
});

test('a task fits in one feasible category and only that category is charged', () => {
  const first = task('first', { due: today });
  const shared = task('shared', { due: today, categoryIds: [secondary.id, primary.id, secondary.id] });
  const secondaryOnly = task('secondary-only', { earliest: tomorrow, due: tomorrow, categoryId: secondary.id });
  const futurePrimary = task('future-primary', { earliest: tomorrow, due: tomorrow });
  const profile = state([first, shared, secondaryOnly, futurePrimary]);
  Object.assign(profile.categories[0], { dailyMaxMinutes: 30, weeklyMaxMinutes: 60 });
  profile.categories[1].weeklyMaxMinutes = 30;
  const plan = buildPlan(profile, options);
  assert.deepEqual(bookings(plan.tasks.first), [[today, 540, 570, primary.id]]);
  assert.deepEqual(bookings(plan.tasks.shared), [[today, 600, 630, secondary.id]]);
  assert.equal(plan.days[0].bookings.filter(item => item.taskId === shared.id).length, 1);
  assert.equal(plan.tasks[secondaryOnly.id].unscheduled, 30);
  assert.deepEqual(bookings(plan.tasks[futurePrimary.id]), [[tomorrow, 540, 570, primary.id]]);
});

test('recurrences share both category quotas without duplicating an occurrence', () => {
  const draft = task('recurring', { categoryIds: [secondary.id], repeat: { days: [0, 1, 2], from: today, until: later } });
  const profile = state([draft]);
  for (const category of profile.categories) category.weeklyMaxMinutes = 30;
  const projection = buildPlan(profile, options).tasks.recurring;
  assert.deepEqual(Object.keys(projection.occurrences), [today, tomorrow, later]);
  assert.deepEqual(bookings(projection.occurrences[today]), [[today, 540, 570, primary.id]]);
  assert.deepEqual(bookings(projection.occurrences[tomorrow]), [[tomorrow, 600, 630, secondary.id]]);
  assert.equal(projection.occurrences[later].unscheduled, 30);
  assert.equal(projection.bookings.reduce((sum, item) => sum + item.minutes, 0), 60);
});

test('an all-day event has its selected day as its deadline and leaves every prayer free', () => {
  const linked = task('tournament', { minutes: 1440, priority: 1, goalId: 'window', milestoneId: 'valid',
    urgentSlot: { day: tomorrow, start: 0, allDay: true } });
  const model = state([], [goal('window', today, later, [phase('valid', today, tomorrow)])]);
  model.settings.location = { latitude: 24.7136, longitude: 46.6753, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
  const result = reviewTaskChange(model, linked, options);
  assert.equal(result.conflict, null);
  assert.equal(result.task.due, tomorrow);
  assert.equal(result.task.unscheduled, 0);
  const prayers = result.plan.days.find(item => item.date === tomorrow).blocks.filter(block => block.kind === 'prayer');
  assert.equal(prayers.length, 5);
  assert.ok(result.task.bookings.every(item => item.allDay && prayers.every(prayer => item.end <= prayer.start || item.start >= prayer.end)));

  const noDay = reviewTaskChange(model, { ...linked, urgentSlot: { start: 0, allDay: true } }, options);
  assert.ok(noDay.conflict);
  assert.deepEqual(noDay.task.bookings, []);
});

test('a stage date outside its goal is rejected, while an unchanged legacy date permits a title edit', () => {
  const saved = goal('goal', today, tomorrow, [phase('child', today, tomorrow)]);
  const profile = state([], [saved]);
  const child = { ...saved.milestones[0], due: later };
  const edited = reviewGoalChange(profile, { ...saved, milestones: [child] }, options);
  assert.equal(edited.conflict, 'bounds');
  assert.deepEqual(edited.goals, [saved]);

  const legacy = { ...saved, milestones: [child] };
  const legacyProfile = state([], [legacy]);
  const renamed = reviewGoalChange(legacyProfile, { ...legacy, milestones: [{ ...child, title: 'اسم جديد' }] }, options);
  assert.equal(renamed.conflict, null);
  assert.equal(renamed.goals[0].milestones[0].due, later);
});
