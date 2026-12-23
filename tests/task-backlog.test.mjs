import test from 'node:test';
import assert from 'node:assert/strict';
import { backlogGroups, orderedTaskGoals, taskProgressTotals } from '../src/task-backlog.mjs';

test('stored task-page ordering is display-only and tolerates stale entries and new goals', () => {
  const goals = Object.freeze([{ id: 1, milestones: [{ id: 'a' }, { id: 'b' }] }, { id: 'two' }, { id: 3 }, { id: 'new' }]);
  const ordered = orderedTaskGoals(goals, ['archived', '3', 1]);
  assert.deepEqual(ordered.map(goal => goal.id), [3, 1, 'two', 'new']);
  assert.equal(ordered[1], goals[0]);
  assert.deepEqual(ordered[1].milestones.map(stage => stage.id), ['a', 'b']);
  assert.deepEqual(goals.map(goal => goal.id), [1, 'two', 3, 'new']);
  assert.equal(orderedTaskGoals(goals, undefined), goals);
});

test('each backlog view preserves the same tasks and completed occurrences', () => {
  const goals = [{ id: 4, title: 'الدراسة', milestones: [{ id: 8, title: 'المراجعة' }, { id: 'empty', title: 'مرحلة فارغة' }] }];
  const categories = [{ id: 1, title: 'Skill Tree' }, { id: 'sales', title: 'Sales Up' }, { id: 'empty', title: 'فارغة' }];
  const task = (id, priority, goalId, milestoneId, categoryId) => ({ id, title: id, priority, goalId, milestoneId, categoryId });
  const recurring = task('recurring', 4, '4', '8', 'sales');
  const entries = [
    { task: task('unlinked', 1, 'deleted') },
    { task: task('direct', 2, '4', 'deleted', 'sales') },
    { task: task('ordinary', 4, '4', '8', 1) },
    { task: task('legacy', undefined, 4, 8, 'deleted') },
    { task: task('important', '1', 4, 8, '1') },
    { task: recurring, completion: { occurrenceDay: '2026-11-22', day: '2026-11-22' } },
    { task: recurring, completion: { occurrenceDay: '2026-11-21', day: '2026-11-21' } },
  ];
  const row = entry => entry.completion?.occurrenceDay ?? entry.task.id;
  const plan = { tasks: {} };
  const state = { goals, categories };
  const grouped = backlogGroups(entries, state, plan, 'goals');
  assert.deepEqual(grouped.map(group => group.title), ['الدراسة', 'بدون هدف']);
  assert.deepEqual(grouped[0].sections.map(section => [section.title, section.entries.map(row)]), [
    ['المراجعة', ['important', 'legacy', 'ordinary', '2026-11-21', '2026-11-22']], ['بدون مرحلة', ['direct']],
  ]);
  const ranked = backlogGroups(entries, state, plan, 'priority');
  assert.deepEqual(ranked.map(group => [group.title, group.sections[0].entries.map(row)]), [
    ['الأولوية ٥', ['important', 'unlinked']], ['الأولوية ٤', ['direct']], ['الأولوية ٣', ['legacy']], ['الأولوية ٢', ['ordinary', '2026-11-21', '2026-11-22']],
  ]);
  const byCategory = backlogGroups(entries, state, plan, 'category');
  assert.deepEqual(byCategory.map(group => [group.title, group.sections[0].entries.map(row)]), [
    ['Skill Tree', ['important', 'ordinary']], ['Sales Up', ['direct', '2026-11-21', '2026-11-22']], ['بدون فئة', ['unlinked', 'legacy']],
  ]);
  assert.deepEqual(entries.map(row), ['unlinked', 'direct', 'ordinary', 'legacy', 'important', '2026-11-22', '2026-11-21']);
});

