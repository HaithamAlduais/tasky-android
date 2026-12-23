import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyFinanceState, saveFinanceDebt, saveFinancePayment, saveFinanceTransaction, setFinanceCurrency } from '../src/finance.mjs';
import { defaultReminderSettings, planReminders, prayerAlarmWindow } from '../src/reminders.mjs';
import { unseenFinanceReminder } from '../src/finance-reminders.mjs';
import { saveFinanceObligation } from '../src/finance-ledger.mjs';
import { ensureQuranPlan, recordHabit, recordQuran, recordTraining, routineBlocks, saveExercise, saveHabit, saveQuranTrack, saveTrainingSettings } from '../src/routines.mjs';
import { buildPlan, defaultSettings, prayerTimesForDay, shiftDate, timestampForMinute } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';
import { recordTaskHabit } from '../src/task-habits.mjs';
import { confirmPrayerLocation, prepareAppAgenda, prepareProfile } from '../src/profile.mjs';

const saturday = '2026-11-21';
const sunday = '2026-11-22';
const monday = '2026-11-23';
const thursday = '2026-11-19';
const zone = 'Asia/Riyadh';
const allDays = [0, 1, 2, 3, 4, 5, 6];
const now = new Date(`${saturday}T07:00:00+03:00`);
const task = (id, minutes, details = {}) => ({ id, title: id, categoryId: 'study', minutes, ...details });
const work = (start = '09:00', end = '12:00') => ({ id: 'work', title: 'عمل الصباح', kind: 'work', start, end, categoryIds: ['study'] });
const recoveryTraining = (extra = {}) => saveTrainingSettings({}, {
  startsOn: thursday, days: [6, 4], anchor: '19:45', minutes: 35, deloadEvery: 4, restDays: 1, ...extra,
});

function makeState(details = {}, blocks = [work()]) {
  return { categories: [{ id: 'study', title: 'الدراسة', days: allDays, split: true, minPart: 10 }], tasks: [], goals: [],
    modules: ['quran', 'training', 'habits', 'finance'], routines: {}, finance: {},
    settings: { ...defaultSettings, timeZone: zone, workDays: allDays, schedules: { work: blocks, rest: [] }, overrides: {} }, ...details };
}

function reminders(state, settings = {}, options = {}) {
  const moment = options.now ?? now;
  const engineState = { ...state, routineBlocks: routineBlocks(state.routines) };
  const from = options.from ?? saturday;
  const plan = options.plan ?? { ...buildPlan(engineState, { from, days: options.days ?? 7, now: moment }),
    skippedRoutineDays: Object.keys(state.settings.overrides).filter(day => state.settings.overrides[day].skipRoutines) };
  return planReminders({ state, plan, now: moment, settings });
}

const debt = (date = saturday) => saveFinanceDebt(setFinanceCurrency(emptyFinanceState, 'SAR'), {
  title: 'أثاث غرفة المعيشة', person: 'شخص تجريبي', note: 'نص خاص', direction: 'payable', amount: '123.45', date: thursday, due: date,
});

test('fresh and empty days produce no reminders or placeholder data', () => {
  assert.deepEqual(planReminders(), []);
  assert.deepEqual(reminders(makeState()), []);
  assert.equal(defaultReminderSettings.showPrivateFinance, false);
  assert.equal(defaultReminderSettings.quietEnabled, true);
});

test('a provisional prayer city sets up the agenda without alarms until confirmed', () => {
  const early = new Date(`${saturday}T01:00:00+03:00`);
  const state = prepareAppAgenda(freshState(), early);
  const options = { days: 2, now: early };
  const preview = reminders(state, {}, options);
  assert.ok(preview.every(item => !item.alarm && item.kind !== 'muhasaba'));
  const location = confirmPrayerLocation(state.settings.location);
  const override = { ...state, settings: { ...state.settings, overrides: { [sunday]: { location } } } };
  const oneDay = reminders(override, {}, options).filter(item => item.alarm);
  assert.deepEqual(oneDay.map(item => item.id), ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map(key => `prayer:${key}:${sunday}`));
  const confirmed = { ...state, settings: { ...state.settings, location } };
  assert.equal(reminders(confirmed, {}, options).filter(item => item.alarm).length, 10);
});

test('the automatic profile ignores legacy notification suppression and opens the specific prayer', () => {
  const state = makeState({ tasks: [task('عمل', 30)] });
  // Saturday is a default rest day; this test is about prayer and task reminders on a working day.
  const prepared = prepareProfile({ ...state, settings: { ...state.settings, location: cityLocation('riyadh'), recoveryDays: [],
    overrides: { [saturday]: { skipRoutines: true } } } }, new Date(`${saturday}T01:00:00+03:00`));
  const rows = reminders(prepared, { tasks: false, muhasaba: false, maxPerDay: 1, quietEnabled: true },
    { days: 1, now: new Date(`${saturday}T01:00:00+03:00`) });
  const prayerTimes = prayerTimesForDay(saturday, prepared.settings.location);
  assert.deepEqual(rows.filter(item => item.alarm).map(item => [item.id, item.kind, item.route, item.target, item.at, item.exact]),
    ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map(prayer => [`prayer:${prayer}:${saturday}`, 'prayer', 'worship', prayer,
      timestampForMinute(saturday, prayerTimes[prayer], zone), true]));
  const accountability = rows.filter(item => item.kind === 'muhasaba');
  assert.equal(accountability.length, 1);
  assert.equal(accountability[0].alarm, undefined);
  assert.ok(accountability[0].at <= rows.find(item => item.target === 'fajr').at - 60 * 60_000);
  assert.equal(rows.some(item => item.id.endsWith(':before')), false);
  assert.ok(rows.some(item => item.target === 'عمل' || item.body.includes('عمل الآن')));
});

