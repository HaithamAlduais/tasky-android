import { buildPlan, clockLabel, shiftDate, timestampForMinute } from './schedule.mjs';
import { localDay, mins, num } from './state.mjs';
import { planningProfile } from './profile.mjs';
import { focusFor } from './today-flow.mjs';
import { applyOccurrenceProgress, confirmProgress, setProgress } from './task-occurrences.mjs';
import { activeTaskHabitProgress, recordTaskHabit } from './task-habits.mjs';
import {
  habitProgress, quranRhythm, quranSlotLabel, recordHabit, recordQuran, recordTrainingSet, referenceLabel,
  trackNames, workoutSession,
} from './routines.mjs';
import { quranAmountLabel } from './quran-sessions.mjs';
import {
  recordWorshipFast, recordWorshipPrayer, recordWorshipRemembrance, worshipAdhkar, worshipDay, worshipFast,
  worshipItemsForScope, worshipPrayers,
} from './worship.mjs';
import { prayerSessionAt, upcomingPrayer } from './prayer-context.mjs';
import { quickSetActual, weightFor } from './workout-adaptive.mjs';
import { saveFinanceTransaction, setFinanceCurrency, suggestedCurrency, withFinanceDefaults } from './finance.mjs';
import { journalFinanceChange } from './finance-ledger.mjs';

const route = (label, page, target) => ({ label, route: page, ...(target && { target }) });
const row = (title, subtitle = '', actions = [], privateContent = false) => ({
  title, subtitle, actions, ...(privateContent && { privacy: 'private' }),
});
const section = (title, rows = [], subtitle = '') => ({ title, subtitle, rows });
const routineUpdate = (context, key, contents) => ({
  ...context.state, routines: { ...context.state.routines, [key]: contents },
});
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const financeCurrency = state => state.finance?.currency || suggestedCurrency({ timeZone: state.settings.location?.timeZone || deviceZone() });
const widgetPrayerLabels = Object.fromEntries([...worshipPrayers, ['qiyam', 'قيام الليل']]);

