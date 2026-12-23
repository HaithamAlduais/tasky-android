import {
  currencyCode, entryDate, existingRow, newId, requiredAmount, requiredTitle, saveRow, withFinanceDefaults,
} from './finance.mjs';
import { cycleDay, saveFinanceObligation } from './finance-ledger.mjs';

const priorities = { high: 0, medium: 1, low: 2 };
export const purchasePriorities = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };
const digits = value => String(value ?? '').replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).trim();

// Whole months left until a target date, counting the current month when the date is still ahead.
export function monthsUntil(today, date) {
  const [year, month, day] = today.split('-').map(Number);
  const [toYear, toMonth, toDay] = date.split('-').map(Number);
  const months = (toYear - year) * 12 + toMonth - month + (toDay >= day ? 1 : 0);
  return Math.max(months, date >= today ? 1 : 0);
}

function planCurrency(state, draft, previous) {
  return previous?.currency ?? currencyCode(draft.currency || state.currency);
}

export function saveSavingsGoal(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.goals, draft.id);
  const currency = planCurrency(state, draft, previous);
  const goal = { id: previous?.id ?? newId(), title: requiredTitle(draft.title), currency,
    target: requiredAmount(draft.target, currency), date: entryDate(draft.date), contributions: previous?.contributions ?? [] };
  return { ...state, currency: state.currency || currency, goals: saveRow(state.goals, goal) };
}

export function addGoalContribution(value, goalId, draft) {
  const state = withFinanceDefaults(value);
  const goal = existingRow(state.goals, goalId);
  if (!goal) throw Error('اختر هدفًا.');
  const contribution = { id: newId(), amount: requiredAmount(draft.amount, goal.currency), date: entryDate(draft.date) };
  return { ...state, goals: saveRow(state.goals, { ...goal, contributions: [...goal.contributions, contribution] }) };
}

export function savePurchasePlan(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.purchases, draft.id);
  const currency = planCurrency(state, draft, previous);
  if (!Object.hasOwn(priorities, draft.priority)) throw Error('اختر أولوية الشراء.');
  const purchase = { id: previous?.id ?? newId(), title: requiredTitle(draft.title), currency,
    price: requiredAmount(draft.price, currency), date: entryDate(draft.date), priority: draft.priority,
    saved: previous?.saved ?? 0, ...(draft.done ?? previous?.done ? { done: true } : {}) };
  return { ...state, currency: state.currency || currency, purchases: saveRow(state.purchases, purchase) };
}

export function saveInvestmentPlan(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.investments, draft.id);
  const currency = planCurrency(state, draft, previous);
  const horizon = Number(digits(draft.horizon));
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 600) throw Error('أدخل المدة بالأشهر من ١ إلى ٦٠٠.');
  const plan = { id: previous?.id ?? newId(), title: requiredTitle(draft.title), currency,
    monthly: requiredAmount(draft.monthly, currency), horizon, start: entryDate(draft.start) };
  return { ...state, currency: state.currency || currency, investments: saveRow(state.investments, plan) };
}

export function removeFinancePlan(value, kind, id) {
  const state = withFinanceDefaults(value);
  const field = { goal: 'goals', purchase: 'purchases', investment: 'investments' }[kind];
  if (!field) throw Error('اختر خطة.');
  return { ...state, [field]: state[field].filter(row => row.id !== id) };
}

export function financePlans(value, today, currency) {
  const state = withFinanceDefaults(value);
  const mine = row => !currency || row.currency === currency;
  const goals = state.goals.filter(mine).map(goal => {
    const saved = goal.contributions.reduce((sum, row) => sum + row.amount, 0);
    const left = Math.max(0, goal.target - saved);
    const months = monthsUntil(today, goal.date);
    return { ...goal, saved, left, progress: Math.min(1, saved / goal.target), months,
      monthlyNeeded: left && months ? Math.ceil(left / months) : left, late: Boolean(left && goal.date < today) };
  });
  const purchases = state.purchases.filter(mine).filter(row => !row.done).map(row => {
    const months = monthsUntil(today, row.date);
    return { ...row, months, monthlyNeeded: months ? Math.ceil(row.price / months) : row.price };
  }).sort((left, right) => priorities[left.priority] - priorities[right.priority] || left.date.localeCompare(right.date));
  const investments = state.investments.filter(mine).map(plan => {
    const elapsed = today >= plan.start ? Math.min(plan.horizon, monthsUntil(plan.start, today)) : 0;
    const end = cycleDay(plan.start, 'monthly', plan.horizon);
    return { ...plan, total: plan.monthly * plan.horizon, elapsed, planned: plan.monthly * elapsed, end };
  });
  const monthlySaving = [...goals, ...purchases].reduce((sum, row) => sum + row.monthlyNeeded, 0);
  const monthlyInvesting = investments.filter(plan => plan.elapsed < plan.horizon).reduce((sum, plan) => sum + plan.monthly, 0);
  return { goals, purchases, investments, monthlySaving, monthlyInvesting };
}