test('a low or exhausted spending budget gets one immediate identifier per severity and day', () => {
  const record = (value, id, kind, amount) => saveFinanceTransaction(value, { title: id, kind, amount, currency: 'SAR', date: saturday }, { createId: () => id });
  let finance = setFinanceCurrency(emptyFinanceState, 'SAR');
  finance = record(finance, 'opening', 'income', '300');
  const draft = makeState({ finance });
  const planner = prepareProfile(draft, now);
  const starting = { ...planner, modules: ['finance'] };
  const find = (state, at = now) => reminders(state, { finance: false }, { days: 1, now: at }).find(item => item.kind === 'finance-budget');
  assert.equal(find(starting), undefined);
  const low = { ...starting, finance: record(finance, 'expense', 'expense', '95') };
  const warning = find(low);
  assert.equal(warning.id, `finance-budget:${saturday}:SAR:low`);
  assert.equal(warning.at, +now);
  assert.equal(find(low, new Date(+now + 30_000)).id, warning.id);
  const exhausted = { ...low, finance: record(low.finance, 'expense2', 'expense', '6') };
  assert.equal(find(exhausted).id, `finance-budget:${saturday}:SAR:exhausted`);
  assert.equal(find({ ...planner, modules: planner.modules.filter(key => key !== 'finance'), finance: exhausted.finance }), undefined);
});

test('a task reminder names its actual window, date bound and specific target', () => {
  const state = makeState({ tasks: [task('اختبار العرض', 35, { due: saturday })] });
  const rows = reminders(state, { dailyReview: false });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'task');
  assert.equal(rows[0].title, 'اختبار العرض');
  assert.equal(rows[0].at, Date.parse(`${saturday}T09:00:00+03:00`));
  assert.match(rows[0].body, /09:00–09:35/u);
  assert.match(rows[0].body, /الدراسة.*عمل الصباح.*٣٥.*اليوم/u);
  assert.deepEqual([rows[0].route, rows[0].target], ['tasks', 'اختبار العرض']);
  assert.deepEqual(reminders(state, { dailyReview: false }), rows);
});

test('coincident task and period boundaries produce one notification at their exact start', () => {
  const state = makeState({ tasks: [task('مراجعة المستند', 30)] });
  state.settings.automaticSchedule = true;
  const start = Date.parse(`${saturday}T09:00:00+03:00`);
  const rows = reminders(state, { tasks: false, quietEnabled: true, maxPerDay: 1 }, { days: 1 });
  const scheduled = rows.filter(item => item.exact);
  assert.deepEqual(scheduled.map(item => [item.at, Boolean(item.alarm), item.route, item.target]), [[start, false, 'today', saturday]]);
  assert.match(scheduled[0].body, /عمل الصباح الآن.*مراجعة المستند الآن/u);
  assert.deepEqual(reminders(state, {}, { days: 1, now: `${saturday}T08:58:00+03:00` }).filter(item => item.exact), scheduled);
});

test('legacy period alarm switches have no effect on ordinary notifications or task bookings', () => {
  const morning = work();
  const backup = { ...work('14:00', '14:30'), id: 'backup', title: 'الوقت الاحتياطي', fallback: true };
  const state = makeState({ tasks: [task('مراجعة المستند', 30)] }, [morning, backup]);
  state.settings.automaticSchedule = true;
  const defaultRows = reminders(state, {}, { days: 1 });
  assert.ok(defaultRows.some(row => row.body.includes(morning.title)));
  assert.equal(defaultRows.filter(item => item.title === backup.title).length, 1);
  assert.ok(defaultRows.every(row => !row.alarm));

  const muted = { ...state, settings: { ...state.settings, schedules: { work: [{ ...morning, alarm: false }, backup], rest: [] } } };
  assert.deepEqual(reminders(muted, {}, { days: 1 }), defaultRows);
  assert.deepEqual(buildPlan(muted, { now }).tasks, buildPlan(state, { now }).tasks);

  muted.settings.schedules.work[0] = { ...morning, alarm: true };
  assert.deepEqual(reminders(muted, {}, { days: 1 }), defaultRows);
});

test('a date-specific legacy alarm preference keeps ordinary start notifications on every day', () => {
  const period = work();
  const state = makeState();
  state.settings.automaticSchedule = true;
  state.settings.overrides[saturday] = { blocks: [{ ...period, fallback: true, alarm: false }] };
  const rows = reminders(state, {}, { days: 2 });
  assert.deepEqual(rows.filter(item => item.kind === 'period').map(item => [item.at, Boolean(item.alarm)]),
    [[saturday, '09:00', false], [sunday, '09:00', false]]
      .map(([date, time, alarm]) => [Date.parse(`${date}T${time}:00+03:00`), alarm]));
});

test('prayers stay separate from coincident ordinary notices and remain in the active playback window', () => {
  const state = makeState({ modules: ['worship'] });
  state.settings.automaticSchedule = true;
  const start = Date.parse(`${saturday}T09:00:00+03:00`);
  const plan = { today: saturday, tasks: {}, days: [{ date: saturday, timeZone: zone, prayers: { dhuhr: 540, sunrise: 450 }, blocks: [
    { id: 'work', title: 'عمل الصباح', start: 540, end: 600, kind: 'work' },
  ] }] };
  const rows = reminders(state, {}, { plan });
  assert.deepEqual(rows.map(item => [item.at, item.kind, Boolean(item.alarm), item.target]), [
    [start, 'period', false, saturday], [start, 'prayer', true, 'dhuhr'],
  ]);
  assert.deepEqual(reminders(state, {}, { plan, now: start + prayerAlarmWindow - 1 }), [rows[1]]);
  assert.deepEqual(reminders(state, {}, { plan, now: start + prayerAlarmWindow }), []);
});

