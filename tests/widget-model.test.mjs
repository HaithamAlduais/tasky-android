import assert from 'node:assert/strict';
import test from 'node:test';
import { cityLocation, freshState } from '../src/state.mjs';
import { automaticPrayerMinutes, prayerTimesForDay, timestampForMinute } from '../src/schedule.mjs';
import { ensureQuranPlan, habitProgress, saveExercise, saveHabit, saveQuranTrack, saveTrainingSettings } from '../src/routines.mjs';
import { undoFinanceChange } from '../src/finance-ledger.mjs';
import { applyWidgetAction, buildWidgetSnapshot } from '../src/widget-model.mjs';
import { taskHabitState } from '../src/task-habits.mjs';

const date = '2026-11-23';
const location = cityLocation('riyadh');
const at = (minute, day = date) => new Date(timestampForMinute(day, minute, location.timeZone));
const work = { id: 'work', title: 'العمل', kind: 'work', start: '09:00', end: '11:00', categoryIds: ['work'] };
const task = { id: 'work-task', title: 'مهمة شخصية', categoryId: 'work', minutes: 20, priority: 2 };
const profile = (modules = [], routines = {}, tasks = []) => {
  const base = freshState();
  return { ...base, modules, routines, tasks, categories: [{ id: 'work', title: 'العمل' }],
    settings: { ...base.settings, location, workDays: [1, 2], schedules: { work: [work], rest: [] } } };
};
const widgetAction = (state, area, when, label) => buildWidgetSnapshot(state, when).sections[area].rows
  .flatMap(row => row.actions).find(item => item.label === label);

test('Today logs completion on one scheduled occurrence and advances the current plan', () => {
  const repeat = { ...task, repeat: { days: [1, 2], from: date }, calendarSlot: { day: date, blockId: 'work', start: 540, end: 570, offset: 0 } };
  const next = { ...task, id: 'next-task', title: 'المهمة التالية' };
  const state = profile(['finance'], {}, [repeat, next]);
  const when = at(542);
  const first = buildWidgetSnapshot(state, when).sections.today.rows[0];
  assert.equal(first.title, repeat.title);
  assert.equal(first.privacy, 'private');
  const token = first.actions.find(item => item.label === 'تم').token;
  const result = applyWidgetAction(state, token, when);
  assert.ok(result.changed, result.message);
  assert.equal(result.state.tasks[0].completed, undefined);
  assert.deepEqual(result.state.tasks[0].occurrenceProgress[date], {
    doneMinutes: 20, progressLog: [{ day: date, minutes: 20, categoryId: 'work' }], completedDay: date,
  });
  assert.equal(result.state.finance, state.finance);
  assert.equal(buildWidgetSnapshot(result.state, when).sections.today.rows[0].title, next.title);
  assert.equal(applyWidgetAction(result.state, token, when).changed, false);
  assert.equal(applyWidgetAction(state, token, at(542, '2026-11-24')).changed, false);
});

test('Today starts actual focus and logs only elapsed progress when requested', () => {
  const state = profile([], {}, [task]);
  const when = at(541);
  const start = widgetAction(state, 'today', when, 'ابدأ');
  const running = applyWidgetAction(state, start.token, when);
  assert.ok(running.changed, running.message);
  assert.equal(running.state.activeFocus.startedAt, +when);
  assert.equal(buildWidgetSnapshot(running.state, when).nextBoundary, +at(542));
  const later = at(545);
  const progress = widgetAction(running.state, 'today', later, 'تقدّم');
  const saved = applyWidgetAction(running.state, progress.token, later);
  assert.ok(saved.changed, saved.message);
  assert.equal(saved.state.activeFocus, null);
  assert.equal(saved.state.tasks[0].doneMinutes, 4);
  assert.equal(saved.state.tasks[0].completed, false);
});

