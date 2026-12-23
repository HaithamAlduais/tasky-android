
import { financeOverview } from './finance-overview.mjs';
import { financeAmountInput, financeSummary, saveFinanceDebt, saveFinanceTransaction, setFinanceCurrency } from './finance.mjs';
import { recordBankReceivable } from './finance-bank.mjs';
import { saveFinanceAccount, saveFinanceTransfer } from './finance-ledger.mjs';
import { saveNote } from './notebook.mjs';
import { habitProgress, recordHabit, saveHabit } from './routines.mjs';
import { automaticMuhasaba, buildPlan, defaultSettings, previewBlockTimes, reflowPeriodAppointments, shiftDate, weekday } from './schedule.mjs';
import { applyOccurrenceProgress, confirmProgress, setProgress } from './task-occurrences.mjs';
import { buildWidgetSnapshot } from './widget-model.mjs';
import { reviewAgendaMove } from './agenda-move.mjs';
import { reviewCopyDay } from './copy-day.mjs';
import { focusSessionView, startFocusSession } from './focus-session.mjs';

export const tourDay = '2026-11-23';
export const tourNow = new Date(tourDay + 'T08:00:00+03:00');
const tourDays = [tourDay, shiftDate(tourDay, 1), shiftDate(tourDay, 2)];
const weekdays = [0, 1, 2, 3, 4, 5, 6];
const location = { latitude: 24.71, longitude: 46.68, timeZone: 'Asia/Riyadh', method: 'UmmAlQura' };
const category = { id: 'review', title: 'الدراسة', minPart: 15, split: true, linkedOnly: true };
const study = { id: 'morning', title: 'مراجعة الصباح', kind: 'work', start: '09:00', end: '10:00', categoryIds: [category.id] };
const studyLater = { ...study, id: 'afternoon', title: 'مراجعة المساء', start: '15:40', end: '16:20' };
const task = (id, title, fields) => ({ id, title, categoryId: category.id, minutes: 30, priority: 4, ...fields });
const progress = (item, minutes) => confirmProgress(item, setProgress(item, minutes), tourDay);

function schedule(tasks, periods = [study], { rest = [], restToday = false, prayers = false, goals = [] } = {}) {
  const state = {
    tasks, goals, modules: [], routines: {}, categories: [category],
    settings: { ...defaultSettings, flexibleTime: true, location: prayers ? location : { timeZone: location.timeZone },
      workDays: weekdays, schedules: { work: periods, rest },
      overrides: restToday ? { [tourDay]: { type: 'rest' } } : {} },
  };
  const plan = buildPlan(state, { from: tourDay, now: tourNow, days: tourDays.length });
  return { state, plan, days: plan.days.filter(day => tourDays.includes(day.date)) };
}

function intro() {
  return { kind: 'intro' };
}

function calendarViewsDemo(stage) {
  const booking = task('view-task', 'مراجعة الشرائح', { due: tourDay });
  return { kind: 'calendar-views', ...schedule([booking], undefined, { prayers: true }), taskId: booking.id, stage };
}

function weekSetupDemo(stage) {
  const period = stage === 1 ? { title: 'العمل', start: { prayer: 'fajr', edge: 'end' }, end: { prayer: 'dhuhr' } } :
    { title: 'النوم', start: { night: 'half' }, end: { night: 'nightEnd', offset: -automaticMuhasaba.beforeFajr } };
  const timing = stage && previewBlockTimes(tourDay, { ...period, id: 'tour-week' }, { ...defaultSettings, location, automaticSchedule: true });
  return { kind: 'week-setup', stage, title: period.title, timing,
    anchor: stage === 1 ? 'بعد الفجر حتى الظهر' : 'من منتصف الليل الشرعي حتى القيام' };
}

function quickAddDemo(stage) {
  return { kind: 'quick-add', stage, title: 'راجع الشرائح',
    goal: 'الاستعداد للاختبار', milestone: 'المراجعة الأخيرة', minutes: 30 };
}

function copyDayDemo(stage) {
  const start = { prayer: 'fajr', edge: 'end' };
  const source = { ...study, start, end: { prayer: 'dhuhr' }, days: [weekday(tourDay)] };
  const periods = stage === 2 ? [source, { ...study, id: 'occupied', title: 'فترة سابقة', start,
    end: { prayer: 'dhuhr' }, days: [weekday(tourDays[1])] }] : [source];
  const base = schedule([], periods, { prayers: true });
  const copy = stage ? reviewCopyDay(base.state, { sourceDate: tourDay, weekdays: tourDays.slice(1).map(weekday), today: tourDay, now: tourNow }) : null;
  const plan = copy?.changed ? buildPlan({ ...base.state, settings: copy.settings }, { now: tourNow, from: tourDay, days: 3 }) : base.plan;
  const rows = plan.days.map(day => ({ date: day.date, period: day.blocks.find(block => block.title === source.title) })).filter(row => row.period);
  return { kind: 'copy-day', rows, issue: copy?.issue };
}