test('only the new future time is queued after rescheduling, including tasks with the old alarm flag off', () => {
  const state = makeState({ tasks: [task('أولًا', 30, { priority: 1 }), task('الموعد', 25, { priority: 2 })] });
  state.settings.automaticSchedule = true;
  const future = profile => reminders(profile, {}, { days: 1 }).filter(item => item.target === 'الموعد');
  const unchanged = structuredClone(state);
  const old = future(state);
  assert.deepEqual(old.map(item => item.at), [Date.parse(`${saturday}T09:30:00+03:00`)]);
  assert.deepEqual(state, unchanged);
  const moved = { ...state, tasks: [{ ...state.tasks[0], minutes: 40 }, state.tasks[1]] };
  const next = future(moved);
  assert.deepEqual(next.map(item => item.at), [Date.parse(`${saturday}T09:40:00+03:00`)]);
  assert.ok(next.every(item => old.every(previous => item.id !== previous.id)));
  const optedOut = { ...moved, tasks: [moved.tasks[0], { ...state.tasks[1], alarm: false }] };
  assert.deepEqual(future(optedOut), next);
  assert.ok(reminders(optedOut, {}, { days: 1 }).every(item => !item.alarm));
});

test('starts on both sides of midnight stay separate and synthetic time is silent', () => {
  const state = makeState();
  state.settings.automaticSchedule = true;
  const real = (id, title, start, end) => ({ id, title, start, end, anchorStart: start, kind: 'work' });
  const plan = { today: saturday, tasks: {}, days: [
    { date: saturday, timeZone: zone, blocks: [real('last', 'نهاية اليوم', 1438, 1440)] },
    { date: sunday, timeZone: zone, blocks: [real('first', 'بعد منتصف الليل', 3, 23),
      { ...real('synthetic', 'وقت متاح', 23, 55), kind: 'free', general: true }] },
  ] };
  const rows = reminders(state, {}, { plan, now: `${saturday}T23:57:00+03:00` });
  assert.deepEqual(rows.map(item => [item.title, Boolean(item.alarm), item.target, item.at]), [
    ['نهاية اليوم', false, saturday, Date.parse(`${saturday}T23:58:00+03:00`)],
    ['بعد منتصف الليل', false, sunday, Date.parse(`${sunday}T00:03:00+03:00`)],
  ]);
  assert.ok(rows.every(item => item.exact && !item.body.includes('وقت متاح')));
});

test('split urgent bookings and continuous midnight blocks notify only at their start', () => {
  const urgent = task('جلسة طويلة', 80, { priority: 3, urgentSlot: { day: saturday, start: 1420 } });
  const state = makeState({ tasks: [urgent] }, [work('23:45', '01:15')]);
  state.settings.automaticSchedule = true;
  const rows = reminders(state, {}, { days: 2, now: `${saturday}T23:20:00+03:00` });
  const sessions = rows.filter(item => item.target === urgent.id || item.body.includes(urgent.title));
  assert.deepEqual(sessions.map(item => [item.title, item.at, item.alarm]), [[urgent.title, Date.parse(`${saturday}T23:40:00+03:00`), undefined]]);
  assert.ok(rows.some(item => item.at === Date.parse(`${saturday}T23:45:00+03:00`) && item.title === 'عمل الصباح' && !item.alarm));
  const reopened = reminders(state, {}, { days: 1, from: sunday, now: `${sunday}T00:01:00+03:00` });
  assert.equal(reopened.some(item => item.target === urgent.id), false);
  assert.ok(reopened.every(item => item.at > Date.parse(`${sunday}T00:01:00+03:00`)));
});

test('adjacent ordinary slices are one task session while a later restart has its own notification', () => {
  const entry = task('جزء على فترتين', 45);
  const state = makeState({ tasks: [entry] }, [work('09:00', '09:20'),
    { ...work('09:20', '09:35'), id: 'adjacent', title: 'متابعة الفترة' },
    { ...work('11:00', '11:30'), id: 'restart', title: 'الفترة الثانية' }]);
  state.settings.automaticSchedule = true;
  const scheduled = reminders(state, {}, { days: 1 }).filter(item => item.target === entry.id || item.body.includes(entry.title));
  const times = ['09:00', '11:00'].map(time => Date.parse(`${saturday}T${time}:00+03:00`));
  assert.deepEqual(scheduled.map(item => item.at), times);
  const after = reminders(state, {}, { days: 1, now: `${saturday}T09:12:30+03:00` });
  assert.ok(after.every(item => item.at !== Date.parse(`${saturday}T09:13:00+03:00`)), 'Rolling the first open slot is not a new start');
});

test('separated full-period reservations each alert, while adjacent periods continue one session', () => {
  const blocks = [work('09:00', '09:20'),
    { ...work('09:20', '09:35'), id: 'adjacent', title: 'متابعة الفترة' },
    { ...work('11:00', '11:45'), id: 'restart', title: 'الفترة الثانية' }];
  const reservation = task('التحضير على فترات', 80, { priority: 3, urgentSlot: { day: saturday, start: 540, periods: [
    { blockId: 'work', start: 540, end: 560 }, { blockId: 'adjacent', start: 560, end: 575 }, { blockId: 'restart', start: 660, end: 705 },
  ] } });
  const state = makeState({ tasks: [reservation] }, blocks);
  const taskRows = list => list.filter(item => ['task', 'period'].includes(item.kind) &&
    (item.target === reservation.id || item.body.includes(reservation.title)));
  const expected = times => times.map(time => Date.parse(`${saturday}T${time}:00+03:00`));
  const standard = taskRows(reminders(state, { dailyReview: false }, { days: 1 }));
  assert.deepEqual(standard.map(item => item.at), expected(['09:00', '11:00']));
  assert.match(standard[0].body, /09:00–09:35/u);
  assert.match(standard[1].body, /11:00–11:45/u);
  state.settings.automaticSchedule = true;
  const scheduled = taskRows(reminders(state, {}, { days: 1 }));
  assert.deepEqual(scheduled.map(item => item.at), expected(['09:00', '11:00']));
  const between = taskRows(reminders(state, {}, { days: 1, now: `${saturday}T10:00:00+03:00` }));
  assert.deepEqual(between.map(item => item.at), expected(['11:00']));
});

