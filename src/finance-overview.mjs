import { financeSummary, formatFinanceAmount, posted, withFinanceDefaults } from './finance.mjs';
import { accountMovements, movementIncludedInCheck } from './finance-ledger.mjs';

const splitKeys = ['saving', 'investment', 'spending'];
export const defaultIncomeSplit = Object.freeze({ saving: 34, investment: 33, spending: 33 });
const digits = value => String(value ?? '').replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).trim();

// Thirds keep the original allocation: any remaining minor units go to saving, then investment.
function thirds(amount) {
  const whole = Math.floor(Math.abs(amount) / 3) * Math.sign(amount);
  const remainder = amount - whole * 3;
  return {
    saving: whole + Math.sign(remainder),
    investment: whole + (Math.abs(remainder) === 2 ? Math.sign(remainder) : 0),
    spending: whole,
  };
}

export function financeIncomeSplit(value) {
  const split = value?.incomeSplit;
  return split && splitKeys.every(key => Number.isInteger(split[key])) ? { ...split } : { ...defaultIncomeSplit };
}

const isDefaultSplit = split => splitKeys.every(key => split[key] === defaultIncomeSplit[key]);

// Amounts are stored in minor currency units; nothing is lost to rounding.
export function allocateIncome(amount, split = defaultIncomeSplit) {
  if (isDefaultSplit(split)) return thirds(amount);
  const parts = Object.fromEntries(splitKeys.map(key => [key, Math.floor(amount * split[key] / 100)]));
  let rest = amount - splitKeys.reduce((sum, key) => sum + parts[key], 0);
  for (const key of splitKeys) {
    if (!rest) break;
    if (!split[key]) continue;
    parts[key] += 1;
    rest -= 1;
  }
  return parts;
}

export function saveIncomeSplit(value, draft) {
  const split = {};
  for (const key of splitKeys) {
    const text = digits(draft[key]);
    if (!/^\d{1,3}$/.test(text) || Number(text) > 100) throw Error('أدخل نسبًا صحيحة بين صفر و١٠٠.');
    split[key] = Number(text);
  }
  if (splitKeys.reduce((sum, key) => sum + split[key], 0) !== 100) throw Error('مجموع النسب يجب أن يساوي ١٠٠٪.');
  return { ...withFinanceDefaults(value), incomeSplit: split };
}

