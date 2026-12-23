import test from 'node:test';
import assert from 'node:assert/strict';
import { setFinanceCurrency } from '../src/finance.mjs';
import { accountBalance } from '../src/finance-ledger.mjs';
import { financeOverview } from '../src/finance-overview.mjs';
import { financeSubscriptions } from '../src/finance-plans.mjs';
import {
  financeBankSourceAllowed, financeBankSources, financeNeedsSetup, financeTagsFor, finishFinanceSetup, importMaliMoney,
  rememberTagDirection, saveFinanceTag, setFinanceBankSources, skipFinanceSetup, visibleBankCaptures,
} from '../src/finance-setup.mjs';

const today = '2026-12-09';

test('guided setup records accounts, old debts, recurring expenses and bank apps', () => {
  assert.equal(financeNeedsSetup({}), true);
  assert.throws(() => finishFinanceSetup({}, { currency: 'SAR', today }), /حسابًا/);
  const state = finishFinanceSetup({}, { currency: 'SAR', today,
    accounts: [{ title: 'الراجحي', balance: '2500' }, { title: '', balance: '' }],
    debts: [{ person: 'أحمد', direction: 'payable', amount: '300' }],
    expenses: [{ title: 'إيجار', amount: '1500', repeat: 'monthly', nextDate: '2026-12-27' }, { title: 'شاهد', amount: '30', subscription: true }],
    bankSources: ['rajhi'] });
  assert.equal(state.setupDone, true);
  assert.equal(financeNeedsSetup(state), false);
  assert.equal(state.accounts.length, 1);
  assert.equal(accountBalance(state, state.accounts[0].id, today).calculated, 250000);
  assert.equal(state.debts[0].moved, undefined);
  assert.equal(financeOverview(state, today)[0].netPosition, 220000);
  assert.equal(state.obligations.length, 2);
  assert.equal(financeSubscriptions(state, today).active.length, 1);
  assert.deepEqual(financeBankSources(state), ['rajhi']);
  assert.equal(financeBankSourceAllowed(state, { bank: 'stc' }), false);
  assert.equal(skipFinanceSetup({}).setupDone, true);
});

test('bank app choice defaults to every supported bank', () => {
  assert.deepEqual(financeBankSources({}), ['rajhi', 'stc', 'barq']);
  assert.throws(() => setFinanceBankSources({}, ['unknown']), /بنوك/);
  assert.deepEqual(setFinanceBankSources({}, []).bankSources, []);
});

test('in and out tags only suggest categories for their direction', () => {
  let state = saveFinanceTag(setFinanceCurrency({}, 'SAR'), { title: 'راتب', direction: 'in' });
  state = saveFinanceTag(state, { title: 'مواصلات', direction: 'out' });
  state = { ...state, categories: [...state.categories, 'هدايا'] };
  assert.deepEqual(financeTagsFor(state, 'income'), ['راتب', 'هدايا']);
  assert.deepEqual(financeTagsFor(state, 'expense'), ['مواصلات', 'هدايا']);
  state = rememberTagDirection(state, 'هدايا', 'expense');
  assert.equal(state.tagDirections['هدايا'], 'out');
  assert.equal(rememberTagDirection(state, 'هدايا', 'income').tagDirections['هدايا'], 'out');
  assert.throws(() => saveFinanceTag(state, { title: 'راتب', direction: 'in' }), /موجود/);
});

test('Mali data imports with borrowing turned into a cash-moving debt', () => {
  const mali = { version: 1, currency: 'SAR', onboarded: true, receipts: {},
    sources: [{ id: 'a', label: 'الراجحي', identifier: 'com.alrajhiaccess.mobile' }],
    sectors: [{ id: 's1', title: 'البيت', tags: [{ id: 't', title: 'مقاضي', direction: 'out' }] }],
    accounts: [{ id: 'acc', title: 'الحساب', currency: 'SAR', checks: [], openingAmount: 100000, openedOn: '2026-11-01' }],
    transactions: [
      { id: 'in1', kind: 'income', title: 'قرض', amount: 50000, currency: 'SAR', date: '2026-11-05', time: '10:00', accountId: 'acc', tagId: 'debt', debtDirection: 'out' },
      { id: 'ex1', kind: 'expense', title: 'بقالة', amount: 20000, currency: 'SAR', date: '2026-11-06', time: '09:00', accountId: 'acc', category: 'البيت', sectorId: 's1' },
      { id: 'rent', kind: 'expense', title: 'إيجار', amount: 150000, currency: 'SAR', date: '2026-11-01', accountId: 'acc', cashEffect: false, cashEffectRecorded: true },
    ],
    debts: [{ id: 'd1', direction: 'payable', title: 'قرض', amount: 50000, currency: 'SAR', date: '2026-11-05', time: '10:00', sourceTransactionId: 'in1', tagId: 'debt', debtDirection: 'out' }],
    payments: [], categories: [], people: ['سالم'], obligations: [], rules: [], journal: [], reserve: {}, budgets: {}, categoryTargets: {} };
  assert.throws(() => importMaliMoney({}, '{oops'), /قراءة/);
  assert.throws(() => importMaliMoney({}, JSON.stringify({ version: 2 })), /ليس من تطبيق مالي/);
  const state = importMaliMoney({}, JSON.stringify(mali));
  assert.deepEqual(state.transactions.map(row => row.id), ['ex1']);
  assert.equal(state.transactions[0].sectorId, undefined);
  assert.deepEqual(state.debts[0], { id: 'd1', direction: 'payable', title: 'قرض', amount: 50000, currency: 'SAR', date: '2026-11-05', time: '10:00', moved: true, accountId: 'acc' });
  assert.equal(state.obligations[0].title, 'إيجار');
  assert.equal(state.obligations[0].nextDate, '2026-12-01');
  assert.equal(accountBalance(state, 'acc', today).calculated, 130000);
  const [row] = financeOverview(state, today);
  assert.equal(row.cash, 130000);
  assert.equal(row.netPosition, 80000);
  assert.equal(state.tagDirections['البيت'], 'out');
  assert.deepEqual(state.bankSources, ['rajhi']);
  assert.throws(() => importMaliMoney(state, JSON.stringify(mali)), /فارغ/);
});

test('the bank inbox only shows unrecorded captures from the chosen bank apps', () => {
  const items = [{ id: 'a', bank: 'rajhi' }, { id: 'b', bank: 'stc' }, { id: 'c', bank: 'barq' }, { id: 'd', bank: 'rajhi' }];
  assert.deepEqual(visibleBankCaptures(items, new Set(['bank:d']), {}).map(row => row.id), ['a', 'b', 'c']);
  const chosen = setFinanceBankSources({}, ['rajhi', 'barq']);
  assert.deepEqual(visibleBankCaptures(items, ['c'], chosen).map(row => row.id), ['a', 'd']);
  assert.deepEqual(visibleBankCaptures(items, [], setFinanceBankSources({}, [])), []);
  assert.deepEqual(visibleBankCaptures(undefined, [], chosen), []);
});