test('the start notification honors the new time-zone offset after a daylight saving jump', () => {
  const day = '2026-03-08';
  const state = makeState({}, [work('03:00', '03:30')]);
  state.settings.automaticSchedule = true;
  state.settings.timeZone = 'America/New_York';
  const rows = reminders(state, {}, { from: day, days: 1, now: `${day}T01:45:00-05:00` }).filter(item => item.kind === 'period');
  assert.deepEqual(rows.map(item => [item.at, Boolean(item.alarm)]), [
    [Date.parse(`${day}T03:00:00-04:00`), false],
  ]);
});

test('a partial reminder forecast respects the saved timezone near local midnight', () => {
  const state = makeState();
  state.settings.automaticSchedule = true;
  state.settings.timeZone = 'America/New_York';
  const plan = { tasks: {}, days: [{ date: saturday, timeZone: state.settings.timeZone, blocks: [
    { id: 'late', title: 'موعد المساء', start: 1380, end: 1410, kind: 'work' },
  ] }] };
  const rows = reminders(state, {}, { plan, now: `${sunday}T03:40:00Z` });
  assert.deepEqual(rows.map(row => [row.at, row.target]), [
    [Date.parse(`${sunday}T04:00:00Z`), saturday],
  ]);
});

test('automatic task habits notify once per occurrence and respect a routine skip', () => {
  const goals = [{ id: 'goal', milestones: [{ id: 'stage' }] }];
  const habit = task('القراءة اليومية', 20, { goalId: 'goal', milestoneId: 'stage', repeat: { days: [6], from: saturday },
    habit: { unit: 'minutes', target: 20, kind: 'build' } });
  const state = makeState({ tasks: [habit], goals });
  state.settings.automaticSchedule = true;
  const alerts = profile => reminders(profile, {}, { days: 1 }).filter(item => item.exact);
  const rows = alerts(state);
  assert.equal(rows.length, 1);
  assert.ok(rows.every(item => !item.alarm && item.body.includes(habit.title)));
  const optedOut = { ...state, tasks: [{ ...habit, alarm: false }] };
  assert.deepEqual(alerts(optedOut), rows);
  state.settings.overrides[saturday] = { skipRoutines: true };
  assert.ok(alerts(state).every(item => !item.body.includes(habit.title)));
});

test('a task habit whose earlier slot passed still gets a notice for the next viable slot', () => {
  const habit = task('habit-retry', 30, { goalId: 'goal', milestoneId: 'stage', repeat: { days: [6], from: saturday },
    habit: { unit: 'minutes', target: 30, kind: 'build' } });
  const state = makeState({ tasks: [habit], goals: [{ id: 'goal', milestones: [{ id: 'stage' }] }] });
  state.settings.automaticSchedule = true;
  const part = (start, end) => ({ ...deadlineBooking(saturday, start, end - start),
    taskId: habit.id, occurrenceDay: saturday, minutes: end - start });
  const parts = [part(360, 375), part(540, 555), part(720, 735)];
  const plan = { today: saturday, days: [{ date: saturday, timeZone: zone, blocks: [], bookings: parts }],
    tasks: { [habit.id]: { occurrences: { [saturday]: { bookings: parts } } } } };
  const rows = reminders(state, {}, { plan }).filter(row => row.kind === 'habit');
  assert.deepEqual(rows.map(item => [item.at, Boolean(item.alarm), item.target]), [
    [Date.parse(`${saturday}T09:00:00+03:00`), false, `${habit.id}~${saturday}`],
  ]);
});

test('a running focus timer ends with an exact notice that opens the active task', () => {
  const state = makeState({ tasks: [task('focus-exact', 45, { alarm: false })] });
  state.settings.automaticSchedule = true;
  const startedAt = Date.parse(`${saturday}T06:45:00+03:00`);
  const dueAt = Date.parse(`${saturday}T07:30:00+03:00`);
  state.activeFocus = { taskId: 'focus-exact', startedAt, dueAt };
  const alert = reminders(state, {}, { days: 1 }).find(item => item.kind === 'focus');
  assert.deepEqual([alert.at, alert.exact, alert.alarm, alert.route, alert.target], [dueAt, true, undefined, 'tasks', 'focus-exact']);
  assert.ok(reminders(state, {}, { days: 1, now: dueAt + 1 }).every(item => item.kind !== 'focus'));
});

test('complete tasks drop their individual and daily reminders', () => {
  const state = makeState({ tasks: [task('تم', 60, { doneMinutes: 60 }), task('تم ٢', 30, { completed: true })] });
  assert.deepEqual(reminders(state), []);
});

test('recurring task habits notify once at their booking, using habit settings and the dated target', () => {
  const goals = [{ id: 'goal', milestones: [{ id: 'stage' }] }];
  const habit = task('habit task', 80, { goalId: 'goal', milestoneId: 'stage', repeat: { days: [6], from: saturday, until: saturday },
    habit: { unit: 'minutes', target: 30, kind: 'build' } });
  const options = { goals, day: saturday, today: saturday };
  const partial = recordTaskHabit(habit, { ...options, type: 'add', amount: 10 });
  const make = entry => makeState({ tasks: [entry], goals }, [work('09:00', '09:30'), { ...work('10:00', '10:40'), id: 'late' }]);
  const settings = { tasks: false, dailyReview: false };
  const alerts = reminders(make(partial), settings);
  assert.equal(alerts.length, 1);
  assert.deepEqual([alerts[0].kind, alerts[0].route, alerts[0].target], ['habit', 'tasks', `${habit.id}~${saturday}`]);
  assert.equal(alerts[0].at, Date.parse(`${saturday}T09:00:00+03:00`));
  assert.match(alerts[0].body, /١٠ من ٣٠ دقيقة/);
  assert.deepEqual(reminders(make(partial), { ...settings, tasks: true, habits: false }), []);
  assert.deepEqual(reminders(make(recordTaskHabit(partial, { ...options, type: 'rest' })), settings), []);
  assert.deepEqual(reminders(make(recordTaskHabit(partial, { ...options, type: 'add', amount: 20 })), settings), []);
});

