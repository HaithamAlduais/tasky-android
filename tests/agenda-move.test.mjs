import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewAgendaMove } from '../src/agenda-move.mjs';
import { buildPlan } from '../src/schedule.mjs';
import { tourExample } from '../src/tour-demo.mjs';
import { catchUpFor, catchUpSlots, todayCatchUp } from '../src/catch-up.mjs';
import { prepareProfile } from '../src/profile.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const day = '2026-11-25';
const clock = { now: `${day}T07:00:00Z`, from: day, days: 2 };
const task = (id, extra) => ({ id, title: id, priority: 4, minutes: 20, categoryId: 'study', ...extra });
const days = [0, 1, 2, 3, 4, 5, 6];
const fixture = (tasks, goals = []) => ({
  tasks, goals,
  categories: [{ id: 'study', split: true, minPart: 5 }],
  settings: { timeZone: 'UTC', workDays: days,
    schedules: { rest: [], work: [{ id: 'study', title: 'Study', kind: 'work', start: '08:00', end: '10:00', categoryIds: ['study'] }] } },
});
const move = (state, placement, extras = {}, source = 'last') => reviewAgendaMove(state, {
  source: { taskId: source }, target: { taskId: 'middle', ...extras }, placement,
}, clock);

const recoveryDate = '2026-12-09';
const recoveryClock = { now: new Date(`${recoveryDate}T09:30:00+03:00`), from: recoveryDate, days: 2 };
function recoveryFixture(firstFields = {}, extraPeriods = []) {
  const periods = [
    { id: 'family', title: 'Family', kind: 'family', start: '09:00', end: '10:00', categoryIds: [] },
    { id: 'work', title: 'Work', kind: 'work', start: '10:00', end: '11:30', categoryIds: ['study'] },
    { id: 'more', title: 'More work', kind: 'work', start: '13:00', end: '14:30', categoryIds: ['study'] },
    ...extraPeriods,
  ];
  const base = freshState();
  return prepareProfile({ ...base, tasks: [
    task('first', { minutes: 60, doneMinutes: 20, due: recoveryDate,
      progressLog: [{ day: recoveryDate, minutes: 20 }], ...firstFields }),
    task('dependent', { minutes: 30, dependsOn: 'first', due: recoveryDate }),
  ], settings: { ...base.settings, location: cityLocation('riyadh'), schedules: { work: periods, rest: periods } },
  categories: [{ id: 'study', split: true, minPart: 5 }] }, recoveryClock.now);
}

test('catch-up preserves actual progress, previews a real new slot and reports dependent moves', () => {
  const profile = recoveryFixture();
  const plan = buildPlan(profile, recoveryClock);
  const item = todayCatchUp(profile, plan);
  assert.deepEqual([item.done, item.total, item.remaining], [20, 60, 40]);
  assert.deepEqual(plan.days[0].bookings.map(({ taskId, start, end }) => [taskId, start, end]),
    [['first', 600, 640], ['dependent', 640, 670]]);
  const [slot] = catchUpSlots(item, plan);
  assert.deepEqual([slot.start, slot.end], [780, 820]);
  const action = { source: { taskId: 'first' }, target: { calendarSlot: slot }, placement: 'catch-up' };
  const result = reviewAgendaMove(profile, action, recoveryClock);
  assert.equal(result.blocked, false, result.message);
  assert.equal(result.confirm, true);
  assert.equal(result.catchUpSignature, reviewAgendaMove(profile, action, recoveryClock).catchUpSignature);
  assert.equal(result.tasks[0].doneMinutes, 20);
  assert.deepEqual(result.tasks[0].progressLog, profile.tasks[0].progressLog);
  assert.equal(profile.tasks[0].calendarSlot, undefined);
  assert.deepEqual(result.ripple.map(row => [row.id, row.start.start, row.next.start]), [['dependent', 640, 820]]);
  const placed = buildPlan({ ...profile, tasks: result.tasks }, recoveryClock);
  assert.equal(placed.tasks.first.remaining, 40);
  assert.deepEqual(placed.days[0].blocks.filter(block => block.protected), plan.days[0].blocks.filter(block => block.protected));
});

