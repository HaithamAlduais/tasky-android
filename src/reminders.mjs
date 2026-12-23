import { formatFinanceAmount } from './finance.mjs';
import { financeReminderTitle, financeReviewSchedule } from './finance-reminders.mjs';
import { financeSpendingWarning } from './finance-overview.mjs';
import { habitProgress, quranCheckIn, quranDailyProgress, quranOccurrence, quranSlotLabel, quranSlotLog, referenceLabel, routineDateLabel, routineNumber, trackNames,
  trainingCheckIn, trainingTargets } from './routines.mjs';
import { mainQuranSlot, quranAmountLabel, quranPortionSize, quranSlotConfigurations } from './quran-sessions.mjs';
import { clockLabel, scheduleToday, shiftDate, taskDeadlineRisks, timestampForMinute, todayKey } from './schedule.mjs';
import { activeTaskHabitProgress } from './task-habits.mjs';
import { deadlineWarningsFor } from './today-flow.mjs';
import { prayerNames } from './state.mjs';

export const defaultReminderSettings = Object.freeze({
  tasks: true, quran: true, training: true, habits: true, finance: true, dailyReview: true, deadlineRisk: true, muhasaba: true,
  quietEnabled: true, quietStart: '22:00', quietEnd: '06:00', dailyTime: '20:30', financeTime: '09:00',
  showPrivateFinance: false, maxPerDay: 5,
});

const maxPlanned = 60;
export const reminderForecastLimit = 600;
export const prayerAlarmWindow = 6 * 60_000;
const automaticReminderSettings = Object.freeze({ ...defaultReminderSettings, quietEnabled: false });
const dayMinutes = 1440;
const minuteMs = 60_000;
const deadlineAdvance = 15 * minuteMs;
const priority = { 'finance-budget': -3, muhasaba: -2, focus: -1, deadline: 0, prayer: 1, quran: 1, training: 1, period: 2, task: 2, finance: 3, habit: 4, review: 5 };
const routinePeriods = new Set(['quran', 'training', 'habit']);
const prayerKeys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const enabled = value => value !== false;
const complete = task => task?.completed || (task?.minutes > 0 && task.doneMinutes >= task.minutes);

function wallMinute(value, fallback) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
}

function quietRanges(settings) {
  if (!settings.quietEnabled) return [];
  const start = wallMinute(settings.quietStart, 1320);
  const end = wallMinute(settings.quietEnd, 360);
  if (start === end) return [];
  return end > start ? [{ start, end }] : [{ start, end: dayMinutes }, { start: 0, end }];
}

function minutesLabel(minutes) {
  return `${routineNumber(minutes)} د`;
}

function habitMessage({ unit, direction, total, target }) {
  if (unit === 'check') return 'سجّل تقدّم العادة اليوم.';
  const label = unit === 'minutes' ? 'دقيقة' : 'مرة';
  return direction === 'reduce' ?
    `${routineNumber(total)} ${label} مسجّلة · السقف ${routineNumber(target)} · سجّل تقدّمك` :
    `${routineNumber(total)} من ${routineNumber(target)} ${label} · سجّل تقدّمك`;
}

const short = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function pendingTasks(state, plan) {
  return new Map((state.tasks ?? []).filter(task => !complete(task) && plan.tasks?.[task.id])
    .map(task => [String(task.id), task]));
}

function notificationAt(day, minute, quiet, now, { allowDuringSleep = false } = {}) {
  const sleeping = allowDuringSleep ? [] : day.blocks?.filter(item => item.kind === 'sleep') ?? [];
  if (!Number.isFinite(minute) || minute < 0 || minute >= dayMinutes ||
      [...quiet, ...sleeping].some(item => minute >= item.start && minute < item.end)) return null;
  const at = timestampForMinute(day.date, minute, day.timeZone);
  return at > now ? at : null;
}

function routineTime(day, id, kind, quiet, now) {
  for (const block of day.blocks ?? []) {
    if (block.id !== id || block.kind !== kind) continue;
    const at = notificationAt(day, block.start, quiet, now);
    if (at != null) return at;
  }
  return null;
}

function realPeriod(block) {
  return block.id != null && short(block.title, 88) && !block.general && block.kind !== 'urgent' && !routinePeriods.has(block.kind) &&
    block.start >= 0 && block.start < dayMinutes && block.end > block.start && !(block.anchorStart < 0);
}