function todaySection({ state, day, today, focus, now, action }) {
  const byId = new Map(state.tasks.map(task => [task.id, task]));
  const entries = new Map();
  for (const booking of [focus.booking, ...focus.checklist.map(item => item.booking), ...(day?.bookings ?? [])]) {
    if (!booking || (booking.endsAt < +now && booking !== focus.booking)) continue;
    const task = byId.get(booking.taskId);
    const occurrence = booking.occurrenceDay;
    if (!task || task.completed || (task.repeat?.days?.length && !occurrence)) continue;
    const key = JSON.stringify([task.id, occurrence]);
    if (entries.has(key)) continue;
    const log = occurrence ? task.occurrenceProgress?.[occurrence] : task;
    const total = log?.estimateMinutes ?? task.minutes;
    const done = log?.doneMinutes ?? 0;
    if (!(total > done)) continue;
    const isFocus = task.id === focus.task?.id && occurrence === focus.booking?.occurrenceDay;
    if (task.habit) {
      const progress = occurrence && activeTaskHabitProgress(task, occurrence, state.goals);
      if (day?.skipRoutines || !progress || progress.completed) continue;
      const subtitle = [isFocus ? 'الآن' : clockLabel(booking.start), habitSubtitle(progress)].filter(Boolean).join(' · ');
      entries.set(key, row(task.title, subtitle,
        [route('سجّل', 'tasks', `${task.id}~${occurrence}`)], true));
      if (entries.size >= 6) break;
      continue;
    }
    const actions = [action('تم', ['task', task.id, occurrence, total, done], () => {
      const next = occurrence ? applyOccurrenceProgress(task, task, occurrence, total, today, confirmProgress, booking.categoryId) :
        confirmProgress(task, setProgress(task, total), today, booking.categoryId);
      const running = state.activeFocus;
      const matched = running?.taskId === task.id && running.occurrenceDay === occurrence;
      return { ...state, tasks: state.tasks.map(item => item === task ? next : item), ...(matched && { activeFocus: null }) };
    }, 'سُجّلت المهمة مكتملة.')];
    if (isFocus && !focus.active && focus.budget >= 1 && Number.isFinite(focus.currentEnd)) {
      const duration = Math.floor(focus.budget);
      actions.push(action('ابدأ', ['focus', task.id, occurrence, booking.blockId, total, done], () => ({
        ...state, activeFocus: { taskId: task.id, occurrenceDay: occurrence, day: booking.day, blockId: booking.blockId, categoryId: booking.categoryId,
          fallback: booking.fallback, startedAt: +now, dueAt: +now + duration * 60_000, minutes: duration },
      }), 'بدأ وقت التركيز.'));
    }
    if (isFocus && focus.active && focus.elapsed > 0) {
      actions.push(action('تقدّم', ['focus-progress', task.id, occurrence, focus.active.startedAt, total, done], () => {
        const worked = done + Math.min(focus.elapsed, focus.active.minutes);
        const next = occurrence ? applyOccurrenceProgress(task, task, occurrence, worked, today, confirmProgress, booking.categoryId) :
          confirmProgress(task, setProgress(task, worked), today, booking.categoryId);
        return { ...state, activeFocus: null, tasks: state.tasks.map(item => item === task ? next : item) };
      }, 'حُفظ الوقت المنقضي وأُعيد ترتيب المتبقي.'));
    }
    const when = isFocus ? (focus.due ? 'انتهى الوقت' : focus.active ? 'تركيز جارٍ' : 'الآن') : clockLabel(booking.start);
    entries.set(key, row(task.title, `${when} · ${mins(total - done)}`, actions, true));
    if (entries.size >= 6) break;
  }
  const rows = [...entries.values()];
  if (!rows.length) rows.push(row(focus.period?.title || 'لا مهام مجدولة', '', [], Boolean(focus.period && !['prayer', 'sleep'].includes(focus.period.kind))));
  return section('اليوم', rows);
}

function quranSection(context) {
  const { state, now, today, plan, action, boundary } = context;
  const quran = state.routines?.quran;
  const rows = (quran?.tracks ?? []).map(track => {
    const rhythm = quranRhythm(quran, track, today, plan, now);
    const { reading, sessionLimits } = rhythm;
    const title = trackNames[track.id] ?? 'الورد';
    if (!reading) return row(title, track.cursor > track.limit ? 'اكتمل الورد' : 'لا ورد متاح الآن', [route('افتح', 'quran')]);
    const reference = referenceLabel(track.cursor);
    const subtitle = [track.portionLimits && quranSlotLabel(reading.anchor, reading.phase), reference,
      track.portionLimits && quranAmountLabel(reading.amountUnit, reading.amount)].filter(Boolean).join(' · ');
    boundary(reading.startsAt);
    boundary(reading.endsAt);
    const target = reading.blockId && `${reading.blockId}~${reading.date}`;
    if (reading.available === false) return row(title, subtitle, [route('افتح', 'quran', target)]);
    const save = (label, preset, amount, closeAtMinimum = false) => action(label,
      ['quran', track.id, reading.date, reading.slotId, track.cursor, reading.credited ?? 0, preset ?? null, amount ?? null],
      () => routineUpdate(context, 'quran', recordQuran(quran, { id: track.id, day: reading.date, slotId: reading.slotId,
        portion: preset, amount, expectedCursor: track.cursor, closeAtMinimum, today, plan, now })), 'حُفظ موضع الورد.');
    if (!sessionLimits) return row(title, subtitle, [save('أتممت', null, reading.remaining), route('آخر آية', 'quran', target)]);
    const { target: goal, minimum, maximum } = sessionLimits;
    const read = reading.credited ?? 0;
    const actions = [];
    if (goal > read) actions.push(save('الهدف', 'target', goal));
    if (minimum > 0 && minimum < goal) actions.unshift(save('الأدنى', 'minimum', minimum, read >= minimum));
    if (maximum > goal && maximum > read) actions.push(save('الأعلى', 'maximum', maximum));
    if (!actions.length) actions.push(route('آخر آية', 'quran', target));
    return row(title, subtitle, actions);
  });
  return section('القرآن', rows.length ? rows : [row('ابدأ وردك', '', [route('إعداد', 'quran')])]);
}