test('catch-up revalidates selections and will not use protected time, fixed tasks or a stale duration', () => {
  const profile = recoveryFixture();
  const plan = buildPlan(profile, recoveryClock);
  const item = catchUpFor(profile.tasks[0], undefined, plan);
  const [slot] = catchUpSlots(item, plan);
  const attempt = (state, calendarSlot = slot) => reviewAgendaMove(state, { source: { taskId: 'first' },
    target: { calendarSlot }, placement: 'catch-up' }, recoveryClock);
  assert.equal(attempt(profile, { ...slot, blockId: 'family', start: 560, end: 600 }).blocked, true);
  assert.equal(attempt(profile, { ...slot, blockId: 'prayer:dhuhr', start: 710, end: 750 }).blocked, true);
  assert.equal(attempt(recoveryFixture({ doneMinutes: 25 })).blocked, true);
  assert.equal(attempt(recoveryFixture({ fixedDay: recoveryDate })).blocked, true);
  assert.equal(attempt(recoveryFixture({}, [{ id: 'family-later', title: 'Family', kind: 'family', start: '13:00', end: '14:30' }]),
    { ...slot, blockId: 'more', start: 780, end: 820 }).blocked, true);
});

test('a manual reorder moves the actual booking, persists across replans and adds no dependency', () => {
  const state = fixture([task('first'), task('middle'), task('last')]);
  const result = move(state, 'before');
  assert.equal(result.blocked, false);
  assert.equal(result.confirm, false);
  assert.equal(result.tasks.find(item => item.id === 'last').dependsOn, undefined);
  assert.equal(result.afterPart.start, 500);
  assert.equal(result.ripple[0].next.start, 520);
  const later = buildPlan({ ...state, tasks: result.tasks }, clock);
  assert.deepEqual(later.days[0].bookings.map(item => item.taskId), ['first', 'last', 'middle']);
  assert.equal(state.tasks.some(task => task.agendaRank !== undefined), false);
});

test('manual ordering cannot overrule a deadline, priority or existing prerequisite', () => {
  for (const [middle, last] of [
    [{ due: day }, {}], [{ priority: 1 }, {}], [{}, { dependsOn: 'middle' }],
  ]) {
    const result = move(fixture([task('middle', middle), task('last', last)]), 'before');
    assert.equal(result.blocked, true);
  }
});

test('an explicit dependency is previewed, prevents cycles, and preserves the earlier link', () => {
  const tasks = [task('first'), task('middle', { dependsOn: 'first' }), task('last')];
  const state = fixture(tasks);
  const result = move(state, 'depends-on');
  assert.equal(result.confirm, true);
  assert.equal(result.tasks[2].dependsOn, 'middle');
  assert.equal(result.tasks[1].dependsOn, 'first');
  const reversed = move({ ...state, tasks: result.tasks }, 'depends-on', { taskId: 'last' }, 'first');
  assert.equal(reversed.blocked, true);
  assert.equal(state.tasks[2].dependsOn, undefined);
});

test('ordering inside a goal sets a prerequisite in the selected direction', () => {
  const tasks = [task('middle', { goalId: 'goal' }), task('last', { goalLinks: [{ goalId: 'goal' }] })];
  const state = fixture(tasks, [{ id: 'goal', title: 'Goal', milestones: [] }]);
  const source = { taskId: 'last', orderScope: { kind: 'goal', id: 'goal' } };
  const target = { taskId: 'middle' };
  const before = reviewAgendaMove(state, { source, target, placement: 'before' }, clock);
  assert.equal(before.blocked, false, before.message);
  assert.equal(before.confirm, true);
  assert.equal(before.tasks[0].dependsOn, 'last');
  assert.equal(before.tasks[1].dependsOn, undefined);
  const after = reviewAgendaMove(state, { source, target, placement: 'after' }, clock);
  assert.equal(after.blocked, false, after.message);
  assert.equal(after.tasks[1].dependsOn, 'middle');
  const clear = reviewAgendaMove({ ...state, tasks: after.tasks }, { source, target: {}, placement: 'clear-dependency' }, clock);
  assert.equal(clear.blocked, false, clear.message);
  assert.equal(clear.tasks[1].dependsOn, '');
});