function ordinaryPeriodBody(block) {
  return `⁦${clockLabel(block.start)}–${block.end === dayMinutes ? '24:00' : clockLabel(block.end)}⁩`;
}

function nextTaskSession(booking, parts, task, day, now) {
  if (booking.focusing) return false;
  if (parts.some(part => part !== booking && Number.isFinite(part.endsAt) && part.endsAt === booking.startsAt)) return false;
  // A task placed at the moving current-minute edge of an already open period has no new start to announce.
  if (!booking.urgent && !task.calendarSlot && booking.startsAt === Math.ceil(now / minuteMs) * minuteMs &&
      day.blocks?.some(block => block.id === booking.blockId && block.start < booking.start)) return false;
  return true;
}

function urgentSession(booking, parts) {
  const urgent = parts.filter(part => part.urgent);
  if (!booking.wholePeriod) return urgent;
  const index = urgent.findIndex(part => part.startsAt === booking.startsAt);
  if (index < 0 || urgent[index - 1]?.endsAt === booking.startsAt) return null;
  let end = index + 1;
  while (end < urgent.length && urgent[end - 1].endsAt === urgent[end].startsAt) end += 1;
  return urgent.slice(index, end);
}

function summaryTime(day, minute, quiet, now) {
  const barriers = [...quiet, ...(day.blocks ?? []).filter(item => item.protected || item.kind === 'sleep')];
  let candidate = minute;
  while (candidate < dayMinutes) {
    const barrier = barriers.find(item => item.start <= candidate && candidate < item.end);
    if (barrier) { candidate = barrier.end; continue; }
    const at = timestampForMinute(day.date, candidate, day.timeZone);
    if (at != null) return at > now ? at : null;
    candidate += 1;
  }
  return null;
}

function beforeBooking(booking, days, quiet, now) {
  if (!booking || !(booking.startsAt > now)) return null;
  const at = booking.startsAt - deadlineAdvance;
  const day = days.find(entry => entry.date === todayKey(at, entry.timeZone));
  if (!day) return null;
  const silent = [...quiet, ...(day.blocks ?? []).filter(block => block.kind === 'sleep')];
  return silent.some(block => timestampForMinute(day.date, block.start, day.timeZone) <= at &&
    at < timestampForMinute(day.date, block.end, day.timeZone)) ? null : { at, day: day.date };
}

function deadlineNoticeTime(warning, days, quiet, now, morning, evening) {
  const lead = beforeBooking(warning.kind === 'reserve' ? warning.reserve : warning.booking, days, quiet, now);
  if (warning.kind !== 'reserve' && warning.kind !== 'shortfall') return lead;
  // Report an actual problem or reserve booking at the next available review, or earlier if its booking is imminent.
  for (const day of days) {
    if (day.date > warning.due && day !== days[0]) break;
    if (lead && day.date > lead.day) break;
    const at = summaryTime(day, morning, quiet, now) ?? summaryTime(day, evening, quiet, now);
    if (at != null && (!lead || at < lead.at)) return { at, day: day.date };
  }
  return lead;
}

export function deadlineWarningCopy(warning) {
  if (!warning.kind) return null;
  const due = routineDateLabel(warning.due);
  const duration = minutesLabel(warning.minutes);
  const reserveTitle = short(warning.reserve?.title, 40);
  const reserve = reserveTitle ? `فترة «${reserveTitle}»` : warning.reserve?.kind === 'family' ? 'وقت الأسرة' : 'الوقت المتاح';
  const booking = warning.reserve && `${routineDateLabel(warning.reserve.day)} ⁦${clockLabel(warning.reserve.start)}⁩`;
  const source = warning.deadlineSource;
  const sourceType = source?.kind === 'milestone' ? 'مرحلة' : source?.kind === 'goal' ? 'هدف' : '';
  const sourceTitle = short(source?.title, 28);
  const deadline = sourceType && sourceTitle ? `موعد ${sourceType} «${sourceTitle}»` : 'الموعد النهائي';
  const deadlineDate = sourceType && sourceTitle ? `${deadline} في ${due}` : due;
  switch (warning.kind) {
    case 'miss-deadline': return { title: 'حجز مهم للموعد النهائي', detail: `إذا فاتك هذا الحجز، قد ينقصك ${duration} قبل ${deadlineDate}.` };
    case 'miss-reserve': return { title: 'قد تحتاج إلى وقت من فترة أخرى', detail: `إذا فاتك الحجز، قد تحتاج ${duration} من ${reserve} لإكمالها قبل ${deadlineDate}.` };
    case 'overrun': return { title: 'حجز بوقت محدود', detail: `إذا امتدت المهمة، قد ينقصك ${duration} قبل ${deadlineDate}.` };
    case 'reserve': return { title: `حُجزت مهمة في ${reserve}`,
      detail: `حُجزت ${duration} من ${reserve}${booking ? ` · ${booking}` : ''} لإكمالها قبل ${deadlineDate}.` };
    case 'shortfall': {
      const action = warning.waitingOn ? `بانتظار ${warning.prerequisite ? `«${short(warning.prerequisite, 32)}»` : 'المهمة السابقة'}. راجع حجزها أو ${deadline}.`
        : `راجع ${deadline}.`;
      return { title: warning.waitingOn ? 'مهمة سابقة تؤثر في الموعد' : 'الوقت المتاح لا يكفي', detail: `ينقصك ${duration} قبل ${deadlineDate}. ${action}` };
    }
    default: return null;
  }
}