function reorderDemo(stage) {
  const first = task('chapter', 'قراءة الفصل', { minutes: 25 });
  const second = task('review', 'مراجعة الملاحظات', { minutes: 20 });
  const third = task('send', 'إرسال الملخّص', { minutes: 15 });
  const baseline = schedule([first, second, third]);
  const checked = stage === 2 && reviewAgendaMove(baseline.state, {
    source: { taskId: third.id, orderScope: { kind: 'unlinked' } }, target: { taskId: second.id }, placement: 'depends-on',
  }, { now: tourNow, from: tourDay, days: 2 });
  return { kind: 'task-order', tasks: checked?.tasks ?? baseline.state.tasks, targetId: stage === 1 ? second.id : undefined,
    message: stage === 1 ? `«${third.title}» بعد اكتمال «${second.title}»` : checked?.message };
}

function calendarGesturesDemo(stage) {
  const item = task('calendar-edit', 'مراجعة الشرائح', { minutes: 25 });
  const baseline = schedule([item], undefined, { prayers: true });
  const original = baseline.plan.tasks[item.id].bookings[0];
  const options = { now: tourNow, from: tourDay, days: 3 };
  const moved = stage && reviewAgendaMove(baseline.state, {
    source: original, target: { day: tourDay, start: 560, end: 585 }, placement: 'calendar-move',
  }, options);
  const resized = stage === 2 && !moved.blocked && reviewAgendaMove({ ...baseline.state, tasks: moved.tasks }, {
    source: moved.afterPart, target: { day: tourDay, start: 560, end: 595 }, placement: 'calendar-resize',
  }, options);
  const result = resized || moved;
  return { kind: 'calendar-gestures', ...baseline, plan: result && !result.blocked ? buildPlan({ ...baseline.state, tasks: result.tasks }, options) : baseline.plan,
    taskId: item.id };
}

function categoryDemo(stage) {
  const item = task('chapter', 'مراجعة الفصل', { categoryId: stage ? category.id : '', due: tourDay });
  return { kind: 'calendar', ...schedule([item]), taskId: item.id, situation: stage ? 'ربطت المهمة بفئة الدراسة' : 'المهمة بلا فئة' };
}

function priorityDemo(stage) {
  const first = task('notes', 'ترتيب الملخّص');
  const second = task('chapter', 'تسليم الفصل', { minutes: 75,
    ...(stage === 1 && { priority: 1 }), ...(stage === 2 && { due: tourDay }) });
  return { kind: 'calendar', ...schedule([first, second]), taskId: second.id,
    situation: ['المهمتان بالأولوية نفسها', 'تسليم الفصل هام وعاجل', 'تسليم الفصل موعده اليوم'][stage] };
}

function goalDemo(stage) {
  const goal = { id: 'exam', title: 'الاستعداد للاختبار', due: tourDay,
    milestones: [{ id: 'summaries', title: 'الملخصات' }] };
  const item = task('summary', 'تلخيص الفصل', { minutes: 75,
    ...(stage && { goalId: goal.id, milestoneId: goal.milestones[0].id }) });
  return { kind: 'calendar', ...schedule([item], undefined, { goals: [goal] }), taskId: item.id,
    situation: stage ? 'الاستعداد للاختبار › الملخصات' : 'مهمة بلا هدف مرتبط' };
}

function capacityDemo(stage) {
  const dated = task('review', 'مراجعة وملخّص', { minutes: 90, due: tourDay });
  const rest = stage === 3 ? [] : [{ ...study, id: 'rest-period', title: 'فترة يوم الراحة', end: '09:30' }];
  const overlapping = { ...studyLater, start: '09:40', end: '10:20' };
  const periods = [study, stage === 2 ? overlapping : studyLater];
  return { kind: 'calendar', ...schedule([dated], periods, { rest, restToday: stage === 1 || stage === 3 }),
    taskId: dated.id, situation: ['فترتان متاحتان للفئة', 'يوم الراحة له فترة أقصر', 'تتداخل الفترتان جزئيًا', 'لا فترة مناسبة في هذا اليوم'][stage] };
}

function splittingDemo(stage) {
  const chosen = stage === 2 ? { minutes: 100, priority: 3, urgentSlot: { day: tourDay, start: 540, periods: [
    { blockId: study.id, start: 540, end: 600 }, { blockId: studyLater.id, start: 940, end: 980 },
  ] } } : {};
  const item = task('chapter', 'مراجعة طويلة', { minutes: 75, contiguous: !stage, due: tourDay, ...chosen });
  return { kind: 'calendar', ...schedule([item], [study, studyLater]), taskId: item.id,
    situation: ['الحجز متّصل', 'التقسيم مسموح', 'حجزت فترتي الصباح والمساء'][stage] };
}

