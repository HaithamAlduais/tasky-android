import test from 'node:test';
import assert from 'node:assert/strict';
import { removeFinanceRecord, saveFinanceDebt, saveFinancePayment, saveFinanceTransaction, setFinanceCurrency } from '../src/finance.mjs';
import { bankCaptureProcessed, recordBankReceivable } from '../src/finance-bank.mjs';
import { journalFinanceChange, saveFinanceAccount, undoFinanceChange, verifyFinanceBalance } from '../src/finance-ledger.mjs';
import { financeOverview, financeSpendingWarning } from '../src/finance-overview.mjs';

const date = '2026-11-25';
const movement = (state, kind, amount, fields) => saveFinanceTransaction(state, { date, title: kind, kind, amount, ...fields });

test('thirds preserve every minor unit while posted expenses only reduce spending', () => {
  const base = setFinanceCurrency({}, 'SAR');
  const funded = movement(base, 'income', '300.02');
  assert.deepEqual(financeOverview(funded, date)[0].buckets, { saving: 10001, investment: 10001, spending: 10000 });
  const pending = movement(funded, 'expense', '95', { status: 'pending' });
  const future = movement(pending, 'expense', '95', { date: '2026-11-26' });
  assert.equal(financeSpendingWarning(future, date), null);
  const low = movement(future, 'expense', '90');
  assert.deepEqual(financeOverview(low, date)[0].buckets, { saving: 10001, investment: 10001, spending: 1000 });
  assert.equal(financeSpendingWarning(low, date).level, 'low');
  assert.equal(financeSpendingWarning(movement(low, 'expense', '10'), date).level, 'exhausted');
  assert.equal(financeSpendingWarning(base, date), null);
});

test('outstanding debts adjust total assets while settlement moves cash only once', () => {
  const base = movement(setFinanceCurrency({}, 'SAR'), 'income', '300');
  const receivable = saveFinanceDebt(base, { title: 'لي', direction: 'receivable', amount: '60', date });
  const owed = saveFinanceDebt(receivable, { title: 'علي', direction: 'payable', amount: '90', date });
  const [open] = financeOverview(owed, date);
  assert.equal(open.cash, 30000);
  assert.equal(open.netPosition, 27000);
  // Old debts carried from before move no cash and leave this month's income split alone.
  assert.deepEqual(open.buckets, { saving: 10000, investment: 10000, spending: 10000 });
  const paid = saveFinancePayment(owed, { debtId: owed.debts[1].id, amount: '30', date });
  const [after] = financeOverview(paid, date);
  assert.equal(after.cash, 27000);
  assert.equal(after.netPosition, open.netPosition);
  assert.equal(after.payable, 6000);
});

test('a bank advance keeps one original cash movement and one linked receivable', () => {
  const base = movement(setFinanceCurrency({}, 'SAR'), 'income', '300');
  const receipt = { id: 'test-advance', bank: 'stc', type: 'purchase', direction: 'out', amount: 6000, date, time: '11:00',
    currency: 'SAR', merchant: 'متجر الاختبار', raw: 'نص بنكي افتراضي', source: 'sms' };
  assert.throws(() => recordBankReceivable(base, receipt, {}), /اسم الشخص/);
  const advanced = recordBankReceivable(base, receipt, { person: 'شخص الاختبار' });
  const [debt] = advanced.debts;
  assert.equal(debt.direction, 'receivable');
  assert.equal(debt.sourceTransactionId, 'bank:test-advance');
  assert.equal(advanced.transactions.at(-1).bankCapture.raw, receipt.raw);
  assert.deepEqual(bankCaptureProcessed(advanced), new Set([receipt.id]));
  assert.throws(() => recordBankReceivable(advanced, receipt, { person: 'شخص الاختبار' }), /مسجّلة بالفعل/);
  assert.throws(() => removeFinanceRecord(advanced, 'transaction', debt.sourceTransactionId), /الدين المرتبط/);
  const [open] = financeOverview(advanced, date);
  assert.equal(open.cash, 24000);
  assert.equal(open.netPosition, 30000);
  assert.equal(open.availableSpending, 4000);
  assert.equal(open.expenses, 0);
  assert.deepEqual(open.buckets, { saving: 10000, investment: 10000, spending: 4000 });
  const reimbursed = saveFinancePayment(advanced, { debtId: debt.id, amount: '60', date });
  const [closed] = financeOverview(reimbursed, date);
  assert.equal(closed.cash, 30000);
  assert.equal(closed.netPosition, 30000);
  assert.equal(closed.availableSpending, 10000);
  const undone = undoFinanceChange(journalFinanceChange(base, advanced, 'دفعت بالنيابة'));
  assert.deepEqual(financeOverview(undone, date), financeOverview(base, date));
  assert.equal(bankCaptureProcessed(undone).size, 0);
});

test('a checked account includes its cash without counting its recorded movements twice', () => {
  const initial = saveFinanceAccount({}, { title: 'الحساب', currency: 'SAR' });
  const [{ id: accountId }] = initial.accounts;
  const posted = movement(initial, 'income', '300', { accountId, time: '09:00' });
  const checked = verifyFinanceBalance(posted, { accountId, date, time: '10:00', today: date, amount: '350' });
  const current = movement(checked, 'expense', '25', { accountId, time: '11:00' });
  assert.equal(financeOverview(current, date)[0].cash, 32500);
});