test('Today opens the exact habit occurrence, while habit widget counters update just that task', () => {
  const habit = { ...task, repeat: { days: [1, 2], from: date }, goalId: 'goal', milestoneId: 'stage',
    habit: { unit: 'count', target: 2, kind: 'build', direction: 'increase' } };
  const goals = [{ id: 'goal', milestones: [{ id: 'stage' }] }];
  const state = { ...profile(['habits', 'finance'], {}, [habit]), goals };
  const when = at(542);
  const first = buildWidgetSnapshot(state, when).sections.today.rows.find(row => row.title === habit.title);
  assert.deepEqual(first.actions, [{ label: 'سجّل', route: 'tasks', target: `${habit.id}~${date}` }]);
  const tap = widgetAction(state, 'habits', when, '+١');
  const partial = applyWidgetAction(state, tap.token, when);
  assert.ok(partial.changed, partial.message);
  assert.equal(partial.state.tasks[0].occurrenceProgress[date].doneMinutes, 10);
  assert.equal(applyWidgetAction(partial.state, tap.token, when).changed, false);
  const next = widgetAction(partial.state, 'habits', when, '+١');
  const complete = applyWidgetAction(partial.state, next.token, when);
  assert.equal(complete.state.tasks[0].occurrenceProgress[date].completedDay, date);
  const adapter = taskHabitState(complete.state.tasks[0], goals);
  assert.deepEqual(habitProgress(adapter, adapter.items[0], date).entries, [1, 1]);
  assert.equal(complete.state.routines, state.routines);
  assert.equal(complete.state.finance, state.finance);
});

test('Quran uses the existing portion bounds, opens current cursor, and rejects an already logged tap', () => {
  const legacy = saveQuranTrack({}, { id: 'reading', startsOn: date, days: [1], anchor: { prayer: 'dhuhr', offset: -15 },
    amountUnit: 'halfHizb', amount: 1, minutes: 15, surah: 2, verse: 25 });
  const routines = ensureQuranPlan({ quran: legacy }, date);
  const state = profile(['quran'], routines);
  const dhuhr = prayerTimesForDay(date, location).dhuhr;
  const when = at(dhuhr - 10);
  const options = buildWidgetSnapshot(state, when).sections.quran.rows[0].actions;
  assert.deepEqual(options.map(item => item.label), ['الأدنى', 'الهدف', 'الأعلى']);
  const result = applyWidgetAction(state, options[0].token, when);
  assert.ok(result.changed, result.message);
  const saved = result.state.routines.quran;
  assert.ok(saved.tracks[0].cursor > routines.quran.tracks[0].cursor);
  assert.equal(saved.logs[0].credited, saved.logs[0].minimum);
  assert.equal(saved.logs[0].closedWithReading, true);
  assert.equal(applyWidgetAction(result.state, options[0].token, when).changed, false);
});

test('a prayer updates shared worship history and schedules its next switch', () => {
  const state = profile(['worship']);
  const fajr = prayerTimesForDay(date, location).fajr;
  const before = buildWidgetSnapshot(state, at(fajr - 1));
  assert.equal(before.nextBoundary, +at(fajr));
  const when = at(fajr + 1);
  const prayer = applyWidgetAction(state, widgetAction(state, 'worship', when, 'صلّيت').token, when);
  assert.equal(prayer.state.routines.worship.days[date].prayers.fajr, true);
  // No dhikr or dua rows: the widget offers the prayer itself, not texts to read.
  const rows = buildWidgetSnapshot(prayer.state, when).sections.worship.rows;
  assert.ok(!rows.some(row => /دعاء|ذكر/.test(JSON.stringify(row.actions ?? []))));
});

test('widget worship controls expire exactly at the protected prayer boundary', () => {
  const initial = profile(['worship']);
  const state = { ...initial, settings: { ...initial.settings, automaticSchedule: true } };
  const fajr = prayerTimesForDay(date, location).fajr;
  const end = at(fajr + automaticPrayerMinutes.fajr);
  const qiyam = widgetAction(state, 'worship', at(fajr - 1), 'صلّيت');
  assert.ok(qiyam);
  assert.equal(applyWidgetAction(state, qiyam.token, at(fajr)).changed, false);

  const prayer = widgetAction(state, 'worship', at(fajr), 'صلّيت');
  assert.ok(prayer);
  assert.equal(buildWidgetSnapshot(state, at(fajr)).nextBoundary, +end);
  assert.equal(widgetAction(state, 'worship', new Date(+end - 1), 'صلّيت').token, prayer.token);
  const outside = buildWidgetSnapshot(state, end).sections.worship;
  assert.equal(outside.rows[0].title, 'الظهر');
  assert.ok(outside.rows.every(item => item.actions.length === 0));
  const late = applyWidgetAction(state, prayer.token, end);
  assert.equal(late.changed, false);
  assert.equal(late.state, state);
});