function bodyForFinance(debts, privateDetails, delayed) {
  if (privateDetails && debts.length === 1) {
    const debt = debts[0];
    return `${short(debt.title, 90)} · ${formatFinanceAmount(debt.amount, debt.currency)}. افتح المالية لمراجعة الدفعة.`;
  }
  if (delayed) return 'راجع الدفعات المفتوحة في المالية.';
  return debts.length === 1 ? 'حان موعد دفعة مسجّلة. افتح المالية لمراجعتها.' :
    `هناك ${routineNumber(debts.length)} دفعات مستحقة. افتح المالية لمراجعتها.`;
}

function groupRows(rows) {
  const at = new Map();
  for (const row of rows) {
    const { deadlineWarning, ...notice } = row;
    // Prayer alarms and deadline warnings keep their own destination even at a shared minute.
    const key = deadlineWarning || row.alarm ? row.id : row.at;
    if (!at.has(key)) at.set(key, []);
    const batch = at.get(key);
    if (!batch.some(item => item.id === row.id)) batch.push(notice);
  }
  return [...at.values()].map(batch => {
    if (batch.length === 1) return batch[0];
    const time = batch[0].at;
    const ordered = batch.sort((a, b) => priority[a.kind] - priority[b.kind] || a.id.localeCompare(b.id));
    const exact = ordered.some(item => item.exact);
    if (ordered[0].kind === 'muhasaba' && !exact) return ordered[0];
    const finance = ordered.find(item => item.kind === 'finance');
    const others = finance && ordered.filter(item => item !== finance);
    const label = item => item.exact ? `${item.title} الآن` : item.title;
    const summary = entries => short([...new Set(entries.map(label))].join(' · '), 180);
    const calendarDay = ordered.find(item => item.kind === 'period')?.target;
    const actionable = ordered.filter(item => item.route !== 'today' && item.route !== 'finance' && item.target);
    const safeTarget = !finance && !calendarDay && actionable.length === 1 && actionable[0];
    return { id: `slot:${time}`, at: time, title: 'مواعيد Tasky', body: summary(ordered),
      route: safeTarget ? safeTarget.route : 'today', kind: ordered[0].kind,
      ...(calendarDay && { target: calendarDay }),
      ...(safeTarget && { target: safeTarget.target }),
      ...(exact && { exact: true }),
      ...(finance && { financeDueDates: finance.financeDueDates, kindWithoutFinance: others[0].kind,
        bodyWithoutFinance: summary(others) }) };
  });
}

