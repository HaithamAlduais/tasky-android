import assert from 'node:assert/strict';
import test from 'node:test';
import { goalLifeAreas, lifeAreas, taskLifeArea, validGoalLifeArea, validLifeArea } from '../src/life-areas.mjs';
import { prepareInlineTaskAction, prepareTaskAction, recordTaskMinutes, taskActionList, taskRecordVersion } from '../src/task-actions.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const today = '2026-12-02';
const tomorrow = '2026-12-03';
const now = new Date(today + 'T09:20:00+03:00');
const session = (id, start, end) => ({ id, title: 'وقت الدراسة', kind: 'study', start, end, categoryIds: ['study'] });
const makeTask = (fields = {}) => ({ id: 'current-task', title: 'مراجعة الدرس', categoryId: 'study', minutes: 60, priority: 3, doneMinutes: 0, ...fields });

function fixture(tasks = [], periods = [session('study-window', '09:00', '11:30')]) {
  const fresh = freshState();
  return { ...fresh, tasks, settings: { ...fresh.settings, location: cityLocation('riyadh'),
    schedules: { work: periods, rest: periods } },
  categories: [{ id: 'study', title: 'التعلّم', split: true, minPart: 5, days: [0, 1, 2, 3, 4, 5, 6] }],
  goals: [{ id: 'goal', title: 'هدف تعلّم', milestones: [{ id: 'stage', title: 'مرحلة الدراسة', due: tomorrow }] }] };
}

function execute(state, command) {
  return prepareTaskAction(state, command, { now, makeId: () => 'created-task' });
}

function openTaskCommand(task, type, requestId, fields = {}) {
  return { type, requestId, taskId: task.id, expectedVersion: taskRecordVersion(task), ...fields };
}

const minutesBooked = projection => projection.bookings.reduce((sum, booking) => sum + booking.minutes, 0);

test('task actions expose and edit numeric importance without turning it into a dated reservation', () => {
  const task = makeTask();
  const state = fixture([task]);
  assert.equal(taskActionList(state, { now })[0].importance, 3);
  const change = openTaskCommand(task, 'edit', 'importance-change', { patch: { importance: 5 } });
  const result = execute(state, change);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.task.importance, 5);
  assert.equal(result.task.priority, 3);
  assert.equal(result.task.urgentSlot, undefined);
  assert.deepEqual(result.edits, [{ field: 'importance', before: 3, after: 5 }]);
  assert.equal(execute(state, { ...change, patch: { importance: 6 } }).code, 'invalid-priority');
});

test('task edits preserve the reduced-plan duration and keep it within the full estimate', () => {
  const task = makeTask({ minutes: 60, minimumMinutes: 5, reducedPlanMinutes: 30 });
  const profile = fixture([task]);
  const patch = minutes => openTaskCommand(task, 'edit', `edit-${minutes}`, { patch: { minutes } });
  assert.equal(execute(profile, patch(29)).code, 'reduced-plan-conflict');
  const revised = execute(profile, patch(45));
  assert.equal(revised.ok, true, revised.error);
  assert.equal(revised.task.reducedPlanMinutes, 30);
  assert.equal(minutesBooked(revised.projection), 45);
  assert.equal(profile.tasks[0].minutes, 60);
});

test('the owner eight task areas and two goal areas have stable IDs with conservative inheritance', () => {
  assert.deepEqual(lifeAreas, [
    ['religion', 'دين'], ['learning', 'علم'], ['work', 'عمل'], ['health', 'صحة'], ['family', 'أسرة'], ['relationships', 'علاقات'],
    ['rest', 'راحة'], ['money', 'مال'],
  ]);
  assert.deepEqual(goalLifeAreas.map(([id]) => id), ['learning', 'work']);
  assert.ok(validLifeArea('money'));
  assert.equal(validGoalLifeArea('money'), false);
  const goals = [{ id: 'learn', lifeArea: 'learning' }, { id: 'more', lifeArea: 'learning' },
    { id: 'job', lifeArea: 'work' }, { id: 'legacy' }, { id: 'unsupported', lifeArea: 'money' }];
  const base = { goalId: 'learn', milestoneId: 'lesson', goalLinks: [{ goalId: 'more' }, { goalId: 'legacy' }] };
  assert.equal(taskLifeArea(base, goals), 'learning');
  assert.equal(taskLifeArea({ ...base, lifeArea: 'relationships' }, goals), 'relationships');
  assert.equal(taskLifeArea({ ...base, lifeArea: 'unsupported' }, goals), 'learning');
  assert.equal(taskLifeArea({ ...base, goalLinks: [...base.goalLinks, { goalId: 'job' }] }, goals), undefined);
  assert.equal(taskLifeArea({ categoryId: 'health', goalId: 'unsupported' }, goals), undefined);
  assert.equal(taskLifeArea(undefined, goals), undefined);
  assert.equal(Object.hasOwn(base, 'lifeArea'), false);
});

