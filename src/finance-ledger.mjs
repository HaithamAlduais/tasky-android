import {
  currencyCode, debtDueAmounts, entryDate, entryDetails, entryTime, existingRow, financeAccountFor, financeAmountInput, financeSummary,
  newId, parseFinanceAmount, posted, registerLabel, requiredAmount, requiredTitle, saveFinancePayment, saveRow, withFinanceDefaults,
} from './finance.mjs';
import { shiftDate } from './schedule.mjs';

const midnight = day => Date.parse(`${day}T00:00:00Z`);
const daysBetween = (a, b) => Math.round((midnight(b) - midnight(a)) / 86_400_000);
const exact = (amount, currency) => financeAmountInput(amount, currency);
const wallClock = row => `${row.date}T${row.time || '00:00'}`;
const compareDate = (left, right) => wallClock(left).localeCompare(wallClock(right));
const onlyTitle = text => String(text ?? '').normalize('NFKC').trim().slice(0, 100);
function optionalAmount(value, currency) {
  const result = String(value ?? '').trim() ? signedAmount(value, currency) : 0;
  if (result < 0) throw Error('أدخل صفرًا أو مبلغًا أكبر منه.');
  return result;
}

function signedAmount(input, currency) {
  const text = String(input ?? '').trim();
  if (/^[+\-−]?[0٠۰](?:[.,٫][0٠۰]+)?$/.test(text)) return 0;
  const value = parseFinanceAmount(text.replace(/^[-+−]/, ''), currency);
  if (value == null) throw new Error('أدخل رصيدًا صحيحًا بعملة الحساب.');
  return /^[-−]/.test(text) ? -value : value;
}

export function saveFinanceAccount(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.accounts, draft.id);
  const currency = previous?.currency ?? currencyCode(draft.currency);
  const title = requiredTitle(draft.title);
  if (state.accounts.some(row => row.id !== previous?.id && row.currency === currency && row.title.toLowerCase() === title.toLowerCase())) {
    throw Error('يوجد حساب بهذا الاسم والعملة.');
  }
  const account = { ...previous, id: previous?.id ?? newId(), title, currency, checks: previous?.checks ?? [] };
  const next = { ...state, accounts: saveRow(state.accounts, account), currency: state.currency || currency };
  if (previous || !String(draft.openingBalance ?? '').trim()) return next;
  return verifyFinanceBalance(next, { accountId: account.id, date: draft.today, today: draft.today,
    time: '00:00', amount: draft.openingBalance, opening: true });
}

export function accountMovements(value, accountId) {
  const state = withFinanceDefaults(value);
  const rows = state.transactions.filter(posted).flatMap(row => {
    if (row.kind === 'transfer') {
      if (row.accountId === accountId) return [{ ...row, change: -row.amount - (row.fee ?? 0) }];
      if (row.toAccountId === accountId) return [{ ...row, date: row.receivedDate ?? row.date, time: row.receivedTime ?? row.time, change: row.received }];
      return [];
    }
    return row.accountId === accountId ? [{ ...row, change: row.kind === 'expense' ? -row.amount : row.amount }] : [];
  });
  for (const debt of state.debts) {
    if (debt.moved && debt.accountId === accountId) rows.push({ ...debt, change: debt.direction === 'payable' ? debt.amount : -debt.amount });
  }
  const debts = new Map(state.debts.map(debt => [debt.id, debt]));
  for (const row of state.payments) {
    const debt = debts.get(row.debtId);
    if (row.accountId === accountId && debt) rows.push({ ...row, change: debt.direction === 'payable' ? -row.amount : row.amount });
  }
  return rows.sort(compareDate);
}

