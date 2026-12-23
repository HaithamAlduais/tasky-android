export const emptyFinanceState = Object.freeze({
  currency: '', transactions: [], debts: [], payments: [], categories: [], people: [],
  accounts: [], obligations: [], categoryTargets: {}, reserve: {}, rules: [], journal: [],
  goals: [], purchases: [], investments: [], tagDirections: {},
});

export const withFinanceDefaults = state => ({ ...emptyFinanceState, ...state });

export const financeCurrencies = [
  ['SAR', 'الريال السعودي'], ['AED', 'الدرهم الإماراتي'], ['KWD', 'الدينار الكويتي'],
  ['QAR', 'الريال القطري'], ['BHD', 'الدينار البحريني'], ['OMR', 'الريال العُماني'],
  ['JOD', 'الدينار الأردني'], ['EGP', 'الجنيه المصري'], ['MAD', 'الدرهم المغربي'],
  ['TND', 'الدينار التونسي'], ['DZD', 'الدينار الجزائري'], ['IQD', 'الدينار العراقي'],
  ['USD', 'الدولار الأمريكي'], ['EUR', 'اليورو'], ['GBP', 'الجنيه الإسترليني'],
  ['CAD', 'الدولار الكندي'], ['AUD', 'الدولار الأسترالي'], ['TRY', 'الليرة التركية'],
  ['INR', 'الروبية الهندية'], ['JPY', 'الين الياباني'],
];

const maxMinorAmount = 99_999_999_999;
const normalizeText = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
const keyFor = value => normalizeText(value).toLocaleLowerCase('ar');
const digitsToAscii = value => String(value ?? '').replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));

export function categoryForTitle(rows, title, kind, currency) {
  const key = keyFor(title);
  if (!key) return '';
  const matches = new Map();
  for (const row of rows) {
    if (row.kind !== kind || row.currency !== currency || keyFor(row.title) !== key || !row.category) continue;
    matches.set(keyFor(row.category), row.category);
    if (matches.size > 1) return '';
  }
  return matches.values().next().value ?? '';
}

const localCurrencies = {
  'Asia/Riyadh': 'SAR', 'Asia/Dubai': 'AED', 'Asia/Kuwait': 'KWD', 'Asia/Qatar': 'QAR',
  'Asia/Bahrain': 'BHD', 'Asia/Muscat': 'OMR', 'Asia/Amman': 'JOD', 'Africa/Cairo': 'EGP',
  'Europe/London': 'GBP', 'America/New_York': 'USD',
};
export const suggestedCurrency = location => Object.hasOwn(localCurrencies, location?.timeZone) ? localCurrencies[location.timeZone] : '';

export function currencyCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('اختر عملة أو اكتب رمزها من ثلاثة أحرف.');
  const supported = Intl.supportedValuesOf?.('currency');
  if (supported && !supported.includes(code)) throw new Error('اكتب رمز عملة معروفًا مثل SAR أو USD.');
  return code;
}

const amountFormats = new Map();
function amountFormat(currency) {
  if (!amountFormats.has(currency)) {
    amountFormats.set(currency, new Intl.NumberFormat('ar', { style: 'currency', currency, currencyDisplay: 'code' }));
  }
  return amountFormats.get(currency);
}

export function parseFinanceAmount(input, currency) {
  if (!currency) return null;
  const places = amountFormat(currency).resolvedOptions().maximumFractionDigits;
  let value = digitsToAscii(input).trim().replace(/٫/g, '.');
  if (/^\d{1,3}(?:[٬,]\d{3})+\.\d+$/.test(value) || /^\d{1,3}(?:٬\d{3})+$/.test(value)) {
    value = value.replace(/[٬,]/g, '');
  } else if (!value.includes('.')) {
    value = value.replace(',', '.');
  }
  const match = /^(\d{1,11})(?:\.(\d+))?$/.exec(value);
  if (!match || (match[2]?.length ?? 0) > places) return null;
  const amount = Number(match[1]) * 10 ** places + Number((match[2] ?? '').padEnd(places, '0'));
  return Number.isSafeInteger(amount) && amount > 0 && amount <= maxMinorAmount ? amount : null;
}

