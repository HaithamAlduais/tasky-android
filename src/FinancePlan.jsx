import { useState } from 'react';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CalendarPlus, ChevronDown, ChevronUp,
  BellRing, Pencil, PiggyBank, Plus, RotateCcw, SlidersHorizontal, Tags, Trash2, Wallet } from 'lucide-react';
import { CurrencyField, Dialog, FinanceAmount, FinanceButton, TagField, financeClockTime } from './FinanceFields.jsx';
import { EntityNotes } from './EntityNotes.jsx';
import { SubscriptionsSection } from './FinanceGoals.jsx';
import { financeAmountInput, financeCurrencyLabel, parseFinanceAmount, suggestedCurrency } from './finance.mjs';
import {
  applyFinanceRule, financeCategoryReview, financeObligations, financeTransferCandidates, forecastFinance, linkFinanceTransfer, recurrenceSuggestions, removeFinanceRule, saveFinanceAccount, saveFinanceObligation,
  saveFinanceReserve, setFinanceCategoryRange, verifyFinanceBalance,
} from './finance-ledger.mjs';

const repeats = { '': 'مرة واحدة', weekly: 'كل أسبوع', monthly: 'كل شهر', quarterly: 'كل ثلاثة أشهر', yearly: 'كل سنة' };
const dateFormat = new Intl.DateTimeFormat('ar-u-ca-gregory', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const wholeNumber = new Intl.NumberFormat('ar');
const dateLabel = day => dateFormat.format(new Date(`${day}T12:00:00Z`));
const inputAmount = (amount, currency) => amount == null ? '' : financeAmountInput(amount, currency);

export function AccountField({ state, currency, value, change, label = 'الحساب', optional = true }) {
  return <label className="finance-field">{label}<select aria-label={label} value={value ?? ''} onChange={event => change(event.target.value)}>
    <option value="">{optional ? 'بدون حساب محدّد' : 'اختر حسابًا'}</option>
    {state.accounts.filter(row => !currency || row.currency === currency).map(row =>
      <option key={row.id} value={row.id}>{row.title}{row.currency !== 'SAR' && ` · ${row.currency}`}</option>)}
  </select></label>;
}

function PlanEditor({ edit, state, today, currency, location, close, save }) {
  const item = edit.item ?? {};
  const operation = edit.kind;
  const [draft, setDraft] = useState(() => ({ ...item, currency: item.currency || currency,
    title: item.title ?? '', date: today, time: financeClockTime(location), nextDate: item.nextDate || today, repeat: item.repeat ?? '',
    kind: item.kind ?? 'expense', active: item.active ?? true, accountId: item.accountId ?? '',
    certainty: item.certainty ?? (item.kind === 'income' ? 'expected' : 'confirmed'),
    amount: inputAmount(item.amount, item.currency || currency), openingBalance: '', category: item.category ?? '',
    minimum: inputAmount(item.limits?.minimum, currency), target: inputAmount(item.limits?.target, currency), maximum: inputAmount(item.limits?.maximum, currency),
  }));
  const [error, setError] = useState('');
  const change = (name, value) => setDraft(current => ({ ...current, [name]: value }));
  const account = state.accounts.find(row => row.id === draft.accountId);
  const amountCurrency = account?.currency || draft.currency;
  const label = { account: 'الحساب', balance: 'مطابقة الرصيد', obligation: 'موعد مالي', reserve: 'مبلغ الاحتياط', range: 'حدود الفئة' }[operation];
  return <Dialog title={label} close={close} submit={event => {
    event.preventDefault();
    try {
      save(current => operation === 'account' ? saveFinanceAccount(current, { ...draft, today }) :
        operation === 'balance' ? verifyFinanceBalance(current, { ...draft, today }) :
        operation === 'obligation' ? saveFinanceObligation(current, draft) : operation === 'reserve' ? saveFinanceReserve(current, currency, draft.amount) :
        setFinanceCategoryRange(current, draft), label);
    } catch (problem) { setError(problem.message); }
  }}>
    {(operation === 'account' || operation === 'obligation') && <label className="finance-field">الاسم<input value={draft.title} maxLength={100} onChange={event => change('title', event.target.value)} /></label>}
    {operation === 'account' && !item.id && <CurrencyField currency={draft.currency} change={value => change('currency', value)} />}
    {operation === 'account' && !item.id && <label className="finance-field">رصيد بداية اليوم <small>اختياري</small>
      <input inputMode="decimal" value={draft.openingBalance} onChange={event => change('openingBalance', event.target.value)} />
    </label>}
    {operation === 'account' && item.id && item.currency !== 'SAR' && <p className="finance-helper">عملة الحساب {item.currency}</p>}
    {operation === 'obligation' && <>
      <div className="finance-fields-grid">
        <label className="finance-field">النوع<select aria-label="النوع" value={draft.kind} onChange={event => setDraft(current => ({ ...current, kind: event.target.value,
          certainty: event.target.value === 'income' ? 'expected' : 'confirmed' }))}><option value="expense">التزام</option><option value="income">دخل</option></select></label>
        <label className="finance-field">التكرار<select aria-label="التكرار" value={draft.repeat} onChange={event => change('repeat', event.target.value)}>
          {Object.entries(repeats).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
      </div>
      <label className="finance-field">الموعد الأول<input type="date" value={draft.nextDate} onChange={event => change('nextDate', event.target.value)} /></label>
      <details className="finance-disclosure"><summary>التفاصيل</summary><div className="finance-details-fields">
        <AccountField state={state} currency={item.id ? item.currency : undefined} value={draft.accountId} change={value => change('accountId', value)} />
        {!account && !item.id && <CurrencyField currency={draft.currency} change={value => change('currency', value)} />}
        <label className="finance-field">يدخل في<select value={draft.certainty} onChange={event => change('certainty', event.target.value)}>
          <option value="confirmed">الخطة المؤكّدة</option><option value="expected">سيناريو التوقعات</option></select></label>
        {item.id && <label className="finance-checkbox"><input type="checkbox" checked={draft.active} onChange={event => change('active', event.target.checked)} />الجدولة نشطة</label>}
      </div></details>
    </>}
    {operation === 'balance' && <>
      <div className="finance-fields-grid">
        <label className="finance-field">التاريخ<input type="date" max={today} value={draft.date} onChange={event => change('date', event.target.value)} /></label>
        <label className="finance-field">الوقت<input type="time" value={draft.time} onChange={event => change('time', event.target.value)} /></label>
      </div>
    </>}
    {['balance', 'obligation', 'reserve'].includes(operation) && <label className="finance-field">
      <span>{operation === 'balance' ? 'الرصيد الذي تحقّقت منه' : 'المبلغ'}{amountCurrency && amountCurrency !== 'SAR' && <> · {amountCurrency}</>}</span>
      <input inputMode="decimal" value={draft.amount} onChange={event => change('amount', event.target.value)} />
    </label>}
    {operation === 'range' && <>
      <TagField label="الفئة" value={draft.category} suggestions={state.categories} change={value => change('category', value)} />
      {[[ 'minimum', 'الحد الأدنى' ], [ 'target', 'الهدف' ], [ 'maximum', 'السقف' ]].map(([key, title]) => <label className="finance-field" key={key}>{title}
        <input inputMode="decimal" value={draft[key]} onChange={event => change(key, event.target.value)} /></label>)}
      {item.limits && <FinanceButton icon={RotateCcw} className="finance-quiet" onClick={() => setDraft(current => ({ ...current, minimum: '', target: '', maximum: '' }))}>استخدم الحدود المقترحة</FinanceButton>}
    </>}
    {['account', 'obligation'].includes(operation) && <EntityNotes kind={`finance-${operation}`} id={item.id} title={item.title} />}
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

export function FinancePlan({ state, today, location, save, record, focus, addKind, closeAdd, view, editSubscription, editBanks }) {
  const [chosenCurrency, setChosenCurrency] = useState(() => {
    if (focus !== 'due') return '';
    const appointments = financeObligations(state, today);
    return (appointments.find(item => item.kind === 'expense' && item.certainty === 'confirmed') ?? appointments[0])?.currency ?? '';
  });
  const [timeRange, setTimeRange] = useState(30);
  const [edit, setEdit] = useState(null);
  const [trial, setTrial] = useState({ date: today, amount: '' });
  const [allAppointments, setAllAppointments] = useState(false);
  const [pairError, setPairError] = useState('');
  const currencies = [...new Set([state.currency, ...state.accounts.map(item => item.currency), ...state.debts.map(item => item.currency),
    ...state.obligations.map(item => item.currency)].filter(Boolean))];
  const currency = chosenCurrency || currencies[0] || suggestedCurrency(location);
  const plan = forecastFinance(state, today, { currency, horizon: timeRange });
  const amount = parseFinanceAmount(trial.amount, currency);
  const simulation = amount ? forecastFinance(state, today, { currency, horizon: timeRange, scenario: { amount, date: trial.date } }) : null;
  const categoryRows = currency ? financeCategoryReview(state, today, currency) : [];
  const repeatsFound = recurrenceSuggestions(state, today, currency);
  const registered = state.obligations.filter(item => item.currency === currency && (!editSubscription || !item.subscription));
  const matchingTransfers = financeTransferCandidates(state).filter(item => item.outgoing.currency === currency);
  const count = allAppointments ? plan.obligations.length : 4;
  const fmt = value => value == null ? '—' : <FinanceAmount value={value} currency={currency} />;
  const showAccounts = !view || view === 'accounts';
  const showObligations = !view || view === 'obligations';
  const appointments = (plan.obligations.length > 0 || focus === 'due' || view === 'obligations') && <section aria-label="أقرب المواعيد" className="finance-plan-section">
    <div className="finance-totals-title"><div className="finance-help-heading"><strong>أقرب المواعيد</strong></div></div>
    {plan.obligations.slice(0, count).map(item => <div className="finance-plan-line" key={item.key}>
      <div><strong>{item.title}</strong><small>{dateLabel(item.date)} · {fmt(item.amount)} · {item.certainty === 'expected' ? 'متوقّع' : 'مؤكّد'}</small></div>
      <FinanceButton icon={item.kind === 'income' ? ArrowDownLeft : ArrowUpRight} className="finance-quiet" onClick={() => record(item)}>سجّل {item.kind === 'income' ? 'الاستلام' : 'الدفع'}</FinanceButton>
    </div>)}
    {!plan.obligations.length && <p className="finance-helper">ما فيه دفعات مفتوحة لهذه العملة.</p>}
    {plan.obligations.length > 4 && <FinanceButton icon={allAppointments ? ChevronUp : ChevronDown} className="finance-quiet" onClick={() => setAllAppointments(value => !value)}>{allAppointments ? 'عرض أقل' : 'كل المواعيد'}</FinanceButton>}
  </section>;

  return <div className="finance-planning stack">
    {(showAccounts || showObligations) && currencies.length > 1 && <label className="finance-field">العملة<select value={currency} onChange={event => setChosenCurrency(event.target.value)}>
      {currencies.map(code => <option key={code} value={code}>{financeCurrencyLabel(code)}</option>)}
    </select></label>}
    {showObligations && focus === 'due' && appointments}
    {showObligations && <div className="finance-totals finance-position">
      <div className="finance-totals-title"><div className="finance-help-heading"><strong>السيولة القادمة</strong></div>
        {plan.complete && <select aria-label="مدة التوقّع" value={timeRange} onChange={event => setTimeRange(Number(event.target.value))}>
        <option value={7}>٧ أيام</option><option value={30}>٣٠ يومًا</option>
      </select>}</div>
      {plan.complete ? <>
        <small>{plan.available == null ? 'الرصيد المحسوب من الحسابات' : `المتاح حتى ${dateLabel(plan.nextIncome)} بعد الالتزامات والاحتياط`}</small>
        <strong className="finance-position-amount">{fmt(plan.available ?? plan.balance)}</strong>
        {plan.shortfall && <p className="finance-overdue">أول يوم قد يقل فيه الرصيد عن الاحتياط · {dateLabel(plan.shortfall.date)} · {fmt(plan.shortfall.low)}</p>}
        {!!plan.unassigned && <small>عمليات بلا حساب · {wholeNumber.format(plan.unassigned)}</small>}
        <details className="finance-disclosure"><summary>تفاصيل التوقّع</summary><div className="finance-details-fields">
          <p>الرصيد من الحسابات {fmt(plan.balance)} · الاحتياط {fmt(plan.reserve)}</p>
          <FinanceButton icon={PiggyBank} className="finance-quiet" onClick={() => setEdit({ kind: 'reserve', item: { amount: plan.reserve || undefined } })}>ضبط الاحتياط</FinanceButton>
          {plan.days.filter(day => day.items.length).map(day => <div className="finance-plan-line" key={day.date}>
            <span>{dateLabel(day.date)}</span><span>{fmt(day.confirmed)}
              {day.includingExpected !== day.confirmed && <small>مع التوقعات {fmt(day.includingExpected)}</small>}</span>
          </div>)}
          <details className="finance-disclosure"><summary>ماذا لو صرفت مبلغًا؟</summary><div className="finance-details-fields">
            <div className="finance-fields-grid"><label className="finance-field">المبلغ<input inputMode="decimal" value={trial.amount} onChange={event => setTrial({ ...trial, amount: event.target.value })} /></label>
              <label className="finance-field">التاريخ<input type="date" min={today} value={trial.date} onChange={event => setTrial({ ...trial, date: event.target.value })} /></label></div>
            {simulation && simulation.days.find(day => day.date === trial.date) && <p role="status">الرصيد في ذلك اليوم {fmt(simulation.days.find(day => day.date === trial.date).confirmed)}
              {simulation.shortfall && ` · أول نقص ${dateLabel(simulation.shortfall.date)}`}</p>}
          </div></details>
        </div></details>
      </> : view ? <p className="finance-helper">يظهر التوقّع بعد تأكيد أرصدة حسابات هذه العملة.</p> : <>
        <FinanceButton icon={plan.accounts.length ? Wallet : Plus} className="finance-quiet" onClick={() => setEdit(plan.accounts.length ? { kind: 'balance', item: { accountId: plan.accounts.find(row => !row.check)?.id } } : { kind: 'account' })}>
          {plan.accounts.length ? 'تحقّق من الرصيد' : 'أضف حسابًا'}</FinanceButton>
      </>}
    </div>}
    {showObligations && focus !== 'due' && appointments}
    {showAccounts && view === 'accounts' && !plan.accounts.length && <p className="finance-empty">لا حسابات مسجّلة</p>}
    {showAccounts && editBanks && <FinanceButton icon={BellRing} className="finance-quiet" onClick={editBanks}>تطبيقات البنوك المقروءة</FinanceButton>}
    {showAccounts && (plan.accounts.length > 0 || matchingTransfers.length > 0) && <details className="finance-disclosure" open={view === 'accounts' || focus === 'balance' || undefined}>
      <summary>الحسابات والمطابقة</summary><div className="finance-details-fields">
      {plan.accounts.map(account => <div className="finance-plan-line" key={account.id}>
        <div><strong>{account.title} · {fmt(account.calculated)}</strong>
          <small>{account.check ? `تحقّقت منه ${dateLabel(account.check.date)} عند ${account.check.time}` : 'بانتظار رصيد مؤكّد'}</small>
          {!!account.variance && <small className="finance-overdue">فرق عند المطابقة {fmt(account.variance)}</small>}</div>
        <div className="finance-inline-actions"><FinanceButton icon={Wallet} className="finance-quiet" onClick={() => setEdit({ kind: 'balance', item: { accountId: account.id } })}>طابق الرصيد</FinanceButton>
          <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => setEdit({ kind: 'account', item: account })}>تعديل</FinanceButton></div>
      </div>)}
      {matchingTransfers.map(({ outgoing, incoming }) => <div className="finance-plan-line" key={`${outgoing.id}:${incoming.id}`}>
        <div><strong>تحويل محتمل · {fmt(outgoing.amount)}</strong>
          <small>{plan.accounts.find(row => row.id === outgoing.accountId)?.title} إلى {plan.accounts.find(row => row.id === incoming.accountId)?.title}</small>
          <small>{dateLabel(outgoing.date)} · {outgoing.time} / {incoming.time}</small></div>
        <FinanceButton icon={ArrowLeftRight} className="finance-quiet" onClick={() => {
          try { save(current => linkFinanceTransfer(current, outgoing.id, incoming.id), 'تأكيد تحويل بين حساباتي'); setPairError(''); }
          catch (problem) { setPairError(problem.message); }
        }}>أكّد التحويل</FinanceButton>
      </div>)}
      {pairError && <p className="finance-error" role="alert">{pairError}</p>}
    </div></details>}
    {showObligations && editSubscription && <SubscriptionsSection state={state} today={today} commit={save} open={editSubscription} />}
    {showObligations && (registered.length > 0 || repeatsFound.length > 0) && <details className="finance-disclosure" open={view === 'obligations' || undefined}><summary>المواعيد والاشتراكات</summary><div className="finance-details-fields">
      {registered.map(item => <div className="finance-plan-line" key={item.id}><div><strong>{item.title}</strong>
        <small>{fmt(item.amount)} · {item.active ? repeats[item.repeat] : 'موقوف'}</small></div>
        <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => setEdit({ kind: 'obligation', item })}>تعديل</FinanceButton>
      </div>)}
      {repeatsFound.map(item => <div className="finance-plan-line" key={item.id}>
        <div><strong>{item.title}</strong><small>{item.changed ? <>كان غالبًا {fmt(item.expectedAmount)} · صار {fmt(item.amount)}</> : <>{repeats[item.repeat]} · {fmt(item.amount)}</>}</small></div>
        {!item.registered && <FinanceButton icon={CalendarPlus} className="finance-quiet" onClick={() => setEdit({ kind: 'obligation', item: { ...item, id: undefined } })}>جدولها</FinanceButton>}
      </div>)}
    </div></details>}
    {showObligations && currency && <details className="finance-disclosure"><summary>الفئات وحدودها</summary><div className="finance-details-fields">
      {categoryRows.map(row => <div className="finance-plan-line" key={row.category}><div><strong>{row.category} · {fmt(row.total)}</strong>
        {row.difference != null && <small>الفرق عن نفس الفترة من الشهر الماضي {fmt(row.difference)}</small>}
        {row.limits && <small>{row.automatic ? 'نطاق من سجلك' : 'حدودك'} · {fmt(row.limits.minimum)} – {fmt(row.limits.maximum)} · هدف {fmt(row.limits.target)}</small>}
      </div><FinanceButton icon={SlidersHorizontal} className="finance-quiet" onClick={() => setEdit({ kind: 'range', item: row })}>ضبط</FinanceButton></div>)}
      <FinanceButton icon={SlidersHorizontal} className="finance-quiet" onClick={() => setEdit({ kind: 'range' })}>اضبط حد فئة</FinanceButton>
    </div></details>}
    {showObligations && !!state.rules.length && <details className="finance-disclosure"><summary>التصنيفات المحفوظة</summary><div className="finance-details-fields">
      {state.rules.map(rule => <div className="finance-plan-line" key={`${rule.title}:${rule.currency}:${rule.kind}:${rule.accountId}`}>
        <span>{rule.title} · {rule.category}</span><div className="finance-inline-actions">
          <FinanceButton icon={Tags} className="finance-quiet" onClick={() => save(current => applyFinanceRule(current, rule), 'تصنيف الحركات المتطابقة')}>طبّق على غير المصنّفة</FinanceButton>
          <FinanceButton icon={Trash2} className="finance-quiet" onClick={() => save(current => removeFinanceRule(current, rule), 'إلغاء قاعدة تصنيف')}>أزل القاعدة</FinanceButton>
        </div>
      </div>)}
    </div></details>}
    {(addKind || edit) && <PlanEditor edit={addKind ? { kind: addKind } : edit} state={state} currency={currency} today={today} location={location}
      close={addKind ? closeAdd : () => setEdit(null)}
      save={(next, title) => { save(next, title); if (addKind) closeAdd(); else setEdit(null); }} />}
  </div>;
}