export function accountBalance(value, id, date, time = '23:59') {
  const state = withFinanceDefaults(value);
  const account = financeAccountFor(state, id);
  if (!account) return null;
  const until = { date, time };
  const check = (account.checks ?? []).filter(item => compareDate(item, until) <= 0).sort(compareDate).at(-1);
  if (!check) return { ...account, check: null, calculated: null, variance: null, since: 0 };
  const movements = accountMovements(state, id);
  const after = movements.filter(row => !movementIncludedInCheck(row, check) && compareDate(row, until) <= 0);
  const earlier = (account.checks ?? []).filter(item => compareDate(item, check) < 0).sort(compareDate).at(-1);
  const reference = earlier ? earlier.amount + movements.filter(row => !movementIncludedInCheck(row, earlier) && movementIncludedInCheck(row, check))
    .reduce((sum, row) => sum + row.change, 0) : null;
  return { ...account, check, since: after.length, calculated: check.amount + after.reduce((sum, row) => sum + row.change, 0),
    variance: reference == null ? null : check.amount - reference };
}

export function verifyFinanceBalance(value, draft) {
  const state = withFinanceDefaults(value);
  const account = financeAccountFor(state, draft.accountId);
  if (!account) throw Error('اختر الحساب أولًا.');
  const date = entryDate(draft.date);
  const time = entryTime(draft.time) || '23:59';
  if (date > draft.today) throw Error('اختر تاريخ رصيد تحقّقت منه بالفعل.');
  const amount = signedAmount(draft.amount, account.currency);
  const check = { date, time, amount, ...(draft.opening === true && { opening: true }) };
  const checks = [...account.checks.filter(row => compareDate(row, check) !== 0), check].sort(compareDate);
  return { ...state, accounts: saveRow(state.accounts, { ...account, checks }) };
}

export function movementIncludedInCheck(movement, check) {
  const order = compareDate(movement, check);
  return order < 0 || order === 0 && !check.opening;
}

export function saveFinanceTransfer(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.transactions, draft.id);
  if (previous && previous.kind !== 'transfer') throw Error('اختر تحويلًا لتعديله.');
  const from = financeAccountFor(state, draft.accountId, previous?.currency);
  const to = financeAccountFor(state, draft.toAccountId);
  if (!from || !to || from.id === to.id) throw Error('اختر حسابين مختلفين.');
  const amount = requiredAmount(draft.amount, from.currency);
  const received = from.currency === to.currency ? amount : requiredAmount(draft.received, to.currency);
  const fee = optionalAmount(draft.fee, from.currency);
  const row = { ...entryDetails(draft), id: previous?.id ?? newId(), kind: 'transfer',
    title: onlyTitle(draft.title) || `بين ${from.title} و${to.title}`, amount, currency: from.currency,
    accountId: from.id, toAccountId: to.id, received, toCurrency: to.currency, fee,
    ...(previous?.bankCapture && { bankCapture: previous.bankCapture }),
    ...(previous?.bankCaptures && { bankCaptures: previous.bankCaptures }),
    ...(previous?.receipts && { receipts: previous.receipts, receivedDate: previous.receivedDate, receivedTime: previous.receivedTime }) };
  return { ...state, transactions: saveRow(state.transactions, row) };
}

export function saveFinanceRefund(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.transactions, draft.id);
  const original = existingRow(state.transactions, previous?.originalId ?? draft.originalId);
  if (original?.kind !== 'expense' || !posted(original) || (previous && previous.kind !== 'refund')) throw Error('اختر مصروفًا مؤكّدًا للاسترداد.');
  if (state.debts.some(row => row.sourceTransactionId === original.id)) throw Error('أزل الدين المرتبط بهذه الحركة قبل تسجيل الاسترداد.');
  const { currency } = original;
  const amount = requiredAmount(draft.amount, currency);
  const credited = state.transactions.filter(row => row.kind === 'refund' && row.originalId === original.id && row.id !== previous?.id)
    .reduce((sum, row) => sum + row.amount, 0);
  if (amount > original.amount - credited) throw Error('مبلغ الاسترداد أكبر من المتبقي للعملية الأصلية.');
  const details = entryDetails(draft);
  if (details.date < original.date) throw Error('تاريخ الاسترداد يسبق تاريخ المصروف.');
  const account = financeAccountFor(state, draft.accountId ?? previous?.accountId ?? original.accountId, currency);
  return { ...state, transactions: saveRow(state.transactions, { ...details, id: previous?.id ?? newId(), originalId: original.id, kind: 'refund',
    title: `استرداد · ${original.title}`.slice(0, 100), amount, currency, person: original.person, category: original.category,
    ...(previous?.bankCapture && { bankCapture: previous.bankCapture }),
    ...(previous?.bankCaptures && { bankCaptures: previous.bankCaptures }),
    ...(account && { accountId: account.id }) }) };
}

