import { withFinanceDefaults } from './finance.mjs';
import {
  habitOutcome, habitProgress, quranDailyProgress, quranOccurrence, routineDateLabel, routineNumber,
  trainingOccurrence, trainingRhythm, trainingTargets,
} from './routines.mjs';
import { shiftDate, taskTimeLimits, weekStartFor } from './schedule.mjs';
import { instanceLogs } from './task-occurrences.mjs';
import { activeTaskHabitProgress } from './task-habits.mjs';

const domains = [
  { kind: 'tasks', route: 'tasks', title: 'المهام', unit: 'مهمة' },
  { kind: 'quran', route: 'quran', title: 'الورد', unit: 'آية' },
  { kind: 'training', route: 'training', title: 'التمرين', unit: 'مجموعة' },
  { kind: 'habits', route: 'habits', title: 'العادات', unit: 'عادة' },
  { kind: 'finance', route: 'finance', title: 'المالية', unit: 'عملية' },
];
const value = number => Number.isFinite(number) ? Math.max(0, number) : 0;
const totalOf = (items, count) => items.reduce((total, item) => total + value(count(item)), 0);
const todayPlan = (plan, today) => plan?.days?.find(day => day.date === today);
const routinesResting = (plan, today) => Boolean(todayPlan(plan, today)?.skipRoutines || plan?.skippedRoutineDays?.includes(today));
const enabled = state => domains.filter(domain => domain.kind === 'tasks' || state?.modules?.includes(domain.kind));

function taskActivity(state, day) {
  const tasks = (state?.tasks ?? []).filter(task => !task.habit);
  const changes = tasks.map(task => {
    const log = instanceLogs(task);
    const minutes = value(log.minutes.reduce((sum, item) => sum + (item.day === day && Number.isFinite(item.minutes) ? item.minutes : 0), 0));
    const completed = log.completions.includes(day);
    const hasDatedProgress = !task.progressLog?.length && task.progressDay === day && value(task.doneMinutes) > 0;
    return { task, minutes, completed, worked: minutes > 0 || completed || hasDatedProgress };
  });
  const worked = changes.filter(item => item.worked);
  return { worked: worked.length, changes: worked, minutes: totalOf(worked, item => item.minutes), done: worked.filter(item => item.completed).length };
}

function quranActivity(state, day) {
  const logs = (state?.routines?.quran?.logs ?? []).filter(item => item.day === day);
  const credited = totalOf(logs, log => log.credited);
  return { logs, done: credited, worked: credited > 0 };
}

function trainingActivity(state, day) {
  const log = state?.routines?.training?.logs?.find(item => item.day === day);
  const done = totalOf(log?.exercises ?? [], item => item.performed);
  return { log, done, worked: done > 0 };
}

function habitActivity(state, day) {
  const habits = state?.routines?.habits;
  const items = habits?.items ?? [];
  const knownHabits = new Map(items.map(item => [item.id, item]));
  const matches = log => log.day === day && !log.resting;
  const logs = [
    ...(habits?.logs ?? []).filter(matches).map(log => ({ log, name: knownHabits.get(log.id)?.name ?? '', routeTarget: `legacy-habit-${log.id}~${day}` })),
    ...(state?.tasks ?? []).flatMap(task => (task.habitLogs ?? []).filter(matches).map(log => ({ log, name: task.title, routeTarget: `${task.id}~${day}` }))),
  ];
  const measured = logs.map(({ log, name, routeTarget }) => {
    const recorded = totalOf(log.entries ?? [], entry => entry);
    const target = value(log.target);
    return { id: log.id, name, routeTarget, unit: log.unit, done: recorded, total: target,
      direction: log.direction, minimum: log.minimum, maximum: log.maximum, confirmed: log.confirmed,
      ...habitOutcome(recorded, { ...log, target }) };
  }).filter(row => row.done > 0 || row.confirmed);
  return { measured, done: measured.filter(row => row.completed).length, worked: measured.length > 0 };
}

function financeActivity(state, day) {
  const data = withFinanceDefaults(state?.finance);
  const operations = data.transactions.filter(item => item.date === day).length + data.payments.filter(item => item.date === day).length;
  const reviewed = (data.reviewedDays ?? []).includes(day);
  return { operations, reviewed, done: operations || Number(reviewed), worked: operations > 0 || reviewed };
}

