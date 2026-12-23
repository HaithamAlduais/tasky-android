import assert from 'node:assert/strict';
import test from 'node:test';
import { financeSummary, removeFinanceRecord, saveFinanceDebt, saveFinanceTransaction, setFinanceCurrency } from '../src/finance.mjs';
import {
  accountBalance, allocateFinancePayment, expenseCategories, financeNextAction, financeObligations, financeTagSuggestion, financeTransferCandidates, forecastFinance,
  journalFinanceChange, linkFinanceTransfer, recurrenceSuggestions, rememberFinanceTags, saveFinanceAccount, saveFinanceObligation, saveFinanceRefund,
  saveFinanceReserve, saveFinanceTransfer, undoFinanceChange, verifyFinanceBalance,
} from '../src/finance-ledger.mjs';

const today = '2026-11-21';
const earlier = '2026-11-01';
const sale = { title: 'متجر البيت', kind: 'expense', amount: '20', category: 'البيت', person: 'علي', date: today, time: '08:00' };
const debt = { title: 'دفعة', direction: 'payable', amount: '100', date: earlier, due: '2026-11-23' };
const account = (state, title, currency = 'SAR') => saveFinanceAccount(state, { title, currency });
const check = (state, row, amount, date = earlier) => verifyFinanceBalance(state, { accountId: row.id, amount, date, today });

test('Today distinguishes an earlier open payment from one due today or later', () => {
  const base = setFinanceCurrency({}, 'SAR');
  for (const [due, label] of [['2026-11-20', 'راجع دفعة مفتوحة'], [today, 'راجع دفعة اليوم'], ['2026-11-23', 'راجع الدفعة القادمة']]) {
    const state = saveFinanceDebt(base, { ...debt, due });
    const action = financeNextAction(state, today);
    assert.equal(action.kind, 'due');
    assert.equal(action.label, label);
    assert.equal(action.item.date, due);
    assert.equal(state.debts[0].due, due);
  }
});

test('confirmed balances can reconstruct ledger and show differences without making a transaction', () => {
  const start = account({}, 'المصرف');
  const a = start.accounts[0];
  const base = check(start, a, '150');
  const activity = saveFinanceTransaction(base, { ...sale, accountId: a.id });
  assert.equal(accountBalance(activity, a.id, today).calculated, 13000);
  const confirmed = check(activity, a, '129', today);
  assert.equal(accountBalance(confirmed, a.id, today).variance, -100);
  assert.equal(accountBalance(confirmed, a.id, today).calculated, 12900);
  assert.equal(confirmed.transactions.length, 1);
  assert.equal(financeNextAction(confirmed, today).kind, 'balance');
});

test('an opening balance and its account save together, and the first movement changes the balance', () => {
  const state = saveFinanceAccount({}, { title: 'المصرف', currency: 'SAR', openingBalance: '٠٫٠٠', today });
  const [row] = state.accounts;
  assert.equal(accountBalance(state, row.id, today).calculated, 0);
  const after = saveFinanceTransaction(state, { ...sale, time: '', accountId: row.id });
  assert.equal(accountBalance(after, row.id, today).calculated, -2000);
  assert.equal(state.transactions.length, 0);
  assert.throws(() => saveFinanceAccount(state, { title: 'مدخل خاطئ', currency: 'SAR', openingBalance: 'خطأ', today }), /رصيدًا صحيحًا/);
  assert.equal(state.accounts.length, 1);
});

test('one transfer debits and credits owned accounts, and only its exact fee is spending', () => {
  let state = account(account({}, 'المصرف'), 'نقد');
  for (const row of state.accounts) state = check(state, row, '150');
  const [from, to] = state.accounts;
  const recorded = saveFinanceTransfer(state, { accountId: from.id, toAccountId: to.id, amount: '30', fee: '1.20', date: today });
  assert.equal(accountBalance(recorded, from.id, today).calculated, 11880);
  assert.equal(accountBalance(recorded, to.id, today).calculated, 18000);
  assert.equal(financeSummary(recorded, today).balances[0].expenses, 120);
  assert.equal(financeSummary(recorded, today).balances[0].cashChange, -120);
  assert.throws(() => saveFinanceTransfer(state, { accountId: from.id, toAccountId: from.id, amount: '30', date: today }), /حسابين/);
});

