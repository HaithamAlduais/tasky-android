import assert from 'node:assert/strict';
import test from 'node:test';
import { ledgerMoneyDecisionDraft, moneyProjection, moneyWorkMove, moneyWorkTasks, readMoneyDecision, readWorkPayout, reviewMoneySchedule } from '../src/money-decision.mjs';
import { saveFinanceDebt, saveFinanceTransaction } from '../src/finance.mjs';
import { saveFinanceAccount, saveFinanceObligation, saveFinanceReserve, verifyFinanceBalance } from '../src/finance-ledger.mjs';
import { planningProfile, prepareProfile } from '../src/profile.mjs';
import { buildPlan } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const date = '2026-12-09';
const now = new Date(`${date}T08:30:00+03:00`);
const clock = { now, from: date, days: 21 };

function workProfile({ learning = {}, job = {}, location = cityLocation('riyadh') } = {}) {
  const base = freshState();
  const periods = [
    { id: 'family', kind: 'family', start: '09:00', end: '10:00' },
    { id: 'first', kind: 'work', start: '10:00', end: '11:30', categoryIds: ['learn', 'work'] },
    { id: 'second', kind: 'work', start: '13:00', end: '14:30', categoryIds: ['learn', 'work'] },
  ];
  return planningProfile(prepareProfile({
    ...base, settings: { ...base.settings, location, schedules: { work: periods, rest: periods } },
    categories: [{ id: 'learn', split: false }, { id: 'work', split: false }],
    tasks: [
      { id: 'learn', title: 'تعلّم', minutes: 60, priority: 2, lifeArea: 'learning', categoryId: 'learn', ...learning },
      { id: 'job', title: 'عمل', minutes: 60, priority: 3, lifeArea: 'work', categoryId: 'work', contiguous: true, ...job },
    ],
  }, now), date);
}

const move = (fields = {}) => moneyWorkMove({ taskId: 'job', day: date, time: '10:00', allowLearning: true,
  minimum: '60', through: date, ...fields });

test('money coverage counts dated inputs exactly and excludes same-day receipts without time certainty', () => {
  const decision = readMoneyDecision({
    balance: '١٬٢٠٠',
    obligations: [{ amount: '1450', date: '2026-12-14' }, { amount: '650', date: '2026-12-17' }],
    receipts: [{ amount: '450', date: '2026-12-14' }],
  }, date);
  assert.equal(decision.blocked, false, decision.message);
  assert.deepEqual(moneyProjection(decision).map(row => row.balance), [-25000, -45000]);
  const payout = readWorkPayout({ amount: '٤٥٠', date: '2026-12-16' }, '2026-12-15');
  assert.deepEqual(moneyProjection(decision, payout).map(row => row.balance), [-25000, 0]);
  assert.equal(readWorkPayout({ amount: '٤٥٠', date: '2026-12-14' }, '2026-12-15'), null);
});

test('money input accepts visible zero, validates dates and avoids deriving amounts from blanks', () => {
  const input = { balance: '٠٫٠٠', obligations: [{ amount: '١٠٫٢٥', date: '2026-12-14' }] };
  assert.equal(moneyProjection(readMoneyDecision(input, date))[0].balance, -1025);
  assert.equal(readMoneyDecision({ ...input, balance: '' }, date).blocked, true);
  assert.equal(readMoneyDecision({ ...input, obligations: [{ amount: '5', date: '2026-02-30' }] }, date).blocked, true);
  assert.equal(readMoneyDecision({ ...input, obligations: [{ amount: '5', date: '2026-12-08' }] }, date).blocked, true);
});