export function normalizeMerchant(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase().replace(/\p{M}|ـ/gu, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function financeTransferCandidates(value) {
  const { transactions, debts } = withFinanceDefaults(value);
  const referenced = new Set([...transactions.map(row => row.originalId), ...debts.map(row => row.sourceTransactionId)].filter(Boolean));
  const possible = transactions.filter(row => posted(row) && row.accountId && row.time && !row.obligationId && !row.splits?.length && !referenced.has(row.id));
  const transferWords = /تحويل|حوال[هة]|نقل رصيد|سحب نقد|transfer|top up|cash withdrawal/iu;
  const byAmount = new Map();
  for (const row of possible.filter(row => row.kind === 'income')) {
    const key = `${row.currency}:${row.amount}`;
    if (!byAmount.has(key)) byAmount.set(key, []);
    byAmount.get(key).push(row);
  }
  const byOutgoing = new Map();
  const incomingCount = new Map();
  for (const outgoing of possible.filter(row => row.kind === 'expense')) {
    const incoming = (byAmount.get(`${outgoing.currency}:${outgoing.amount}`) ?? []).filter(row => row.accountId !== outgoing.accountId &&
      Math.abs(Date.parse(`${wallClock(row)}Z`) - Date.parse(`${wallClock(outgoing)}Z`)) <= 15 * 60_000 &&
      (outgoing.reference && row.reference === outgoing.reference || transferWords.test(outgoing.title) && transferWords.test(row.title)));
    for (const row of incoming) incomingCount.set(row.id, (incomingCount.get(row.id) ?? 0) + 1);
    byOutgoing.set(outgoing, incoming);
  }
  return [...byOutgoing].filter(([, incoming]) => incoming.length === 1 && incomingCount.get(incoming[0].id) === 1)
    .map(([outgoing, incoming]) => ({ outgoing, incoming: incoming[0] })).slice(-6).reverse();
}

export function linkFinanceTransfer(value, outgoingId, incomingId) {
  const state = withFinanceDefaults(value);
  const pair = financeTransferCandidates(state).find(item => item.outgoing.id === outgoingId && item.incoming.id === incomingId);
  if (!pair) throw Error('تغيّرت الحركات المطابقة. راجعها قبل الربط.');
  const { outgoing, incoming } = pair;
  const next = saveFinanceTransfer({ ...state, transactions: state.transactions.filter(row => row.id !== outgoingId && row.id !== incomingId) }, {
    accountId: outgoing.accountId, toAccountId: incoming.accountId, amount: exact(outgoing.amount, outgoing.currency), date: outgoing.date, time: outgoing.time,
  });
  const transfer = next.transactions.at(-1);
  return { ...next, transactions: saveRow(next.transactions, { ...transfer, receipts: [outgoing, incoming], receivedDate: incoming.date, receivedTime: incoming.time }) };
}

const sameMerchant = (left, right) => normalizeMerchant(left) === normalizeMerchant(right);

function matchesScope(row, scope) {
  return row.currency === scope.currency && row.kind === scope.kind && (row.accountId ?? '') === (scope.accountId ?? '') && sameMerchant(row.title, scope.title);
}

export function financeTagSuggestion(value, scope) {
  if (!normalizeMerchant(scope.title) || !scope.currency) return null;
  const state = withFinanceDefaults(value);
  const rule = state.rules.find(row => matchesScope(row, scope));
  if (rule) return { category: rule.category, person: rule.person, confidence: 'confirmed' };
  const observations = state.transactions.filter(row => posted(row) && !row.splits?.length && matchesScope(row, scope) && row.category);
  if (!observations.length || new Set(observations.map(row => row.category)).size !== 1) return null;
  return { category: observations[0].category, person: new Set(observations.map(row => row.person)).size === 1 ? observations[0].person : '',
    confidence: observations.length >= 3 ? 'consistent' : 'suggested' };
}

export function rememberFinanceTags(value, row) {
  const state = withFinanceDefaults(value);
  if (!row?.category || row.splits?.length || !['expense', 'income'].includes(row.kind)) return state;
  const { title, currency, kind, accountId = '', category, person = '' } = row;
  return { ...state, rules: [...state.rules.filter(rule => !matchesScope(rule, row)), { title, currency, kind, accountId, category, person }] };
}

export function removeFinanceRule(value, rule) {
  const state = withFinanceDefaults(value);
  return { ...state, rules: state.rules.filter(row => !matchesScope(row, rule)) };
}

export function applyFinanceRule(value, rule) {
  const state = withFinanceDefaults(value);
  const active = state.rules.find(row => matchesScope(row, rule));
  if (!active) throw Error('احفظ التصنيف قبل تطبيقه على الحركات.');
  return { ...state, transactions: state.transactions.map(row => matchesScope(row, active) && posted(row) && !row.category && !row.splits?.length ?
    { ...row, category: active.category, person: row.person || active.person } : row) };
}

export function rankFinanceDebts(value, { date, currency, direction, person, title, amount }) {
  return financeSummary(value, date).openDebts.filter(row => row.currency === currency && row.direction === direction && row.date <= date)
    .map(row => {
      const samePerson = Boolean(row.person && person && sameMerchant(row.person, person));
      const sameTitle = Boolean(title && sameMerchant(row.title, title));
      const exactAmount = amount === row.remaining || amount === row.dueAmount;
      const dueSoon = Boolean(row.due && row.due <= shiftDate(date, 7));
      const score = 4 * Number(samePerson) + 3 * Number(sameTitle) + 2 * Number(exactAmount) + Number(dueSoon);
      return { ...row, score, reasons: [samePerson && 'نفس الشخص', sameTitle && 'نفس الوصف', exactAmount && 'مبلغ مطابق', dueSoon && 'مستحق قريبًا'].filter(Boolean) };
    }).sort((a, b) => b.score - a.score || (a.due || '9999').localeCompare(b.due || '9999'));
}

export function allocateFinancePayment(value, draft) {
  const state = withFinanceDefaults(value);
  const source = existingRow(state.transactions, draft.transactionId);
  if (source && (!posted(source) || !['expense', 'income'].includes(source.kind) || source.obligationId ||
      state.debts.some(row => row.sourceTransactionId === source.id) ||
      state.transactions.some(row => row.originalId === source.id))) throw Error('راجع ارتباطات العملية قبل تحويلها إلى دفعة دين.');
  const currency = source?.currency ?? currencyCode(draft.currency);
  const direction = source ? source.kind === 'expense' ? 'payable' : 'receivable' : draft.direction;
  const total = source?.amount ?? requiredAmount(draft.amount, currency);
  const account = financeAccountFor(state, source?.accountId ?? draft.accountId, currency);
  const parts = draft.allocations.filter(item => String(item.amount ?? '').trim()).map(item => ({
    debtId: item.debtId, amount: requiredAmount(item.amount, currency),
  }));
  if (!parts.length || parts.reduce((sum, item) => sum + item.amount, 0) !== total || new Set(parts.map(item => item.debtId)).size !== parts.length) {
    throw Error('وزّع إجمالي الدفعة على ديون مختلفة.');
  }
  const groupId = newId();
  let next = state;
  for (const [index, part] of parts.entries()) {
    const debt = existingRow(state.debts, part.debtId);
    if (!debt || debt.currency !== currency || debt.direction !== direction) throw Error('الديون المختارة لها نفس العملة والاتجاه.');
    next = saveFinancePayment(next, { ...draft, ...source, id: undefined, debtId: debt.id, accountId: account?.id, groupId,
      amount: exact(part.amount, currency), ...(index === 0 && source && { receipt: source }) });
  }
  return source ? { ...next, transactions: next.transactions.filter(row => row.id !== source.id) } : next;
}

const journalFields = ['accounts', 'transactions', 'debts', 'payments', 'obligations', 'categories', 'people', 'rules', 'reserve', 'currency', 'budgets', 'categoryTargets',
  'goals', 'purchases', 'investments', 'tagDirections', 'incomeSplit', 'bankSources', 'setupDone'];
const identified = new Set(['accounts', 'transactions', 'debts', 'payments', 'obligations', 'goals', 'purchases', 'investments']);

export function journalFinanceChange(before, result, title) {
  const state = withFinanceDefaults(before);
  const next = withFinanceDefaults(result);
  const inverse = {};
  for (const field of journalFields) {
    if (state[field] === next[field]) continue;
    if (!identified.has(field)) { inverse[field] = { value: state[field] ?? null }; continue; }
    const prior = new Map(state[field].map((row, index) => [row.id, { row, index }]));
    const changed = new Map(next[field].map(row => [row.id, row]));
    const restore = [...prior.values()].filter(({ row }) => changed.get(row.id) !== row);
    const remove = [...changed.keys()].filter(id => !prior.has(id));
    if (restore.length || remove.length) inverse[field] = { restore, remove };
  }
  if (!Object.keys(inverse).length) return next;
  return { ...next, journal: [...state.journal.slice(-19), { id: newId(), title, at: Date.now(), inverse }] };
}

export function undoFinanceChange(value) {
  const state = withFinanceDefaults(value);
  const last = state.journal.at(-1);
  if (!last) return state;
  const next = { ...state, journal: state.journal.slice(0, -1) };
  for (const field of journalFields) {
    const patch = last.inverse[field];
    if (!patch) continue;
    if (!identified.has(field)) { next[field] = patch.value ?? undefined; continue; }
    const replaced = new Set([...patch.remove, ...patch.restore.map(({ row }) => row.id)]);
    const rows = state[field].filter(row => !replaced.has(row.id));
    for (const { row, index } of patch.restore) rows.splice(index, 0, row);
    next[field] = rows;
  }
  return next;
}

const cycles = { monthly: 1, quarterly: 3, yearly: 12 };

export function cycleDay(initial, repeat, index) {
  if (!repeat || !index) return initial;
  if (repeat === 'weekly') return shiftDate(initial, index * 7);
  const date = new Date(midnight(initial));
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + cycles[repeat] * index);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(last, originalDay));
  return date.toISOString().slice(0, 10);
}