test('elapsed event boundaries cannot generate new past notifications', () => {
  const state = makeState({ tasks: [task('قديم', 30, { due: saturday })] });
  const initial = buildPlan(state, { from: saturday, now, days: 2 });
  const rows = reminders(state, { dailyReview: false }, { plan: initial, now: `${saturday}T09:00:01+03:00` });
  assert.deepEqual(rows, []);
});

test('cross-midnight quiet filters evening and dawn, and may be explicitly disabled', () => {
  const state = makeState({ tasks: [task('متأخر', 20, { earliest: saturday, due: saturday }), task('مبكر', 20, { earliest: sunday, due: sunday })] }, []);
  state.settings.overrides = {
    [saturday]: { blocks: [work('23:05', '23:40')] },
    [sunday]: { blocks: [work('05:20', '05:55')] },
  };
  assert.deepEqual(reminders(state, { dailyReview: false }), []);
  assert.deepEqual(reminders(state, { dailyReview: false, quietEnabled: false }).map(item => item.target), ['متأخر', 'مبكر']);
});

test('an explicit urgent appointment uses one reminder for all parts and respects user quiet hours', () => {
  const urgent = task('موعد عاجل', 45, { priority: 3, urgentSlot: { day: saturday, start: 1430 } });
  const sleep = { id: 'sleep', title: 'نوم', kind: 'sleep', start: '22:00', end: '08:00' };
  const state = makeState({ tasks: [urgent] }, [sleep]);
  const preferences = { dailyReview: false, quietEnabled: false };
  const rows = reminders(state, preferences);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].at, Date.parse(`${saturday}T23:50:00+03:00`));
  assert.match(rows[0].body, /23:50–00:35.*٤٥/u);
  assert.equal(rows[0].target, urgent.id);
  assert.deepEqual(reminders(state, { ...preferences, quietEnabled: true }), []);
  assert.deepEqual(reminders(state, preferences, { now: `${sunday}T00:05:00+03:00`, from: sunday }), []);
});

test('one-time financial summaries move to a valid time outside projected sleep and silence', () => {
  const sleep = { id: 'sleep', title: 'نوم', kind: 'sleep', start: '22:00', end: '08:00' };
  const state = makeState({ finance: debt() }, [work(), sleep]);
  const rows = reminders(state, { financeTime: '06:30', dailyReview: false }, { now: `${saturday}T06:00:00+03:00` });
  assert.equal(rows[0].at, Date.parse(`${saturday}T08:00:00+03:00`));
  assert.equal(rows[0].kind, 'finance');
  const deferred = reminders(state, { financeTime: '23:20', dailyReview: false }).filter(item => item.kind === 'finance');
  assert.equal(deferred.length, 1);
  assert.equal(deferred[0].at, Date.parse(sunday + 'T08:00:00+03:00'));
  assert.deepEqual(deferred[0].financeDueDates, [saturday]);
});

test('finance review crosses protected prayer and family slots without altering bills or bank evidence', () => {
  let finance = debt();
  finance = saveFinanceObligation(finance, { title: 'فاتورة اختبار', kind: 'expense', amount: '24.00', nextDate: sunday });
  const state = makeState({ finance, bank: { items: [{ id: 'synthetic-bank-item' }] } });
  const before = structuredClone(state);
  const plan = { today: saturday, tasks: {}, days: [
    { date: saturday, timeZone: zone, blocks: [{ kind: 'family', start: 540, end: 1440 }] },
    { date: sunday, timeZone: zone, blocks: [{ kind: 'prayer', start: 540, end: 570 }, { kind: 'family', start: 570, end: 630 }] },
  ] };
  const result = reminders(state, { dailyReview: true }, { plan });
  assert.equal(result.length, 1);
  const alert = result[0];
  assert.equal(alert.kind, 'finance');
  assert.equal(alert.at, Date.parse(sunday + 'T10:30:00+03:00'));
  assert.equal(alert.target, 'due');
  assert.deepEqual(alert.financeDueDates, [saturday, sunday]);
  assert.equal(unseenFinanceReminder(alert, () => true), null);
  const newDue = unseenFinanceReminder(alert, date => date === saturday);
  assert.deepEqual(newDue.financeDueDates, [sunday]);
  assert.doesNotMatch(newDue.body, /فاتورة اختبار|أثاث غرفة المعيشة/u);
  assert.deepEqual(state, before);
});

test('an open app gets a bounded catch-up opportunity with the original receipt key', () => {
  const state = makeState({ finance: debt() });
  const late = { now: saturday + 'T09:07:00+03:00' };
  const alert = reminders(state, {}, late).filter(item => item.kind === 'finance');
  assert.equal(alert.length, 1);
  assert.equal(alert[0].at, Date.parse(saturday + 'T09:15:00+03:00'));
  assert.deepEqual(alert[0].financeDueDates, [saturday]);
  const after = reminders(state, {}, { ...late, now: saturday + 'T09:15:20+03:00' }).find(item => item.kind === 'finance');
  assert.equal(after.at, alert[0].at, 'Leave the active forecast in place during delivery grace');
  assert.deepEqual(reminders(state, {}, { from: monday, now: monday + 'T08:00:00+03:00' }), []);
});

