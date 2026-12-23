import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyEngagement, engagementWeek } from '../src/engagement.mjs';
import { recordHabit, recordQuran, recordTraining, saveExercise, saveHabit, saveQuranTrack, saveTrainingSettings } from '../src/routines.mjs';
import { recordTaskHabit } from '../src/task-habits.mjs';

const saturday = '2026-11-21';
const sunday = '2026-11-22';
const monday = '2026-11-23';
const tuesday = '2026-11-24';
const all = ['quran', 'training', 'habits', 'finance'];
const domain = (state, name, today, plan) => dailyEngagement(state, plan, today).find(row => row.kind === name);
const progression = (state, today, plan) => Object.fromEntries(engagementWeek(state, plan, today).map(row => [row.kind, row]));

test('a fresh state never manufactures progress or turns enabled empty modules into quotas', () => {
  const onlyTasks = dailyEngagement({}, undefined, saturday);
  assert.deepEqual(onlyTasks.map(row => row.kind), ['tasks']);
  const rows = dailyEngagement({ modules: all }, undefined, saturday);
  assert.equal(rows.length, 5);
  assert.ok(rows.every(row => row.done === 0 && row.total === null));
  assert.equal(rows.find(row => row.kind === 'finance').status, 'unplanned');
  assert.match(rows.find(row => row.kind === 'finance').message, /مراجعة/);
});

test('tasks count same-day verified work, release completed bookings and preserve a chosen small step', () => {
  const tasks = [{ id: 'planned', title: 'البحث', minutes: 90, doneMinutes: 0, minimumMinutes: 15 },
    { id: 'finished', minutes: 50, doneMinutes: 50, completed: true, completedDay: saturday,
      progressDay: saturday, progressLog: [{ day: saturday, minutes: 10 }, { day: '2026-11-20', minutes: 40 }] }];
  const plan = { days: [{ date: saturday, bookings: [{ taskId: 'planned' }, { taskId: 'planned' }] }] };
  const day = domain({ tasks }, 'tasks', saturday, plan);
  assert.equal(day.total, 2);
  assert.equal(day.done, 1);
  assert.equal(day.status, 'partial');
  assert.equal(day.minutes, 10);
  assert.match(day.message, /١٠ د/);
  const next = domain({ tasks: tasks.slice(0, 1) }, 'tasks', saturday, plan);
  assert.match(next.message, /١٥ د/);
  assert.equal(next.done, 0);
});

test('an undated completed legacy task and unconfirmed work never appear as today’s accomplishment', () => {
  const tasks = [{ id: 'unknown', completed: true, doneMinutes: 90 }, { id: 'old', doneMinutes: 60, progressDay: saturday }];
  const row = domain({ tasks }, 'tasks', saturday);
  assert.equal(row.done, 0);
  assert.equal(row.status, 'partial');
  assert.equal(row.minutes, undefined);
  const before = progression({ tasks, settings: { weekStart: 6 } }, saturday).tasks;
  assert.equal(before.activeDays, 1);
  assert.ok(before.days[0].worked);
  const after = progression({ tasks: tasks.slice(0, 1), settings: { weekStart: 6 } }, saturday).tasks;
  assert.equal(after.activeDays, 0);
});

test('Quran displays only verses confirmed for the saved day, including completed short ranges', () => {
  const blank = saveQuranTrack({}, { id: 'reading', startsOn: saturday, days: [6, 0, 1], anchor: '07:00',
    amount: 6, minutes: 15, surah: 2, verse: 1, lastSurah: 2, lastVerse: 3 });
  const state = quran => ({ modules: all, routines: { quran } });
  const before = domain(state(blank), 'quran', saturday);
  assert.deepEqual([before.total, before.done, before.status], [3, 0, 'planned']);
  const partial = recordQuran(blank, { id: 'reading', day: saturday, today: saturday, end: { surah: 2, verse: 2 } });
  const partialRow = domain(state(partial), 'quran', saturday);
  assert.deepEqual([partialRow.done, partialRow.total, domain(state(partial), 'quran', sunday).done], [2, 3, 0]);
  const final = recordQuran(partial, { id: 'reading', day: saturday, today: saturday, amount: 1 });
  const done = domain(state(final), 'quran', saturday);
  assert.deepEqual([done.done, done.total, done.status], [3, 3, 'done']);
});

test('workout rows show recorded sets and leave a scheduled rest day neutral', () => {
  let training = saveTrainingSettings({}, { startsOn: saturday, days: [6, 1], anchor: '18:00', minutes: 40, deloadEvery: 0, restDays: 1 });
  training = saveExercise(training, { id: 'test', name: 'تمرين', sets: 3, reps: 7, kg: null, days: [] });
  const state = { modules: all, routines: { training } };
  const rest = domain(state, 'training', sunday);
  assert.equal(rest.status, 'rest');
  assert.equal(rest.total, null);
  training = recordTraining(training, { today: saturday, day: saturday, actual: { test: { performed: 1 } } });
  const actual = domain({ ...state, routines: { training } }, 'training', saturday);
  assert.deepEqual([actual.done, actual.total, actual.status], [1, 3, 'partial']);
  const week = progression({ ...state, routines: { training }, settings: { weekStart: 6 } }, monday).training;
  assert.equal(week.activeDays, 1);
  assert.equal(week.days[0].done, 1);
  assert.equal(week.days[1].worked, false);
});