export function financeOverview(value, today) {
  const state = withFinanceDefaults(value);
  const current = item => !today || item.date <= today;
  const recorded = {
    ...state,
    transactions: state.transactions.filter(current),
    debts: state.debts.filter(current),
    payments: state.payments.filter(current),
  };
  const summary = financeSummary(recorded, today, null);
  const balances = new Map(summary.balances.map(row => [row.currency, row]));
  const transactions = new Map(recorded.transactions.map(row => [row.id, row]));
  const advances = new Map();
  for (const debt of summary.debts) {
    const source = transactions.get(debt.sourceTransactionId);
    if (!source || !posted(source)) continue;
    const position = advances.get(debt.currency) ?? { out: 0, paid: 0, remaining: 0 };
    position.out += source.amount;
    position.paid += debt.paid;
    position.remaining += debt.remaining;
    advances.set(debt.currency, position);
  }
  const adjustments = new Map();
  const adjust = (currency, amount) => adjustments.set(currency, (adjustments.get(currency) ?? 0) + amount);
  // An account balance check already includes the operations up to that point.
  for (const account of state.accounts) {
    const key = item => `${item.date}T${item.time || '00:00'}`;
    const check = (account.checks ?? []).filter(current).sort((left, right) => key(left).localeCompare(key(right))).at(-1);
    if (check) adjust(account.currency, check.amount - accountMovements(recorded, account.id)
      .filter(item => movementIncludedInCheck(item, check)).reduce((total, item) => total + item.change, 0));
  }
  // Fees are accounted for by financeSummary. Only exchange and transfers in progress affect cash by currency.
  for (const item of state.transactions) {
    if (item.kind !== 'transfer' || !posted(item)) continue;
    const sent = current(item);
    const received = current({ date: item.receivedDate ?? item.date });
    if (item.currency === item.toCurrency && sent === received) continue;
    if (sent) adjust(item.currency, -item.amount);
    if (received) adjust(item.toCurrency, item.received);
  }
  const split = financeIncomeSplit(state);
  const month = today?.slice(0, 7);
  const thisMonth = item => !month || item.date.startsWith(month);
  const monthly = new Map();
  const monthTotals = currency => {
    if (!monthly.has(currency)) monthly.set(currency, { income: 0, spent: 0, debtPaid: 0, advanceOpen: 0 });
    return monthly.get(currency);
  };
  const advanceSources = new Set(summary.debts.filter(debt => debt.direction === 'receivable' && debt.sourceTransactionId).map(debt => debt.sourceTransactionId));
  for (const item of recorded.transactions) {
    if (!posted(item) || !thisMonth(item)) continue;
    if (item.kind === 'income') monthTotals(item.currency).income += item.amount;
    if (item.kind === 'expense' && !advanceSources.has(item.id)) monthTotals(item.currency).spent += item.amount;
    if (item.kind === 'refund') monthTotals(item.currency).spent -= item.amount;
    if (item.kind === 'transfer' && item.fee) monthTotals(item.currency).spent += item.fee;
  }
  for (const debt of summary.debts) {
    const paidNow = debt.payments.filter(thisMonth).reduce((sum, payment) => sum + payment.amount, 0);
    if (debt.direction === 'payable') monthTotals(debt.currency).debtPaid += paidNow;
    const source = transactions.get(debt.sourceTransactionId);
    // Money paid on someone's behalf this month is unavailable for spending until it comes back.
    if (debt.direction === 'receivable' && source && posted(source) && thisMonth(source)) monthTotals(debt.currency).advanceOpen += debt.remaining;
  }
  const currencies = [...new Set([state.currency, ...balances.keys(), ...adjustments.keys()].filter(Boolean))];
  return currencies.map(currency => {
    const { income = 0, expenses = 0, debtPaid = 0, debtReceived = 0, borrowed = 0, lent = 0, payable = 0, receivable = 0 } = balances.get(currency) ?? {};
    const advance = advances.get(currency);
    const spent = expenses - (advance?.out ?? 0);
    const changeFromAdvances = (advance?.paid ?? 0) - (advance?.out ?? 0);
    // Borrowed money is cash you hold and owe; lent money is cash you are owed. Neither is income or spending.
    const funds = income + debtReceived + borrowed - lent - (advance?.paid ?? 0) - debtPaid + (adjustments.get(currency) ?? 0);
    const cash = funds - spent + changeFromAdvances;
    const period = monthly.get(currency) ?? { income: 0, spent: 0, debtPaid: 0, advanceOpen: 0 };
    const allocation = allocateIncome(period.income, split);
    const availableSpending = allocation.spending - period.spent - period.advanceOpen;
    return {
      currency, expenses: spent, payable, receivable, cash,
      netPosition: cash + receivable - payable,
      month: { income: period.income, spent: period.spent, debtPaid: period.debtPaid },
      split, spendingLimit: allocation.spending, availableSpending,
      buckets: { ...allocation, spending: availableSpending },
    };
  });
}

export function financeSpendingWarning(value, today) {
  const spending = financeOverview(value, today);
  for (const row of spending) {
    const { currency, availableSpending: remaining, spendingLimit } = row;
    // Without income recorded this month there is no allowance to warn about.
    if (spendingLimit <= 0) continue;
    if (remaining > 0 && remaining > Math.ceil(spendingLimit / 10)) continue;
    const exhausted = remaining <= 0;
    return {
      currency,
      remaining,
      level: exhausted ? 'exhausted' : 'low',
      title: exhausted ? 'نفدت ميزانية المصروفات' : 'أوشكت ميزانية المصروفات على النفاد',
      message: exhausted ? 'أوقف المصروفات الجديدة حتى تضيف رصيدًا.' : `متاح للمصروفات ${formatFinanceAmount(remaining, currency)}.`,
    };
  }
  return null;
}