test('finance private mode excludes titles, people, notes, amounts and record identifiers', () => {
  const finance = debt(sunday);
  const state = makeState({ finance });
  const rows = reminders(state, { dailyReview: false });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].route, 'finance');
  assert.equal(rows[0].target, 'due');
  assert.ok(!JSON.stringify(rows).includes(finance.debts[0].id));
  assert.doesNotMatch(rows[0].body, /أثاث|شخص تجريبي|نص خاص|١٢٣|123/u);
  assert.match(reminders(state, { showPrivateFinance: true, dailyReview: false })[0].body, /أثاث.*(?:١٢٣|123)/u);
  const paid = saveFinancePayment(finance, { debtId: finance.debts[0].id, amount: '123.45', date: saturday });
  assert.deepEqual(reminders({ ...state, finance: paid }), []);
});

test('a partially checked Quran reminder gives confirmed remaining amount and next verse', () => {
  let quran = saveQuranTrack({}, { id: 'reading', startsOn: saturday, days: [6], anchor: '08:00', amount: 5, minutes: 12, surah: 2, verse: 4 });
  quran = recordQuran(quran, { id: 'reading', day: saturday, today: saturday, amount: 2 });
  const state = makeState({ routines: { quran } });
  const before = JSON.stringify(state);
  const row = reminders(state, { dailyReview: false })[0];
  assert.equal(row.route, 'quran');
  assert.match(row.body, /٣.*البقرة.*٦/u);
  assert.equal(row.target, undefined);
  assert.equal(JSON.stringify(state), before, 'Forecast must not credit recitation or adjust stored position');
  const done = recordQuran(quran, { id: 'reading', day: saturday, today: saturday, amount: 3 });
  assert.ok(reminders({ ...state, routines: { quran: done } }).every(item => item.at > Date.parse(`${saturday}T23:59:00+03:00`)));
});

test('prayer-based Quran reminders name the planned portion and open the exact session', () => {
  const state = makeState({ routines: ensureQuranPlan({}, saturday) });
  state.settings.location = cityLocation('riyadh');
  const rows = reminders(state, { quietEnabled: false, dailyReview: false, maxPerDay: 12 }, { days: 1 }).filter(row => row.kind === 'quran');
  const beforeDhuhr = rows.find(row => row.target === `quran-reading-dhuhr-before~${saturday}`);
  assert.match(beforeDhuhr.title, /قبل الظهر/u);
  assert.match(beforeDhuhr.body, /نصف حزب/u);
  const afterAsr = rows.find(row => row.target === `quran-reading-asr-after~${saturday}`);
  assert.match(afterAsr.title, /بعد العصر/u);
  assert.match(afterAsr.body, /ربع حزب/u);
  const memorizing = rows.find(row => row.target === `quran-memorizing-dhuhr-memorize~${saturday}`);
  assert.match(memorizing.body, /نصف وجه/u);
});

test('past missed Quran and training propose review once without affecting a day explicitly skipped', () => {
  const quran = saveQuranTrack({}, { id: 'memorizing', startsOn: thursday, days: allDays, anchor: '07:45', amount: 3, minutes: 15, surah: 2, verse: 6 });
  const training = saveExercise(recoveryTraining(), { id: 'push-up', name: 'ضغط', sets: 3, reps: 10, kg: 0, days: [] });
  const state = makeState({ routines: { quran, training } });
  state.settings.overrides[saturday] = { skipRoutines: true };
  const rows = reminders(state, { dailyReview: false });
  assert.ok(rows.length > 0);
  assert.ok(!rows.some(item => item.at < Date.parse(`${sunday}T00:00:00+03:00`)));
  assert.equal(rows.filter(item => /الورد السابق/u.test(item.body)).length, 1);
  assert.match(rows.find(item => item.kind === 'quran').body, /التالي.*مراجعة الورد السابق اختيارية/u);
  const nextTraining = rows.find(item => item.kind === 'training');
  assert.equal(nextTraining.route, 'training');
  assert.match(nextTraining.body, /٣.*مراجعة الحصة السابقة اختيارية/u);
  assert.ok(!state.routines.training.logs && !state.routines.quran.logs);
});

test('training with no exercises or a settled day and habit rest days are silent', () => {
  const training = recoveryTraining({ startsOn: saturday, days: [6] });
  let habits = saveHabit({}, { id: 'walking', name: 'مشوار', startsOn: saturday, days: [6], anchor: '10:30', minutes: 20, unit: 'minutes', target: 20 }, saturday);
  habits = recordHabit(habits, { id: 'walking', day: saturday, today: saturday, type: 'rest' });
  assert.deepEqual(reminders(makeState({ routines: { training, habits } })), []);
});

test('recorded skipped and completed workouts both cancel the current workout alert', () => {
  const training = saveExercise(recoveryTraining({ startsOn: saturday, days: [6] }), { id: 'press', name: 'ضغط', sets: 3, reps: 8, kg: 0, days: [] });
  for (const completion of [{ actual: { press: { performed: 3 } } }, { skipped: true }]) {
    const saved = recordTraining(training, { today: saturday, day: saturday, ...completion });
    assert.deepEqual(reminders(makeState({ routines: { training: saved } })), []);
  }
});

test('a forecasted block during sleep is blocked even when quiet hours are off', () => {
  const state = makeState({ tasks: [task('عمل', 30, { due: saturday })] });
  const plan = buildPlan(state, { now, from: saturday, days: 1 });
  plan.days[0].blocks.push({ id: 'sleep-exception', kind: 'sleep', start: 530, end: 600, protected: true });
  assert.deepEqual(reminders(state, { quietEnabled: false, dailyReview: false }, { plan }), []);
});

test('a deadline booking uses borrowed sleep minutes with an ordinary start notice and a named warning', () => {
  const state = makeState({ tasks: [task('تسليم التقرير', 30, { due: saturday, alarm: false })] },
    [{ id: 'nap', title: 'القيلولة', kind: 'sleep', start: '13:00', end: '14:00' }]);
  Object.assign(state.settings, { automaticSchedule: true, flexibleTime: true });
  const rows = reminders(state, {}, { days: 1 });
  const start = rows.find(item => item.at === Date.parse(`${saturday}T13:00:00+03:00`));
  assert.match(start?.body ?? '', /القيلولة الآن.*تسليم التقرير الآن/u);
  assert.equal(start?.alarm, undefined);
  assert.ok(rows.some(item => item.kind === 'deadline' && item.title === 'حُجزت مهمة في فترة «القيلولة»'));
});