test('mixed habits use separate measurements and count only reached daily targets', () => {
  const model = { startsOn: saturday, days: [6, 0, 1], anchor: null, kind: 'build' };
  let habits = saveHabit({}, { ...model, id: 'walk', name: 'المشي', unit: 'minutes', target: 20 }, saturday);
  habits = saveHabit(habits, { ...model, id: 'count', name: 'قراءة', unit: 'count', target: 3 }, saturday);
  habits = recordHabit(habits, { id: 'walk', day: saturday, today: saturday, type: 'add', amount: 12 });
  habits = recordHabit(habits, { id: 'count', day: saturday, today: saturday, type: 'add', amount: 3 });
  const state = { modules: all, routines: { habits }, settings: { weekStart: 6 } };
  const row = domain(state, 'habits', saturday);
  assert.equal(row.done, 1);
  assert.equal(row.total, 2);
  assert.deepEqual(row.measures.map(item => [item.unit, item.done, item.total]), [['minutes', 12, 20], ['count', 3, 3]]);
  assert.match(row.message, /١٢ من ٢٠ د/);
  assert.equal(progression(state, sunday).habits.activeDays, 1);
});

test('a recurring task habit contributes to habits without counting again as task activity', () => {
  const goals = [{ id: 'goal', milestones: [{ id: 'stage' }] }];
  const habit = { id: 'habit', title: 'المشي', goalId: 'goal', milestoneId: 'stage', minutes: 30,
    repeat: { days: [6], from: saturday }, habit: { unit: 'minutes', target: 20 } };
  const record = (task, amount) => recordTaskHabit(task, { day: saturday, today: saturday, type: 'add', amount, goals });
  const state = task => ({ modules: all, settings: { weekStart: 6 }, goals, tasks: [task] });
  const plan = { days: [{ date: saturday, bookings: [{ taskId: 'habit', occurrenceDay: saturday }] }] };
  const partial = record(habit, 8);
  assert.equal(domain(state(partial), 'habits', saturday, plan).target, `habit~${saturday}`);
  assert.equal(domain(state(partial), 'tasks', saturday, plan).total, null);
  const done = state(record(partial, 12));
  assert.equal(domain(done, 'habits', saturday, plan).done, 1);
  assert.equal(domain(done, 'tasks', saturday, plan).done, 0);
  assert.equal(progression(done, saturday, plan).habits.activeDays, 1);
  assert.equal(progression(done, saturday, plan).tasks.activeDays, 0);
});

test('finance recognizes documentation and a voluntary non-spending review with no quota', () => {
  const finance = { transactions: [{ date: saturday, amount: 5000 }], payments: [{ date: saturday, amount: 8000 }], reviewedDays: [sunday],
    debts: [{ opened: saturday, due: monday }] };
  const state = { modules: ['finance'], settings: { weekStart: 6 }, finance };
  assert.deepEqual(['done','total','unit','reviewed'].map(key => domain(state, 'finance', saturday)[key]), [2, null, 'عملية', false]);
  assert.deepEqual(['done','total','unit','reviewed'].map(key => domain(state, 'finance', sunday)[key]), [1, null, 'مراجعة', true]);
  assert.equal(domain(state, 'finance', monday).done, 0);
  assert.equal(progression(state, monday).finance.activeDays, 2);
});

test('consistency uses the selected week boundary and ignores future and planned-only activity', () => {
  const state = { modules: ['finance'], settings: { weekStart: 0 }, tasks: [{ id: 'task', doneMinutes: 15,
    progressLog: [{ day: tuesday, minutes: 15 }] }], finance: { reviewedDays: [saturday, tuesday] } };
  const plan = { days: [{ date: monday, bookings: [{ taskId: 'task' }] }] };
  const week = progression(state, monday, plan);
  assert.equal(week.tasks.days[0].day, sunday);
  assert.equal(week.tasks.days[1].worked, false);
  assert.equal(week.tasks.days[2].done, null);
  assert.equal(week.tasks.activeDays, 0);
  assert.equal(week.finance.activeDays, 0);
});

test('the dashboard counts a reduction only after the user confirms it, including a real zero', () => {
  const draft = { id: 'reduce', name: 'وقت الشاشة', startsOn: saturday, days: [6, 0, 1], anchor: null, unit: 'minutes',
    kind: 'avoid', direction: 'reduce', target: 0, maximum: 10 };
  let habits = saveHabit({}, draft, saturday);
  const state = value => ({ modules: ['habits'], routines: { habits: value }, settings: { weekStart: 6 } });
  assert.equal(domain(state(habits), 'habits', saturday).done, 0);
  habits = recordHabit(habits, { id: draft.id, day: saturday, today: saturday, type: 'confirm' });
  assert.equal(domain(state(habits), 'habits', saturday).done, 1);
  assert.equal(progression(state(habits), saturday).habits.activeDays, 1);
});
