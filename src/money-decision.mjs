import { reviewAgendaMove } from './agenda-move.mjs';
import { financeAmountInput, financeSummary, parseFinanceAmount, posted, withFinanceDefaults } from './finance.mjs';
import { accountBalance, forecastFinance, movementIncludedInCheck } from './finance-ledger.mjs';
import { taskLifeArea } from './life-areas.mjs';
import { buildPlan, planDisplacements, shiftDate, taskPriority, timestampForMinute } from './schedule.mjs';
import { categoriesForTask, validTaskDate } from './task-links.mjs';

export const moneyDecisionCurrency = 'SAR';
export const moneyDecisionDays = 21;

const stop = message => ({ blocked: true, message });
const sameId = (first, second) => String(first) === String(second);
const zeroAmount = /^[0٠۰]+(?:[.,٫][0٠۰]{1,2})?$/;

function parseAmount(value, allowZero = false) {
  if (allowZero && zeroAmount.test(String(value ?? '').trim())) return 0;
  return parseFinanceAmount(value, moneyDecisionCurrency);
}

export function readMoneyDecision({ balance, obligations, receipts = [] }, today) {
  const amount = parseAmount(balance, true);
  if (amount === null) return stop('أدخل المبلغ المتاح بعد استبعاد الاحتياطي. يمكن إدخال صفر.');
  const parseRows = rows => rows.map(row => ({
    amount: parseAmount(row.amount),
    date: row.date,
  }));
  const dues = parseRows(obligations);
  const payouts = parseRows(receipts);
  if (!dues.length || [...dues, ...payouts].some(row => row.amount === null || !validTaskDate(row.date) || row.date < today)) {
    return stop('أدخل المبلغ وتاريخًا من اليوم فصاعدًا لكل دفعة أو تحصيل.');
  }
  return { blocked: false, available: amount, dues, payouts };
}

export function ledgerMoneyDecisionDraft(ledger, today, cutoff) {
  if (!validTaskDate(today) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cutoff ?? '')) return null;
  const currency = moneyDecisionCurrency;
  const state = withFinanceDefaults(ledger);
  const forecast = forecastFinance(state, today, { currency, horizon: moneyDecisionDays - 1 });
  if (!forecast.complete || financeSummary(state, today, null).openDebts.some(debt =>
    debt.currency === currency && debt.direction === 'payable' && !debt.due)) return null;
  const accounts = forecast.accounts.map(account => accountBalance(state, account.id, today, cutoff));
  if (accounts.some(account => !account?.check || account.check.date !== today)) return null;
  const debtCurrencies = new Map(state.debts.map(debt => [debt.id, debt.currency]));
  const unassigned = row => !row.accountId && row.currency === currency && row.date === today &&
    (row.time || '00:00') <= cutoff && accounts.some(account => !movementIncludedInCheck(row, account.check));
  if (state.transactions.some(row => posted(row) && unassigned(row)) || state.payments.some(row =>
    unassigned({ ...row, currency: debtCurrencies.get(row.debtId) }))) return null;
  const available = accounts.reduce((sum, account) => sum + account.calculated, 0) - forecast.reserve;
  if (!Number.isSafeInteger(available) || available < 0) return null;

  const byDate = new Map();
  for (const item of forecast.obligations) {
    if (item.kind !== 'expense' || item.certainty !== 'confirmed') continue;
    if (item.date < today) return null;
    byDate.set(item.date, (byDate.get(item.date) ?? 0) + item.amount);
  }
  if (!byDate.size || byDate.size > 8) return null;
  const draft = { balance: financeAmountInput(available, currency), obligations: [...byDate].map(([date, amount]) =>
    ({ date, amount: financeAmountInput(amount, currency) })) };
  return readMoneyDecision(draft, today).blocked ? null : draft;
}

export function moneyProjection({ available, dues, payouts }, workPayout) {
  const incoming = workPayout ? [...payouts, workPayout] : payouts;
  return [...new Set(dues.map(row => row.date))].sort().map(date => {
    const owed = dues.filter(row => row.date <= date).reduce((total, row) => total + row.amount, 0);
    // Date-level inputs cannot establish whether receipts on the due day clear first.
    const received = incoming.filter(row => row.date < date).reduce((total, row) => total + row.amount, 0);
    return { date, owed, received, balance: available + received - owed };
  });
}

export function moneyWorkTasks(state) {
  return state.tasks.filter(task => taskLifeArea(task, state.goals) === 'work' &&
    !task.completed && !task.completedDay && !task.habit && (task.doneMinutes ?? 0) < task.minutes &&
    !task.repeat && !task.calendarSlot && !task.approvedSlot && !task.urgentSlot && !task.fixedDay &&
    taskPriority(task) !== 0 && categoriesForTask(task).length > 0);
}

export function readWorkPayout({ amount, date }, workDay) {
  const parsed = parseAmount(amount);
  return parsed !== null && validTaskDate(date) && date >= workDay ? { amount: parsed, date } : null;
}