test('undoing direct row removal restores both transfer sides and keeps a later ledger record', () => {
  let before = account(account({}, 'مصرف'), 'محفظة');
  for (const row of before.accounts) before = check(before, row, '150');
  const [from, to] = before.accounts;
  const original = saveFinanceTransfer(before, { accountId: from.id, toAccountId: to.id, amount: '30', fee: '1.20', date: today });
  const [transfer] = original.transactions;
  const removed = journalFinanceChange(original, removeFinanceRecord(original, 'transaction', transfer.id), 'حذف تحويل');
  assert.equal(accountBalance(removed, from.id, today).calculated, 15000);
  assert.equal(accountBalance(removed, to.id, today).calculated, 15000);
  const later = saveFinanceTransaction(removed, { ...sale, accountId: to.id });
  const restored = undoFinanceChange(later);
  assert.deepEqual(restored.transactions, [transfer, ...later.transactions]);
  assert.equal(accountBalance(restored, from.id, today).calculated, 11880);
  assert.equal(accountBalance(restored, to.id, today).calculated, 16000);
});

test('a one-to-one internal transfer match retains both legs and excludes ambiguous same-amount candidates', () => {
  const setup = account(account({}, 'مصرف'), 'محفظة');
  const [from, to] = setup.accounts;
  const paired = saveFinanceTransaction(saveFinanceTransaction(setup, { ...sale, accountId: from.id, title: 'تحويل إلى المحفظة' }),
    { ...sale, accountId: to.id, title: 'تحويل وارد', kind: 'income', time: '08:02' });
  const [outgoing, incoming] = paired.transactions;
  const suggestions = financeTransferCandidates(paired);
  assert.equal(suggestions.length, 1);
  const result = linkFinanceTransfer(paired, outgoing.id, incoming.id);
  assert.equal(result.transactions.length, 1);
  assert.deepEqual(result.transactions[0].receipts, [outgoing, incoming]);
  assert.deepEqual(financeSummary(result, today).balances, []);
  const ambiguous = saveFinanceTransaction(paired, { ...sale, accountId: to.id, title: 'تحويل وارد', kind: 'income', time: '08:02' });
  assert.equal(financeTransferCandidates(ambiguous).length, 0);
});

test('pending evidence and a matching settled reference have one financial effect, parallel purchases keep their identity', () => {
  const state = account({}, 'مصرف');
  const a = state.accounts[0];
  const pending = saveFinanceTransaction(state, { ...sale, accountId: a.id, reference: 'TX101', status: 'pending' });
  assert.deepEqual(financeSummary(pending, today).balances, []);
  assert.equal(financeNextAction(pending, today).kind, 'pending');
  const finalized = saveFinanceTransaction(pending, { ...sale, accountId: a.id, reference: 'TX101' });
  assert.equal(finalized.transactions.length, 1);
  assert.equal(finalized.transactions[0].id, pending.transactions[0].id);
  assert.throws(() => saveFinanceTransaction(finalized, { ...sale, accountId: a.id, reference: 'TX101' }), /المرجع/);
  const two = saveFinanceTransaction(finalized, { ...sale, accountId: a.id, reference: 'TX102' });
  assert.equal(financeSummary(two, today).balances[0].expenses, 4000);
  const rejected = saveFinanceTransaction(two, { ...sale, accountId: a.id, reference: 'TX103', status: 'rejected' });
  assert.equal(financeSummary(rejected, today).balances[0].expenses, 4000);
});

test('expenses split exactly across minor units and partial refunds remain linked', () => {
  const base = setFinanceCurrency({}, 'SAR');
  assert.throws(() => saveFinanceTransaction(base, { ...sale, splits: [{ amount: '9', category: 'أ' }, { amount: '10', category: 'ب' }] }), /إجمالي العملية/);
  const split = saveFinanceTransaction(base, { ...sale, splits: [{ amount: '6', category: 'أ' }, { amount: '14', category: 'ب' }] });
  const source = split.transactions[0].id;
  const refund = saveFinanceRefund(split, { originalId: source, amount: '10', date: today });
  assert.equal(financeSummary(refund, today).balances[0].expenses, 1000);
  assert.deepEqual([...expenseCategories(refund, 'SAR', today.slice(0, 7))], [['أ', 300], ['ب', 700]]);
  assert.throws(() => saveFinanceRefund(refund, { originalId: source, amount: '10.01', date: today }), /المتبقي/);
});