test('cross-goal prerequisites require both tasks to share the active category', () => {
  const tasks = [task('middle', { goalId: 'first' }), task('last', { goalId: 'second', categoryId: 'other', categoryIds: ['study'] })];
  const state = fixture(tasks, [{ id: 'first', title: 'First' }, { id: 'second', title: 'Second' }]);
  const link = orderScope => reviewAgendaMove(state, {
    source: { taskId: 'last', orderScope }, target: { taskId: 'middle' }, placement: 'depends-on',
  }, clock);
  assert.equal(link(undefined).blocked, true);
  assert.equal(link({ kind: 'goal', id: 'second' }).blocked, true);
  assert.equal(link({ kind: 'category', id: 'other' }).blocked, true);
  const result = link({ kind: 'category', id: 'study' });
  assert.equal(result.blocked, false, result.message);
  assert.equal(result.confirm, false);
  assert.equal(result.message, 'ستبدأ «last» بعد اكتمال «middle».');
  assert.equal(result.tasks[1].dependsOn, 'middle');
  assert.equal(result.tasks[1].goalId, 'second');
  const reversed = reviewAgendaMove({ ...state, tasks: result.tasks }, {
    source: { taskId: 'middle', orderScope: { kind: 'category', id: 'study' } }, target: { taskId: 'last' }, placement: 'depends-on',
  }, clock);
  assert.equal(reversed.blocked, true);
});

test('a scoped task drop replaces only that task’s predecessor and rejects a cycle', () => {
  const scope = { kind: 'goal', id: 'goal' };
  const tasks = [task('old'), task('new'), task('dragged', { dependsOn: 'old' }), task('follower', { dependsOn: 'dragged' })]
    .map(item => ({ ...item, goalId: scope.id }));
  const state = fixture(tasks, [{ id: scope.id, title: 'Goal', milestones: [] }]);
  const dropOn = (profile, taskId) => reviewAgendaMove(profile, {
    source: { taskId: 'dragged', orderScope: scope }, target: { taskId }, placement: 'depends-on',
  }, clock);
  const result = dropOn(state, 'new');
  assert.equal(result.blocked, false, result.message);
  assert.equal(result.confirm, false);
  assert.equal(result.message, 'ستبدأ «dragged» بعد اكتمال «new».');
  assert.equal(result.tasks[2].dependsOn, 'new');
  assert.equal(result.tasks[3], tasks[3], 'a downstream task keeps its existing prerequisite');
  assert.equal(tasks[2].dependsOn, 'old', 'the original plan remains intact until the validated move commits');
  assert.equal(dropOn({ ...state, tasks: result.tasks }, 'follower').blocked, true);
  assert.equal(result.tasks[2].dependsOn, 'new');
});

test('a dragged booking preserves recorded progress and matches the exact selected clock', () => {
  const state = fixture([task('last', { minutes: 35, doneMinutes: 10 })]);
  const result = move(state, 'slot', { calendarSlot: { day, blockId: 'study', start: 545, end: 600, categoryIds: ['study'], offset: 65 } });
  assert.equal(result.blocked, false);
  assert.equal(result.afterPart.start, 545);
  assert.equal(result.afterPart.end, 570);
  assert.equal(result.tasks[0].doneMinutes, 10);
  assert.equal(move(state, 'slot', { calendarSlot: { day, blockId: 'study', start: 595, end: 600, categoryIds: ['other'] } }).blocked, true);
});

