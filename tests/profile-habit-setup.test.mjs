import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmPrayerLocation, planningProfile, prepareAppAgenda, prepareProfile } from '../src/profile.mjs';
import { saveHabit } from '../src/routines.mjs';
import { buildPlan, nightSixthsBoundaries, shiftDate } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';
import { exportLegacyFinance, hasLegacyFinance } from '../src/legacy-finance-export.mjs';

const now = new Date('2026-11-21T01:00:00+03:00');
const today = '2026-11-21';
const riyadh = cityLocation('riyadh');
const withCity = (state = freshState()) => ({ ...state, settings: { ...state.settings, location: riyadh } });

test('a city enables the five prayers, six-part night and alternating morning without manual periods', () => {
  const state = prepareProfile(withCity(), now);
  const profile = planningProfile(state, today);
  const plan = buildPlan(profile, { from: today, days: 2, now });
  assert.ok(state.onboarded);
  assert.deepEqual([...state.modules].sort(), ['finance', 'worship']);
  assert.equal(hasLegacyFinance(state.finance), false);
  assert.deepEqual(state.routines, {});
  assert.deepEqual(state.tasks, []);
  assert.equal(state.settings.nightSixthsFrom, shiftDate(today, -1));
  assert.equal(state.settings.automaticMorningFrom, today);
  assert.deepEqual(state.settings.schedules, { work: [], rest: [] });
  const [first, second] = plan.days;
  const protectedBlocks = first.blocks.filter(block => block.prayer || block.kind === 'muhasaba');
  assert.deepEqual(protectedBlocks.map(block => block.prayer ?? block.kind), ['muhasaba', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
  assert.equal(protectedBlocks[0].nightPhase, 'qiyam');
  assert.deepEqual(protectedBlocks.slice(1).map(block => block.end - block.start), [45, 40, 40, 30, 40]);
  assert.equal(protectedBlocks[0].end, protectedBlocks[1].start);
  const night = nightSixthsBoundaries(today, state.settings);
  assert.equal(first.blocks.findLast(block => block.nightPhase === 'sleep').start, night.midpoint);
  assert.equal(second.blocks.find(block => block.nightPhase === 'qiyam').start, night.lastSixth - 1440);
  for (const [index, day] of plan.days.entries()) {
    const activity = day.blocks.find(block => block.automaticMorning);
    assert.equal(activity.kind, index === 0 ? 'training' : 'study');
    assert.equal(activity.protected, true);
    assert.equal(activity.start, day.prayers.fajr + day.prayerMinutes.fajr);
    assert.equal(activity.end, day.prayers.sunrise + 15);
    assert.ok(day.free.every(slot => slot.start >= activity.end && slot.end <= day.prayers.maghrib));
  }
  assert.strictEqual(prepareProfile(state, now), state);
  assert.equal(state.reminders, true);
});

test('waiting for the city then starts the universal day from the night that already began', () => {
  const beforeCity = prepareProfile(freshState(), now);
  assert.equal(beforeCity.settings.nightSixthsFrom, undefined);
  assert.equal(beforeCity.settings.automaticMorningFrom, undefined);
  const noon = new Date(`${today}T12:00:00+03:00`);
  const state = prepareProfile(withCity(beforeCity), noon);
  assert.equal(state.settings.nightSixthsFrom, shiftDate(today, -1));
  assert.equal(state.settings.automaticMorningFrom, today);
  const optedOut = { ...state, settings: { ...state.settings, nightSixthsFrom: false } };
  assert.equal(prepareProfile(optedOut, noon).settings.nightSixthsFrom, shiftDate(today, -1));
});

test('an unconfigured app previews automatic periods immediately without replacing a chosen city', () => {
  const base = freshState();
  const provisional = prepareAppAgenda(base, now);
  assert.equal(base.settings.location, null);
  assert.deepEqual(provisional.settings.location, { ...riyadh, provisional: true });
  const plan = buildPlan(planningProfile(provisional, today), { from: today, days: 2, now });
  assert.ok(plan.days.every(day => day.provisionalLocation && day.blocks.some(period => period.kind === 'prayer')));
  assert.ok(plan.days.every(day => day.blocks.some(period => period.automaticMorning)));
  assert.ok(plan.days[1].blocks.some(period => period.nightPhase === 'sleep'));
  assert.strictEqual(prepareAppAgenda(provisional, now), provisional);
  assert.deepEqual(confirmPrayerLocation(provisional.settings.location), riyadh);
  const chosen = cityLocation('jeddah');
  const existing = prepareAppAgenda({ ...base, settings: { ...base.settings, location: chosen, nightSixthsFrom: false } }, now);
  assert.strictEqual(existing.settings.location, chosen);
  assert.equal(existing.settings.nightSixthsFrom, shiftDate(today, -1));
});

test('automatic night keeps exact bookings and custom evening periods while the morning follows available time', () => {
  const base = withCity();
  const tomorrow = shiftDate(today, 1);
  const task = { id: 'saved-appointment', title: 'موعد ثابت', minutes: 20, priority: 3, urgentSlot: { day: tomorrow, start: 60 } };
  const customEvening = { id: 'evening', title: 'فترة شخصية', kind: 'other', start: '21:00', end: '22:00' };
  const customMorning = { id: 'reading', title: 'قراءة خاصة', kind: 'study', start: { prayer: 'fajr', edge: 'end' }, duration: 20 };
  for (const addition of [{ tasks: [task] }, { settings: { ...base.settings, schedules: {
    work: [customEvening, customMorning], rest: [customEvening, customMorning],
  } } }]) {
    const state = prepareProfile({ ...base, ...addition }, now);
    const plan = buildPlan(planningProfile(state, today), { from: today, days: 2, now });
    assert.equal(state.settings.nightSixthsFrom, shiftDate(today, -1));
    assert.equal(state.settings.automaticMorningFrom, today);
    if (addition.tasks) {
      assert.strictEqual(state.tasks, addition.tasks);
      assert.ok(plan.tasks[task.id].bookings.some(part => part.day === tomorrow && part.start === 60 && part.end === 80));
    } else {
      assert.deepEqual(state.settings.schedules, addition.settings.schedules);
      assert.ok(plan.days[0].blocks.some(period => period.id === customEvening.id && period.start === 1260 && period.end === 1320));
      assert.ok(plan.days[0].blocks.some(period => period.id === customMorning.id));
      assert.ok(!plan.days[0].blocks.some(period => period.automaticMorning));
    }
  }
});

test('legacy profile preferences cannot shorten prayer or remove Qiyam, and legacy block ids stay usable', () => {
  const oldQiyam = { id: 'android-qiyam', kind: 'other', start: { prayer: 'fajr', offset: -60 }, end: { prayer: 'fajr' } };
  const oldWork = { id: 'android-afternoon-work', kind: 'work', start: { prayer: 'asr', offset: 30 }, end: { prayer: 'maghrib' } };
  const finance = { transactions: [{ id: 'existing' }] };
  const base = withCity();
  const state = prepareProfile({ ...base, finance, settings: { ...base.settings, weekStart: 1, flexibleTime: false,
    muhasaba: { enabled: false }, prayerMinutes: { fajr: 14, asr: 30 }, schedules: { work: [oldQiyam, oldWork], rest: [oldQiyam, oldWork] },
    overrides: { [today]: { skipRoutines: true, prayerMinutes: { fajr: 5 } } } } }, now);
  assert.equal(state.finance, finance);
  assert.equal(state.settings.weekStart, 6);
  assert.equal(state.settings.flexibleTime, true);
  const [day] = buildPlan(planningProfile(state, today), { from: today, days: 1, now }).days;
  const qiyam = day.blocks.filter(block => block.kind === 'muhasaba');
  assert.deepEqual(qiyam.map(block => [block.id, block.nightPhase]), [['android-qiyam', 'qiyam']]);
  assert.ok(qiyam[0].end - qiyam[0].start > 60);
  assert.equal(day.prayerMinutes.fajr, 45);
  assert.equal(day.blocks.find(block => block.id === oldWork.id).start, day.prayers.asr + day.prayerMinutes.asr);
  assert.equal(prepareProfile(state, now), state);
});

test('retired advanced modules leave saved readings and training records intact for all editions', () => {
  const base = withCity();
  const quran = { tracks: [{ id: 'reading', amountUnit: 'verses', cursor: 88 }], logs: [{ day: today, id: 'reading' }] };
  const training = { settings: { days: [0, 2, 4] }, logs: [{ day: today }] };
  for (const personalSchedule of [false, true]) {
    const routines = { quran, training };
    const state = prepareProfile({ ...base, routines, modules: ['quran', 'training', 'finance'], personalSchedule }, now);
    assert.equal(state.routines.quran, quran);
    assert.equal(state.routines.training, training);
    assert.deepEqual(state.modules, ['finance', 'worship']);
    assert.deepEqual(planningProfile(state, today).routineBlocks, []);
    assert.equal(prepareProfile(state, now), state);
  }
});

test('advanced calendars require explicit opt-in and turning them off preserves their history', () => {
  const routines = {
    quran: { tracks: [{ id: 'reading', cursor: 5, limit: 100, startsOn: today, days: [6], amount: 10, anchor: '08:00', minutes: 15 }],
      logs: [{ day: '2026-11-20', id: 'reading', credited: 4 }] },
    training: { settings: { startsOn: today, days: [6], anchor: '10:00', minutes: 30 }, logs: [{ day: '2026-11-20' }] },
  };
  const initial = prepareProfile({ ...withCity(), routines }, now);
  const enabled = prepareProfile({ ...initial, routineScheduling: { quran: true, training: true } }, now);
  const scheduled = planningProfile(enabled, today).routineBlocks;
  assert.deepEqual(scheduled.map(block => [block.kind, block.start]), [['quran', '08:00'], ['training', '10:00']]);
  assert.equal(prepareProfile(enabled, now), enabled);
  const [day] = buildPlan(planningProfile(enabled, today), { from: today, days: 1, now }).days;
  assert.ok(day.blocks.some(block => block.kind === 'quran' && block.start === 480 && block.end === 495));
  assert.ok(day.blocks.some(block => block.kind === 'training' && block.start === 600 && block.end === 630));
  const disabled = prepareProfile({ ...enabled, routineScheduling: { quran: false, training: false } }, now);
  assert.deepEqual(disabled.modules, ['worship', 'finance']);
  assert.equal(disabled.routines, routines);
  assert.deepEqual(planningProfile(disabled, today).routineBlocks, []);
});

test('a former finance profile exports only financial data with its Arabic text intact', () => {
  const finance = { currency: 'SAR', accounts: [{ id: 'saved', title: 'الحساب الجاري' }] };
  const legacy = { ...withCity(), modules: ['finance'], finance, notes: { private: 'ملاحظات قديمة' }, tasks: [{ id: 'private' }] };
  const state = prepareProfile(legacy, now);
  assert.equal(state.finance, finance);
  assert.equal(state.notes, legacy.notes);
  assert.equal(hasLegacyFinance(state.finance), true);
  let downloaded;
  exportLegacyFinance(state.finance, { exportNote(filename, mime, payload) { downloaded = { filename, mime, payload }; return true; } });
  assert.equal(downloaded.filename, 'Baytna-Finance.txt');
  assert.equal(downloaded.mime, 'text/plain');
  assert.deepEqual(JSON.parse(Buffer.from(downloaded.payload, 'base64').toString('utf8')), { finance });
});

test('the old Adab period is removed: adab is a day of the morning rotation now', () => {
  const source = { id: 'android-adab', title: 'أدب', kind: 'study', start: { prayer: 'fajr', offset: 45 },
    end: { prayer: 'fajr', offset: 120 }, categoryIds: ['adab'], days: [0, 2, 4, 5] };
  const finance = { transactions: [{ id: 'saved-transaction' }], debts: [{ id: 'saved-debt' }] };
  const state = prepareProfile(withCity(), now);
  const original = { ...state, finance, tasks: [{ id: 'saved-task' }], settings: { ...state.settings,
    schedules: { work: [source], rest: [source, { ...source, id: 'custom-period' }] },
  } };
  const next = prepareProfile(original, now);
  assert.equal(next.finance, finance);
  assert.equal(next.tasks, original.tasks);
  assert.deepEqual(next.settings.schedules.work, []);
  assert.deepEqual(next.settings.schedules.rest.map(block => block.id), ['custom-period']);
  assert.equal(next.routines.habits, undefined);
  assert.equal(prepareProfile(next, now), next);
});

test('habits become repeating tasks once; the ones the app made are retired and their logs kept', () => {
  let habits = saveHabit({}, { simple: true, id: 'personal-training', name: 'التمرين', notes: '', kind: 'build', unit: 'check',
    target: 1, startsOn: today, days: [1, 3, 6], minutes: 75 }, today);
  habits = saveHabit(habits, { simple: true, id: 'greet', name: 'السلام على من يخرج من المصعد', notes: '', kind: 'build', unit: 'check',
    target: 1, startsOn: today, days: [0, 1, 2, 3, 4] }, today);
  habits = saveHabit(habits, { simple: true, id: 'walk', name: 'مشي', notes: '', kind: 'build', unit: 'minutes',
    target: 30, startsOn: today, days: [5] }, today);
  const taskHabit = { id: 'th', title: 'قراءة', goalId: 'g', milestoneId: 'm', minutes: 20, repeat: { from: today, days: [2] },
    habit: { unit: 'minutes', target: 25, kind: 'build', direction: 'increase' }, habitLogs: [{ day: today, entries: [5] }] };
  const state = prepareProfile({ ...withCity(), modules: ['habits', 'finance'], routines: { habits }, tasks: [taskHabit] }, now);
  assert.ok(!state.modules.includes('habits'));
  assert.equal(state.routines.habits, undefined);
  assert.equal(state.routines.retiredHabits, habits);
  const byId = Object.fromEntries(state.tasks.map(task => [task.id, task]));
  assert.deepEqual(Object.keys(byId).sort(), ['habit-task-greet', 'habit-task-walk', 'th']);
  assert.equal(byId['habit-task-greet'].anyTime, true);
  assert.deepEqual(byId['habit-task-greet'].repeat.days, [0, 1, 2, 3, 4]);
  assert.equal(byId['habit-task-walk'].minutes, 30);
  assert.equal(byId.th.habit, undefined);
  assert.equal(byId.th.habitLogs, undefined);
  assert.equal(byId.th.minutes, 25);
  assert.equal(prepareProfile(state, now), state);
});