test('split debt payment validates every leg, accounts for cash once, and can undo without mutating old records', () => {
  const after = saveFinanceDebt(saveFinanceDebt(setFinanceCurrency({}, 'SAR'), debt), { ...debt, title: 'الثاني' });
  const existing = saveFinanceTransaction(after, { ...sale, amount: '120' });
  const [first, second] = existing.debts;
  const draft = { transactionId: existing.transactions[0].id, date: today,
    allocations: [{ debtId: first.id, amount: '40' }, { debtId: second.id, amount: '80' }] };
  const state = allocateFinancePayment(existing, draft);
  assert.equal(state.transactions.length, 0);
  assert.equal(state.payments.length, 2);
  assert.equal(state.payments[0].groupId, state.payments[1].groupId);
  assert.equal(financeSummary(state, today).balances[0].cashChange, -12000);
  assert.equal(financeSummary(state, today).balances[0].payable, 8000);
  const journaled = journalFinanceChange(existing, state, 'توزيع دفعة');
  assert.deepEqual(undoFinanceChange(JSON.parse(JSON.stringify(journaled))).transactions, existing.transactions);
  assert.deepEqual(undoFinanceChange(journaled).payments, []);
  assert.throws(() => allocateFinancePayment(existing, { ...draft, allocations: [{ debtId: first.id, amount: '120' }] }), /المتبقي/);
  assert.equal(existing.payments.length, 0);
});

test('forecast distinguishes confirmed dates and uncertain money, calculates the available amount and never writes scenarios', () => {
  const base = account({}, 'المصرف');
  let state = check(base, base.accounts[0], '900');
  const items = [
    { title: 'التزام غدًا', amount: '700', nextDate: '2026-11-22', kind: 'expense' },
    { title: 'دخل مرجح', amount: '2000', nextDate: '2026-11-22', kind: 'income', certainty: 'expected' },
    { title: 'دخل بتاريخ معروف', amount: '1000', nextDate: '2026-11-25', kind: 'income' },
  ];
  for (const item of items) state = saveFinanceObligation(state, item);
  state = saveFinanceReserve(state, 'SAR', '100');
  const initial = forecastFinance(state, today);
  assert.equal(initial.days[1].confirmed, 20000);
  assert.equal(initial.days[1].includingExpected, 220000);
  assert.equal(initial.available, 10000);
  const preview = forecastFinance(state, today, { scenario: { date: '2026-11-22', amount: 11000 } });
  assert.equal(preview.shortfall.date, '2026-11-22');
  assert.equal(preview.available, 0);
  assert.deepEqual(state.transactions, []);
  assert.equal(forecastFinance(base, today).available, null);
});

test('scheduled obligations retain the month-end anchor and settle exactly one occurrence', () => {
  const state = saveFinanceObligation(setFinanceCurrency({}, 'SAR'), { title: 'اشتراك', amount: '50', nextDate: '2026-01-31', kind: 'expense', repeat: 'monthly' });
  const when = '2026-02-28';
  const item = financeObligations(state, when, 40).find(entry => entry.date === when);
  assert.ok(financeObligations(state, when, 40).some(entry => entry.date === '2026-03-31'));
  const recorded = saveFinanceTransaction(state, { ...sale, title: item.title, date: when, amount: '50', obligationId: item.id, occurrenceDate: when });
  assert.ok(!financeObligations(recorded, when, 40).some(entry => entry.date === when));
  assert.throws(() => saveFinanceTransaction(recorded, { ...sale, title: item.title, date: when, amount: '50', obligationId: item.id, occurrenceDate: when }), /بالفعل/);
});

test('learned merchant tags stay scoped and recurrence suggestions require consistent timing', () => {
  const base = setFinanceCurrency({}, 'SAR');
  const dates = ['2026-09-02', '2026-10-02', '2026-11-02'];
  const state = dates.reduce((items, date) => saveFinanceTransaction(items, { ...sale, date }), base);
  const row = state.transactions[0];
  assert.equal(financeTagSuggestion(state, { ...row, title: 'مَتجَر البيت' }).confidence, 'consistent');
  const learned = rememberFinanceTags(state, row);
  assert.equal(financeTagSuggestion(learned, row).confidence, 'confirmed');
  assert.equal(financeTagSuggestion(learned, { ...row, currency: 'USD' }), null);
  assert.equal(financeTagSuggestion(learned, { ...row, accountId: 'different' }), null);
  assert.equal(recurrenceSuggestions(state, today, 'SAR')[0].nextDate, '2026-12-02');
});