test('habit reminders show confirmed progress against the target and respect category opt-outs', () => {
  let habits = saveHabit({}, { id: 'walk', name: 'مشي', startsOn: saturday, days: [6], anchor: '11:30', minutes: 20, unit: 'minutes', target: 20 }, saturday);
  habits = recordHabit(habits, { id: 'walk', day: saturday, today: saturday, type: 'add', amount: 12 });
  const state = makeState({ routines: { habits } });
  const alerts = reminders(state, { dailyReview: false });
  assert.equal(alerts[0].route, 'habits');
  assert.equal(alerts[0].target, `legacy-habit-walk~${saturday}`);
  assert.match(alerts[0].body, /١٢ من ٢٠ دقيقة/u);
  assert.deepEqual(reminders(state, { habits: false }), []);
  assert.deepEqual(reminders({ ...state, modules: [] }), []);
});

test('a simple habit placed after midnight notifies at its actual time and opens the original occurrence', () => {
  const habits = saveHabit({}, { simple: true, id: 'journal', name: 'مذكرات', startsOn: saturday, days: [6],
    periodId: 'work', periodOffset: 45, minutes: 20, unit: 'check' }, saturday);
  const state = makeState({ routines: { habits } }, [work('23:30', '01:30')]);
  const alerts = reminders(state, { quietEnabled: false, dailyReview: false }, { days: 2 });
  assert.deepEqual(alerts.map(({ at, target }) => [at, target]), [[Date.parse(`${sunday}T00:15:00+03:00`), `legacy-habit-journal~${saturday}`]]);
});

test('deadline risk warns the day before with an actionable task and suppresses a redundant review', () => {
  const state = makeState({ tasks: [task('ضيق الوقت', 190, { earliest: sunday, due: sunday }), task('مراجعة قصيرة', 20, { due: saturday })] });
  const rows = reminders(state, { financeTime: '08:45' });
  const risk = rows.find(item => item.kind === 'deadline');
  assert.equal(risk.target, 'ضيق الوقت');
  assert.match(risk.body, /١٠ د.*الأحد/u);
  assert.equal(risk.at, Date.parse(`${saturday}T08:45:00+03:00`));
  assert.ok(!rows.some(item => item.id === `review:${saturday}`));
});

function deadlineBooking(day, start, minutes, kind = 'work') {
  const startsAt = Date.parse(`${day}T00:00:00+03:00`) + start * 60_000;
  return { day, start, end: start + minutes, startsAt, endsAt: startsAt + minutes * 60_000, kind };
}

test('a predicted deadline problem gives one actionable warning 15 minutes before the booking', () => {
  const state = makeState({ tasks: [task('deadline-job', 30, { due: saturday, alarm: false })] });
  state.settings.automaticSchedule = true;
  const plan = { ...buildPlan(state, { now, from: saturday, days: 1 }), deadlineWarnings: [{ taskId: 'deadline-job',
    kind: 'miss-deadline', due: saturday, minutes: 25, booking: deadlineBooking(saturday, 555, 30) }] };
  const initial = reminders(state, {}, { plan });
  const warnings = initial.filter(item => item.kind === 'deadline');
  assert.equal(warnings.length, 1);
  const [warning] = warnings;
  assert.equal(warning.at, Date.parse(`${saturday}T09:00:00+03:00`));
  assert.equal(warning.target, 'deadline-job');
  assert.equal(warning.route, 'tasks');
  assert.equal(warning.exact, true);
  assert.equal(warning.alarm, undefined);
  assert.match(warning.body, /إذا فاتك هذا الحجز، قد ينقصك ٢٥ د/u);
  assert.ok(initial.some(item => item.kind === 'period' && !item.alarm && item.at === warning.at));
  const late = reminders(state, {}, { plan, now: new Date(`${saturday}T09:08:00+03:00`) });
  assert.equal(late.find(item => item.kind === 'deadline')?.id, warning.id);
  assert.equal(late.find(item => item.kind === 'deadline')?.at, warning.at);
  const started = reminders(state, {}, { plan, now: new Date(`${saturday}T09:16:00+03:00`) });
  assert.ok(!started.some(item => item.kind === 'deadline'));
});

test('predicted reserve and overrun warnings explain possibilities without reporting a move', () => {
  const state = makeState({ tasks: [task('reserve-maybe', 40), task('overrun', 20)] });
  const plan = { ...buildPlan(state, { now, from: saturday, days: 2 }), deadlineWarnings: [
    { taskId: 'reserve-maybe', kind: 'miss-reserve', due: sunday, minutes: 15,
      booking: deadlineBooking(saturday, 550, 40), reserve: deadlineBooking(sunday, 1080, 15, 'family') },
    { taskId: 'overrun', kind: 'overrun', due: sunday, minutes: 5, booking: deadlineBooking(sunday, 600, 20) },
  ] };
  const warnings = reminders(state, { dailyReview: false }, { plan }).filter(item => item.kind === 'deadline');
  assert.equal(warnings.length, 2);
  assert.match(warnings.find(item => item.target === 'reserve-maybe').body, /إذا فاتك الحجز، قد تحتاج ١٥ د.*وقت الأسرة/u);
  assert.match(warnings.find(item => item.target === 'overrun').body, /إذا امتدت المهمة.*قبل الأحد/u);
  assert.ok(warnings.every(item => !item.alarm && !item.body.includes('حُجزت')));
});