test('extra categories and goal links group a single task under each relevant selection', () => {
  const task = { id: 'single', title: 'مهمة واحدة', categoryId: 'primary', categoryIds: ['extra', 'primary'], goalId: 'one',
    goalLinks: [{ goalId: 'one', milestoneId: 'phase' }, { goalId: 'two', milestoneId: '' }] };
  const entries = [{ task }];
  const categories = [{ id: 'primary', title: 'الفئة الأولى' }, { id: 'extra', title: 'الفئة الثانية' }];
  const goals = [{ id: 'one', title: 'الهدف الأول', milestones: [{ id: 'phase', title: 'المرحلة' }] }, { id: 'two', title: 'الهدف الثاني' }];
  const state = { categories, goals };
  const plan = { tasks: {} };
  assert.deepEqual(backlogGroups(entries, state, plan, 'category').map(group => [group.title, group.sections[0].entries]), [
    ['الفئة الأولى', entries], ['الفئة الثانية', entries],
  ]);
  assert.deepEqual(backlogGroups(entries, state, plan, 'category', 'extra').map(group => group.id), ['category:extra']);
  const grouped = backlogGroups(entries, state, plan, 'goals');
  assert.deepEqual(grouped.map(group => [group.title, group.sections.map(section => [section.title, section.entries])]), [
    ['الهدف الأول', [['المرحلة', entries]]], ['الهدف الثاني', [['بدون مرحلة', entries]]],
  ]);
  assert.deepEqual(backlogGroups(entries, state, plan, 'priority')[0].sections[0].entries, entries);
});

test('goal and category groups show prerequisites in schedule order even when the dependent has higher priority', () => {
  const predecessor = { id: 'before', title: 'Before', priority: 4, categoryId: 'type', goalId: 'goal' };
  const dependent = { id: 'after', title: 'After', priority: 1, categoryId: 'type', goalId: 'goal', dependsOn: predecessor.id };
  const entries = [{ task: dependent }, { task: predecessor }];
  const state = { goals: [{ id: 'goal', title: 'Goal' }], categories: [{ id: 'type', title: 'Type' }] };
  const plan = { tasks: { before: { bookings: [{ startsAt: 10 }] }, after: { bookings: [{ startsAt: 20 }] } } };
  for (const mode of ['goals', 'category']) {
    assert.deepEqual(backlogGroups(entries, state, plan, mode)[0].sections[0].entries.map(row => row.task.id), ['before', 'after']);
  }
  assert.equal(backlogGroups(entries, state, plan, 'priority')[0].sections[0].entries[0].task.id, 'after');
});

test('progress counts a shared task once per goal, stage, and page total', () => {
  const goals = [{ id: 4, milestones: [{ id: 8 }, { id: 'next' }, { id: 'empty' }] },
    { id: 'second', milestones: [{ id: 8 }] }];
  const shared = { id: 10, completed: true, goalId: ' 4 ', milestoneId: 8, goalLinks: [
    { goalId: 4, milestoneId: '8' },
    { goalId: 4, milestoneId: 'next' },
    { goalId: 4 },
    { goalId: 'second', milestoneId: 8 },
  ] };
  const tasks = [shared, { ...shared, id: '10' },
    { id: 'partial', minutes: 40, doneMinutes: 10, goalId: 4, milestoneId: 'next' },
    { id: 'missing-stage', minutes: 20, goalId: 4, milestoneId: 'deleted' },
    { id: 'missing-goal', minutes: 30, goalId: 'deleted' },
    { id: 'unlinked-done', minutes: 30, completed: true }];
  const totals = taskProgressTotals(tasks, goals);
  assert.deepEqual(totals.overall, { completed: 2, total: 5, recurring: 0 });
  assert.deepEqual(totals.unlinked, { completed: 1, total: 2, recurring: 0 });
  assert.deepEqual(totals.goals['4'], { completed: 1, total: 3, recurring: 0, stages: {
    '8': { completed: 1, total: 1, recurring: 0 },
    next: { completed: 1, total: 2, recurring: 0 },
    empty: { completed: 0, total: 0, recurring: 0 },
  } });
  assert.deepEqual(totals.goals.second, { completed: 1, total: 1, recurring: 0, stages: {
    '8': { completed: 1, total: 1, recurring: 0 },
  } });
});