function periodReflowDemo(stage) {
  const period = { ...study, title: 'الدراسة', end: '10:30' };
  const item = task('review', 'مراجعة الفصل', { minutes: 90, ...(stage === 2 && { due: tourDay }),
    calendarSlot: { day: tourDay, blockId: period.id, start: 540, end: 630, offset: 0, windowStart: 540 } });
  const baseline = schedule([item], [period]);
  if (!stage) return { kind: 'calendar', ...baseline, situation: 'الفترة تتسع للمهمة كاملة', taskId: item.id };
  const shorter = { ...period, end: '09:40' };
  const settings = { ...baseline.state.settings, overrides: { [tourDay]: { blocks: [shorter] } } };
  const state = { ...baseline.state, settings };
  state.tasks = reflowPeriodAppointments(baseline.state, state, tourNow);
  const plan = buildPlan(state, { from: tourDay, now: tourNow, days: 2 });
  return { kind: 'calendar', state, plan, days: plan.days, showReflowDays: stage === 1, taskId: item.id,
    situation: stage === 2 ? 'موعد التسليم اليوم' : 'تقصّرت الفترة إلى ٤٠ دقيقة' };
}

function dependencyDemo(stage) {
  const first = task('read', 'قراءة الفصل', { minutes: 40 });
  const second = task('write', 'كتابة الملخّص', { dependsOn: first.id });
  return { kind: 'calendar', ...schedule([stage ? progress(first, stage * 20) : first, second]),
    taskId: first.id, dependencyId: second.id, situation: ['لم تبدأ قراءة الفصل', 'سجّلت ٢٠ دقيقة', 'أكملت قراءة الفصل'][stage] };
}

function repeatDemo(stage) {
  const item = task('regular', 'تمرين الكتابة', { minutes: 20, repeat: { days: tourDays.map(weekday), from: tourDay, until: tourDays.at(-1) } });
  const repeated = stage ? applyOccurrenceProgress(item, item, tourDay, item.minutes, tourDay, confirmProgress) : item;
  const initial = saveHabit({}, { id: 'read', name: 'قراءة يومية', kind: 'build', simple: true, unit: 'check', target: 1,
    days: weekdays, startsOn: tourDay }, tourDay);
  const habits = stage ? recordHabit(initial, { id: 'read', day: tourDay, today: tourDay, type: 'toggle' }) : initial;
  return { kind: 'repeat', ...schedule([repeated]), taskId: item.id,
    habit: tourDays.map(day => habitProgress(habits, habits.items[0], day).completed) };
}

function prayerDemo(stage) {
  const work = { ...study, title: 'وقت الدراسة', start: '11:15', end: '13:15' };
  const item = task('reading', 'قراءة الفصل', { minutes: stage ? 50 : 25, due: tourDay });
  const demo = schedule([item], [work], { prayers: true });
  return { kind: 'calendar', ...demo, taskId: item.id,
    focusBlocks: day => day.blocks.filter(block => block.start < 13 * 60 + 15 && block.end > 11 * 60 + 15),
    situation: 'صلاة الظهر تبقى في فترتها' };
}

function alarmDemo(stage) {
  const item = task('study', 'مراجعة الفصل', { due: tourDay });
  const { plan, days } = schedule([item], undefined, { prayers: true });
  const prayer = days[0].blocks.find(block => block.prayer === 'dhuhr');
  const period = days[0].blocks.find(block => block.id === study.id);
  const booking = plan.tasks[item.id].bookings[0];
  if (stage === 0) return { kind: 'alarm', title: prayer.title, start: prayer.start, prayer: true, detail: 'أذان المسجد النبوي' };
  if (stage === 1) return { kind: 'alarm', title: item.title, start: booking.start, detail: 'إشعار بدء المهمة' };
  return { kind: 'alarm', title: period.title, start: period.start, detail: 'إشعار بدء الفترة' };
}

function widgetDemo(stage) {
  const { state } = schedule([task('current', 'مراجعة الفصل', { due: tourDay }), task('following', 'ترتيب الملخّص')]);
  const widget = buildWidgetSnapshot(state, new Date(tourDay + 'T09:00:00+03:00'));
  return { kind: 'widget', widget, expanded: Boolean(stage) };
}

function noteDemo(stage) {
  const draft = { id: 'tour-note', title: 'أفكار للمراجعة', body: 'أراجع الأمثلة ثم أكتب ملخّصًا قصيرًا.' };
  return { kind: 'notes', note: stage ? saveNote({}, draft, tourNow.getTime()).entries[0] : draft, saved: Boolean(stage) };
}