test('actual family reserve and insufficient capacity have separate actionable copy', () => {
  const state = makeState({ tasks: [task('family-reserve', 30, { due: saturday }), task('deadline-change', 220, { due: saturday })] });
  state.settings.automaticSchedule = true;
  const plan = { ...buildPlan(state, { now, from: saturday, days: 1 }), deadlineWarnings: [
    { taskId: 'family-reserve', kind: 'reserve', due: saturday, minutes: 30, reserve: deadlineBooking(saturday, 1020, 30, 'family') },
    { taskId: 'deadline-change', kind: 'shortfall', due: saturday, minutes: 70 },
  ] };
  const warnings = reminders(state, {}, { plan }).filter(item => item.kind === 'deadline');
  assert.equal(warnings.length, 2);
  assert.match(warnings.find(item => item.target === 'family-reserve').body, /حُجزت ٣٠ د من وقت الأسرة.*17:00/u);
  assert.match(warnings.find(item => item.target === 'deadline-change').body, /ينقصك ٧٠ د.*راجع الموعد النهائي/u);
  assert.ok(warnings.every(item => !item.alarm));
  const shifted = { ...plan, deadlineWarnings: [{ ...plan.deadlineWarnings[0], reserve: deadlineBooking(saturday, 1025, 30, 'family') }] };
  assert.equal(reminders(state, {}, { plan: shifted }).find(item => item.kind === 'deadline' && item.target === 'family-reserve')?.id,
    warnings.find(item => item.target === 'family-reserve').id);
});

test('an inherited deadline moves from a missed-booking prediction to a real family booking and then a shortfall', () => {
  const state = makeState({ tasks: [task('inherited', 30, { goalId: 'target', milestoneId: 'stage' })],
    goals: [{ id: 'target', title: 'المذاكرة', milestones: [{ id: 'stage', title: 'مراجعة الفصل', due: saturday }] }] },
  [work('09:00', '09:30'), { id: 'family', title: 'وقت الأسرة', kind: 'family', start: '19:00', end: '19:30', fallback: true }]);
  Object.assign(state.settings, { automaticSchedule: true, flexibleTime: true });
  const alertAt = time => reminders(state, {}, { days: 1, now: new Date(`${saturday}T${time}:00+03:00`) })
    .find(item => item.kind === 'deadline' && item.target === 'inherited');
  const prediction = alertAt('07:00');
  assert.match(prediction?.body ?? '', /إذا فاتك الحجز.*قد تحتاج.*وقت الأسرة.*موعد مرحلة «مراجعة الفصل»/u);
  assert.equal(prediction?.at, Date.parse(`${saturday}T08:45:00+03:00`));
  const moved = alertAt('09:31');
  assert.match(moved?.body ?? '', /حُجزت ٣٠ د من فترة «وقت الأسرة».*19:00.*موعد مرحلة «مراجعة الفصل»/u);
  const cannotFit = alertAt('19:31');
  assert.match(cannotFit?.body ?? '', /ينقصك ٣٠ د.*موعد مرحلة «مراجعة الفصل».*راجع/u);
});

test('a shortfall from an unfinished prerequisite identifies the predecessor and the inherited goal', () => {
  const state = makeState({ tasks: [task('previous', 20, { title: 'مراجعة الملاحظات' }), task('inherited', 30)] });
  const plan = { ...buildPlan(state, { now, from: saturday, days: 1 }), deadlineWarnings: [{ taskId: 'inherited', kind: 'shortfall',
    due: saturday, minutes: 30, deadlineSource: { kind: 'goal', title: 'إنهاء المذاكرة' }, waitingOn: { taskId: 'previous' } }] };
  const warning = reminders(state, { dailyReview: false }, { plan }).find(item => item.target === 'inherited' && item.kind === 'deadline');
  assert.match(warning?.body ?? '', /موعد هدف «إنهاء المذاكرة».*بانتظار «مراجعة الملاحظات».*راجع حجزها/u);
});

test('duplicate timestamps group safely and the daily cap preserves more important actionable information', () => {
  const state = makeState({ finance: debt(), tasks: Array.from({ length: 7 }, (_, index) => task(`عمل ${index + 1}`, 10, { due: saturday })) });
  const rows = reminders(state, { maxPerDay: 3 });
  assert.equal(rows.length, 3);
  const grouped = rows[0];
  assert.equal(grouped.route, 'today');
  assert.equal(grouped.target, undefined);
  assert.match(grouped.body, /عمل 1.*دفعة مستحقة/u);
  assert.doesNotMatch(grouped.body, /أثاث|شخص|١٢٣/u);
  const tasksOnly = unseenFinanceReminder(grouped, () => true);
  assert.equal(tasksOnly.kind, 'task');
  assert.doesNotMatch(tasksOnly.body, /دفعة مستحقة/u);
  assert.match(tasksOnly.body, /عمل 1/u);
  assert.deepEqual(rows.map(row => row.at).sort((first, second) => first - second), rows.map(row => row.at));
});

test('adaptive review is singular and only added when that day contains unresolved information', () => {
  const state = makeState({ tasks: [task('عرض', 30, { earliest: monday, due: monday })] });
  const review = reminders(state, { tasks: false }).filter(item => item.kind === 'review');
  assert.equal(review.length, 1);
  assert.equal(review[0].at, Date.parse(`${monday}T20:30:00+03:00`));
  assert.equal(review[0].route, 'today');
});

test('long forecasts cap total queued items while preserving stable ordering and untouched state', () => {
  const state = makeState({ tasks: Array.from({ length: 85 }, (_, index) => task(`عمل ${index + 1}`, 30, { earliest: shiftDate(saturday, Math.floor(index / 3)) })) });
  const before = JSON.stringify(state);
  const rows = reminders(state, { dailyReview: false }, { days: 45 });
  assert.equal(rows.length, 60);
  assert.equal(new Set(rows.map(item => item.at)).size, rows.length);
  assert.ok(rows.every((item, index) => item.at > (rows[index - 1]?.at ?? now.getTime())));
  assert.equal(JSON.stringify(state), before);
});