test('calendar gestures pin an exact booking and resize remaining work without changing recorded progress', () => {
  const state = fixture([task('last', { minutes: 30, doneMinutes: 10, minimumMinutes: 15 })]);
  const source = buildPlan(state, clock).tasks.last.bookings[0];
  const moved = reviewAgendaMove(state, { source, target: { day: '2026-11-26', start: 530, end: 550 }, placement: 'calendar-move' }, clock);
  assert.equal(moved.blocked, false, moved.message);
  assert.deepEqual([moved.afterPart.day, moved.afterPart.start, moved.afterPart.end], ['2026-11-26', 530, 550]);
  assert.deepEqual([moved.tasks[0].minutes, moved.tasks[0].doneMinutes], [30, 10]);
  const changed = { ...state, tasks: moved.tasks };
  const resized = reviewAgendaMove(changed, { source: moved.afterPart, target: { day: '2026-11-26', start: 535, end: 565 }, placement: 'calendar-resize' }, clock);
  assert.equal(resized.blocked, false, resized.message);
  assert.deepEqual([resized.afterPart.start, resized.afterPart.end], [535, 565]);
  assert.deepEqual([resized.tasks[0].minutes, resized.tasks[0].doneMinutes], [40, 10]);
  assert.equal(reviewAgendaMove(changed, { source, target: { day, start: 530, end: 550 }, placement: 'calendar-move' }, clock).blocked, true);
});

test('calendar edits reject collisions and protect prerequisites, deadlines and split bookings', () => {
  const state = fixture([task('first'), task('dependent', { dependsOn: 'first', due: day })]);
  const source = buildPlan(state, clock).tasks.dependent.bookings[0];
  const gesture = (target, placement = 'calendar-move') => reviewAgendaMove(state, { source, target, placement }, clock);
  assert.match(gesture({ day, start: 480, end: 500 }).message, /يتداخل/);
  assert.equal(gesture({ day: '2026-11-26', start: 510, end: 530 }).blocked, true);
  assert.equal(gesture({ day, start: 595, end: 610 }, 'calendar-resize').blocked, true);
  const split = fixture([task('split', { minutes: 150 })]);
  const [first, second] = buildPlan(split, clock).tasks.split.bookings;
  assert.ok(second);
  assert.equal(reviewAgendaMove(split, { source: first, target: { day, start: 485, end: 540 }, placement: 'calendar-resize' }, clock).blocked, true);
});

test('assignment and additional links both respect inherited windows and book using one task ID', () => {
  const goals = [{ id: 'goal', title: 'Goal', due: day, milestones: [{ id: 'stage', title: 'Stage', due: day }] },
    { id: 'later', title: 'Later', milestones: [{ id: 'future', title: 'Future', startDate: '2026-11-26' }] }];
  const state = fixture([task('last')], goals);
  const result = move(state, 'assignment', { goalId: 'goal', milestoneId: 'stage' });
  assert.equal(result.tasks[0].milestoneId, 'stage');
  assert.equal(result.sessions.length, 1);
  assert.equal(move({ ...state, tasks: result.tasks }, 'link', { goalId: 'later', milestoneId: 'future' }).blocked, true);
});

test('postponing keeps the original deadline and disallows moving protected appointments', () => {
  const tomorrow = '2026-11-26';
  const state = fixture([task('last', { due: tomorrow })]);
  const result = move(state, 'postpone', { day: tomorrow });
  assert.equal(result.tasks[0].due, tomorrow);
  assert.equal(result.afterPart.day, tomorrow);
  assert.equal(move(fixture([task('last', { due: day })]), 'postpone', { day: tomorrow }).blocked, true);
  assert.equal(move(fixture([task('last', { fixedDay: day })]), 'postpone', { day: tomorrow }).blocked, true);
});

test('the tour highlights the predecessor on hover and saves it on release', () => {
  const hovered = tourExample('reorder', 1);
  const dropped = tourExample('reorder', 2);
  assert.equal(hovered.targetId, 'review');
  assert.equal(hovered.tasks.find(item => item.id === 'send').dependsOn, undefined);
  assert.equal(dropped.targetId, undefined);
  assert.equal(dropped.tasks.find(item => item.id === 'send').dependsOn, 'review');
  assert.match(dropped.message, /إرسال الملخّص.*بعد اكتمال.*مراجعة الملاحظات/);
});
