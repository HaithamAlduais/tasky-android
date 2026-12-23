import test from 'node:test';
import assert from 'node:assert/strict';
import { financeSummary, removeFinanceRecord, saveFinanceDebt, saveFinanceTransaction, setFinanceCurrency } from '../src/finance.mjs';
import { journalFinanceChange, saveFinanceAccount, saveFinanceTransfer, undoFinanceChange } from '../src/finance-ledger.mjs';
import { allocateBankPayment, bankCaptureProcessed, linkBankTransferEvidence, possibleBankTransferLinks, recordBankRefund, recordBankTransaction, recordBankTransfer } from '../src/finance-bank.mjs';

const date = '2026-11-21';
const received = { id: 'sample-1', bank: 'rajhi', type: 'purchase', direction: 'out', amount: 2345, date, time: '13:20',
  currency: 'SAR', merchant: 'متجر التجربة', raw: 'شراء\r\n المبلغ 23.45 SAR\n', source: 'sms' };

test('bank review preserves the account currency and exact source through edits and undo', () => {
  const base = setFinanceCurrency({}, 'USD');
  const first = recordBankTransaction(base, received, { kind: 'expense', category: 'البيت', person: 'شخص تجربة' });
  assert.equal(first.currency, 'USD');
  assert.deepEqual(financeSummary(first, date).balances.map(row => [row.currency, row.expenses]), [['SAR', 2345]]);
  const [row] = first.transactions;
  assert.equal(row.bankCapture.raw, received.raw);
  const edited = saveFinanceTransaction(first, { ...row, amount: '24', title: 'متجر آخر' });
  assert.equal(edited.transactions[0].bankCapture.raw, received.raw);
  assert.throws(() => recordBankTransaction(edited, received, { kind: 'expense' }), /مسجّلة بالفعل/);
  assert.throws(() => recordBankTransaction(base, { ...received, type: 'declined' }, { kind: 'expense' }), /مرفوضة/);
  const reversed = undoFinanceChange(journalFinanceChange(base, first, 'تسجيل'));
  assert.equal(bankCaptureProcessed(reversed).size, 0);
  assert.equal(reversed.transactions.length, 0);
});

test('a bank debt payment affects cash once, retaining evidence if one allocation is removed', () => {
  const first = saveFinanceDebt(setFinanceCurrency({}, 'SAR'), { title: 'الدين الأول', direction: 'payable', amount: '100', date });
  const base = saveFinanceDebt(first, { title: 'الدين الثاني', direction: 'payable', amount: '100', date });
  const [a, b] = base.debts;
  const payments = allocateBankPayment(base, received, { amount: '23.45', direction: 'payable', allocations: [{ debtId: a.id, amount: '13.45' }, { debtId: b.id, amount: '10' }] });
  assert.equal(payments.transactions.length, 0);
  assert.equal(payments.payments.length, 2);
  const [balance] = financeSummary(payments, date).balances;
  assert.equal(balance.cashChange, -2345);
  assert.equal(balance.expenses, 0);
  const edited = removeFinanceRecord(payments, 'payment', payments.payments[0].id);
  assert.equal(edited.payments[0].receipt.bankCapture.raw, received.raw);
  assert.equal(bankCaptureProcessed(edited).has(received.id), true);
});

test('matching evidence for an opposite transfer side adds no second movement', () => {
  const base = saveFinanceAccount(saveFinanceAccount({}, { title: 'مصرف أ', currency: 'SAR' }), { title: 'مصرف ب', currency: 'SAR' });
  const [from, to] = base.accounts;
  const draft = { accountId: from.id, toAccountId: to.id, date, time: '13:20', amount: '23.45' };
  const first = recordBankTransfer(base, { ...received, type: 'transfer' }, draft);
  assert.equal(first.transactions.length, 1);
  const next = { ...received, id: 'sample-2', bank: 'barq', type: 'transfer', direction: 'in', time: '13:22' };
  const [match] = possibleBankTransferLinks(first, next);
  const linked = linkBankTransferEvidence(first, next, match.id);
  assert.equal(linked.transactions.length, 1);
  assert.deepEqual(financeSummary(linked, date).balances, financeSummary(first, date).balances);
  const later = saveFinanceTransfer(linked, { ...draft, id: match.id });
  assert.deepEqual(bankCaptureProcessed(later), new Set(['sample-1', 'sample-2']));
  assert.throws(() => linkBankTransferEvidence(later, next, match.id), /مسجّلة بالفعل/);
});

test('a bank refund requires a matching posted expense and retains original spending lineage', () => {
  const base = recordBankTransaction({}, received, { kind: 'expense' });
  const refund = { ...received, id: 'sample-refund', type: 'refund', direction: 'in', amount: 145 };
  assert.throws(() => recordBankRefund(base, refund, { originalId: '', amount: '1.45', date }), /اختر مصروفًا/);
  const next = recordBankRefund(base, refund, { originalId: base.transactions[0].id, amount: '1.45', date });
  assert.equal(financeSummary(next, date).balances[0].expenses, 2200);
  assert.equal(next.transactions.find(item => item.kind === 'refund').bankCapture.id, 'sample-refund');
});
