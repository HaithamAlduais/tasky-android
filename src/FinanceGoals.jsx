import { useState } from 'react';
import { Ban, Pause, Pencil, Play, PiggyBank, Plus, ShoppingBag, SlidersHorizontal, Trash2, TrendingUp, Check, Repeat } from 'lucide-react';
import { CurrencyField, Dialog, FinanceAmount, FinanceButton } from './FinanceFields.jsx';
import { AccountField } from './FinancePlan.jsx';
import { financeAmountInput } from './finance.mjs';
import { financeIncomeSplit, saveIncomeSplit } from './finance-overview.mjs';
import {
  addGoalContribution, financePlans, financeSubscriptions, markAsSubscription, purchasePriorities, removeFinancePlan,
  saveInvestmentPlan, savePurchasePlan, saveSavingsGoal, saveSubscription, setSubscriptionStatus, subscriptionCandidates,
} from './finance-plans.mjs';

const dateFormat = new Intl.DateTimeFormat('ar-u-ca-gregory', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const percent = new Intl.NumberFormat('ar', { style: 'percent', maximumFractionDigits: 0 });
const count = new Intl.NumberFormat('ar');
const dateLabel = day => dateFormat.format(new Date(`${day}T12:00:00Z`));
const amountInput = (amount, currency) => amount == null ? '' : financeAmountInput(amount, currency);
const cycles = { weekly: 'أسبوعي', monthly: 'شهري', quarterly: 'كل ثلاثة أشهر', yearly: 'سنوي' };
const subscriptionStates = { active: 'نشط', paused: 'موقوف مؤقتًا', cancelled: 'ملغى' };

function SplitEditor({ state, close, save }) {
  const split = financeIncomeSplit(state);
  const [draft, setDraft] = useState(() => Object.fromEntries(Object.entries(split).map(([key, value]) => [key, String(value)])));
  const [error, setError] = useState('');
  return <Dialog title="نسب توزيع الدخل" close={close} submit={event => {
    event.preventDefault();
    try { save(current => saveIncomeSplit(current, draft), 'تعديل نسب الدخل'); } catch (problem) { setError(problem.message); }
  }}>
    <p className="finance-helper">تُطبَّق على دخل كل شهر. مجموعها ١٠٠٪.</p>
    <div className="finance-fields-grid">
      {[['saving', 'ادخار'], ['investment', 'استثمار'], ['spending', 'مصروف']].map(([key, label]) => <label className="finance-field" key={key}>{label} ٪
        <input inputMode="numeric" value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} />
      </label>)}
    </div>
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

export function IncomeSplitCard({ row, state, save }) {
  const [editing, setEditing] = useState(false);
  if (!row) return null;
  const { currency, split, buckets, month } = row;
  const amount = value => <FinanceAmount value={value} currency={currency} />;
  return <section className="finance-split" aria-label="توزيع دخل الشهر">
    <div className="finance-totals-title"><strong>توزيع دخل الشهر</strong>
      <FinanceButton icon={SlidersHorizontal} className="finance-quiet" onClick={() => setEditing(true)}>النسب</FinanceButton></div>
    {month.income > 0 ? <dl className="finance-breakdown">
      <div><dt>ادخار · {percent.format(split.saving / 100)}</dt><dd>{amount(buckets.saving)}</dd></div>
      <div><dt>استثمار · {percent.format(split.investment / 100)}</dt><dd>{amount(buckets.investment)}</dd></div>
      <div><dt>مصروف · {percent.format(split.spending / 100)}</dt><dd>{amount(row.spendingLimit)}</dd></div>
      <div data-negative={row.availableSpending < 0 || undefined}><dt>متبقٍ للمصروف</dt><dd>{amount(row.availableSpending)}</dd></div>
    </dl> : <p className="finance-helper">يظهر التوزيع بعد تسجيل دخل هذا الشهر.</p>}
    {month.debtPaid > 0 && <p className="finance-helper">سداد الديون هذا الشهر {amount(month.debtPaid)} · لا يُخصم من المصروف.</p>}
    {editing && <SplitEditor state={state} close={() => setEditing(false)} save={(next, title) => { save(next, title); setEditing(false); }} />}
  </section>;
}

const planTitles = { goal: 'هدف ادخار', purchase: 'مشتريات قادمة', investment: 'خطة استثمار', contribution: 'إضافة للهدف' };

export function PlanItemEditor({ kind, item = {}, state, today, save, close }) {
  const currency = item.currency || state.currency;
  const [draft, setDraft] = useState(() => ({ ...item, currency, title: item.title ?? '', date: item.date ?? '', priority: item.priority ?? 'medium',
    target: amountInput(item.target, currency), price: amountInput(item.price, currency), monthly: amountInput(item.monthly, currency),
    horizon: item.horizon ? String(item.horizon) : '', start: item.start ?? today, amount: '' }));
  const [error, setError] = useState('');
  const change = (key, value) => setDraft(current => ({ ...current, [key]: value }));
  const operation = { goal: saveSavingsGoal, purchase: savePurchasePlan, investment: saveInvestmentPlan }[kind];
  return <Dialog title={`${item.id && kind !== 'contribution' ? 'تعديل' : 'إضافة'} ${planTitles[kind]}`} close={close} submit={event => {
    event.preventDefault();
    try {
      save(current => kind === 'contribution' ? addGoalContribution(current, item.id, { amount: draft.amount, date: today }) : operation(current, draft),
        planTitles[kind]);
    } catch (problem) { setError(problem.message); }
  }}>
    {kind === 'contribution' ? <>
      <div className="finance-payment-banner"><strong>{item.title}</strong><small>المتبقي <FinanceAmount value={item.left} currency={item.currency} /></small></div>
      <label className="finance-field">المبلغ<input inputMode="decimal" value={draft.amount} onChange={event => change('amount', event.target.value)} /></label>
    </> : <>
      <label className="finance-field">{kind === 'purchase' ? 'الغرض' : 'الاسم'}
        <input value={draft.title} maxLength={100} placeholder={kind === 'goal' ? 'مثلاً صندوق الطوارئ' : kind === 'purchase' ? 'مثلاً حاسوب' : 'مثلاً صندوق أسهم'}
          onChange={event => change('title', event.target.value)} /></label>
      {!currency && <CurrencyField currency={draft.currency} change={value => change('currency', value)} />}
      {kind === 'goal' && <label className="finance-field">المبلغ المستهدف<input inputMode="decimal" value={draft.target} onChange={event => change('target', event.target.value)} /></label>}
      {kind === 'purchase' && <label className="finance-field">السعر<input inputMode="decimal" value={draft.price} onChange={event => change('price', event.target.value)} /></label>}
      {kind === 'investment' && <div className="finance-fields-grid">
        <label className="finance-field">المبلغ الشهري<input inputMode="decimal" value={draft.monthly} onChange={event => change('monthly', event.target.value)} /></label>
        <label className="finance-field">المدة بالأشهر<input inputMode="numeric" value={draft.horizon} onChange={event => change('horizon', event.target.value)} /></label>
      </div>}
      {kind === 'investment' ? <label className="finance-field">البداية<input type="date" value={draft.start} onChange={event => change('start', event.target.value)} /></label>
        : <label className="finance-field">{kind === 'goal' ? 'الموعد المستهدف' : 'موعد الشراء'}<input type="date" value={draft.date} onChange={event => change('date', event.target.value)} /></label>}
      {kind === 'purchase' && <label className="finance-field">الأولوية<select value={draft.priority} onChange={event => change('priority', event.target.value)}>
        {Object.entries(purchasePriorities).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>}
    </>}
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

export function FinancePlansSection({ state, today, currency, commit, open }) {
  const plans = financePlans(state, today, currency);
  if (!plans.goals.length && !plans.purchases.length && !plans.investments.length) return null;
  const amount = (value, code) => <FinanceAmount value={value} currency={code} />;
  const remove = (kind, row) => commit(current => removeFinancePlan(current, kind, row.id), `حذف ${row.title}`);
  return <section className="finance-plan-section finance-plans" aria-label="الخطط المالية">
    {plans.goals.length > 0 && <>
      <h2>أهداف الادخار</h2>
      {plans.goals.map(goal => <div className="finance-plan-line" key={goal.id}>
        <div><strong>{goal.title}</strong>
          <progress max={1} value={goal.progress} aria-label={`تقدّم ${goal.title}`} />
          <small>{amount(goal.saved, goal.currency)} من {amount(goal.target, goal.currency)} · {dateLabel(goal.date)}</small>
          {goal.left > 0 && <small className={goal.late ? 'finance-overdue' : undefined}>{goal.late ? 'تجاوز الموعد' : <>شهريًا {amount(goal.monthlyNeeded, goal.currency)}</>}</small>}</div>
        <div className="finance-inline-actions">
          {goal.left > 0 && <FinanceButton icon={Plus} className="finance-quiet" onClick={() => open('contribution', goal)}>أضف</FinanceButton>}
          <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => open('goal', goal)}>تعديل</FinanceButton>
          <FinanceButton icon={Trash2} className="finance-quiet" onClick={() => remove('goal', goal)}>حذف</FinanceButton>
        </div>
      </div>)}
    </>}
    {plans.purchases.length > 0 && <>
      <h2>مشتريات قادمة</h2>
      {plans.purchases.map(row => <div className="finance-plan-line" key={row.id}>
        <div><strong>{row.title}</strong><small>{amount(row.price, row.currency)} · {dateLabel(row.date)} · أولوية {purchasePriorities[row.priority]}</small>
          <small>ادّخر شهريًا {amount(row.monthlyNeeded, row.currency)}</small></div>
        <div className="finance-inline-actions">
          <FinanceButton icon={Check} className="finance-quiet" onClick={() => commit(current => savePurchasePlan(current, { ...row,
            price: financeAmountInput(row.price, row.currency), done: true }), `اشتُري ${row.title}`)}>اشتريته</FinanceButton>
          <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => open('purchase', row)}>تعديل</FinanceButton>
          <FinanceButton icon={Trash2} className="finance-quiet" onClick={() => remove('purchase', row)}>حذف</FinanceButton>
        </div>
      </div>)}
    </>}
    {plans.investments.length > 0 && <>
      <h2>خطط الاستثمار</h2>
      {plans.investments.map(plan => <div className="finance-plan-line" key={plan.id}>
        <div><strong>{plan.title}</strong>
          <progress max={plan.horizon} value={plan.elapsed} aria-label={`تقدّم ${plan.title}`} />
          <small>{amount(plan.monthly, plan.currency)} شهريًا · {count.format(plan.elapsed)} من {count.format(plan.horizon)} شهرًا</small>
          <small>الإجمالي {amount(plan.total, plan.currency)} · ينتهي {dateLabel(plan.end)}</small></div>
        <div className="finance-inline-actions">
          <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => open('investment', plan)}>تعديل</FinanceButton>
          <FinanceButton icon={Trash2} className="finance-quiet" onClick={() => remove('investment', plan)}>حذف</FinanceButton>
        </div>
      </div>)}
    </>}
  </section>;
}

