import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categoryForTitle, emptyFinanceState, financeAmountInput, financeSummary, formatFinanceAmount, formatFinanceDisplayAmount, matchesFinanceFilter, parseFinanceAmount,
  removeFinanceRecord, saveFinanceDebt, saveFinancePayment, saveFinanceTransaction, setFinanceCurrency, suggestedCurrency,
} from '../src/finance.mjs';

const today = '2026-11-21';
const riyals = () => setFinanceCurrency(emptyFinanceState, 'sar');
const spending = {
  kind: 'expense', title: 'مقاضي البيت', amount: '١٢٫١٠', date: today, time: '١٧:٣٠', category: 'متجر', person: 'Omar', note: 'طلبات البيت',
};
const borrow = {
  direction: 'payable', title: 'مبلغ مستعار', amount: '100.00', date: '2026-11-01', due: today, category: 'تمويل', person: 'Omar',
};

test('ledger search handles split labels and Arabic digits and account filters match each transfer side', () => {
  const item = { title: 'عملية مشتريات', reference: 'P-123', date: today, currency: 'SAR', accountId: 'wallet',
    splits: [{ category: 'البيت', person: 'أحمد' }, { category: 'العمل', person: 'ريم' }] };
  assert.equal(matchesFinanceFilter(item, { query: 'احمَد p-١٢٣', category: 'البيت', account: 'wallet', currency: 'sar' }), true);
  assert.equal(matchesFinanceFilter(item, { query: 'ريم', category: 'البيت' }), false);
  assert.equal(matchesFinanceFilter(item, { category: 'البيت', person: 'ريم' }), false);
  assert.equal(matchesFinanceFilter({ title: 'قديم' }, { month: '2026-11' }), false);
  const transfer = { kind: 'transfer', accountId: 'bank', currency: 'SAR', toAccountId: 'travel', toCurrency: 'USD' };
  assert.equal(matchesFinanceFilter(transfer, { account: 'travel', currency: 'USD' }), true);
  assert.equal(matchesFinanceFilter(transfer, { account: 'bank', currency: 'USD' }), false);
  assert.equal(matchesFinanceFilter(transfer, { currency: 'SAR' }), true);
});

test('a clear matching title suggests its category without mixing currencies or conflicting entries', () => {
  const rows = [{ title: 'Metro', category: 'مواصلات', currency: 'SAR', kind: 'expense' }];
  assert.equal(categoryForTitle(rows, ' metro ', 'expense', 'SAR'), 'مواصلات');
  assert.equal(categoryForTitle(rows, 'Metro', 'income', 'SAR'), '');
  assert.equal(categoryForTitle(rows, 'Metro', 'expense', 'AED'), '');
  assert.equal(categoryForTitle([...rows, { ...rows[0], category: 'أخرى' }], 'Metro', 'expense', 'SAR'), '');
  assert.equal(suggestedCurrency({ timeZone: 'Asia/Riyadh' }), 'SAR');
  assert.equal(suggestedCurrency({ timeZone: 'UTC' }), '');
});

test('public finance opens empty with no preference, records, categories, people, or balance', () => {
  assert.equal(emptyFinanceState.currency, '');
  assert.deepEqual(emptyFinanceState.categories, []);
  assert.deepEqual(emptyFinanceState.people, []);
  assert.deepEqual(financeSummary(undefined, today), { transactions: [], debts: [], openDebts: [], upcomingDebts: [], balances: [] });
  assert.deepEqual(financeSummary({}, today), financeSummary(undefined, today));
});

test('parses English and Arabic currency input into exact minor units', () => {
  assert.equal(parseFinanceAmount('١٢٫٣٤', 'SAR'), 1234);
  assert.equal(parseFinanceAmount('۱۲٫۳۴', 'SAR'), 1234);
  assert.equal(parseFinanceAmount('١٬٢٣٤٫٥٠', 'SAR'), 123450);
  assert.equal(parseFinanceAmount('1,234.56', 'USD'), 123456);
  assert.equal(parseFinanceAmount('14,5', 'EUR'), 1450);
  assert.equal(parseFinanceAmount('2.135', 'KWD'), 2135);
  assert.equal(parseFinanceAmount('28', 'JPY'), 28);
  assert.equal(financeAmountInput(2135, 'KWD'), '2.135');
  for (const input of ['0', '-12', '12.123', '1,234', '1.2.0', '5e2', '1٬28', '5000000000']) {
    assert.equal(parseFinanceAmount(input, 'SAR'), null, input);
  }
  assert.equal(parseFinanceAmount('29.2', 'JPY'), null);
});

test('the ledger hides the default riyal code without changing precision or foreign currency labels', () => {
  const riyal = formatFinanceDisplayAmount(123450, 'SAR');
  assert.doesNotMatch(riyal, /SAR|ر\.\s*س/);
  assert.equal(parseFinanceAmount(riyal, 'SAR'), 123450);
  assert.match(formatFinanceAmount(123450, 'SAR'), /SAR/);
  for (const [value, currency] of [[123450, 'USD'], [2135, 'KWD'], [28, 'JPY']]) {
    const visible = formatFinanceDisplayAmount(value, currency);
    assert.equal(visible, formatFinanceAmount(value, currency));
    assert.ok(visible.includes(currency));
  }
});