function anniversaryIndex(initial, repeat, from) {
  if (!repeat || from <= initial) return 0;
  if (repeat === 'weekly') return Math.max(0, Math.floor(daysBetween(initial, from) / 7) - 1);
  const [year, month] = initial.split('-').map(Number);
  const [currentYear, currentMonth] = from.split('-').map(Number);
  return Math.max(0, Math.floor(((currentYear - year) * 12 + currentMonth - month) / cycles[repeat]) - 1);
}

export function saveFinanceObligation(value, draft) {
  const state = withFinanceDefaults(value);
  const previous = existingRow(state.obligations, draft.id);
  const account = financeAccountFor(state, draft.accountId, previous?.currency);
  const currency = previous?.currency ?? account?.currency ?? currencyCode(draft.currency || state.currency);
  const nextDate = entryDate(draft.nextDate);
  const repeat = draft.repeat || '';
  if (repeat && !['weekly', ...Object.keys(cycles)].includes(repeat)) throw Error('اختر تكرارًا صالحًا.');
  if (!['expense', 'income'].includes(draft.kind)) throw Error('اختر دخلًا أو التزامًا.');
  if (previous && state.transactions.some(row => row.obligationId === previous.id) && (previous.nextDate !== nextDate || previous.repeat !== repeat ||
    previous.kind !== draft.kind || previous.accountId !== account?.id)) throw Error('أضف موعدًا جديدًا لتغيير تكرار خطة لها حركات مسجّلة.');
  const item = { id: previous?.id ?? newId(), title: requiredTitle(draft.title), currency,
    kind: draft.kind, amount: requiredAmount(draft.amount, currency), nextDate, repeat, accountId: account?.id,
    certainty: draft.certainty === 'expected' ? 'expected' : 'confirmed', active: draft.active !== false,
    ...(previous?.subscription && { subscription: true }), ...(previous?.status && draft.active === false && { status: previous.status }),
    ...(previous?.cancelledOn && draft.active === false && { cancelledOn: previous.cancelledOn }) };
  return { ...state, currency: state.currency || currency, obligations: saveRow(state.obligations, item) };
}