function startingFinance() {
  return saveFinanceTransaction(setFinanceCurrency({}, 'SAR'), { title: 'رصيد مضاف', kind: 'income', amount: '300', date: tourDay },
    { createId: () => 'tour-income' });
}

function expenseDemo(stage) {
  const before = startingFinance();
  const finance = stage ? saveFinanceTransaction(before, { amount: '42.50', kind: 'expense', title: 'مواصلات الجامعة',
    category: 'مواصلات', date: tourDay }, { createId: () => 'tour-expense' }) : before;
  return { kind: 'ledger', finance, balance: financeOverview(finance, tourDay)[0], entry: stage ? finance.transactions.at(-1) : null,
    example: 'مواصلات الجامعة', category: 'مواصلات', amount: 4250 };
}

function debtDemo(stage) {
  const before = startingFinance();
  const capture = { id: 'tour-capture', bank: 'stc', type: 'purchase', direction: 'out', amount: 4000, date: tourDay,
    time: '09:44', currency: 'SAR', merchant: 'متجر المثال', raw: 'شراء 40.00', source: 'app' };
  const advanced = stage ? recordBankReceivable(before, capture, { person: 'شخص في المثال' }) : before;
  const finance = stage === 2 ? saveFinanceDebt(advanced, { title: 'مبلغ مستعار', direction: 'payable', amount: '30', date: tourDay }) : advanced;
  return { kind: 'debt', finance, balance: financeOverview(finance, tourDay)[0], capture, stage };
}

function transferDemo(stage) {
  const state = { ...startingFinance(), accounts: [
    { id: 'a', currency: 'SAR', title: 'حسابي الأول', checks: [] },
    { id: 'b', currency: 'SAR', title: 'حسابي الثاني', checks: [] },
  ] };
  const finance = stage ? saveFinanceTransfer(state, { accountId: 'a', toAccountId: 'b', amount: '60', fee: stage === 2 ? '2' : '', date: tourDay }) : state;
  const fee = financeSummary(finance, tourDay, null).balances[0].expenses;
  return { kind: 'transfer', finance, outgoing: finance.accounts[0], incoming: finance.accounts[1], fee: financeAmountInput(fee, 'SAR'), stage };
}

function focusDemo(stage) {
  const session = startFocusSession([
    { taskId: 'focus-outline', title: 'مراجعة المسودة', minutes: 40 },
    { taskId: 'focus-slides', title: 'تجهيز الشرائح', minutes: 35 },
  ], { now: tourNow, cycle: true });
  return { kind: 'focus', ...focusSessionView(session, +tourNow + [0, 25, 30][stage] * 60_000) };
}

// The goal tree: a goal, its milestone and two tasks in order; the second waits until the first is done.
function goalTreeDemo(stage) {
  const nodes = [
    { id: 'goal', title: 'إنهاء الرواية', kind: 'goal', state: 'open' },
    { id: 'stage', title: 'المسودة', kind: 'milestone', state: 'open' },
    { id: 'write', title: 'كتابة الفصل', kind: 'task', state: 'open' },
    { id: 'review', title: 'مراجعة الفصل', kind: 'task', state: 'locked' },
  ];
  return { kind: 'goal-tree', nodes, focus: ['goal', 'stage', 'write'][stage] ?? 'goal' };
}

// The assistant: ask in plain words, see the change, approve it.
function assistantDemo(stage) {
  const messages = [{ from: 'owner', text: 'زر أمي بكرة ساعة' }];
  if (stage >= 1) messages.push({ from: 'assistant', preview: true, title: 'زيارة أمي', detail: 'السبت 17:36–18:36 · العلاقات' });
  if (stage >= 2) messages.push({ from: 'owner', text: 'أوافق' }, { from: 'assistant', text: 'حُفظت ✓' });
  return { kind: 'assistant', messages };
}

const demonstrations = { 'goal-tree': goalTreeDemo, assistant: assistantDemo, intro, 'calendar-views': calendarViewsDemo, 'week-setup': weekSetupDemo, 'copy-day': copyDayDemo, 'quick-add': quickAddDemo, reorder: reorderDemo,
  'calendar-gestures': calendarGesturesDemo,
  category: categoryDemo, priority: priorityDemo, goal: goalDemo, capacity: capacityDemo, 'period-reflow': periodReflowDemo, split: splittingDemo,
  dependency: dependencyDemo, focus: focusDemo, repeat: repeatDemo, prayer: prayerDemo, alarm: alarmDemo, widget: widgetDemo,
  notes: noteDemo, expense: expenseDemo, debt: debtDemo, transfer: transferDemo };

export function tourExample(id, stage = 0) {
  return demonstrations[id](stage);
}

