import test from 'node:test';
import assert from 'node:assert/strict';
import { saveFinanceDebt, saveFinancePayment, saveFinanceTransaction, settleFinanceDebt, removeFinanceRecord } from '../src/finance.mjs';
import { accountBalance, saveFinanceAccount, journalFinanceChange, undoFinanceChange } from '../src/finance-ledger.mjs';
import { financeOverview } from '../src/finance-overview.mjs';

const date = '2026-11-25';
const today = '2026-11-28';
function start() {
  const state = saveFinanceAccount({}, { title: 'الجاري', currency: 'SAR', openingBalance: '1000', today: '2026-11-20' });
  return { state, accountId: state.accounts[0].id };
}
const view = state => financeOverview(state, today)[0];

test('borrowing adds to the chosen account and repaying takes it out, net unchanged', () => {
  const { state, accountId } = start();
  const before = view(state);
  const borrowed = saveFinanceDebt(state, { title: 'قرض', person: 'سالم', direction: 'payable', amount: '500', date, moved: true, accountId });
  assert.equal(borrowed.debts[0].moved, true);
  assert.equal(borrowed.debts[0].accountId, accountId);
  assert.equal(accountBalance(borrowed, accountId, today).calculated, 150000);
  const open = view(borrowed);
  assert.equal(open.cash, before.cash + 50000);
  assert.equal(open.payable, 50000);
  assert.equal(open.netPosition, before.netPosition);
  const repaid = saveFinancePayment(borrowed, { debtId: borrowed.debts[0].id, amount: '200', date: '2026-11-26', accountId });
  assert.equal(accountBalance(repaid, accountId, today).calculated, 130000);
  assert.equal(view(repaid).cash, before.cash + 30000);
  assert.equal(view(repaid).netPosition, before.netPosition);
});

test('lending takes from the account and collecting returns it, net unchanged', () => {
  const { state, accountId } = start();
  const before = view(state);
  const lent = saveFinanceDebt(state, { title: 'سلفة', person: 'نورة', direction: 'receivable', amount: '300', date, moved: true, accountId });
  assert.equal(accountBalance(lent, accountId, today).calculated, 70000);
  assert.equal(view(lent).cash, before.cash - 30000);
  assert.equal(view(lent).receivable, 30000);
  assert.equal(view(lent).netPosition, before.netPosition);
  const collected = settleFinanceDebt(lent, lent.debts[0].id, { date: '2026-11-27' });
  assert.equal(collected.payments[0].accountId, accountId);
  assert.equal(collected.payments[0].amount, 30000);
  assert.equal(accountBalance(collected, accountId, today).calculated, 100000);
  assert.equal(view(collected).cash, before.cash);
  assert.equal(view(collected).receivable, 0);
  assert.throws(() => settleFinanceDebt(collected, lent.debts[0].id), /لا يوجد مبلغ متبقٍ/);
});

test('a debt carried from before moves no cash', () => {
  const { state } = start();
  const old = saveFinanceDebt(state, { title: 'قديم', direction: 'payable', amount: '400', date });
  assert.equal(old.debts[0].moved, undefined);
  assert.equal(view(old).cash, view(state).cash);
  assert.equal(view(old).netPosition, view(state).netPosition - 40000);
});

test('debt repayment does not shrink the spending allowance; undo restores a moved debt', () => {
  const { state, accountId } = start();
  const paid = saveFinanceTransaction(state, { title: 'راتب', kind: 'income', amount: '900', date, accountId });
  const borrowed = saveFinanceDebt(paid, { title: 'قرض', direction: 'payable', amount: '500', date, moved: true, accountId });
  const repaid = saveFinancePayment(borrowed, { debtId: borrowed.debts[0].id, amount: '500', date, accountId });
  assert.equal(view(repaid).spendingLimit, view(paid).spendingLimit);
  assert.equal(view(repaid).availableSpending, view(paid).availableSpending);
  assert.equal(view(repaid).month.debtPaid, 50000);
  const journaled = journalFinanceChange(paid, borrowed, 'دين');
  assert.deepEqual(undoFinanceChange(journaled).debts, []);
  assert.throws(() => removeFinanceRecord(repaid, 'debt', borrowed.debts[0].id), /الدفعات/);
});