export function planReminders({ state = {}, plan, now = Date.now(), settings } = {}) {
  const automatic = state.settings?.automaticSchedule === true;
  const preferences = automatic ? automaticReminderSettings : { ...defaultReminderSettings, ...settings };
  const instant = new Date(now).getTime();
  if (!Number.isFinite(instant) || !plan?.days?.length) return [];
  const today = plan.today || scheduleToday(state.settings, instant);
  const days = plan.days.filter(item => item.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) return [];
  const active = new Set(state.modules ?? []);
  const tasks = pendingTasks(state, plan);
  const categories = new Map((state.categories ?? []).map(item => [String(item.id), item.title]));
  const quiet = quietRanges(preferences);
  const dailyMinute = wallMinute(preferences.dailyTime, 1230);
  const financeMinute = wallMinute(preferences.financeTime, 540);
  const maxPerDay = Math.max(1, Math.min(12, Number.isInteger(preferences.maxPerDay) ? preferences.maxPerDay : defaultReminderSettings.maxPerDay));
  const quran = state.routines?.quran;
  const tracks = active.has('quran') && enabled(preferences.quran) ? (quran?.tracks ?? []) : [];
  const training = active.has('training') && enabled(preferences.training) ? state.routines?.training : undefined;
  const habitEnabled = active.has('habits') && enabled(preferences.habits);
  const habitState = state.routines?.habits;
  const habits = habitEnabled ? (habitState?.items ?? []) : [];
  const finance = active.has('finance') && enabled(preferences.finance) ?
    financeReviewSchedule(state.finance, today, days, financeMinute, quiet, instant) : new Map();
  const budget = automatic && active.has('finance') ? financeSpendingWarning(state.finance, today) : null;
  const quranPending = new Map(tracks.map(track => [track.id, quranOccurrence(quran, track, today, plan, instant)]));
  const quranLeftToday = new Map(tracks.map(track => [track.id, quranDailyProgress(quran, track, today, plan).remaining]));
  const quranReviews = new Set(tracks.filter(track => quranCheckIn(quran, track, today, plan, instant)).map(track => track.id));
  const quranSlots = new Map(tracks.flatMap(track => quranSlotConfigurations(track).map(slot => [slot.blockId, { track, slot }])));
  const trainingPending = trainingCheckIn(training, today, plan);
  const quranSeen = new Set();
  const quranAlerts = new Set();
  const habitAlerts = new Set();
  const periodAlerts = new Set();
  const taskHabitAlerts = new Set();
  let recoveryShown = false;
  const risksByDay = new Map();
  const warningsByDay = new Map();
  if (enabled(preferences.deadlineRisk)) {
    const candidates = [...tasks.values()].filter(task => !task.habit || habitEnabled);
    const targetFor = item => item.day ? `${item.task.id}~${item.day}` : String(item.task.id);
    const warned = new Set();
    for (const warning of deadlineWarningsFor(candidates, plan)) {
      if (warning.due < shiftDate(today, -1)) continue;
      const entry = deadlineWarningCopy(warning);
      const timing = entry && deadlineNoticeTime(warning, days, quiet, instant, financeMinute, dailyMinute);
      if (!timing) continue;
      const target = targetFor(warning);
      if (warning.kind === 'shortfall') warned.add(target);
      const marker = warning.kind === 'reserve' && warning.reserve
        ? `${warning.reserve.day}:${warning.reserve.blockId ?? warning.reserve.kind}` : warning.booking?.startsAt;
      if (!warningsByDay.has(timing.day)) warningsByDay.set(timing.day, []);
      warningsByDay.get(timing.day).push({
        id: `deadline:${warning.kind}:${target}:${warning.due}:${marker ?? timing.day}`, at: timing.at, route: 'tasks', kind: 'deadline', target,
        title: entry.title, body: `${short(warning.task.title, 55)} · ${entry.detail}`, deadlineWarning: warning.kind,
        ...(automatic && marker != null && { exact: true }),
      });
    }
    for (const risk of taskDeadlineRisks(candidates, plan)) {
      if (warned.has(targetFor(risk))) continue;
      if (risk.due < shiftDate(today, -1)) continue;
      const early = shiftDate(risk.due, -1);
      const alertDay = early < today ? today : early;
      if (!risksByDay.has(alertDay)) risksByDay.set(alertDay, []);
      risksByDay.get(alertDay).push(risk);
    }
  }

  const result = [];
  for (const day of days) {
    const candidates = [];
    const location = state.settings?.overrides?.[day.date]?.location ?? state.settings?.location;
    const provisional = day.provisionalLocation === true || location?.provisional === true;
    const add = (at, item) => {
      if (at == null) return false;
      candidates.push({ ...item, at, title: short(item.title, 88), body: short(item.body, 180) });
      return true;
    };
    const timed = (at, item) => automatic ? at > instant && add(at, { ...item, exact: true }) : add(at, item);
    if (automatic) {
      if (!provisional && active.has('worship')) for (const prayer of prayerKeys) {
        const at = timestampForMinute(day.date, day.prayers?.[prayer], day.timeZone);
        if (at == null || instant - at >= prayerAlarmWindow) continue;
        add(at, { id: `prayer:${prayer}:${day.date}`, kind: 'prayer', route: 'worship', target: prayer, alarm: true, exact: true,
          title: prayerNames[prayer], body: 'افتح فترة الصلاة للسنن والأذكار والورد.' });
      }
      for (const block of day.blocks ?? []) {
        if (block.kind === 'prayer' || !realPeriod(block) || provisional && (block.kind === 'muhasaba' || block.nightPhase)) continue;
        const origin = block.origin ?? day.date;
        const key = JSON.stringify([origin, block.id]);
        if (periodAlerts.has(key)) continue;
        const start = timestampForMinute(day.date, block.start, day.timeZone);
        if (start == null) continue;
        periodAlerts.add(key);
        if (block.kind === 'muhasaba') {
          const complete = Boolean(state.reflections?.[origin]);
          timed(start, { id: `muhasaba:${origin}`, title: block.title, kind: 'muhasaba', route: complete ? 'worship' : 'muhasaba',
            ...(complete && { target: 'qiyam' }), body: complete ? 'حان وقت القيام.' : 'مراجعة الأمس وخطة اليوم والغد جاهزة في Tasky.' });
        } else {
          timed(start, { id: `period:${origin}:${block.id}:${day.date}:${block.start}`, kind: 'period', route: 'today',
            target: day.date, title: block.title, body: ordinaryPeriodBody(block) });
        }
      }
    }
    const dayTasks = new Set();
    const dayHabits = new Map();
    let routineCount = 0;
    for (const booking of day.bookings ?? []) {
      const id = String(booking.taskId);
      const task = tasks.get(id);
      if (!task) continue;
      const master = plan.tasks[id];
      const projection = master.occurrences?.[booking.occurrenceDay] ?? master;
      const parts = projection.bookings ?? [];
      if (task.habit) {
        const occurrence = booking.occurrenceDay;
        if (day.skipRoutines || !habitEnabled || !occurrence || projection.waitingForMilestone) continue;
        const progress = activeTaskHabitProgress(task, occurrence, state.goals);
        const target = `${id}~${occurrence}`;
        if (!progress || progress.completed || dayHabits.get(target)) continue;
        if (!dayHabits.has(target)) routineCount += 1;
        dayHabits.set(target, false);
        if (automatic && (taskHabitAlerts.has(target) || !nextTaskSession(booking, parts, task, day, instant))) continue;
        const scheduled = timed(notificationAt(day, booking.start, quiet, instant, { allowDuringSleep: booking.automaticReserve }), {
          id: `task-habit:${id}:${occurrence}`, route: 'tasks', kind: 'habit', title: task.title, body: habitMessage(progress), target,
        });
        if (automatic && scheduled) taskHabitAlerts.add(target);
        dayHabits.set(target, scheduled);
        continue;
      }
      dayTasks.add(id);
      if (!enabled(preferences.tasks) || projection.waitingForMilestone ||
          automatic && !nextTaskSession(booking, parts, task, day, instant)) continue;
      const appointment = booking.urgent ? urgentSession(booking, parts) : [];
      if (!appointment || appointment[0] && appointment[0].startsAt !== booking.startsAt) continue;
      const end = appointment.at(-1)?.end ?? booking.end;
      const span = `⁦${clockLabel(booking.start)}–${clockLabel(end)}⁩`;
      const due = projection.due && `الموعد ${projection.due === day.date ? 'اليوم' : routineDateLabel(projection.due)}`;
      const block = booking.title && short(booking.title, 40);
      const category = categories.get(String(booking.categoryId ?? task.categoryId));
      const amount = appointment.length ? minutesLabel(appointment.reduce((sum, part) => sum + part.minutes, 0)) :
        parts.length > 1 ? `جزء مدته ${minutesLabel(booking.minutes)}` : minutesLabel(booking.minutes);
      timed(notificationAt(day, booking.start, quiet, instant, { allowDuringSleep: booking.urgent || booking.automaticReserve }), {
        id: `task:${id}:${day.date}:${booking.start}`,
        title: task.title, body: [category, block !== category && block, span, amount, due].filter(Boolean).join(' · '), route: 'tasks',
        target: booking.occurrenceDay ? `${id}~${booking.occurrenceDay}` : id, kind: 'task' });
    }

    const focus = state.activeFocus;
    if (focus?.dueAt > instant && tasks.has(String(focus.taskId)) && !tasks.get(String(focus.taskId)).habit && enabled(preferences.tasks) &&
        todayKey(focus.dueAt, day.timeZone) === day.date) {
      const target = focus.occurrenceDay ? `${focus.taskId}~${focus.occurrenceDay}` : String(focus.taskId);
      add(focus.dueAt, { id: `focus:${focus.taskId}:${focus.startedAt}`, route: 'tasks', target, kind: 'focus', exact: true,
        title: 'انتهى وقت التركيز', body: 'سجّل ما أُنجز من صفحة اليوم ليُعاد حجز الباقي.' });
    }
    const reviewBlock = !automatic && !provisional && !day.skipRoutines && day.blocks?.find(item => item.kind === 'muhasaba');
    if (reviewBlock && !state.reflections?.[day.date] && enabled(preferences.muhasaba)) {
      // Enabling a pre-Fajr review explicitly requests its own reminder in that window.
      add(notificationAt(day, reviewBlock.start, [], instant), { id: `muhasaba:${day.date}`, route: 'muhasaba', kind: 'muhasaba',
        title: 'حان وقت المحاسبة', body: 'مراجعة الأمس وخطة اليوم والغد جاهزة في Tasky.' });
    }

    if (!day.skipRoutines) {
      const quranCounted = new Set();
      for (const block of day.blocks ?? []) {
        const ward = block.kind === 'quran' && quranSlots.get(block.id);
        if (!ward) continue;
        const { track, slot } = ward;
        const occurrence = quranPending.get(track.id);
        const origin = block.origin ?? day.date;
        const id = `quran:${track.id}:${origin}${slot.slotId === mainQuranSlot ? '' : `:${slot.slotId}`}`;
        const logged = quranSlotLog(quran, track.id, origin, slot.slotId);
        const at = notificationAt(day, block.start, quiet, instant);
        if (!occurrence || logged?.done || logged?.skipped || logged?.closed ||
            (occurrence.slotId && timestampForMinute(day.date, block.end, day.timeZone) <= occurrence.startsAt && occurrence.slotId !== slot.slotId)) continue;
        const expected = logged ? Math.min(logged.target - logged.credited, track.limit - track.cursor + 1) :
          occurrence.date === origin && (occurrence.slotId ?? mainQuranSlot) === slot.slotId ? occurrence.remaining : quranPortionSize(track, track.cursor, slot);
        const amount = origin === today ? Math.min(expected, quranLeftToday.get(track.id)) : expected;
        if (!(amount > 0)) continue;
        if (!quranCounted.has(id)) { routineCount += 1; quranCounted.add(id); }
        if (at == null || quranAlerts.has(id)) continue;
        const first = !quranSeen.has(track.id);
        const review = first && quranReviews.has(track.id);
        const reference = first && referenceLabel(track.cursor);
        const exactUnit = slot.amountUnit === 'quarterHizb' || slot.amountUnit === 'quarterPage';
        const body = exactUnit ? [`الهدف ${quranAmountLabel(slot.amountUnit, slot.amount)}`, reference ? `التالي ${reference}` : 'تابع من موضعك المحفوظ',
          review && 'مراجعة الورد السابق اختيارية.'].filter(Boolean).join(' · ') :
          !first && track.sessions?.length ? 'افتح الورد لمتابعة الجلسة من موضعك المحفوظ.' :
          `عدد الآيات ${routineNumber(amount)}${reference ? ` · التالي ${reference}` : ''}${review ? ' · مراجعة الورد السابق اختيارية.' : ''}`;
        const title = `ورد ${trackNames[track.id]}${track.sessions?.length ? ` · ${quranSlotLabel(slot.anchor, slot.phase)}` : ''}`;
        const target = slot.portionLimits ? `${slot.blockId}~${origin}` : undefined;
        if (timed(at, { id, kind: 'quran', route: 'quran', ...(target && { target }), title, body })) { quranSeen.add(track.id); quranAlerts.add(id); }
      }
      const block = day.blocks?.find(item => item.id === 'training' && item.kind === 'training');
      const session = block && training && trainingTargets(training, day.date);
      const remainingSets = session?.exercises?.reduce((total, item) => total + Math.max(0, (item.sets ?? 0) - (item.performed ?? 0)), 0) ?? 0;
      if (remainingSets > 0 && !session.complete && !session.skipped) {
        routineCount += 1;
        const recover = !recoveryShown && trainingPending?.needsReview;
        const body = [`المجموعات المتبقية ${routineNumber(remainingSets)}`, recover && 'مراجعة الحصة السابقة اختيارية.',
          session.deload && 'أسبوع تخفيف', session.exercises.some(item => item.carry) && 'راجع التمارين المتبقية'].filter(Boolean).join(' · ');
        if (timed(routineTime(day, block.id, 'training', quiet, instant), { id: `training:${day.date}`, route: 'training', kind: 'training',
          title: 'موعد التمرين', body })) recoveryShown = true;
      }
      for (const habit of habits) {
        const progress = habitProgress(habitState, habit, day.date);
        if (progress.settings && !progress.resting && !progress.completed) routineCount += 1;
        for (const block of day.blocks ?? []) {
          if (block.kind !== 'habit' || !block.id.startsWith(`habit-${habit.id}-`) || block.anchorStart < 0) continue;
          const occurrence = block.origin ?? day.date;
          const atStart = occurrence === day.date ? progress : habitProgress(habitState, habit, occurrence);
          const id = `habit:${habit.id}:${occurrence}`;
          if (!atStart.settings || atStart.resting || atStart.completed || habitAlerts.has(id) ||
            block.id !== `habit-${habit.id}-${atStart.settings.from}`) continue;
          if (timed(notificationAt(day, block.start, quiet, instant), { id, route: 'habits', kind: 'habit',
            title: habit.name, body: habitMessage(atStart), target: `legacy-habit-${habit.id}~${occurrence}` })) habitAlerts.add(id);
        }
      }
    }

    const paymentReview = finance.get(day.date);
    if (paymentReview) add(paymentReview.at, {
      id: `finance-review:${day.date}`, route: 'finance', target: 'due', kind: 'finance', title: financeReminderTitle,
      body: bodyForFinance(paymentReview.entries, preferences.showPrivateFinance === true, paymentReview.dates.some(date => date !== day.date)),
      financeDueDates: paymentReview.dates,
    });
    const risks = risksByDay.get(day.date) ?? [];
    const warnings = warningsByDay.get(day.date) ?? [];
    for (const warning of warnings) add(warning.at, warning);
    const single = risks.length === 1 ? risks[0] : null;
    const riskTime = risks.length ? summaryTime(day, financeMinute, quiet, instant) ?? summaryTime(day, dailyMinute, quiet, instant) : null;
    const riskSent = risks.length && add(riskTime, {
      id: `deadline:${day.date}`, route: 'tasks', kind: 'deadline', ...(single && { target: single.day ? `${single.task.id}~${single.day}` : String(single.task.id) }),
      title: single ? single.due < day.date ? 'فات موعد مهمة' : 'موعد مهمة يحتاج مراجعة' : 'مواعيد مهام تحتاج مراجعة',
      body: single ? `${short(single.task.title, 75)} · ${minutesLabel(single.shortfall)} ${single.due < day.date ? 'تحتاج موعدًا جديدًا' : `تحتاج حجزًا قبل ${routineDateLabel(single.due)}`}.` :
        `${routineNumber(risks.length)} مواعيد تحتاج وقتًا إضافيًا. افتح المهام لمراجعة البدائل.`,
    });
    if (enabled(preferences.dailyReview) && !riskSent && !warnings.some(warning => warning.deadlineWarning === 'shortfall') && (dayTasks.size || routineCount)) {
      const summary = [dayTasks.size && `المهام المتبقية ${routineNumber(dayTasks.size)}`,
        routineCount && `مواعيد الورد والنادي والعادات ${routineNumber(routineCount)}`]
        .filter(Boolean).join(' · ');
      add(summaryTime(day, dailyMinute, quiet, instant), { id: `review:${day.date}`, route: 'today', kind: 'review', title: 'مراجعة اليوم',
        body: `${summary}. سجّل ما أنجزته وعدّل ما تبقّى.` });
    }
    result.push(...(automatic ? candidates : groupRows(candidates).sort((a, b) => priority[a.kind] - priority[b.kind] || a.at - b.at).slice(0, maxPerDay)));
  }
  const forecast = automatic ? groupRows(result) : result;
  if (budget) forecast.push({ id: `finance-budget:${today}:${budget.currency}:${budget.level}`, at: instant,
    kind: 'finance-budget', route: 'finance', title: budget.title, body: budget.message });
  return forecast.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .slice(0, automatic ? reminderForecastLimit : maxPlanned);
}