function worshipSection(context) {
  const { state, now, today, day, plan, action, at, boundary } = context;
  const worship = state.routines?.worship;
  const current = prayerSessionAt(plan, now);
  if (!current) {
    const next = upcomingPrayer(plan, now);
    return section('مواقيت الصلاة', [next ? row(widgetPrayerLabels[next.key], clockLabel(next.minute)) : row('مواقيت الصلاة')]);
  }
  const { prayer: key, day: prayerDay } = current;
  const saved = worshipDay(worship, prayerDay);
  const time = day?.date === prayerDay ? day.prayers?.[key] : undefined;
  const label = widgetPrayerLabels[key];
  const prayerDone = saved.prayers?.[key] === true;
  const rows = [];
  rows.push(row(label, prayerDone ? 'سُجّلت الصلاة' : time != null ? clockLabel(time) : '', prayerDone ? [] : [
    action('صلّيت', ['prayer', prayerDay, key], () => routineUpdate(context, 'worship', recordWorshipPrayer(worship, prayerDay, key, true)), 'سُجّلت الصلاة.'),
  ]));
  if (prayerDone) {
    const scopes = [key, key === 'fajr' ? 'morning' : key === 'maghrib' ? 'evening' : null].filter(Boolean);
    for (const scope of scopes) {
      const list = worshipItemsForScope(scope);
      const dhikr = list.find(item => (saved.adhkar?.[`${scope}:${item.id}`] ?? 0) < item.target);
      if (!dhikr) continue;
      const count = saved.adhkar?.[`${scope}:${dhikr.id}`] ?? 0;
      rows.push(row(dhikr.title, dhikr.target > 1 ? `${num(count)} / ${num(dhikr.target)}` : '', [
        action(dhikr.target > 1 ? '+١' : 'قرأت', ['dhikr', prayerDay, key, scope, dhikr.id, count], () => routineUpdate(context, 'worship',
          recordWorshipRemembrance(worship, prayerDay, scope, dhikr.id, 1)), 'سُجّل الذكر.'),
      ]));
      break;
    }
  }
  if (key === 'maghrib' && prayerDay === today) {
    const fast = worshipFast(worship, prayerDay);
    if (fast.kind !== 'ordinary' && fast.kind !== 'pause' && !fast.result) rows.push(row('صيام اليوم', '', [
      action('صمت', ['fast', prayerDay], () => routineUpdate(context, 'worship', recordWorshipFast(worship, prayerDay, 'fasted')), 'سُجّل صيام اليوم.'),
    ]));
  }
  return section(label, rows);
}

function habitSubtitle({ unit, completed, total, target }) {
  return unit === 'check' ? completed ? 'مكتملة' : '' : `${num(total)} / ${num(target)}${unit === 'minutes' ? ' د' : ''}`;
}

function habitWidgetActions({ unit, target, total, direction, completed, confirmed }, save) {
  if (unit === 'check') return completed ? [] : [save('تم', 'toggle')];
  const add = unit === 'minutes' ? Math.min(5, Math.max(1, target - total || 5)) : 1;
  const counter = save(`+${num(add)}${unit === 'minutes' ? ' د' : ''}`, 'add', add);
  return direction === 'reduce' && !confirmed && total <= target ? [counter, save('أكّد', 'confirm')] : [counter];
}

