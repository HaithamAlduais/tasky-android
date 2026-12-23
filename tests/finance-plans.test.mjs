import test from 'node:test';
import assert from 'node:assert/strict';
import { saveFinanceTransaction, setFinanceCurrency } from '../src/finance.mjs';
import { financeObligations, saveFinanceObligation } from '../src/finance-ledger.mjs';
import { allocateIncome, financeIncomeSplit, financeOverview, saveIncomeSplit } from '../src/finance-overview.mjs';
import {
  addGoalContribution, financePlans, financeSubscriptions, markAsSubscription, saveInvestmentPlan, savePurchasePlan,
  saveSavingsGoal, saveSubscription, setSubscriptionStatus, subscriptionCandidates,
} from '../src/finance-plans.mjs';

const today = '2026-12-09';
const base = setFinanceCurrency({}, 'SAR');
const income = (state, amount, date) => saveFinanceTransaction(state, { title: 'راتب', kind: 'income', amount, date });

test('income split uses the person\'s percentages on this month\'s income only', () => {
  assert.deepEqual(financeIncomeSplit(base), { saving: 34, investment: 33, spending: 33 });
  assert.throws(() => saveIncomeSplit(base, { saving: '50', investment: '30', spending: '30' }), /١٠٠/);
  const split = saveIncomeSplit(base, { saving: '٢٠', investment: '10', spending: '70' });
  assert.deepEqual(split.incomeSplit, { saving: 20, investment: 10, spending: 70 });
  const earned = income(income(split, '5000', '2026-11-27'), '1000', '2026-12-01');
  const [row] = financeOverview(earned, today);
  assert.equal(row.month.income, 100000);
  assert.deepEqual(row.buckets, { saving: 20000, investment: 10000, spending: 70000 });
  assert.equal(row.spendingLimit, 70000);
  const spent = saveFinanceTransaction(earned, { title: 'بقالة', kind: 'expense', amount: '100', date: '2026-12-02' });
  assert.equal(financeOverview(spent, today)[0].availableSpending, 60000);
  const total = Object.values(allocateIncome(10001, { saving: 33, investment: 33, spending: 34 })).reduce((a, b) => a + b, 0);
  assert.equal(total, 10001);
});

test('savings goals, future purchases and investment plans report progress and monthly need', () => {
  let state = saveSavingsGoal(base, { title: 'طوارئ', target: '6000', date: '2027-05-31' });
  state = addGoalContribution(state, state.goals[0].id, { amount: '1000', date: today });
  state = savePurchasePlan(state, { title: 'حاسوب', price: '3000', date: '2027-02-15', priority: 'low' });
  state = savePurchasePlan(state, { title: 'نظارة', price: '600', date: '2027-01-20', priority: 'high' });
  state = saveInvestmentPlan(state, { title: 'صندوق', monthly: '500', horizon: '12', start: '2026-10-01' });
  assert.throws(() => savePurchasePlan(state, { title: 'x', price: '1', date: today, priority: 'urgent' }), /أولوية/);
  assert.throws(() => saveInvestmentPlan(state, { title: 'x', monthly: '1', horizon: '0', start: today }), /المدة/);
  const plans = financePlans(state, today);
  const [goal] = plans.goals;
  assert.equal(goal.saved, 100000);
  assert.equal(goal.left, 500000);
  assert.equal(goal.months, 6);
  assert.equal(goal.monthlyNeeded, Math.ceil(500000 / 6));
  assert.deepEqual(plans.purchases.map(row => row.title), ['نظارة', 'حاسوب']);
  const [fund] = plans.investments;
  assert.equal(fund.total, 600000);
  assert.equal(fund.elapsed, 3);
  assert.equal(fund.end, '2027-10-01');
  assert.equal(plans.monthlyInvesting, 50000);
});

test('subscriptions list renewals, pause, cancel and a monthly total', () => {
  let state = saveSubscription(base, { title: 'شاهد', amount: '30', repeat: 'monthly', nextDate: '2026-10-15' });
  state = saveSubscription(state, { title: 'تخزين سحابي', amount: '120', repeat: 'yearly', nextDate: '2026-03-01' });
  const [monthly, yearly] = state.obligations;
  let list = financeSubscriptions(state, today);
  assert.equal(list.rows.find(row => row.id === monthly.id).renewal, '2026-12-15');
  assert.equal(list.rows.find(row => row.id === yearly.id).renewal, '2027-03-01');
  assert.deepEqual(list.monthlyTotals, [{ currency: 'SAR', amount: 4000 }]);
  state = setSubscriptionStatus(state, monthly.id, 'paused', today);
  list = financeSubscriptions(state, today);
  assert.equal(list.rows.find(row => row.id === monthly.id).state, 'paused');
  assert.deepEqual(list.monthlyTotals, [{ currency: 'SAR', amount: 1000 }]);
  assert.ok(!financeObligations(state, today, 60).some(row => row.id === monthly.id));
  state = setSubscriptionStatus(state, yearly.id, 'cancelled', today);
  assert.equal(state.obligations[1].cancelledOn, today);
  assert.equal(financeSubscriptions(state, today).active.length, 0);
  state = setSubscriptionStatus(state, monthly.id, 'active', today);
  assert.equal(financeSubscriptions(state, today).active.length, 1);
  assert.equal(saveFinanceObligation(state, { ...state.obligations[0], amount: '35' }).obligations[0].subscription, true);
});

test('only recurring payments that look like services are offered as subscriptions', () => {
  let state = saveFinanceObligation(base, { title: 'نتفليكس', kind: 'expense', amount: '50', repeat: 'monthly', nextDate: today });
  state = saveFinanceObligation(state, { title: 'إيجار', kind: 'expense', amount: '2000', repeat: 'monthly', nextDate: today });
  const candidates = subscriptionCandidates(state);
  assert.deepEqual(candidates.map(row => row.title), ['نتفليكس']);
  assert.equal(state.obligations[1].subscription, undefined);
  assert.equal(markAsSubscription(state, candidates[0].id).obligations[0].subscription, true);
});