export function financeAmountInput(amount, currency) {
  return String(amount / 10 ** amountFormat(currency).resolvedOptions().maximumFractionDigits);
}

export function formatFinanceAmount(amount, currency) {
  return amountFormat(currency).format(Number(financeAmountInput(amount, currency)));
}

const riyalAmountFormat = new Intl.NumberFormat('ar', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatFinanceDisplayAmount(amount, currency) {
  return currency === 'SAR' ? riyalAmountFormat.format(Number(financeAmountInput(amount, currency))) : formatFinanceAmount(amount, currency);
}

export const financeCurrencyLabel = currency => currency === 'SAR' ? 'الريال السعودي' : currency;

export function setFinanceCurrency(state, value) {
  return { ...withFinanceDefaults(state), currency: currencyCode(value) };
}

export function sensibleDate(value) {
  const text = digitsToAscii(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const date = new Date(`${text}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : '';
}

export function entryDate(value) {
  const day = sensibleDate(value);
  if (!day) throw new Error('أدخل تاريخًا صحيحًا.');
  return day;
}

export function entryTime(value) {
  const clock = digitsToAscii(value).trim();
  if (clock && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock)) throw new Error('أدخل وقتًا صحيحًا.');
  return clock;
}

export function requiredAmount(value, currency) {
  const amount = parseFinanceAmount(value, currency);
  if (amount === null) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر حسب عملة السجل.');
  return amount;
}

export function requiredTitle(value) {
  const title = normalizeText(value).slice(0, 100);
  if (!title) throw new Error('أدخل اسم العملية.');
  return title;
}

export function registerLabel(labels, input) {
  const label = normalizeText(input).slice(0, 70);
  if (!label) return [labels, ''];
  const known = labels.find(item => keyFor(item) === keyFor(label));
  return known ? [labels, known] : [[...labels, label], label];
}

export function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function existingRow(rows, id) {
  const found = id && rows.find(row => row.id === id);
  if (id && !found) throw new Error('هذا السجل غير موجود.');
  return found;
}

export function saveRow(rows, change) {
  return rows.some(item => item.id === change.id) ? rows.map(item => item.id === change.id ? change : item) : [...rows, change];
}

function settingsWithTags(state, draft) {
  const [categories, category] = registerLabel(state.categories, draft.category);
  const [people, person] = registerLabel(state.people, draft.person);
  return { preferences: { categories, people }, tags: { category, person } };
}

export function entryDetails(draft) {
  return { date: entryDate(draft.date), time: entryTime(draft.time), note: String(draft.note ?? '').trim().slice(0, 500) };
}

export function financeAccountFor(state, id, currency) {
  if (!id) return undefined;
  const account = state.accounts.find(row => row.id === id);
  if (!account || (currency && account.currency !== currency)) throw new Error('اختر حسابًا بنفس عملة العملية.');
  return account;
}

export function posted(row) { return !row.status || row.status === 'posted'; }

function transactionSplits(state, draft, currency, total, previous) {
  if (draft.splits == null) {
    const splits = previous?.splits;
    if (splits?.length && splits.reduce((sum, item) => sum + item.amount, 0) !== total) throw Error('عدّل توزيع المبلغ ليتوافق مع الإجمالي.');
    return { splits, preferences: {} };
  }
  let preferences = { categories: state.categories, people: state.people };
  const splits = draft.splits.filter(item => String(item.amount ?? '').trim()).map(item => {
    const { preferences: updated, tags } = settingsWithTags(preferences, item);
    preferences = updated;
    return { ...tags, amount: requiredAmount(item.amount, currency) };
  });
  if (splits.length && (splits.length < 2 || splits.reduce((sum, item) => sum + item.amount, 0) !== total)) {
    throw new Error('يجب أن يساوي مجموع الأجزاء إجمالي العملية.');
  }
  return { splits: splits.length ? splits : undefined, preferences };
}

function obligationLink(state, draft, previous, currency) {
  const obligationId = draft.obligationId === '' ? undefined : draft.obligationId ?? previous?.obligationId;
  if (!obligationId) return {};
  const item = existingRow(state.obligations, obligationId);
  const date = entryDate(draft.occurrenceDate ?? previous?.occurrenceDate);
  if (item.currency !== currency || item.kind !== draft.kind || (item.accountId && item.accountId !== draft.accountId) ||
    date < item.nextDate || (!item.repeat && date !== item.nextDate)) {
    throw new Error('تأكد من تطابق نوع العملية والحساب مع الموعد.');
  }
  if (state.transactions.some(row => row.id !== previous?.id && posted(row) && row.obligationId === item.id && row.occurrenceDate === date)) {
    throw new Error('سُجّل هذا الموعد بالفعل.');
  }
  return { obligationId: item.id, occurrenceDate: date };
}

export function saveFinanceTransaction(value, draft, { createId = newId } = {}) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.transactions, draft.id);
  const account = financeAccountFor(state, draft.accountId ?? previous?.accountId, previous?.currency);
  const currency = previous?.currency ?? account?.currency ?? currencyCode(state.currency);
  const { preferences, tags } = settingsWithTags(state, draft);
  if (draft.kind !== 'expense' && draft.kind !== 'income') throw new Error('اختر نوع العملية.');
  const amount = requiredAmount(draft.amount, currency);
  const details = entryDetails(draft);
  const reference = normalizeText(draft.reference ?? previous?.reference).slice(0, 120);
  const status = draft.status ?? previous?.status ?? 'posted';
  if (!['posted', 'pending', 'rejected'].includes(status)) throw Error('اختر حالة الحركة.');
  const advance = state.debts.find(row => row.sourceTransactionId && row.sourceTransactionId === previous?.id);
  if (advance && (draft.kind !== 'expense' || status !== 'posted' || amount !== previous.amount || details.date !== previous.date)) {
    throw Error('أزل ارتباط الدين قبل تغيير مبلغ الحركة أو تاريخها أو نوعها.');
  }
  const linkedRefunds = state.transactions.filter(row => row.originalId === previous?.id && row.originalId && posted(row));
  if (linkedRefunds.length && (draft.kind !== 'expense' || status !== 'posted' || linkedRefunds.some(row => row.date < details.date) ||
    linkedRefunds.reduce((sum, row) => sum + row.amount, 0) > amount)) throw Error('راجع الاستردادات المرتبطة قبل تغيير العملية.');
  const duplicate = reference && account && state.transactions.find(row => row.id !== previous?.id && row.accountId === account.id && row.reference === reference);
  if (duplicate && (previous || duplicate.amount !== amount || duplicate.kind !== draft.kind || posted(duplicate) || duplicate.status === 'rejected')) {
    throw new Error('هذا المرجع موجود في الحساب. افتح الحركة المرتبطة لمراجعتها.');
  }
  const splits = transactionSplits({ ...state, ...preferences }, draft, currency, amount, previous ?? duplicate);
  const evidence = previous ?? duplicate;
  const transaction = {
    id: previous?.id ?? duplicate?.id ?? createId(), kind: draft.kind, title: requiredTitle(draft.title),
    amount, currency, ...tags, ...details,
    ...(account && { accountId: account.id }), ...(reference && { reference }), ...(status !== 'posted' && { status }),
    ...(splits.splits && { splits: splits.splits }),
    ...(evidence?.bankCapture && { bankCapture: evidence.bankCapture }),
    ...(evidence?.bankCaptures && { bankCaptures: evidence.bankCaptures }),
    ...obligationLink(state, { ...draft, accountId: account?.id }, previous ?? duplicate, currency),
  };
  return { ...state, ...preferences, ...splits.preferences, transactions: saveRow(state.transactions, transaction) };
}

function paidAmount(payments, debtId, omitId) {
  return payments.reduce((sum, item) => item.debtId === debtId && item.id !== omitId ? sum + item.amount : sum, 0);
}

export function saveFinanceDebt(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.debts, draft.id);
  const currency = previous?.currency ?? currencyCode(state.currency);
  const { preferences, tags } = settingsWithTags(state, draft);
  const amount = requiredAmount(draft.amount, currency);
  if (draft.direction !== 'payable' && draft.direction !== 'receivable') throw new Error('اختر اتجاه الدين.');
  if (previous?.sourceTransactionId && (amount !== previous.amount || draft.direction !== previous.direction)) {
    throw Error('المبلغ والاتجاه مرتبطان بالحركة التي دفعتها بالنيابة.');
  }
  const payments = previous ? state.payments.filter(item => item.debtId === previous.id) : [];
  if (payments.length && previous.direction !== draft.direction) throw new Error('احذف الدفعات المرتبطة قبل تعديل اتجاه الدين.');
  if (previous && amount < paidAmount(payments, previous.id)) throw new Error('إجمالي الدفعات المسجّلة أكبر من هذا المبلغ.');
  const details = entryDetails(draft);
  if (previous?.sourceTransactionId && details.date !== previous.date) throw Error('تاريخ الدين مرتبط بالحركة التي دفعتها بالنيابة.');
  if (payments.some(item => item.date < details.date)) throw new Error('اختر تاريخًا يسبق أول دفعة مسجّلة أو يوافقها.');
  const due = draft.due ? entryDate(draft.due) : '';
  if (due && due < details.date) throw new Error('موعد السداد يسبق تاريخ الدين.');
  const installments = draft.installments == null ? previous?.installments : draft.installments.filter(item => item.date || item.amount).map(item => ({
    date: entryDate(item.date), amount: requiredAmount(item.amount, currency),
  })).sort((left, right) => left.date.localeCompare(right.date));
  if (installments?.length && (installments.some(item => item.date < details.date) || installments.reduce((sum, item) => sum + item.amount, 0) !== amount)) {
    throw Error('مجموع الأقساط يساوي أصل الدين، ومواعيدها تبدأ بعد تسجيله.');
  }
  // A debt that moved money: borrowing put cash in, lending took it out. Old debts carried from before move nothing.
  const moved = !previous?.sourceTransactionId && (draft.moved ?? previous?.moved) === true;
  const account = moved ? financeAccountFor(state, draft.accountId === undefined ? previous?.accountId : draft.accountId, currency) : undefined;
  const debt = {
    id: previous?.id ?? newId(), direction: draft.direction, title: requiredTitle(draft.title),
    amount, currency, due, ...tags, ...details, ...(installments?.length && { installments }),
    ...(previous?.sourceTransactionId && { sourceTransactionId: previous.sourceTransactionId }),
    ...(moved && { moved: true }), ...(account && { accountId: account.id }),
  };
  return { ...state, ...preferences, debts: saveRow(state.debts, debt) };
}

export function saveFinanceAdvance(value, transactionId, draft) {
  const state = withFinanceDefaults(value);
  const source = existingRow(state.transactions, transactionId);
  if (source?.kind !== 'expense' || !posted(source) || source.obligationId ||
    state.transactions.some(row => row.originalId === source.id)) {
    throw Error('اختر دفعة مؤكدة لم ترتبط بموعد أو استرداد.');
  }
  if (state.debts.some(row => row.sourceTransactionId === source.id)) throw Error('سُجّلت هذه العملية دينًا بالفعل.');
  if (!normalizeText(draft.person)) throw Error('أدخل اسم الشخص الذي دفعت عنه.');
  const next = saveFinanceDebt({ ...state, currency: source.currency }, {
    title: draft.title || source.title, person: draft.person, note: draft.note ?? source.note,
    direction: 'receivable', amount: financeAmountInput(source.amount, source.currency),
    category: draft.category ?? source.category, date: source.date, time: source.time, due: draft.due,
  });
  const debt = { ...next.debts.at(-1), sourceTransactionId: source.id };
  return { ...next, currency: state.currency || next.currency, debts: [...next.debts.slice(0, -1), debt] };
}

export function saveFinancePayment(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.payments, draft.id);
  const debt = state.debts.find(item => item.id === (previous?.debtId ?? draft.debtId));
  if (!debt) throw new Error('اختر دينًا لتسجيل الدفعة.');
  const amount = requiredAmount(draft.amount, debt.currency);
  const rest = debt.amount - paidAmount(state.payments, debt.id, previous?.id);
  if (amount > rest) throw new Error('مبلغ الدفعة أكبر من المتبقي على الدين.');
  const details = entryDetails(draft);
  if (details.date < debt.date) throw new Error('تاريخ الدفعة يسبق تاريخ الدين.');
  const account = financeAccountFor(state, draft.accountId ?? previous?.accountId, debt.currency);
  const payment = { id: previous?.id ?? newId(), debtId: debt.id, amount, ...details,
    ...(account && { accountId: account.id }), ...(draft.groupId || previous?.groupId ? { groupId: draft.groupId ?? previous.groupId } : {}),
    ...(previous?.receipt || draft.receipt ? { receipt: previous?.receipt ?? draft.receipt } : {}) };
  return { ...state, payments: saveRow(state.payments, payment) };
}

export function settleFinanceDebt(value, debtId, draft = {}) {
  const state = withFinanceDefaults(value);
  const debt = state.debts.find(item => item.id === debtId);
  if (!debt) throw new Error('هذا الدين غير موجود.');
  const remaining = debt.amount - paidAmount(state.payments, debt.id);
  if (remaining <= 0) throw new Error('لا يوجد مبلغ متبقٍ على هذا الدين.');
  return saveFinancePayment(state, { debtId, amount: financeAmountInput(remaining, debt.currency), date: draft.date ?? debt.date, time: draft.time ?? '',
    accountId: draft.accountId === undefined ? debt.accountId : draft.accountId || undefined });
}

export function removeFinanceRecord(value, kind, id) {
  const state = withFinanceDefaults(value);
  if (kind === 'debt') {
    if (state.payments.some(item => item.debtId === id)) throw new Error('احذف الدفعات المرتبطة أولًا.');
    return { ...state, debts: state.debts.filter(item => item.id !== id) };
  }
  if (kind === 'payment') {
    const removed = state.payments.find(item => item.id === id);
    const sibling = removed?.groupId && removed.receipt && state.payments.find(item => item.id !== id && item.groupId === removed.groupId && !item.receipt);
    const payments = state.payments.filter(item => item.id !== id).map(item => sibling?.id === item.id ? { ...item, receipt: removed.receipt } : item);
    return { ...state, payments };
  }
  if (state.transactions.some(row => row.originalId === id)) throw new Error('أزل الاستردادات المرتبطة أولًا.');
  if (state.debts.some(row => row.sourceTransactionId === id)) throw new Error('أزل الدين المرتبط بهذه الحركة أولًا.');
  return { ...state, transactions: state.transactions.filter(item => item.id !== id) };
}

export function debtDueAmounts(debt, paid = debt.paid ?? 0) {
  if (!debt.installments?.length) return debt.due && debt.amount > paid ? [{ date: debt.due, amount: debt.amount - paid }] : [];
  return debt.installments.map(item => {
    const applied = Math.min(paid, item.amount);
    paid -= applied;
    return { date: item.date, amount: item.amount - applied };
  }).filter(item => item.amount > 0);
}

const latestFirst = (a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '');

export function financeSummary(value, today, month = today?.slice(0, 7)) {
  const state = withFinanceDefaults(value);
  const byCurrency = new Map();
  const totals = currency => {
    if (!byCurrency.has(currency)) {
      byCurrency.set(currency, { currency, income: 0, expenses: 0, debtPaid: 0, debtReceived: 0, borrowed: 0, lent: 0, payable: 0, receivable: 0 });
    }
    return byCurrency.get(currency);
  };
  const inPeriod = item => !month || item.date.startsWith(month);
  const paymentsByDebt = new Map();
  for (const item of state.payments) {
    if (!paymentsByDebt.has(item.debtId)) paymentsByDebt.set(item.debtId, []);
    paymentsByDebt.get(item.debtId).push(item);
  }
  const transactions = [...state.transactions].reverse().sort(latestFirst);
  for (const item of transactions) {
    if (!inPeriod(item) || !posted(item)) continue;
    if (item.kind === 'expense') totals(item.currency).expenses += item.amount;
    if (item.kind === 'income') totals(item.currency).income += item.amount;
    if (item.kind === 'refund') totals(item.currency).expenses -= item.amount;
    if (item.kind === 'transfer' && item.fee) totals(item.currency).expenses += item.fee;
  }
  const debts = [...state.debts].reverse().sort(latestFirst).map(debt => {
    const payments = (paymentsByDebt.get(debt.id) ?? []).sort(latestFirst);
    const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const remaining = debt.amount - paid;
    const paidThisPeriod = payments.filter(inPeriod).reduce((sum, payment) => sum + payment.amount, 0);
    if (debt.moved && inPeriod(debt)) totals(debt.currency)[debt.direction === 'payable' ? 'borrowed' : 'lent'] += debt.amount;
    if (remaining || paidThisPeriod) {
      const balance = totals(debt.currency);
      balance[debt.direction] += remaining;
      balance[debt.direction === 'payable' ? 'debtPaid' : 'debtReceived'] += paidThisPeriod;
    }
    const schedule = debtDueAmounts(debt, paid);
    const due = debt.installments?.length ? schedule[0]?.date ?? '' : debt.due;
    return { ...debt, due, ...(debt.installments?.length && { dueAmount: schedule[0]?.amount ?? 0 }),
      paid, remaining, payments, late: Boolean(today && due && due < today && remaining > 0) };
  });
  const openDebts = debts.filter(item => item.remaining > 0);
  const upcomingDebts = openDebts.filter(item => item.due).sort((a, b) => a.due.localeCompare(b.due));
  const balances = [...byCurrency.values()].map(row => ({
    ...row, cashChange: row.income + row.debtReceived + row.borrowed - row.expenses - row.debtPaid - row.lent,
  }));
  return { transactions, debts, openDebts, upcomingDebts, balances };
}

export function saveFinanceLimits(value, { spending, saving }) {
  const state = withFinanceDefaults(value);
  if (!state.currency) throw Error('اختر العملة أولًا.');
  const budget = {};
  for (const [key, input] of [['spending', spending], ['saving', saving]]) {
    if (!String(input ?? '').trim()) continue;
    const amount = parseFinanceAmount(input, state.currency);
    if (amount == null) throw Error('استخدم مبلغًا صحيحًا للحدود المالية.');
    budget[key] = amount;
  }
  return { ...state, budgets: { ...(state.budgets ?? {}), [state.currency]: budget } };
}

export function financeBudget(value, today) {
  const state = withFinanceDefaults(value);
  const { currency } = state;
  const budget = state.budgets?.[currency];
  if (!budget?.spending && !budget?.saving) return null;
  const summary = financeSummary(state, today);
  const totals = summary.balances.find(row => row.currency === currency);
  const { expenses = 0, cashChange = 0 } = totals ?? {};
  const month = today.slice(0, 7);
  const due = summary.upcomingDebts.filter(row => row.currency === currency && row.direction === 'payable')
    .flatMap(row => debtDueAmounts(row)).filter(item => item.date.slice(0, 7) <= month).reduce((sum, item) => sum + item.amount, 0);
  return { ...budget, currency, expenses, due, cashAfterDue: cashChange - due };
}

const financeSearchKey = value => keyFor(digitsToAscii(value)).normalize('NFKD').replace(/[\p{M}ـ]/gu, '');

export function matchesFinanceFilter(item, { person = '', category = '', query = '', month = '', account = '', currency = '' } = {}) {
  if (month && !String(item.date ?? '').startsWith(month)) return false;
  if (account || currency) {
    const sides = [[item.accountId, item.currency]];
    if (item.kind === 'transfer') sides.push([item.toAccountId, item.toCurrency]);
    if (!sides.some(([id, unit]) => (!account || String(id ?? '') === String(account)) &&
      (!currency || keyFor(unit) === keyFor(currency)))) return false;
  }
  const personKey = keyFor(person);
  const categoryKey = keyFor(category);
  const tagged = [item, ...(item.splits ?? [])].filter(row => (!personKey || keyFor(row.person) === personKey) &&
    (!categoryKey || keyFor(row.category) === categoryKey));
  if (!tagged.length) return false;
  const search = financeSearchKey(query);
  if (!search) return true;
  const terms = [item, ...tagged.filter(row => row !== item)].flatMap(row => [row.title, row.category, row.person, row.note, row.reference]);
  const description = terms.filter(Boolean).map(financeSearchKey).join(' ');
  return search.split(' ').every(word => description.includes(word));
}