function habitsSection(context) {
  const { state, today, day, action } = context;
  const habits = state.routines?.habits;
  const legacy = (habits?.items ?? []).flatMap(habit => {
    const progress = habitProgress(habits, habit, today);
    return progress.settings && !progress.resting ? [{ id: habit.id, name: habit.name, progress,
      save: (type, amount) => routineUpdate(context, 'habits', recordHabit(habits, { id: habit.id, day: today, today, type, amount })) }] : [];
  });
  const scheduled = state.tasks.flatMap(task => {
    const progress = activeTaskHabitProgress(task, today, state.goals);
    return progress ? [{ id: task.id, name: task.title, progress, canonical: true, save(type, amount) {
      const next = recordTaskHabit(task, { day: today, today, type, amount, goals: state.goals });
      return { ...state, tasks: state.tasks.map(item => item === task ? next : item) };
    } }] : [];
  });
  const active = [...scheduled, ...legacy].sort((a, b) => Number(a.progress.completed) - Number(b.progress.completed));
  const rows = active.slice(0, 6).map(({ id, name, progress, canonical, save }) => {
    const { unit, direction, target, total, confirmed } = progress;
    const act = (label, type, amount) => action(label, [canonical ? 'task-habit' : 'habit', id, unit, direction, target, total, confirmed, type, amount],
      () => save(type, amount), 'حُفظت العادة.');
    return row(name, habitSubtitle(progress), day?.skipRoutines ? [] : habitWidgetActions(progress, act), true);
  });
  return section('العادات', rows.length ? rows : [row('لا عادات اليوم', '', [route('افتح', 'tasks')])]);
}

function trainingSection(context) {
  const { state, today, plan, now, action, boundary, day } = context;
  const training = state.routines?.training;
  const workout = workoutSession(training, { day: today, plan, now });
  const next = workout?.allocation.next;
  const session = workout?.session;
  if (!session || day?.skipRoutines || session.skipped) return section('النادي', [row('لا حصة اليوم', '', [route('افتح', 'training')])]);
  if (session.complete || session.closed) return section('النادي', [row('سُجّلت الحصة')]);
  if (workout.restUntil > +now) {
    boundary(workout.restUntil);
    return section('النادي', [row('راحة بين المجموعات', '', [route('افتح', 'training')])]);
  }
  if (!next) return section('النادي', [row('الحصة اليوم', 'سجّل من صفحة التمرين', [route('افتح', 'training')])]);
  const { reps, kg } = quickSetActual(next);
  const { venue } = workout;
  const revision = training.revision ?? 0;
  const dose = [reps != null && `${num(reps)} تكرار`, kg != null && `${num(weightFor(kg, venue.unit))} ${venue.unit === 'lb' ? 'رطل' : 'كجم'}`].filter(Boolean);
  const actions = dose.length ? [action('أنجزت', ['training', revision, next.id, venue.id, reps, kg], () => routineUpdate(context, 'training',
    recordTrainingSet(training, { today, plan, now, expectedRevision: revision, exerciseId: next.id, venueId: venue.id,
      id: `widget-${today}-${revision}`, reps, kg })), 'حُفظت المجموعة.')] : [];
  actions.push(route('عدّل', 'training'));
  return section('النادي', [row(next.name, dose.join(' · '), actions, true)]);
}