test('habit widgets use checkbox, counts and minutes with separate idempotent actions', () => {
  const habits = [['one', 'check', 1], ['two', 'count', 3], ['three', 'minutes', 10]].reduce((state, [id, unit, target]) =>
    saveHabit(state, { id, name: id, unit, target, startsOn: date, days: [1], minutes: 10 }, date), {});
  const when = at(600);
  const first = profile(['habits'], { habits });
  let state = first;
  for (const [id, label, amount] of [['one', 'تم', 1], ['two', '+١', 1], ['three', '+٥ د', 5]]) {
    const row = buildWidgetSnapshot(state, when).sections.habits.rows.find(item => item.title === id);
    assert.equal(row.privacy, 'private');
    const token = row.actions.find(item => item.label === label).token;
    const saved = applyWidgetAction(state, token, when);
    assert.ok(saved.changed, saved.message);
    const { habits: next } = saved.state.routines;
    assert.equal(habitProgress(next, habits.items.find(item => item.id === id), date).total, amount);
    assert.equal(applyWidgetAction(saved.state, token, when).changed, false);
    state = saved.state;
  }
  assert.equal(first.routines.habits.logs?.length ?? 0, 0);
});

test('workout records the dose shown in the private row and refreshes at its rest boundary', () => {
  const training = saveExercise(saveTrainingSettings({}, { mode: 'rolling', startsOn: date, sessionsPer7Days: 3, restDays: 1, deloadEvery: 0, minutes: 35 }),
    { id: 'press', name: 'ضغط', sets: 2, reps: 8, kg: 10, days: [], restSeconds: 45 });
  const state = profile(['training'], { training });
  const when = at(840);
  const workout = buildWidgetSnapshot(state, when).sections.training.rows[0];
  assert.equal(workout.privacy, 'private');
  assert.match(workout.subtitle, /٨.*١٠/);
  const token = workout.actions[0].token;
  const saved = applyWidgetAction(state, token, when);
  assert.ok(saved.changed, saved.message);
  const logged = saved.state.routines.training.logs[0].exercises[0].actualSets[0];
  assert.equal(logged.reps, 8);
  assert.equal(logged.kg, 10);
  assert.equal(buildWidgetSnapshot(saved.state, when).nextBoundary, +when + logged.restAfter * 1000);
  assert.equal(applyWidgetAction(saved.state, token, when).changed, false);
});

test('quick expense keeps previous finances, validates Arabic amount, journals and deduplicates', () => {
  const state = { ...profile(['finance']), finance: { debts: [{ id: 'old', title: 'غير ظاهر في الأداة' }] } };
  const when = at(10);
  const snapshot = JSON.stringify(buildWidgetSnapshot(state, when));
  assert.equal(snapshot.includes('غير ظاهر في الأداة'), false);
  assert.equal(buildWidgetSnapshot(state, when).sections.finance.currency, 'SAR');
  assert.equal(widgetAction(state, 'finance', when, 'إضافة').target, 'quick');
  const expense = { nonce: 'first-tap', currency: 'SAR', amount: '٢٣٫٤٥', title: 'تجريبي', category: 'بقالة', person: 'مشترك' };
  const token = `expense:${JSON.stringify(expense)}`;
  const saved = applyWidgetAction(state, token, when);
  assert.ok(saved.changed, saved.message);
  const finance = saved.state.finance;
  assert.equal(finance.debts, state.finance.debts);
  assert.deepEqual(finance.transactions[0], { id: 'widget-first-tap', kind: 'expense', amount: 2345, title: expense.title,
    currency: 'SAR', category: expense.category, person: expense.person, date, time: '00:10', note: '' });
  assert.deepEqual(finance.categories, [expense.category]);
  assert.deepEqual(finance.people, [expense.person]);
  assert.equal(undoFinanceChange(finance).transactions.length, 0);
  const duplicate = applyWidgetAction(saved.state, token, when);
  assert.equal(duplicate.changed, false);
  assert.equal(duplicate.ok, true);
  const invalid = { ...expense, amount: '0' };
  assert.equal(applyWidgetAction(state, `expense:${JSON.stringify(invalid)}`, when).ok, false);
  const changeCurrency = profile => ({ ...profile, finance: { ...profile.finance, currency: 'USD' } });
  const mismatch = applyWidgetAction(changeCurrency(state), token, when);
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.message, /تغيّرت العملة/);
  assert.equal(mismatch.changed, false);
  const retry = applyWidgetAction(changeCurrency(saved.state), token, when);
  assert.equal(retry.ok, true);
  assert.equal(retry.changed, false);
  assert.equal(retry.state.finance.transactions[0].currency, 'SAR');
});