export function SubscriptionEditor({ item = {}, state, today, save, close }) {
  const currency = item.currency || state.currency;
  const [draft, setDraft] = useState(() => ({ id: item.id, title: item.title ?? '', currency, amount: amountInput(item.amount, currency),
    repeat: item.repeat || 'monthly', nextDate: item.nextDate ?? today, accountId: item.accountId ?? '' }));
  const [error, setError] = useState('');
  const change = (key, value) => setDraft(current => ({ ...current, [key]: value }));
  return <Dialog title={item.id ? 'تعديل اشتراك' : 'إضافة اشتراك'} close={close} submit={event => {
    event.preventDefault();
    try { save(current => saveSubscription(current, draft), 'اشتراك'); } catch (problem) { setError(problem.message); }
  }}>
    <label className="finance-field">الاسم<input value={draft.title} maxLength={100} placeholder="مثلاً شاهد" onChange={event => change('title', event.target.value)} /></label>
    {!currency && <CurrencyField currency={draft.currency} change={value => change('currency', value)} />}
    <div className="finance-fields-grid">
      <label className="finance-field">المبلغ<input inputMode="decimal" value={draft.amount} onChange={event => change('amount', event.target.value)} /></label>
      <label className="finance-field">التجديد<select value={draft.repeat} onChange={event => change('repeat', event.target.value)}>
        {Object.entries(cycles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    <label className="finance-field">موعد التجديد<input type="date" value={draft.nextDate} onChange={event => change('nextDate', event.target.value)} /></label>
    {state.accounts.length > 0 && <AccountField state={state} currency={item.id ? item.currency : undefined} value={draft.accountId} change={value => change('accountId', value)} />}
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

export function SubscriptionsSection({ state, today, commit, open }) {
  const { rows, monthlyTotals } = financeSubscriptions(state, today);
  const candidates = subscriptionCandidates(state);
  if (!rows.length && !candidates.length) return null;
  const status = (row, next, title) => commit(current => setSubscriptionStatus(current, row.id, next, today), `${title} ${row.title}`);
  return <section className="finance-plan-section finance-subscriptions" aria-label="الاشتراكات">
    <div className="finance-totals-title"><strong>الاشتراكات</strong>
      {monthlyTotals.map(row => <span key={row.currency}>شهريًا <FinanceAmount value={row.amount} currency={row.currency} /></span>)}</div>
    {rows.map(row => <div className="finance-plan-line" key={row.id} data-state={row.state}>
      <div><strong>{row.title}</strong>
        <small><FinanceAmount value={row.amount} currency={row.currency} /> · {cycles[row.repeat]} · {row.state === 'active' ? `يتجدد ${dateLabel(row.renewal)}` : subscriptionStates[row.state]}</small></div>
      <div className="finance-inline-actions">
        {row.state === 'active' ? <FinanceButton icon={Pause} className="finance-quiet" onClick={() => status(row, 'paused', 'إيقاف')}>إيقاف</FinanceButton>
          : <FinanceButton icon={Play} className="finance-quiet" onClick={() => status(row, 'active', 'تفعيل')}>تفعيل</FinanceButton>}
        {row.state !== 'cancelled' && <FinanceButton icon={Ban} className="finance-quiet" onClick={() => status(row, 'cancelled', 'إلغاء')}>إلغاء</FinanceButton>}
        <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => open(row)}>تعديل</FinanceButton>
      </div>
    </div>)}
    {candidates.map(row => <div className="finance-plan-line" key={row.id}>
      <div><strong>{row.title}</strong><small>موعد متكرر يشبه اشتراكًا</small></div>
      <FinanceButton icon={Repeat} className="finance-quiet" onClick={() => commit(current => markAsSubscription(current, row.id), `اشتراك ${row.title}`)}>اعتبره اشتراكًا</FinanceButton>
    </div>)}
  </section>;
}

export const planIcons = { goal: PiggyBank, purchase: ShoppingBag, investment: TrendingUp };