test('actions persist explicit life area, preserve legacy records, and filter effective task areas', () => {
  const inherited = makeTask({ id: 'inherited', goalId: 'goal', title: 'مهمة مرتبطة' });
  const unlabeled = makeTask({ id: 'unlabeled' });
  const profile = fixture([inherited, unlabeled]);
  profile.goals[0].lifeArea = 'learning';
  const input = { title: 'مراجعة المصاريف', minutes: 30, lifeArea: 'money' };
  const command = { type: 'create', requestId: 'create-money-task', input };
  assert.equal(execute(profile, { ...command, input: { ...input, lifeArea: 'other' } }).code, 'invalid-area');
  const result = execute(profile, command);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.task.lifeArea, 'money');
  assert.ok(result.projection.bookings.length > 0);
  const saved = JSON.parse(JSON.stringify(result.state));
  assert.equal(Object.hasOwn(saved.tasks[0], 'lifeArea'), false);
  assert.equal(Object.hasOwn(saved.tasks[1], 'lifeArea'), false);
  assert.deepEqual(taskActionList(saved, { now }).map(task => task.lifeArea), ['learning', undefined, 'money']);
  assert.deepEqual(taskActionList(saved, { now, lifeArea: 'learning' }).map(task => task.id), ['inherited']);
  assert.deepEqual(taskActionList(saved, { now, lifeArea: 'money' }).map(task => task.id), ['created-task']);
});

test('inline and conversational creation share placement, and progress preserves exactly 40 of the original 60 minutes', () => {
  const original = fixture();
  const input = { title: 'قراءة الدرس الأول', minutes: 60, priority: 3 };
  const context = { goalId: 'goal', milestoneId: 'stage' };
  const manual = prepareInlineTaskAction(original, input, context, { now, makeId: () => 'created-task' });
  const created = execute(original, { type: 'create', requestId: 'create-lesson', input, context });
  assert.equal(created.ok, true, created.error);
  assert.deepEqual(created.task, manual.task);
  assert.equal(created.task.categoryId, 'study');
  assert.equal(created.projection.due, tomorrow);
  assert.equal(minutesBooked(created.projection), 60);
  assert.deepEqual(original.tasks, []);

  const [visible] = taskActionList(created.state, { now, query: 'الدرس' });
  assert.equal(visible.version, taskRecordVersion(created.task));
  assert.equal(visible.remaining, 60);
  const command = openTaskCommand(created.task, 'progress', 'progress-lesson', { minutes: 20 });
  const progressed = execute(created.state, command);
  assert.equal(progressed.ok, true, progressed.error);
  assert.equal(progressed.loggedMinutes, 20);
  assert.equal(progressed.task.minutes, 60);
  assert.equal(progressed.task.doneMinutes, 20);
  assert.deepEqual(progressed.task.progressLog, [{ minutes: 20, day: today, categoryId: 'study' }]);
  assert.equal(minutesBooked(progressed.projection), 40);
  assert.equal(progressed.projection.unscheduled, 0);
  const [refreshed] = taskActionList(progressed.state, { now });
  assert.deepEqual([refreshed.done, refreshed.remaining], [20, 40]);
  assert.notEqual(refreshed.version, visible.version);
});

test('record tokens are stable after persistence and retries cannot duplicate or overwrite newer changes', () => {
  const original = fixture();
  const create = { type: 'create', requestId: 'same-request', input: { title: 'قراءة', minutes: 60 } };
  const created = execute(original, create);
  assert.equal(created.ok, true, created.error);
  const progress = openTaskCommand(created.task, 'progress', 'work-log', { minutes: 20 });
  const saved = execute(created.state, progress);
  const reloaded = JSON.parse(JSON.stringify(saved.state));
  assert.equal(taskRecordVersion(saved.task), taskRecordVersion(reloaded.tasks[0]));
  const edited = { ...reloaded, tasks: [{ ...reloaded.tasks[0], title: 'الاسم المعدّل' }] };
  const duplicateCreate = execute(edited, create);
  assert.equal(duplicateCreate.replayed, true);
  assert.strictEqual(duplicateCreate.state, edited);
  assert.equal(duplicateCreate.task.title, 'الاسم المعدّل');
  const duplicateProgress = execute(edited, progress);
  assert.equal(duplicateProgress.replayed, true);
  assert.equal(duplicateProgress.task.doneMinutes, 20);
  assert.equal(execute(edited, { ...progress, minutes: 25 }).code, 'request-conflict');
  assert.equal(execute(edited, { ...progress, requestId: 'new-log' }).code, 'stale-task');
  assert.equal(execute(edited, { ...progress, requestId: 'new-log', expectedVersion: undefined }).code, 'stale-task');
  const deleted = execute({ ...edited, tasks: [] }, create);
  assert.equal(deleted.replayed, true);
  assert.equal(deleted.task, null);
  assert.deepEqual(deleted.state.tasks, []);
});