function tasksToday(state, plan, today) {
  const actual = taskActivity(state, today);
  const tasks = (state.tasks ?? []).filter(task => !task.habit);
  const habits = new Set((state.tasks ?? []).filter(task => task.habit).map(task => task.id));
  const draft = todayPlan(plan, today)?.bookings ?? [];
  const scheduled = [...new Set(draft.map(part => part.taskId).filter(id => !habits.has(id)))];
  const verified = new Set([...scheduled, ...actual.changes.map(item => item.task.id)]);
  const unfinished = tasks.filter(task => !task.completed);
  const next = scheduled.map(id => unfinished.find(task => task.id === id)).find(Boolean) ?? unfinished[0];
  const latest = actual.changes.find(item => item.task.id === next?.id);
  const remaining = next ? value(next.minutes) - value(next.doneMinutes) : 0;
  const minimum = next ? Math.min(taskTimeLimits(next).minimum, remaining) : 0;
  const step = minimum > 0 ? Math.max(0, minimum - (latest?.minutes ?? 0)) : 0;
  const done = actual.done;
  const total = verified.size || null;
  const target = next?.id;
  const base = { done, total, ...(target != null && { target }), ...(actual.minutes && { minutes: actual.minutes }) };
  if (done && !next) return { ...base, status: 'done', message: 'تم إنجاز المهام المحجوزة لهذا اليوم.', actionLabel: 'عرض المهام' };
  if (actual.worked) {
    const message = actual.minutes ? `سجّلت ${routineNumber(actual.minutes)} د من العمل اليوم.` : done ? 'سجّلت إنجاز مهمة اليوم.' : 'سجّلت تقدّمًا اليوم.';
    return { ...base, status: actual.done === total ? 'done' : 'partial', message, actionLabel: 'عرض المهام' };
  }
  if (scheduled.length) {
    const description = step ? `ابدأ بـ${routineNumber(step)} د من «${next.title}».` : 'عندك وقت محجوز لمهام اليوم.';
    return { ...base, status: 'planned', message: description, actionLabel: 'المهام اليوم' };
  }
  if (unfinished.length) return { ...base, status: 'unplanned', message: 'ما فيه حجز اليوم. راجع وقت المهام المعلّقة.', actionLabel: 'راجع المهام' };
  return { ...base, status: 'empty', message: 'أضف مهمة عندما تحتاج لتنظيم شيء.', actionLabel: 'المهام' };
}

function quranToday(state, plan, today) {
  const quran = state?.routines?.quran;
  const tracks = quran?.tracks ?? [];
  const actual = quranActivity(state, today);
  const resting = routinesResting(plan, today);
  const dailyProgress = tracks.map(track => quranDailyProgress(quran, track, today, plan));
  const planned = totalOf(dailyProgress, item => item.goal);
  const upcoming = tracks.flatMap(track => {
    const occurrence = quranOccurrence(quran, track, today, plan);
    return occurrence ? [{ id: track.id, ...occurrence }] : [];
  }).sort((first, second) => first.date.localeCompare(second.date));
  const next = upcoming[0];
  const outstanding = dailyProgress.some(item => item.remaining > 0);
  const activeGoals = dailyProgress.filter(item => item.goal > 0);
  const base = { done: actual.done, total: planned || null, ...(next && { target: next.id }) };
  if (!tracks.length && !actual.worked) return { ...base, status: 'empty', message: 'اختر وقت الورد والآية التي تبدأ منها.', actionLabel: 'اضبط الورد' };
  if (actual.worked) return { ...base, status: outstanding ? 'partial' : 'done',
    message: !outstanding ? 'حفظت موضع وردك لليوم.' : activeGoals.every(item => item.minimumMet) ?
      'بلغت الحد الأدنى اليوم وحُفظ موضعك.' : 'يمكنك متابعة الورد من موضعك المحفوظ.', actionLabel: 'افتح الورد' };
  if (resting) return { ...base, status: 'rest', message: 'وقفة للورد في جدول اليوم.', actionLabel: 'افتح الورد' };
  if (outstanding) return { ...base, status: 'planned', message: 'تابع من آخر موضع محفوظ.', actionLabel: 'افتح الورد' };
  if (next) return { ...base, status: 'rest', message: `وردك القادم ${routineDateLabel(next.date)}.`, actionLabel: 'افتح الورد' };
  return { ...base, status: 'done', message: 'أكملت نطاقات الورد المضبوطة.', actionLabel: 'افتح الورد' };
}