test('entries remember custom labels, normalize time, and filter by person and category', () => {
  const expense = saveFinanceTransaction(riyals(), spending);
  const state = saveFinanceTransaction(expense, { ...spending, kind: 'income', title: 'هدية', person: ' omar ', amount: '8.99' });
  assert.deepEqual(state.people, ['Omar']);
  assert.deepEqual(state.categories, ['متجر']);
  assert.equal(state.transactions[0].time, '17:30');
  assert.equal(matchesFinanceFilter(state.transactions[0], { category: 'متجر', person: 'OMAR', query: 'البيت', month: '2026-11' }), true);
  assert.equal(matchesFinanceFilter(state.transactions[0], { category: 'مطعم' }), false);
  assert.equal(matchesFinanceFilter(state.transactions[0], { month: '2026-10' }), false);
  assert.deepEqual(financeSummary(state, today).balances, [
    { currency: 'SAR', income: 899, expenses: 1210, debtPaid: 0, debtReceived: 0, borrowed: 0, lent: 0, payable: 0, receivable: 0, cashChange: -311 },
  ]);
  assert.equal(expense.transactions.length, 1);
});

test('invalid amounts, dates, times, and currency cannot write records', () => {
  const state = riyals();
  assert.throws(() => setFinanceCurrency(state, '12'), /عملة/);
  assert.throws(() => saveFinanceTransaction(state, { ...spending, amount: '-8' }), /مبلغ/);
  assert.throws(() => saveFinanceTransaction(state, { ...spending, date: '2026-02-29' }), /تاريخ/);
  assert.throws(() => saveFinanceTransaction(state, { ...spending, date: '2026-04-31' }), /تاريخ/);
  assert.throws(() => saveFinanceTransaction(state, { ...spending, time: '26:00' }), /وقت/);
  assert.doesNotThrow(() => saveFinanceTransaction(state, { ...spending, date: '2028-02-29' }));
  assert.equal(state.transactions.length, 0);
});

test('a change of currency applies only to new records and original debts keep their currency', () => {
  const state = saveFinanceDebt(saveFinanceTransaction(riyals(), spending), borrow);
  const usd = setFinanceCurrency(state, 'USD');
  const withUsd = saveFinanceTransaction(usd, { ...spending, amount: '3.20' });
  const edited = saveFinanceTransaction(withUsd, { ...spending, id: withUsd.transactions[0].id, amount: '7.50' });
  assert.equal(edited.transactions[0].currency, 'SAR');
  assert.equal(edited.transactions[1].currency, 'USD');
  const paid = saveFinancePayment(edited, { amount: '1.01', debtId: edited.debts[0].id, date: today });
  const summary = financeSummary(paid, today);
  assert.equal(summary.debts[0].currency, 'SAR');
  assert.equal(summary.debts[0].remaining, 9899);
  assert.equal(summary.balances.find(row => row.currency === 'USD').debtPaid, 0);
  assert.equal(summary.balances.find(row => row.currency === 'SAR').debtPaid, 101);
});

test('an overpayment is rejected and editing a payment accounts for its previous amount', () => {
  const state = saveFinanceDebt(riyals(), borrow);
  const debtId = state.debts[0].id;
  const payment = { debtId, date: today };
  const partial = saveFinancePayment(state, { ...payment, amount: '90' });
  assert.equal(financeSummary(partial, today).debts[0].remaining, 1000);
  assert.throws(() => saveFinancePayment(partial, { ...payment, amount: '10.01' }), /المتبقي/);
  const paid = saveFinancePayment(partial, { ...payment, id: partial.payments[0].id, amount: '100' });
  assert.equal(paid.payments.length, 1);
  assert.equal(financeSummary(paid, today).openDebts.length, 0);
  assert.equal(financeSummary(paid, today).balances[0].debtPaid, 10000);
  assert.equal(financeSummary(paid, today).balances[0].expenses, 0);
  assert.equal(financeSummary(paid, today).balances[0].cashChange, -10000);
});

test('debt edits preserve linked payments and a valid chronological history', () => {
  const state = saveFinanceDebt(riyals(), borrow);
  const debt = state.debts[0];
  const paid = saveFinancePayment(state, { debtId: debt.id, amount: '20', date: today });
  const edit = { ...borrow, id: debt.id };
  assert.throws(() => saveFinanceDebt(paid, { ...edit, direction: 'receivable' }), /اتجاه/);
  assert.throws(() => saveFinanceDebt(paid, { ...edit, amount: '19.99' }), /الدفعات/);
  assert.throws(() => saveFinanceDebt(paid, { ...edit, date: '2026-11-22' }), /دفعة/);
  assert.throws(() => saveFinancePayment(paid, { debtId: debt.id, amount: '1', date: '2026-10-31' }), /يسبق/);
  assert.throws(() => saveFinanceDebt(paid, { ...edit, due: '2026-10-30' }), /يسبق/);
  assert.throws(() => removeFinanceRecord(paid, 'debt', debt.id), /الدفعات/);
  const noPayment = removeFinanceRecord(paid, 'payment', paid.payments[0].id);
  assert.equal(financeSummary(noPayment, today).openDebts[0].remaining, 10000);
  assert.equal(removeFinanceRecord(noPayment, 'debt', debt.id).debts.length, 0);
});

test('due dates show unsettled owed and receivable records without blending periods', () => {
  const upcoming = saveFinanceDebt(riyals(), { ...borrow, due: '2026-11-22' });
  const late = saveFinanceDebt(upcoming, { ...borrow, direction: 'receivable', due: '2026-11-08' });
  const state = saveFinancePayment(late, { debtId: late.debts[1].id, amount: '30', date: '2026-11-08' });
  const summary = financeSummary(state, today);
  assert.deepEqual(summary.upcomingDebts.map(item => [item.due, item.late]), [['2026-11-08', true], ['2026-11-22', false]]);
  assert.equal(summary.balances[0].receivable, 7000);
  assert.equal(summary.balances[0].debtReceived, 3000);
  assert.equal(financeSummary(state, today, '2026-10').balances[0].debtReceived, 0);
  assert.equal(financeSummary(state, today, '2026-10').balances[0].receivable, 7000);
});