test('progress uses persisted completion and keeps unfinished series outside finite totals', () => {
  const goals = [{ id: 'work', milestones: [{ id: 'stage' }] }];
  const repeat = { days: [0], from: '2025-01-05', until: '2025-01-12' };
  const tasks = [
    { id: 'explicit', completed: true, minutes: 0 },
    { id: 'legacy', minutes: '20', doneMinutes: '20' },
    { id: 'zero', minutes: 0, doneMinutes: 0 },
    { id: 'invalid-duration', minutes: Infinity, doneMinutes: Infinity },
    { id: 'past-due', minutes: 30, due: '2025-01-12' },
    { id: 'completed-series', minutes: 30, completed: true, repeat },
    { id: 'open-series', minutes: 30, doneMinutes: 30, repeat: { days: [1] }, goalId: 'work', milestoneId: 'stage' },
    { id: 'expired-series', minutes: 30, repeat, occurrenceProgress: {
      '2025-01-05': { doneMinutes: 30, completedDay: '2025-01-05' },
    } },
  ];
  const totals = taskProgressTotals(tasks, goals);
  assert.deepEqual(totals.overall, { completed: 3, total: 6, recurring: 2 });
  assert.deepEqual(totals.unlinked, { completed: 3, total: 6, recurring: 1 });
  assert.deepEqual(totals.goals.work, { completed: 0, total: 0, recurring: 1, stages: {
    stage: { completed: 0, total: 0, recurring: 1 },
  } });
});

test('unfinished series stop counting after their earliest valid deadline', () => {
  const today = '2026-03-02';
  const yesterday = '2026-03-01';
  const tomorrow = '2026-03-03';
  const goals = [
    { id: 'expired', due: yesterday },
    { id: 'current', due: tomorrow, milestones: [{ id: 'last-day', due: today }, { id: 'expired-stage', due: yesterday }] },
  ];
  const task = (id, fields) => ({ id, title: id, minutes: 15, repeat: { days: [1] }, ...fields });
  const tasks = [
    task('past-repeat', { repeat: { days: [1], until: yesterday }, due: tomorrow }),
    task('past-due', { repeat: { days: [1], until: tomorrow }, due: yesterday }),
    task('past-goal', { goalId: 'expired', due: tomorrow }),
    task('past-stage', { goalId: 'current', goalLinks: [{ goalId: 'current', milestoneId: 'expired-stage' }] }),
    task('last-repeat', { repeat: { days: [1], until: today } }),
    task('last-stage', { goalId: 'current', milestoneId: 'last-day' }),
    task('future-due', { due: tomorrow }),
    task('invalid-due', { due: '2026-02-30' }),
    task('finished', { completed: true, goalId: 'expired', due: yesterday }),
  ];
  const snapshot = structuredClone({ tasks, goals });
  const totals = taskProgressTotals(tasks, goals, today);
  assert.deepEqual(totals.overall, { completed: 1, total: 1, recurring: 4 });
  assert.deepEqual(totals.unlinked, { completed: 0, total: 0, recurring: 3 });
  assert.deepEqual(totals.goals.expired, { completed: 1, total: 1, recurring: 0, stages: {} });
  assert.deepEqual(totals.goals.current, { completed: 0, total: 0, recurring: 1, stages: {
    'last-day': { completed: 0, total: 0, recurring: 1 },
    'expired-stage': { completed: 0, total: 0, recurring: 0 },
  } });
  assert.deepEqual(taskProgressTotals(tasks, goals, tomorrow).overall, { completed: 1, total: 1, recurring: 2 });
  assert.deepEqual({ tasks, goals }, snapshot);

  const historical = [{ task: tasks[3], completion: { occurrenceDay: yesterday, day: yesterday } }];
  const groups = backlogGroups(historical, { goals, categories: [] }, { tasks: {} }, 'goals');
  assert.deepEqual(groups[0].sections[0].entries, historical);
});