export function financeObligations(value, today, horizon = 30) {
  const state = withFinanceDefaults(value);
  const through = shiftDate(today, horizon);
  const covered = new Set(state.transactions.filter(posted).filter(row => row.obligationId).map(row => `${row.obligationId}:${row.occurrenceDate}`));
  const planned = state.obligations.filter(item => item.active !== false).flatMap(item => {
    const rows = [];
    let overdue;
    let index = anniversaryIndex(item.nextDate, item.repeat, today);
    for (; ; index += 1) {
      if (!item.repeat && index) break;
      const date = cycleDay(item.nextDate, item.repeat, index);
      if (date > through) break;
      const key = `${item.id}:${date}`;
      if (covered.has(key)) continue;
      const entry = { ...item, key, date, type: 'obligation' };
      if (date < today) overdue = entry;
      else rows.push(entry);
    }
    return overdue ? [overdue, ...rows] : rows;
  });
  const debts = financeSummary(state, today).upcomingDebts.flatMap(debt => debtDueAmounts(debt).filter(item => item.date <= through)
    .map(({ date, amount }, index) => ({ ...debt, key: `${debt.id}:${date}:${index}`, date, amount, type: 'debt',
      kind: debt.direction === 'payable' ? 'expense' : 'income', certainty: debt.direction === 'payable' ? 'confirmed' : 'expected' })));
  return [...planned, ...debts].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export function saveFinanceReserve(value, currency, amount) {
  const state = withFinanceDefaults(value);
  const code = currencyCode(currency);
  return { ...state, reserve: { ...state.reserve, [code]: optionalAmount(amount, code) } };
}

export function forecastFinance(value, today, { currency, horizon = 30, scenario } = {}) {
  const state = withFinanceDefaults(value);
  const code = currency || state.currency;
  const accounts = state.accounts.filter(account => account.currency === code).map(account => accountBalance(state, account.id, today));
  const complete = accounts.length > 0 && accounts.every(account => account.calculated != null);
  const balance = complete ? accounts.reduce((sum, account) => sum + account.calculated, 0) : null;
  const reserve = state.reserve[code] ?? 0;
  const obligations = financeObligations(state, today, horizon).filter(item => item.currency === code);
  const earliestCheck = complete ? accounts.map(account => account.check).sort((left, right) => compareDate(left, right) ||
    Number(Boolean(right.opening)) - Number(Boolean(left.opening)))[0] : null;
  const unassigned = state.transactions.filter(item => posted(item) && item.currency === code && !item.accountId && item.date <= today &&
    (!earliestCheck || !movementIncludedInCheck(item, earliestCheck))).length;
  const nextIncome = obligations.find(item => item.kind === 'income' && item.certainty === 'confirmed' && item.date >= today)?.date;
  const days = [];
  let confirmed = balance;
  let includingExpected = balance;
  let floorBeforeIncome = balance;
  const oneDay = new Map();
  for (const item of obligations) {
    // Past expected income remains separate until a new date or an actual movement is logged.
    const date = item.date < today ? today : item.date;
    if (item.date < today && item.kind === 'income') continue;
    if (!oneDay.has(date)) oneDay.set(date, []);
    oneDay.get(date).push(item);
  }
  if (scenario && scenario.date >= today && scenario.date <= shiftDate(today, horizon) && Number.isSafeInteger(scenario.amount) && scenario.amount > 0) {
    const items = oneDay.get(scenario.date) ?? [];
    oneDay.set(scenario.date, [...items, { kind: 'expense', amount: scenario.amount, certainty: 'confirmed', type: 'scenario' }]);
  }
  if (balance != null) for (let offset = 0; offset <= horizon; offset += 1) {
    const date = shiftDate(today, offset);
    const items = oneDay.get(date) ?? [];
    const withdrawals = items.filter(item => item.kind === 'expense' && item.certainty === 'confirmed').reduce((sum, item) => sum + item.amount, 0);
    const low = confirmed - withdrawals;
    for (const item of items) {
      const amount = item.kind === 'income' ? item.amount : -item.amount;
      if (item.certainty === 'confirmed') confirmed += amount;
      includingExpected += amount;
    }
    if (!nextIncome || date <= nextIncome) floorBeforeIncome = Math.min(floorBeforeIncome, low);
    days.push({ date, confirmed, includingExpected, low, items });
  }
  return { currency: code, accounts, complete, balance, reserve, unassigned, obligations, days, nextIncome,
    shortfall: days.find(row => row.low < reserve),
    available: balance != null && nextIncome && !unassigned ? Math.max(0, floorBeforeIncome - reserve) : null };
}

function median(values) {
  const items = [...values].sort((a, b) => a - b);
  const middle = Math.floor(items.length / 2);
  return items.length ? Math.round(items.length % 2 ? items[middle] : (items[middle - 1] + items[middle]) / 2) : 0;
}

export function recurrenceSuggestions(value, today, currency) {
  const state = withFinanceDefaults(value);
  const groups = new Map();
  for (const row of state.transactions) {
    if (!posted(row) || row.kind !== 'expense' || (currency && row.currency !== currency) || row.date > today) continue;
    const key = `${row.currency}:${row.accountId ?? ''}:${normalizeMerchant(row.title)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()].flatMap(group => {
    if (group.length < 3) return [];
    const rows = group.sort(compareDate).slice(-6);
    const item = rows.at(-1);
    const intervals = rows.slice(1).map((row, index) => daysBetween(rows[index].date, row.date));
    const repeat = intervals.every(value => value >= 6 && value <= 8) ? 'weekly' : intervals.every(value => value >= 26 && value <= 35) ? 'monthly' :
      intervals.every(value => value >= 359 && value <= 373) ? 'yearly' : '';
    if (!repeat) return [];
    const normal = median(rows.slice(0, -1).map(row => row.amount));
    if (!normal || rows.slice(0, -1).some(row => Math.abs(row.amount - normal) > normal * .2)) return [];
    const registration = state.obligations.find(row => row.active !== false && matchesScope(row, item));
    const nextDate = cycleDay(item.date, repeat, 1);
    const changed = (registration?.amount !== item.amount) && Math.abs(item.amount - normal) >= normal * .1;
    if ((!changed && registration) || (nextDate < today && daysBetween(nextDate, today) > 10)) return [];
    return [{ ...item, amount: item.amount, repeat, nextDate, expectedAmount: normal, changed, registered: Boolean(registration) }];
  }).sort((a, b) => a.nextDate.localeCompare(b.nextDate)).slice(0, 6);
}

export function expenseCategories(value, currency, month) {
  const state = withFinanceDefaults(value);
  const amounts = new Map();
  const source = new Map(state.transactions.map(row => [row.id, row]));
  const remainingParts = new Map();
  function add(category, amount) { amounts.set(category || 'أخرى', (amounts.get(category || 'أخرى') ?? 0) + amount); }
  for (const row of state.transactions) {
    if (!posted(row) || row.currency !== currency || !row.date.startsWith(month)) continue;
    if (row.kind === 'expense') {
      if (row.splits?.length) for (const part of row.splits) add(part.category, part.amount);
      else add(row.category, row.amount);
    }
    if (row.kind === 'transfer' && row.fee) add('رسوم', row.fee);
  }
  for (const row of state.transactions.filter(row => row.kind === 'refund' && posted(row) && row.currency === currency).sort(compareDate)) {
    const original = source.get(row.originalId);
    const inMonth = row.date.startsWith(month);
    if (!original?.splits?.length) { if (inMonth) add(row.category, -row.amount); continue; }
    const parts = remainingParts.get(original.id) ?? original.splits.map(part => part.amount);
    const remaining = parts.reduce((sum, amount) => sum + amount, 0);
    if (remaining <= 0) continue;
    const shares = parts.map((amount, index) => {
      const ratio = BigInt(row.amount) * BigInt(amount);
      return { index, whole: Number(ratio / BigInt(remaining)), remainder: Number(ratio % BigInt(remaining)) };
    }).sort((left, right) => right.remainder - left.remainder);
    const fractionalUnits = row.amount - shares.reduce((sum, share) => sum + share.whole, 0);
    for (const [rank, share] of shares.entries()) {
      const applied = share.whole + Number(rank < fractionalUnits);
      parts[share.index] -= applied;
      if (inMonth) add(original.splits[share.index].category, -applied);
    }
    remainingParts.set(original.id, parts);
  }
  return amounts;
}

export function financeCategoryReview(value, today, currency) {
  const state = withFinanceDefaults(value);
  const currentMonth = today.slice(0, 7);
  const before = cycleDay(`${currentMonth}-01`, 'monthly', -1).slice(0, 7);
  const cutoff = Number(today.slice(8));
  const dateCutoff = month => `${month}-${String(Math.min(cutoff, new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate())).padStart(2, '0')}`;
  const currentAmounts = expenseCategories({ ...state, transactions: state.transactions.filter(row => row.date <= today) }, currency, currentMonth);
  const baseline = expenseCategories({ ...state, transactions: state.transactions.filter(row => row.date <= dateCutoff(before)) }, currency, before);
  const histories = [-1, -2, -3].map(index => cycleDay(`${currentMonth}-01`, 'monthly', index).slice(0, 7)).map(month =>
    state.transactions.some(row => posted(row) && row.currency === currency && row.date.startsWith(month) && row.kind === 'expense') ? expenseCategories(state, currency, month) : null);
  const manual = state.categoryTargets[currency] ?? {};
  const categories = new Set([...currentAmounts.keys(), ...baseline.keys(), ...Object.keys(manual), ...histories.flatMap(history => [...(history?.keys() ?? [])])]);
  return [...categories].map(category => {
    const total = currentAmounts.get(category) ?? 0;
    const observations = histories.map(history => history?.get(category)).filter(number => Number.isInteger(number) && number > 0);
    const ordered = observations.sort((a, b) => a - b);
    const defaults = ordered.length >= 3 ? { minimum: ordered[0], target: median(ordered), maximum: ordered.at(-1) } : null;
    return { category, total, difference: baseline.has(category) ? total - baseline.get(category) : null, limits: manual[category] ?? defaults,
      automatic: !manual[category] && Boolean(defaults) };
  }).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
}

export function setFinanceCategoryRange(value, draft) {
  const state = withFinanceDefaults(value);
  const currency = currencyCode(draft.currency);
  const [categories, category] = registerLabel(state.categories, draft.category);
  if (!category) throw Error('اختر فئة أولًا.');
  const ranges = { ...state.categoryTargets[currency] };
  const inputs = [draft.minimum, draft.target, draft.maximum];
  if (inputs.some(input => String(input ?? '').trim())) {
    const [minimum, target, maximum] = inputs.map(input => requiredAmount(input, currency));
    if (minimum > target || target > maximum) throw Error('رتّب الحد الأدنى ثم الهدف ثم الحد الأعلى.');
    ranges[category] = { minimum, target, maximum };
  } else delete ranges[category];
  return { ...state, categories, categoryTargets: { ...state.categoryTargets, [currency]: ranges } };
}

export function financeNextAction(value, today) {
  const state = withFinanceDefaults(value);
  const due = financeObligations(state, today, 2).find(item => item.kind === 'expense' && item.certainty === 'confirmed');
  if (due) {
    const label = due.date < today ? 'راجع دفعة مفتوحة' : due.date === today ? 'راجع دفعة اليوم' : 'راجع الدفعة القادمة';
    return { kind: 'due', label, item: due };
  }
  const discrepancy = state.accounts.map(item => accountBalance(state, item.id, today)).find(item => item.variance);
  if (discrepancy) return { kind: 'balance', label: 'طابق رصيد الحساب', item: discrepancy };
  if (financeTransferCandidates(state).length) return { kind: 'balance', label: 'راجع تحويلًا محتملًا' };
  const pending = state.transactions.find(row => row.status === 'pending');
  return pending ? { kind: 'pending', label: 'راجع حركة معلّقة', item: pending } : null;
}