export function moneyWorkMove({ taskId, day, time, allowLearning, minimum, through }) {
  const [hours, minutes] = time.split(':').map(Number);
  return { source: { taskId }, placement: 'money-work',
    target: { day, start: hours * 60 + minutes, through,
      learningMinimum: allowLearning ? (String(minimum ?? '').trim() ? Number(minimum) : NaN) : null } };
}

const timedParts = status => (status?.bookings ?? []).map(({ day, start, end, blockId, occurrenceDay }) =>
  ({ day, start, end, blockId, occurrenceDay }));

function learningMinutes(state, plan, from, through) {
  return state.tasks.filter(task => taskLifeArea(task, state.goals) === 'learning')
    .flatMap(task => plan.tasks[task.id]?.bookings ?? [])
    .filter(part => part.day >= from && part.day <= through)
    .reduce((time, part) => time + part.end - part.start, 0);
}

export function reviewMoneySchedule(state, move, options) {
  const task = moneyWorkTasks(state).find(item => sameId(item.id, move.source.taskId));
  if (!task) return stop('اختر مهمة عمل مرنة من قائمة المهام.');
  const { day: date, start, through, learningMinimum } = move.target;
  const { from, now } = options;
  if (!validTaskDate(date) || !validTaskDate(through) || date < from || through < date ||
      through > shiftDate(from, moneyDecisionDays - 1) || !Number.isInteger(start) ||
      start < 0 || start >= 1440 || (learningMinimum !== null && (!Number.isSafeInteger(learningMinimum) || learningMinimum < 0))) {
    return stop('اختر وقت عمل صالحًا حتى آخر دفعة ضمن ٢١ يومًا، وحدًا أدنى واضحًا للتعلّم عند السماح بنقله.');
  }
  const clock = { ...options, days: moneyDecisionDays, includeAlternatives: false };
  const before = buildPlan(state, clock);
  const day = before.days.find(item => item.date === date);
  const remaining = before.tasks[task.id]?.remaining ?? 0;
  const end = start + remaining;
  if (!day?.prayers || day.closed || !remaining || end + (task.doneMinutes ?? 0) > 1440) {
    return stop('لا تتوفر أجندة مؤكدة لهذا الحجز أو يتجاوز الوقت نهاية اليوم.');
  }
  const startAt = timestampForMinute(date, start, day.timeZone);
  if (!Number.isFinite(startAt) || startAt < new Date(now).getTime()) return stop('اختر وقتًا لم يبدأ بعد.');
  const categories = categoriesForTask(task);
  const block = day.blocks.find(item => item.kind === 'work' && !item.protected && !item.fallback && start >= item.start && end <= item.end &&
    item.categoryIds?.some(id => categories.includes(String(id))));
  if (!block || day.blocks.some(item => item.protected && item.start < end && start < item.end)) {
    return stop('اختر فترة عمل مخصّصة لفئة المهمة تتّسع لكل المدة، خارج الفترات المحمية.');
  }
  const calendarSlot = { day: date, blockId: block.id, start, end, offset: start - (block.anchorStart ?? block.start),
    categoryIds: block.categoryIds, anchorBasis: block.anchorBasis };
  const reviewed = reviewAgendaMove(state, { source: move.source, placement: 'slot', target: { calendarSlot } }, { ...clock, baseline: before });
  if (reviewed.blocked) return reviewed;
  if (reviewed.sessions.length !== 1 || reviewed.afterPart?.day !== date || reviewed.afterPart.start !== start || reviewed.afterPart.end !== end) {
    return stop('تعذّر حجز كامل المدة في الفترة المحددة.');
  }
  const after = buildPlan({ ...state, tasks: reviewed.tasks }, clock);
  if (planDisplacements(state.tasks, before, after, task.id, { protectFlexible: true }).length) {
    return stop('يفقد أحد البنود وقتًا مجدولًا أو يتأخر عن موعده. جرّب وقتًا آخر.');
  }
  const changes = [];
  for (const item of state.tasks) {
    if (sameId(item.id, task.id)) continue;
    const previous = timedParts(before.tasks[item.id]);
    const current = timedParts(after.tasks[item.id]);
    if (JSON.stringify(previous) === JSON.stringify(current)) continue;
    if (learningMinimum === null || taskLifeArea(item, state.goals) !== 'learning' ||
        item.habit || item.calendarSlot || item.approvedSlot || item.urgentSlot || item.fixedDay || taskPriority(item) === 0) {
      return stop(`يغيّر هذا الوقت حجز «${item.title}» خارج نطاق التعديل المحدّد.`);
    }
    changes.push({ id: item.id, title: item.title, previous, current });
  }
  const learning = { before: learningMinutes(state, before, from, through),
    after: learningMinutes(state, after, from, through), minimum: learningMinimum };
  if (learningMinimum !== null && learning.after < learningMinimum) return stop('تتبقى ساعات تعلّم أقل من الحد الذي حدّدته.');
  const selected = { id: task.id, title: task.title, remaining, before: timedParts(before.tasks[task.id]), after: timedParts(after.tasks[task.id]) };
  const effect = { selected, changes, learning, through };
  return { ...reviewed, effect, moneySignature: JSON.stringify(effect), confirm: true,
    title: 'معاينة حجز العمل', message: 'حُفظ موعد العمل في التقويم.' };
}