function projection(state, now) {
  const { settings } = state;
  const today = localDay(settings, now);
  const enabled = new Set(state.modules);
  const plan = buildPlan(planningProfile(state, today), { now, from: today, days: 2 });
  plan.skippedRoutineDays = Object.keys(settings.overrides ?? {}).filter(date => settings.overrides[date].skipRoutines);
  const day = plan.days.find(item => item.date === today);
  const focus = focusFor(state, plan, today, now);
  const at = minute => timestampForMinute(today, minute, day?.timeZone);
  let nextBoundary = timestampForMinute(shiftDate(today, 1), 0, settings.location?.timeZone || deviceZone());
  const boundary = candidate => {
    if (Number.isFinite(candidate) && candidate > +now && (nextBoundary == null || candidate < nextBoundary)) nextBoundary = candidate;
  };
  for (const block of day?.blocks ?? []) {
    boundary(at(block.start));
    boundary(at(block.end));
  }
  for (const booking of day?.bookings ?? []) {
    boundary(booking.startsAt);
    boundary(booking.endsAt);
  }
  if (focus.active) {
    boundary(focus.active.startedAt + 60_000);
    boundary(focus.active.dueAt);
  }
  const actions = new Map();
  const action = (label, signature, change, message) => {
    const token = JSON.stringify([today, ...signature]);
    actions.set(token, { change, message });
    return { label, token };
  };
  const context = { state, today, day, plan, now, focus, action, at, boundary };
  const sections = { today: todaySection(context) };
  if (enabled.has('quran')) sections.quran = quranSection(context);
  if (enabled.has('worship')) sections.worship = worshipSection(context);
  if (enabled.has('habits')) sections.habits = habitsSection(context);
  if (enabled.has('training')) sections.training = trainingSection(context);
  if (enabled.has('finance')) sections.finance = {
    ...section('المالية', [row('مصروف جديد', '', [route('إضافة', 'finance', 'quick')], true)]),
    currency: financeCurrency(state),
  };
  return { snapshot: { date: today, generatedAt: +now, nextBoundary, sections }, actions };
}

export function buildWidgetSnapshot(state, now = new Date()) {
  return projection(state, new Date(now)).snapshot;
}

function recordWidgetExpense(state, token, now) {
  let values;
  try { values = JSON.parse(token.slice('expense:'.length)); } catch { /* Report a validation error below. */ }
  const { nonce, amount, title, category = '', person = '', currency: displayedCurrency = '' } = values ?? {};
  if (!state.modules?.includes('finance') || typeof nonce !== 'string' || !/^[\w-]{8,80}$/.test(nonce) ||
    ![title, category, person].every(value => typeof value === 'string') ||
    !['string', 'number'].includes(typeof amount)) throw Error('تحقّق من بيانات المصروف.');
  const id = `widget-${nonce}`;
  const finance = withFinanceDefaults(state.finance);
  if (finance.transactions.some(item => item.id === id)) return state;
  const timeZone = state.settings.location?.timeZone || deviceZone();
  const currency = financeCurrency(state);
  if (typeof displayedCurrency !== 'string' || (displayedCurrency && displayedCurrency !== currency)) {
    throw Error('تغيّرت العملة. أغلق نموذج المصروف وافتحه من جديد.');
  }
  if (!currency) throw Error('اختر عملتك في المالية ثم سجّل المصروف.');
  const date = localDay(state.settings, now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(now);
  const prepared = finance.currency ? finance : setFinanceCurrency(finance, currency);
  const result = saveFinanceTransaction(prepared, { amount, title, category, person, date, time, kind: 'expense' }, { createId: () => id });
  return { ...state, finance: journalFinanceChange(finance, result, 'تسجيل مصروف') };
}

export function applyWidgetAction(state, token, now = new Date()) {
  const instant = new Date(now);
  try {
    if (typeof token === 'string' && token.length <= 2048 && token.startsWith('expense:')) {
      const saved = recordWidgetExpense(state, token, instant);
      return { state: saved, ok: true, changed: saved !== state, message: saved === state ? 'المصروف مسجّل بالفعل.' : 'حُفظ المصروف.' };
    }
    const command = typeof token === 'string' && token.length <= 2048 ? projection(state, instant).actions.get(token) : null;
    if (!command) return { state, ok: false, changed: false, message: 'تغيّر ما تعرضه الأداة. حاول من العرض المحدَّث.' };
    const saved = command.change();
    return { state: saved, ok: true, changed: saved !== state, message: command.message };
  } catch (error) {
    return { state, ok: false, changed: false, message: error.message };
  }
}