test('the ledger suggests only reconciled usable SAR and confirmed dated dues', () => {
  let state = saveFinanceAccount({}, { title: 'حساب', currency: 'SAR', openingBalance: '300', today: date });
  state = saveFinanceReserve(state, 'SAR', '50');
  const account = state.accounts[0];
  state = saveFinanceTransaction(state, { title: 'دفع سابق', kind: 'expense', amount: '40', date, time: '08:00', accountId: account.id });
  const owing = { currency: 'SAR', kind: 'expense', nextDate: '2026-12-14', certainty: 'confirmed' };
  state = saveFinanceObligation(state, { ...owing, title: 'التزام أول', amount: '90' });
  state = saveFinanceObligation(state, { ...owing, title: 'التزام ثان', amount: '20' });
  state = saveFinanceObligation(state, { ...owing, title: 'متوقع', amount: '12', certainty: 'expected' });
  state = saveFinanceObligation(state, { ...owing, title: 'دخل لاحق', amount: '100', kind: 'income' });
  assert.deepEqual(ledgerMoneyDecisionDraft(state, date, '08:30'), { balance: '210', obligations: [{ amount: '110', date: '2026-12-14' }] });
  assert.equal(ledgerMoneyDecisionDraft(state, '2026-12-10', '08:30'), null);
  const uncertain = saveFinanceTransaction(state, { title: 'مصروف بلا حساب', kind: 'expense', amount: '20', date });
  assert.equal(ledgerMoneyDecisionDraft(uncertain, date, '08:30'), null);
  const undated = saveFinanceDebt(state, { title: 'دين بلا موعد', direction: 'payable', amount: '5', date });
  assert.equal(ledgerMoneyDecisionDraft(undated, date, '08:30'), null);
  const futureOnly = saveFinanceAccount(state, { title: 'أخرى', currency: 'SAR' });
  const laterCheck = verifyFinanceBalance(futureOnly, { accountId: futureOnly.accounts.at(-1).id, date, today: date, time: '22:00', amount: '300' });
  assert.equal(ledgerMoneyDecisionDraft(laterCheck, date, '08:30'), null);
});

test('money schedule previews one exact work booking and shows permitted learning movement and preserved protected blocks', () => {
  const state = workProfile();
  const before = buildPlan(state, clock);
  assert.deepEqual(moneyWorkTasks(state).map(task => task.id), ['job']);
  assert.deepEqual(before.days[0].bookings.map(part => [part.taskId, part.start, part.end]), [['learn', 600, 660], ['job', 780, 840]]);
  const reviewed = reviewMoneySchedule(state, move(), clock);
  assert.equal(reviewed.blocked, false, reviewed.message);
  assert.deepEqual(reviewed.effect.learning, { before: 60, after: 60, minimum: 60 });
  assert.deepEqual(reviewed.effect.changes.map(change => [change.id, change.previous[0].start, change.current[0].start]), [['learn', 600, 780]]);
  assert.equal(reviewed.moneySignature, reviewMoneySchedule(state, move(), clock).moneySignature);
  assert.equal(state.tasks[1].calendarSlot, undefined);
  const after = buildPlan({ ...state, tasks: reviewed.tasks }, clock);
  assert.deepEqual(after.days[0].bookings.map(part => [part.taskId, part.start, part.end]), [['job', 600, 660], ['learn', 780, 840]]);
  assert.deepEqual(after.days[0].blocks.filter(part => part.protected), before.days[0].blocks.filter(part => part.protected));
  assert.equal(reviewed.tasks[0], state.tasks[0]);
});

test('money schedule refuses a protected or unknown window, scope drift and an unmet learning minimum', () => {
  for (const [state, requested] of [
    [workProfile(), move({ time: '09:00' })],
    [workProfile(), move({ time: '11:30' })],
    [workProfile(), move({ time: '08:00' })],
    [workProfile(), move({ allowLearning: false })],
    [workProfile(), move({ minimum: '61' })],
    [workProfile({ location: null }), move()],
    [workProfile({ learning: { lifeArea: 'work' } }), move()],
    [workProfile({ job: { fixedDay: date } }), move()],
  ]) assert.equal(reviewMoneySchedule(state, requested, clock).blocked, true);
});