function trainingToday(state, plan, today) {
  const training = state?.routines?.training;
  const actual = trainingActivity(state, today);
  const resting = routinesResting(plan, today);
  const session = resting && !actual.log ? null : trainingTargets(training, today, plan);
  const total = totalOf(session?.exercises ?? [], exercise => exercise.sets) || null;
  const next = trainingOccurrence(training, today, plan);
  const base = { done: actual.done, total, ...(next && { target: next.date }) };
  const rhythm = trainingRhythm(training, today, plan);
  if (rhythm) {
    const actionLabel = 'افتح التمرين';
    if (rhythm.status === 'done') return { ...base, status: 'done', message: 'حفظت حصة اليوم.', actionLabel };
    if (actual.worked) return { ...base, status: 'partial', message: 'حفظت ما أنجزته من الحصة.', actionLabel };
    if (rhythm.status === 'upcoming') return { ...base, status: 'unplanned', message: `يبدأ الإيقاع ${routineDateLabel(rhythm.date)}.`, actionLabel };
    if (rhythm.status === 'goal') return { ...base, status: 'rest', message: 'بلغت هدف الحصص في آخر سبعة أيام.', actionLabel };
    if (rhythm.status === 'recovery') return { ...base, status: 'rest', message: 'وقت التعافي حسب إيقاعك.', actionLabel };
    if (rhythm.status === 'rest') return { ...base, status: 'rest', message: 'وقفة تدريب اليوم.', actionLabel };
    if (!total) return { ...base, status: 'empty', message: 'أضف تمرينًا لحصصك.', actionLabel: 'أضف تمارين' };
    return { ...base, total: null, status: 'unplanned', message: 'يمكن أن تتمرّن اليوم عندما يتّسع وقتك.', actionLabel };
  }
  if (actual.worked) return { ...base, status: actual.log.complete ? 'done' : 'partial',
    message: actual.log.complete ? 'حفظت حصة اليوم.' : actual.log.closed ? 'حفظت الحصة عند الحد الأدنى.' : 'حفظت ما أنجزته من الحصة.', actionLabel: 'افتح التمرين' };
  if (actual.log?.skipped) return { ...base, total: null, status: 'rest', message: 'سجّلت أن الحصة لم تبدأ. راجع الموعد التالي عند الحاجة.', actionLabel: 'افتح التمرين' };
  if (!training?.settings) return { ...base, status: 'empty', message: 'حدّد هدف الحصص والتعافي.', actionLabel: 'اضبط التمرين' };
  if (training.settings.startsOn > today && next) return { ...base, status: 'unplanned', message: `أول حصة ${routineDateLabel(next.date)}.`, actionLabel: 'افتح التمرين' };
  if (resting || !session) return { ...base, status: 'rest', message: 'اليوم راحة وفق خطتك.', actionLabel: 'افتح التمرين' };
  if (!total) return { ...base, status: 'empty', message: 'أضف تمارين حصة اليوم.', actionLabel: 'أضف تمارين' };
  return { ...base, status: 'planned', message: session.deload ? 'حصة تخفيف حسب برنامجك.' : 'حصة اليوم جاهزة في برنامجك.', actionLabel: 'افتح الحصة' };
}