test('recurring progress applies only to the selected real occurrence', () => {
  const recurring = makeTask({ repeat: { from: today, days: [3, 4], until: tomorrow },
    occurrenceProgress: { [today]: { estimateMinutes: 45 } } });
  const profile = fixture([recurring]);
  const [entry] = taskActionList(profile, { now });
  assert.deepEqual([entry.occurrenceDay, entry.minutes], [today, 45]);
  const progress = openTaskCommand(recurring, 'progress', 'recurring-work', { minutes: 20, occurrenceDay: today });
  assert.equal(execute(profile, { ...progress, occurrenceDay: undefined }).code, 'invalid-occurrence');
  assert.equal(execute(profile, { ...progress, occurrenceDay: tomorrow }).code, 'invalid-occurrence');
  assert.equal(execute(profile, { ...progress, occurrenceDay: '2026-12-01' }).code, 'invalid-occurrence');
  const result = execute(profile, progress);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual([result.occurrenceDay, result.projection.remaining, result.task.doneMinutes], [today, 25, 0]);
  assert.equal(result.task.occurrenceProgress[today].doneMinutes, 20);
  assert.equal(result.task.occurrenceProgress[tomorrow], undefined);
  assert.equal(result.plan.tasks[recurring.id].occurrences[tomorrow].remaining, 60);
  const doneToday = execute(result.state, openTaskCommand(result.task, 'progress', 'finish-occurrence', { minutes: 25, occurrenceDay: today }));
  assert.equal(doneToday.ok, true, doneToday.error);
  assert.equal(taskActionList(doneToday.state, { now, includeCompleted: true })[0].occurrenceDay, tomorrow);
  assert.equal(taskActionList(doneToday.state, { now, occurrenceDay: today, includeCompleted: true })[0].done, 45);
});

test('the current prayer-aware time zone supplies the progress date and guards future occurrences', () => {
  const overnight = new Date('2026-12-02T22:00:00Z');
  const task = makeTask({ repeat: { from: tomorrow, until: tomorrow, days: [4] } });
  const profile = fixture([task]);
  const command = openTaskCommand(task, 'progress', 'timezone-progress', { minutes: 20, occurrenceDay: tomorrow });
  assert.equal(execute(profile, command).code, 'invalid-occurrence');
  const result = prepareTaskAction(profile, command, { now: overnight });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.plan.today, tomorrow);
  assert.equal(result.task.occurrenceProgress[tomorrow].progressLog[0].day, tomorrow);
});

test('postponement preserves confirmed work and respects the existing fixed and deadline rules', () => {
  const partial = recordTaskMinutes(makeTask({ due: tomorrow }), undefined, 20, today);
  const move = openTaskCommand(partial, 'defer', 'reschedule', { day: tomorrow });
  const result = execute(fixture([partial]), move);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.task.earliest, tomorrow);
  assert.equal(result.task.due, tomorrow);
  assert.deepEqual(result.task.progressLog, partial.progressLog);
  assert.equal(result.projection.bookings[0].day, tomorrow);
  assert.equal(minutesBooked(result.projection), 40);
  for (const protectedTask of [{ ...partial, fixedDay: today }, { ...partial, due: today }]) {
    const denied = execute(fixture([protectedTask]), { ...move, expectedVersion: taskRecordVersion(protectedTask) });
    assert.equal(denied.ok, false);
    assert.equal(denied.code, 'move-blocked');
    assert.equal(denied.state, undefined);
  }
  const focused = { ...fixture([partial]), focusSession: { timers: [{ taskId: partial.id }] } };
  assert.equal(execute(focused, move).code, 'move-blocked');
});

test('a requested fixed day books on that date and is validated against inherited bounds', () => {
  const input = { title: 'حجز محدد', minutes: 30, fixedDay: tomorrow };
  const command = { type: 'create', requestId: 'fixed-day', input, context: { goalId: 'goal', milestoneId: 'stage' } };
  const placed = execute(fixture(), command);
  assert.equal(placed.ok, true, placed.error);
  assert.equal(placed.task.fixedDay, tomorrow);
  assert.ok(placed.projection.bookings.length > 0);
  assert.ok(placed.projection.bookings.every(booking => booking.day === tomorrow));
  assert.equal(execute(fixture(), { ...command, input: { ...input, due: today } }).code, 'invalid-date');
});

test('continuous and split placement use the same protected prayer boundary', () => {
  const periods = [session('study-window', '11:30', '13:10')];
  const fixtureProfile = fixture([], periods);
  const profile = { ...fixtureProfile, settings: { ...fixtureProfile.settings,
    prayerMinutes: { ...fixtureProfile.settings.prayerMinutes, dhuhr: 45 } } };
  const input = { title: 'قراءة', minutes: 50, due: today, contiguous: true };
  const continuous = execute(profile, { type: 'create', requestId: 'continuous-create', input });
  assert.equal(continuous.ok, true, continuous.error);
  assert.equal(continuous.projection.bookings.length, 1);
  const split = execute(profile, { type: 'create', requestId: 'split-create', input: { ...input, contiguous: false } });
  assert.equal(split.ok, true, split.error);
  assert.ok(split.projection.bookings.length > 1);
  for (const result of [continuous, split]) {
    const prayers = result.plan.days[0].blocks.filter(block => block.prayer);
    assert.ok(prayers.some(block => block.prayer === 'dhuhr'));
    assert.equal(minutesBooked(result.projection), 50);
    for (const booking of result.projection.bookings) {
      assert.ok(prayers.every(block => booking.start >= block.end || booking.end <= block.start));
    }
  }
});