// Subscriptions are recurring obligations, so renewals also reach the forecast and the upcoming list.
const perMonth = { weekly: amount => Math.round(amount * 52 / 12), monthly: amount => amount,
  quarterly: amount => Math.round(amount / 3), yearly: amount => Math.round(amount / 12) };

export function saveSubscription(value, draft) {
  const state = withFinanceDefaults(value);
  if (!Object.hasOwn(perMonth, draft.repeat)) throw Error('اختر دورة التجديد.');
  const previous = existingRow(state.obligations, draft.id);
  const next = saveFinanceObligation(state, { ...draft, kind: 'expense', certainty: 'confirmed',
    active: previous ? previous.active !== false : true });
  const id = previous?.id ?? next.obligations.at(-1).id;
  return { ...next, obligations: next.obligations.map(row => row.id === id ? { ...row, subscription: true } : row) };
}

export function setSubscriptionStatus(value, id, status, today) {
  const state = withFinanceDefaults(value);
  const item = existingRow(state.obligations, id);
  if (!item?.subscription) throw Error('اختر اشتراكًا.');
  if (!['active', 'paused', 'cancelled'].includes(status)) throw Error('اختر حالة الاشتراك.');
  const { cancelledOn, status: _old, ...rest } = item;
  const row = { ...rest, active: status === 'active', ...(status !== 'active' && { status }),
    ...(status === 'cancelled' && { cancelledOn: entryDate(today) }) };
  return { ...state, obligations: saveRow(state.obligations, row) };
}

export function subscriptionRenewal(item, today) {
  if (!item.repeat) return item.nextDate;
  for (let index = 0; index < 2000; index += 1) {
    const date = cycleDay(item.nextDate, item.repeat, index);
    if (date >= today) return date;
  }
  return item.nextDate;
}

export function financeSubscriptions(value, today) {
  const state = withFinanceDefaults(value);
  const rows = state.obligations.filter(item => item.subscription).map(item => ({
    ...item, state: item.active !== false ? 'active' : item.status === 'cancelled' ? 'cancelled' : 'paused',
    renewal: subscriptionRenewal(item, today), monthly: perMonth[item.repeat]?.(item.amount) ?? 0,
  })).sort((left, right) => (left.state !== 'active') - (right.state !== 'active') || left.renewal.localeCompare(right.renewal));
  const totals = new Map();
  for (const row of rows) if (row.state === 'active') totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.monthly);
  return { rows, active: rows.filter(row => row.state === 'active'), monthlyTotals: [...totals].map(([currency, amount]) => ({ currency, amount })) };
}

// Only suggest: existing scheduled payments are never relabelled without the person's tap.
const knownServices = /netflix|نتفلكس|نتفليكس|shahid|شاهد|spotify|سبوتي|anghami|أنغامي|انغامي|youtube|يوتيوب|apple|icloud|آبل|disney|ديزني|osn|starz|amazon|prime|أمازون|chatgpt|openai|claude|google one|microsoft|office|xbox|playstation|بلايستيشن|اشتراك|subscription/i;

export function subscriptionCandidates(value) {
  const state = withFinanceDefaults(value);
  return state.obligations.filter(item => !item.subscription && item.kind === 'expense' && perMonth[item.repeat] && knownServices.test(item.title));
}

export function markAsSubscription(value, id) {
  const state = withFinanceDefaults(value);
  const item = existingRow(state.obligations, id);
  if (!item || item.kind !== 'expense' || !perMonth[item.repeat]) throw Error('اختر موعدًا متكرّرًا للدفع.');
  return { ...state, obligations: saveRow(state.obligations, { ...item, subscription: true }) };
}