function habitsToday(state, plan, today) {
  const habits = state?.routines?.habits;
  const items = (habits?.items ?? []).filter(item => !item.endedOn || item.endedOn > today);
  const habitTasks = (state.tasks ?? []).filter(task => task.habit);
  const checked = new Map(habitActivity(state, today).measured.map(item => [item.routeTarget, item]));
  const resting = routinesResting(plan, today);
  const statuses = [
    ...items.map(item => ({ id: item.id, name: item.name, routeTarget: `legacy-habit-${item.id}~${today}`, progress: habitProgress(habits, item, today) })),
    ...habitTasks.map(task => ({ id: task.id, name: task.title, routeTarget: `${task.id}~${today}`, progress: activeTaskHabitProgress(task, today, state.goals) })),
  ].filter(row => row.progress?.settings);
  const quantified = statuses.filter(({ progress }) => !progress.resting && (!resting || progress.total > 0));
  const scheduled = new Map(quantified.map(({ id, name, routeTarget, progress }) => [routeTarget, {
    id, name, routeTarget, unit: progress.unit, done: progress.total, total: progress.target, completed: progress.completed,
    direction: progress.direction, minimum: progress.minimum, maximum: progress.maximum, confirmed: progress.confirmed,
    reachedMinimum: progress.reachedMinimum, exceeded: progress.exceeded,
  }]));
  const measures = [...checked.values(), ...[...scheduled.values()].filter(item => !checked.has(item.routeTarget))];
  const done = measures.filter(item => item.completed).length;
  const total = measures.length || null;
  const next = measures.find(item => !item.completed && item.done > 0) ?? measures.find(item => !item.completed);
  const base = { done, total, ...(next && { target: next.routeTarget }), measures };
  if (total && done === total) return { ...base, status: 'done', message: 'بلغت أهداف العادات المسجّلة اليوم.', actionLabel: 'افتح العادات' };
  if (next) {
    const amount = routineNumber(next.done);
    const target = routineNumber(next.total);
    const unit = next.unit === 'minutes' ? ' د' : '';
    const measure = next.direction === 'reduce' ? `سُجّل ${amount}${unit} · الهدف حتى ${target}${unit}` : `${amount} من ${target}${unit}`;
    const description = next.unit === 'check' ? `سجّل عادتك «${next.name}» عند إنجازها.` : `${next.name} · ${measure}${next.reachedMinimum ? ' · بلغ الحد الأدنى' : ''}`;
    return { ...base, status: measures.some(item => item.done > 0 || item.confirmed) ? 'partial' : 'planned', message: description, actionLabel: 'سجّل تقدّمك' };
  }
  if (items.length || habitTasks.length) return { ...base, status: 'rest', message: 'ما فيه عادة مطلوبة اليوم وفق خطتك.', actionLabel: 'افتح العادات' };
  return { ...base, status: 'empty', message: 'أضف عادة اخترتها لنفسك.', actionLabel: 'أضف عادة' };
}

function financeToday(state, _plan, today) {
  const { operations, reviewed, done } = financeActivity(state, today);
  const message = reviewed ? 'راجعت سجلك اليوم.' : operations ? `العمليات المحفوظة اليوم · ${routineNumber(operations)}` : 'يمكنك مراجعة سجلك والدفعات القادمة.';
  return { done, total: null, unit: operations ? 'عملية' : 'مراجعة', status: reviewed || operations ? 'done' : 'unplanned',
    message, actionLabel: reviewed ? 'افتح المالية' : 'راجع السجل', reviewed, ...(reviewed ? {} : { target: 'review' }) };
}

const daily = { tasks: tasksToday, quran: quranToday, training: trainingToday, habits: habitsToday, finance: financeToday };
const saved = { tasks: taskActivity, quran: quranActivity, training: trainingActivity, habits: habitActivity, finance: financeActivity };

export function dailyEngagement(state = {}, plan, today) {
  return enabled(state).map(domain => ({ ...domain, ...daily[domain.kind](state, plan, today) }));
}

export function engagementWeek(state = {}, plan, today) {
  const week = weekStartFor(today, plan?.weekStart ?? state.settings?.weekStart);
  const days = Array.from({ length: 7 }, (_, offset) => shiftDate(week, offset));
  return enabled(state).map(domain => {
    const entries = days.map(day => {
      const future = day > today;
      if (future) return { day, done: null, unit: domain.unit, worked: false, future };
      const activity = saved[domain.kind](state, day);
      const unit = domain.kind === 'finance' && activity.reviewed && !activity.operations ? 'مراجعة' : domain.unit;
      return { day, done: activity.done, unit, worked: activity.worked > 0, future };
    });
    return { ...domain, activeDays: entries.filter(item => item.worked).length, days: entries };
  });
}
