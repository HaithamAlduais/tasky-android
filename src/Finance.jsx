import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BellRing, CalendarClock, Check, ChevronDown, ChevronUp, CircleDollarSign, Clock3,
  CheckCheck, Eraser, HandCoins, Link2, Minus, Pencil, PiggyBank, Plus, Repeat, ShoppingBag, SlidersHorizontal, Sparkles, Tags, Trash2, TrendingUp,
  Undo2, Wallet, X } from 'lucide-react';
import {
  financeAmountInput, financeCurrencyLabel, financeSummary, matchesFinanceFilter, posted, registerLabel,
  removeFinanceRecord, saveFinanceAdvance, saveFinanceDebt, saveFinancePayment, saveFinanceTransaction, setFinanceCurrency, settleFinanceDebt, suggestedCurrency,
  withFinanceDefaults,
} from './finance.mjs';
import { financeNeedsSetup, financeTagsFor, rememberTagDirection, saveFinanceTag } from './finance-setup.mjs';
import { FinancePlansSection, IncomeSplitCard, PlanItemEditor, SubscriptionEditor } from './FinanceGoals.jsx';
import { BankSourcesEditor, FinanceSetup } from './FinanceSetup.jsx';
import { financeOverview } from './finance-overview.mjs';
import { CurrencyField, CurrencySettings, Dialog, FinanceAmount, FinanceButton, TagField, financeClockTime } from './FinanceFields.jsx';
import { AccountField, FinancePlan } from './FinancePlan.jsx';
import { FinanceMovements } from './FinanceMovements.jsx';
import { BankCapturePanel } from './BankCapturePanel.jsx';
import { bankCaptureProcessed, bankCaptureTitle, recordBankReceivable, recordBankTransaction } from './finance-bank.mjs';
import { financeObligations, financeTagSuggestion, journalFinanceChange, rememberFinanceTags, undoFinanceChange } from './finance-ledger.mjs';
import { ledgerMoneyDecisionDraft, moneyDecisionCurrency } from './money-decision.mjs';
import { Field, HeaderAdd, IconButton, Sheet } from './components.jsx';
import { SwipeDeleteRow } from './SwipeDeleteRow.jsx';
import { TaskPicker } from './TaskPicker.jsx';
import { EntityNotes } from './EntityNotes.jsx';
import './finance.css';

const shortDate = new Intl.DateTimeFormat('ar-u-ca-gregory', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthDate = new Intl.DateTimeFormat('ar-u-ca-gregory', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const number = new Intl.NumberFormat('ar');
const dateLabel = day => shortDate.format(new Date(`${day}T12:00:00Z`));
const transactionLabel = { expense: 'مصروف', income: 'دخل', transfer: 'تحويل', refund: 'استرداد' };
const stateLabels = { pending: 'معلّقة', rejected: 'مرفوضة' };
const debtLabel = { payable: 'علينا', receivable: 'لنا' };
const blankFilters = { query: '', category: '', person: '', month: '', kind: '', status: '', dueStatus: '', account: '', currency: '' };
const financeKinds = { expense: 'مصروفات', income: 'دخل', transfer: 'تحويلات', refund: 'استردادات' };
const financeStatuses = { posted: 'مؤكدة', ...stateLabels };
const debtStatuses = { open: 'متبقٍ', paid: 'مسدّد' };
const financeCollection = { transaction: 'transactions', debt: 'debts', payment: 'payments' };
const rowIcon = { expense: ArrowUpRight, income: ArrowDownLeft, transfer: ArrowLeftRight, refund: ArrowDownLeft };
const headerActions = {
  income: { kind: 'transaction', initialKind: 'income' }, expense: { kind: 'transaction', initialKind: 'expense' },
  transfer: { kind: 'transfer' }, debt: { kind: 'debt' }, account: { kind: 'account' }, obligation: { kind: 'obligation' },
  category: { kind: 'category' }, currency: { kind: 'currency' }, subscription: { kind: 'subscription' },
  goal: { kind: 'goal' }, purchase: { kind: 'purchase' }, investment: { kind: 'investment' }, setup: { kind: 'setup' }, banks: { kind: 'banks' },
};
const planKinds = ['goal', 'purchase', 'investment', 'contribution'];

function BankEvidence({ item }) {
  const receipts = [item.bankCapture, ...(item.bankCaptures ?? []), ...(item.receipts ?? []).map(row => row.bankCapture)].filter(Boolean);
  if (!receipts.length) return null;
  return <details className="finance-disclosure"><summary>نص الإشعار البنكي</summary><div className="finance-details-fields">
    {receipts.map(receipt => <p dir="auto" key={receipt.id} className="finance-note">{receipt.raw}</p>)}
  </div></details>;
}

function Editor({ editor, state, save, close, today, location }) {
  const statusId = useId();
  const { kind, item, debt, initialKind, occurrence, capture } = editor;
  const fixedCurrency = debt?.currency ?? item?.currency ?? occurrence?.currency ?? capture?.currency;
  const recentAccount = !capture && state.transactions.findLast(row => row.kind === (initialKind ?? 'expense') && row.currency === state.currency && row.accountId && posted(row))?.accountId;
  const baseCurrency = fixedCurrency ?? state.currency;
  const [firstCurrency, setFirstCurrency] = useState(() => suggestedCurrency(location));
  const [categoryEdited, setCategoryEdited] = useState(false);
  const [personEdited, setPersonEdited] = useState(false);
  const [remember, setRemember] = useState(false);
  const [draft, setDraft] = useState(() => ({
    id: item?.id, debtId: debt?.id, title: item?.title ?? occurrence?.title ?? (capture ? bankCaptureTitle(capture) : ''), kind: item?.kind ?? initialKind ?? 'expense',
    direction: item?.direction ?? 'payable', amount: (item?.amount ?? occurrence?.amount ?? debt?.dueAmount ?? capture?.amount) != null
      ? financeAmountInput(item?.amount ?? occurrence?.amount ?? debt?.dueAmount ?? capture?.amount, baseCurrency) : '',
    category: item?.category ?? '', person: item?.person ?? '', note: item?.note ?? '',
    date: item?.date ?? capture?.date ?? today, time: item?.time ?? capture?.time ?? financeClockTime(location), due: item?.due ?? '',
    accountId: item?.accountId ?? occurrence?.accountId ?? (kind === 'payment' ? debt?.accountId : undefined) ?? (!item && (kind === 'transaction' || kind === 'debt') && !occurrence ?
      (kind === 'transaction' && recentAccount) || (state.accounts.length === 1 ? state.accounts[0].id : '') : ''),
    moved: kind === 'debt' ? item ? item.moved === true : true : undefined,
    reference: item?.reference ?? capture?.reference ?? '', status: item?.status ?? (capture?.type === 'review' ? 'pending' : 'posted'),
    splits: item?.splits?.map(row => ({ ...row, amount: financeAmountInput(row.amount, baseCurrency) })) ?? [],
    installments: item?.installments?.map(row => ({ ...row, amount: financeAmountInput(row.amount, baseCurrency) })) ?? [],
    ...(occurrence && { obligationId: occurrence.id, occurrenceDate: occurrence.date }),
  }));
  const account = state.accounts.find(row => row.id === draft.accountId);
  const currency = fixedCurrency ?? account?.currency ?? state.currency;
  const [error, setError] = useState('');
  const pending = useRef(false);
  const revise = (field, value) => setDraft(previous => ({ ...previous, [field]: value }));
  const label = kind === 'debt' ? 'دين' : kind === 'payment' ? 'دفعة' : transactionLabel[draft.kind];
  const suggested = kind === 'transaction' && !item ? financeTagSuggestion(state, { ...draft, currency: currency || firstCurrency }) : undefined;
  const category = categoryEdited ? draft.category : suggested?.category ?? draft.category;
  const categoryChoices = kind === 'transaction' ? financeTagsFor(state, draft.kind) : state.categories;
  const person = personEdited ? draft.person : suggested?.confidence === 'confirmed' ? suggested.person : draft.person;
  const reviseRow = (field, index, patch) => revise(field, draft[field].map((row, i) => i === index ? { ...row, ...patch } : row));
  const removeRow = (field, index) => revise(field, draft[field].filter((row, i) => i !== index));
  const submit = event => {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    try {
      const title = draft.title || (kind === 'transaction' ? category || (draft.kind === 'income' ? 'رصيد مضاف' : 'مصروف') : draft.title);
      const fields = { ...draft, title, category, person, ...(kind === 'debt' && !draft.moved && { accountId: undefined }) };
      save(value => {
        const current = withFinanceDefaults(value);
        const prepared = current.currency ? current : setFinanceCurrency(current, fixedCurrency || currency || firstCurrency);
        const operation = { debt: saveFinanceDebt, payment: saveFinancePayment, transaction: saveFinanceTransaction }[kind];
        const resolved = kind === 'transaction' && occurrence && prepared.currency !== currency && !account ? setFinanceCurrency(prepared, currency) : prepared;
        const next = capture ? recordBankTransaction(current, capture, fields) : operation(resolved, fields);
        const added = next.transactions.find(row => !prepared.transactions.includes(row));
        const result = kind === 'transaction' && occurrence && prepared.currency && resolved.currency !== prepared.currency ? { ...next, currency: prepared.currency } : next;
        const tagged = kind === 'transaction' && category ? rememberTagDirection(result, category, draft.kind) : result;
        return remember && added ? rememberFinanceTags(tagged, added) : tagged;
      }, item ? `تعديل ${label}` : `تسجيل ${label}`);
    } catch (problem) {
      setError(problem.message);
      pending.current = false;
    }
  };
  const heading = !item && label === 'دخل' ? 'إضافة أموال' : `${item ? 'تعديل' : 'إضافة'} ${label}`;
  return <Dialog title={heading} close={close} submit={submit}>
    {!currency && <CurrencyField currency={firstCurrency} change={setFirstCurrency} />}
    {kind === 'payment' ? <div className="finance-payment-banner">
      <strong>{debt.title}</strong>
      <small>المتاح لهذه الدفعة <FinanceAmount value={debt.remaining + (item?.amount ?? 0)} currency={debt.currency} /></small>
    </div> : <>
      {kind === 'debt' ? <label className="finance-field">اتجاه الدين
        <select value={draft.direction} onChange={event => revise('direction', event.target.value)}>
          <option value="payable">علينا · سندفع</option>
          <option value="receivable">لنا · سنستلم</option>
        </select>
      </label> : null}
      <label className="finance-field">{label === 'دخل' ? 'مصدر الأموال' : `اسم ${label}`}
        <input value={draft.title} placeholder={kind === 'debt' ? 'مثلاً قرض أو قسط' : label === 'دخل' ? 'مثلاً راتب' : 'مثلاً مقاضي البيت'}
          maxLength={100} onChange={event => revise('title', event.target.value)} />
      </label>
    </>}
    <label className="finance-field finance-amount-field"><span>المبلغ {currency && currency !== 'SAR' && <small lang="en">{currency}</small>}{account && <small> · {account.title}</small>}</span>
      <input inputMode="decimal" value={draft.amount} placeholder="٠٫٠٠" onChange={event => revise('amount', event.target.value)} />
    </label>
    {kind === 'debt' && !item?.sourceTransactionId && <label className="finance-checkbox">
      <input type="checkbox" checked={draft.moved} onChange={event => revise('moved', event.target.checked)} />
      {draft.direction === 'payable' ? 'استلمت المبلغ الآن ويُضاف إلى رصيدي' : 'سلّمت المبلغ الآن ويُخصم من رصيدي'}
    </label>}
    {(kind !== 'debt' || draft.moved) && state.accounts.length > 0 && <AccountField state={state} currency={fixedCurrency} value={draft.accountId}
      label={kind === 'debt' ? draft.direction === 'payable' ? 'الحساب الذي استلمت فيه' : 'الحساب الذي دفعت منه' : undefined}
      change={value => revise('accountId', value)} />}
    {kind === 'transaction' && <TagField label={draft.kind === 'income' ? 'وسم الدخل' : 'وسم المصروف'} placeholder="اختر أو اكتب" value={category}
      suggestions={categoryChoices} change={value => { setCategoryEdited(true); revise('category', value); }} />}
    {kind === 'debt' && <TagField label="الشخص" placeholder="اختر أو اكتب" value={person} suggestions={state.people}
      change={value => { setPersonEdited(true); revise('person', value); }} />}
    <details className="finance-disclosure">
      <summary>التفاصيل</summary>
      <div className="finance-details-fields">
        {kind === 'transaction' && <label className="finance-field">نوع العملية
          <select value={draft.kind} onChange={event => revise('kind', event.target.value)}>
            <option value="expense">مصروف</option><option value="income">دخل</option>
          </select>
        </label>}
        {kind === 'transaction' && <div className="finance-fields-grid">
          <div className="finance-field">
            <div className="finance-help-heading"><label htmlFor={statusId}>حالة الحركة</label></div>
            <select id={statusId} value={draft.status} onChange={event => revise('status', event.target.value)}>
              <option value="posted">مؤكّدة</option><option value="pending">معلّقة</option><option value="rejected">مرفوضة أو ملغاة</option>
            </select>
          </div>
          <label className="finance-field">مرجع الحركة<input value={draft.reference} maxLength={120} onChange={event => revise('reference', event.target.value)} /></label>
        </div>}
        {kind === 'debt' && <TagField label="الفئة" placeholder="اختر أو اكتب" value={category} suggestions={state.categories}
          change={value => { setCategoryEdited(true); revise('category', value); }} />}
        {kind === 'transaction' && <TagField label="الشخص" placeholder="اختر أو اكتب" value={person}
          suggestions={state.people} change={value => { setPersonEdited(true); revise('person', value); }} />}
        {kind === 'transaction' && category && suggested?.confidence !== 'confirmed' && <label className="finance-checkbox">
          <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />احفظ هذا التصنيف لهذا التاجر والحساب
        </label>}
        {kind === 'debt' && <label className="finance-field"><span>موعد السداد <small>اختياري</small></span>
          <input type="date" value={draft.due} onChange={event => revise('due', event.target.value)} />
        </label>}
        <div className="finance-fields-grid">
          <label className="finance-field">التاريخ
            <input type="date" value={draft.date} onChange={event => revise('date', event.target.value)} />
          </label>
          <label className="finance-field">الوقت
            <input type="time" value={draft.time} onChange={event => revise('time', event.target.value)} />
          </label>
        </div>
        <label className="finance-field">ملاحظات
          <textarea value={draft.note} rows={3} maxLength={500} onChange={event => revise('note', event.target.value)} />
        </label>
      </div>
    </details>
    {capture && <BankEvidence item={{ bankCapture: capture }} />}
    {kind === 'transaction' && draft.kind === 'expense' && <details className="finance-disclosure"><summary>تقسيم المصروف</summary><div className="finance-details-fields">
      {draft.splits.map((row, index) => <div className="finance-fields-grid finance-split-row" key={index}>
        <label className="finance-field">مبلغ الجزء<input inputMode="decimal" value={row.amount} onChange={event => reviseRow('splits', index, { amount: event.target.value })} /></label>
        <TagField label="الفئة" value={row.category} suggestions={state.categories} change={value => reviseRow('splits', index, { category: value })} />
        <TagField label="الشخص" value={row.person} suggestions={state.people} change={value => reviseRow('splits', index, { person: value })} />
        <FinanceButton icon={Minus} className="finance-quiet" onClick={() => removeRow('splits', index)}>أزل الجزء</FinanceButton>
      </div>)}
      <div className="finance-help-heading">
        <FinanceButton icon={Plus} className="finance-quiet" onClick={() => revise('splits', [...draft.splits, { amount: '', category, person }])}>أضف جزءًا</FinanceButton>
      </div>
    </div></details>}
    {kind === 'debt' && <details className="finance-disclosure"><summary>تقسيم الدين إلى أقساط</summary><div className="finance-details-fields">
      {draft.installments.map((row, index) => <div className="finance-fields-grid finance-split-row" key={index}>
        <label className="finance-field">موعد القسط<input type="date" value={row.date} onChange={event => reviseRow('installments', index, { date: event.target.value })} /></label>
        <label className="finance-field">مبلغ القسط<input inputMode="decimal" value={row.amount} onChange={event => reviseRow('installments', index, { amount: event.target.value })} /></label>
        <FinanceButton icon={Minus} className="finance-quiet" onClick={() => removeRow('installments', index)}>أزل القسط</FinanceButton>
      </div>)}
      <div className="finance-help-heading">
        <FinanceButton icon={Plus} className="finance-quiet" onClick={() => revise('installments', [...draft.installments, { date: '', amount: '' }])}>أضف قسطًا</FinanceButton>
      </div>
    </div></details>}
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

function FilterChoices({ field, label, all, options, filters, setFilters }) {
  return <TaskPicker label={label} value={filters[field]} options={[{ value: '', label: all }, ...options]}
    onChange={value => setFilters(previous => ({ ...previous, [field]: value }))} />;
}

const labelChoices = labels => Object.entries(labels).map(([value, label]) => ({ value, label }));
const tagChoices = tags => tags.map(value => ({ value, label: value }));

function Filters({ tab, filters, setFilters, state, currencies, count, close }) {
  const change = (field, value) => setFilters(previous => ({ ...previous, [field]: value }));
  const fields = { filters, setFilters };
  return <Sheet title="فلترة السجل" close={close} className="finance-filter-sheet" footer={<div className="finance-filter-actions">
    <FinanceButton icon={Check} className="finance-primary" onClick={close}>عرض النتائج · {number.format(count)}</FinanceButton>
    {Object.values(filters).some(Boolean) && <FinanceButton icon={Eraser} className="finance-quiet" onClick={() => setFilters(blankFilters)}>مسح الفلاتر</FinanceButton>}
  </div>}>
    <Field label="ابحث في السجل"><input type="search" value={filters.query} dir="auto" placeholder="اسم أو ملاحظة"
      onChange={event => change('query', event.target.value)} onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }} /></Field>
    <div className="finance-fields-grid">
      <FilterChoices field="category" label="الفئة" all="كل الفئات" options={tagChoices(state.categories)} {...fields} />
      <FilterChoices field="person" label="الشخص" all="كل الأشخاص" options={tagChoices(state.people)} {...fields} />
      {tab === 'ledger' ? <>
        <FilterChoices field="kind" label="نوع العملية" all="كل العمليات" options={labelChoices(financeKinds)} {...fields} />
        <FilterChoices field="status" label="حالة العملية" all="كل الحالات" options={labelChoices(financeStatuses)} {...fields} />
        {state.accounts.length > 0 && <FilterChoices field="account" label="الحساب" all="كل الحسابات"
          options={state.accounts.map(account => ({ value: account.id, label: account.title, detail: account.currency === 'SAR' ? undefined : account.currency }))} {...fields} />}
      </> : <FilterChoices field="dueStatus" label="حالة الدين" all="كل الديون" options={labelChoices(debtStatuses)} {...fields} />}
      {currencies.length > 1 && <FilterChoices field="currency" label="العملة" all="كل العملات"
        options={currencies.map(value => ({ value, label: financeCurrencyLabel(value) }))} {...fields} />}
      <Field label="الشهر"><input type="month" value={filters.month} onChange={event => change('month', event.target.value)} /></Field>
    </div>
  </Sheet>;
}

function ActiveFilters({ filters, state, clear }) {
  const labels = {
    query: filters.query, category: filters.category, person: filters.person,
    month: /^\d{4}-\d{2}$/.test(filters.month) ? monthDate.format(new Date(`${filters.month}-01T12:00:00Z`)) : filters.month,
    kind: financeKinds[filters.kind], status: financeStatuses[filters.status], dueStatus: debtStatuses[filters.dueStatus],
    account: state.accounts.find(account => String(account.id) === filters.account)?.title ?? filters.account, currency: financeCurrencyLabel(filters.currency),
  };
  return <div className="finance-filter-chips" role="group" aria-label="الفلاتر المطبقة">
    {Object.entries(labels).filter(([, label]) => label).map(([key, label]) => <button key={key} type="button" className="finance-filter-chip"
      onClick={() => clear(key)} aria-label={`أزل الفلتر ${label}`}><bdi>{label}</bdi><X size={15} aria-hidden="true" /></button>)}
  </div>;
}

function MoneyOverview({ balances, monthly, currency, changeCurrency, fallbackCurrency, unverified }) {
  const row = balances.find(item => item.currency === currency) ?? balances[0];
  const code = row?.currency ?? fallbackCurrency;
  const format = value => code ? <FinanceAmount value={value ?? 0} currency={code} /> : '—';
  const period = monthly.find(item => item.currency === code);
  const buckets = [
    ['دخل الشهر', period?.income], ['مصروف الشهر', period?.expenses],
    ['لي', row?.receivable], ['عليّ', row?.payable],
  ];
  const negative = (row?.netPosition ?? 0) < 0;
  return <section aria-label="أموالي" className="flex flex-col gap-4">
    <div className="flex items-start justify-between gap-3">
      <dl className="flex flex-col">
        <dt className="text-sm text-muted-foreground">في حساباتك الآن</dt>
        <dd className="flex items-baseline gap-2">
          <span className="text-5xl leading-tight font-bold tabular-nums">{format(row?.cash)}</span>
          {code && <bdi className="text-base text-muted-foreground">{code === 'SAR' ? 'ر.س' : code}</bdi>}
        </dd>
        <dd className={negative ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
          بعد ما لك وما عليك: <span className="font-medium text-foreground tabular-nums">{format(row?.netPosition)}</span>
        </dd>
      </dl>
      {balances.length > 1 && <select className="w-auto" aria-label="عملة الرصيد" value={row?.currency}
        onChange={event => changeCurrency(event.target.value)}>
        {balances.map(item => <option key={item.currency} value={item.currency}>{financeCurrencyLabel(item.currency)}</option>)}
      </select>}
    </div>
    <dl className="grid grid-cols-2 border-y border-border">
      {buckets.map(([label, value], index) => <div key={label} className={['flex flex-col gap-0.5 py-3', index % 2 ? 'ps-4 border-s border-border' : '', index > 1 ? 'border-t border-border' : ''].join(' ')}>
        <dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-xl font-semibold tabular-nums">{format(value)}</dd>
      </div>)}
    </dl>
    {unverified(code) && <p className="text-sm text-muted-foreground">في هذه العملة حسابات تنتظر تأكيد الرصيد.</p>}
  </section>;
}

function CategoryEditor({ save, close }) {
  const [category, setCategory] = useState('');
  const [direction, setDirection] = useState('out');
  const [error, setError] = useState('');
  return <Dialog title="إضافة وسم" close={close} submit={event => {
    event.preventDefault();
    try {
      save(value => saveFinanceTag(value, { title: category, direction }), 'أضيف الوسم');
    } catch (problem) {
      setError(problem.message);
    }
  }}>
    <label className="finance-field">اسم الوسم
      <input value={category} placeholder={direction === 'in' ? 'مثلاً راتب' : 'مثلاً مواصلات'} maxLength={70} onChange={event => setCategory(event.target.value)} />
    </label>
    <div className="segments" role="group" aria-label="اتجاه الوسم">
      {[['out', 'خارج · مصروف'], ['in', 'داخل · دخل']].map(([value, label]) => <button key={value} type="button" aria-pressed={direction === value}
        onClick={() => setDirection(value)}>{label}</button>)}
    </div>
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

function AdvanceEditor({ editor, state, save, close }) {
  const { capture, source } = editor;
  const currency = capture?.currency ?? source.currency;
  const capturedAmount = capture?.amount ?? source?.amount;
  const [draft, setDraft] = useState({ person: source?.person ?? '', due: '', accountId: source?.accountId ?? '', amount: '' });
  const [error, setError] = useState('');
  const field = (key, value) => setDraft(previous => ({ ...previous, [key]: value }));
  return <Dialog title="دفعت بالنيابة" action="سجّل دينًا لي" close={close} submit={event => {
    event.preventDefault();
    try {
      save(current => capture ? recordBankReceivable(current, capture, draft) : saveFinanceAdvance(current, source.id, draft), 'سُجّل الدين لنا');
    } catch (problem) {
      setError(problem.message);
    }
  }}>
    <div className="finance-payment-banner">
      <strong dir="auto">{capture ? bankCaptureTitle(capture) : source.title}</strong>
      {capturedAmount != null && <FinanceAmount value={capturedAmount} currency={currency} />}
    </div>
    <TagField label="دفعت عن من؟" placeholder="اسم الشخص" value={draft.person} suggestions={state.people} change={value => field('person', value)} />
    {capturedAmount == null && <label className="finance-field">المبلغ <input inputMode="decimal" value={draft.amount}
      onChange={event => field('amount', event.target.value)} /></label>}
    <label className="finance-field"><span>موعد استرداد المبلغ <small>اختياري</small></span>
      <input type="date" value={draft.due} onChange={event => field('due', event.target.value)} /></label>
    {capture && state.accounts.some(row => row.currency === currency) && <AccountField state={state} currency={currency}
      value={draft.accountId} change={value => field('accountId', value)} />}
    <p className="finance-helper">يُسجَّل المبلغ المدفوع وحركة الدين في الدفتر معًا.</p>
    {capture && <BankEvidence item={{ bankCapture: capture }} />}
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

function FinanceAddMenu({ close, offer, openBank, canAllocate, canTransfer }) {
  const primary = [
    ['إضافة أموال', ArrowDownLeft, () => offer('transaction', 'income')],
    ['إضافة مصروف', ArrowUpRight, () => offer('transaction', 'expense')],
    ['إضافة دين', HandCoins, () => offer('debt')],
    ['إضافة اشتراك', Repeat, () => offer('subscription')],
    ['هدف ادخار', PiggyBank, () => offer('goal')],
    ['إشعارات البنك', BellRing, openBank],
  ];
  const secondary = [
    ...(canAllocate ? [['توزيع دفعة على ديون', Link2, () => offer('allocate')]] : []),
    ...(canTransfer ? [['تحويل بين حساباتي', ArrowLeftRight, () => offer('transfer')]] : []),
    ['مشتريات قادمة', ShoppingBag, () => offer('purchase')],
    ['خطة استثمار', TrendingUp, () => offer('investment')],
    ['إضافة وسم', Tags, () => offer('category')],
    ['إضافة حساب', Wallet, () => offer('account')],
    ['إضافة موعد مالي', CalendarClock, () => offer('obligation')],
    ['تطبيقات البنوك', BellRing, () => offer('banks')],
    ['الإعداد الموجّه', Sparkles, () => offer('setup')],
    ['عملة السجلات الجديدة', CircleDollarSign, () => offer('currency')],
  ];
  const buttons = options => <div className="create-options">{options.map(([label, Icon, action]) =>
    <button className="button" key={label} type="button" onClick={action}><Icon size={18} aria-hidden="true" />{label}</button>)}</div>;
  return <Sheet title="إضافة في المالية" close={close}>
    {buttons(primary)}
    <details className="finance-disclosure finance-add-secondary">
      <summary>إجراءات أخرى</summary>
      {buttons(secondary)}
    </details>
  </Sheet>;
}

function PersonDebts({ person, debts }) {
  const totals = new Map();
  for (const item of debts) {
    const balance = totals.get(item.currency) ?? { payable: 0, receivable: 0 };
    balance[item.direction] += item.remaining;
    totals.set(item.currency, balance);
  }
  return <details className="finance-disclosure"><summary>كشف {person}</summary><div className="finance-details-fields">
    {[...totals].map(([currency, row]) => <div className="finance-plan-line" key={currency}>
      <span>علينا <FinanceAmount value={row.payable} currency={currency} /></span><span>لنا <FinanceAmount value={row.receivable} currency={currency} /></span>
    </div>)}
    {debts.map(item => <div className="finance-plan-line" key={item.id}><span>{item.title}</span><FinanceAmount value={item.remaining} currency={item.currency} /></div>)}
  </div></details>;
}

function Entry({ item, expanded, toggle, edit, addPayment, settle, destroy, movement, accounts, linkedAdvance, advanceSource }) {
  const isDebt = Boolean(item.direction);
  const kind = isDebt ? 'debt' : 'transaction';
  const Icon = isDebt ? HandCoins : rowIcon[item.kind] ?? Wallet;
  const account = accounts.find(row => row.id === item.accountId);
  const to = accounts.find(row => row.id === item.toAccountId);
  const meta = [isDebt ? `دين ${debtLabel[item.direction]}` : linkedAdvance ? 'دفعت بالنيابة' : transactionLabel[item.kind],
    stateLabels[item.status], item.category, item.person || linkedAdvance?.person].filter(Boolean).join(' · ');
  const context = account?.title;
  const removable = !linkedAdvance && (!isDebt || !item.payments.length);
  return <li className="finance-entry">
    <SwipeDeleteRow label={`احذف ${item.title}`} remove={removable ? () => destroy(kind, item) : undefined}>
    <button type="button" className="finance-entry-trigger" aria-expanded={expanded} onClick={toggle}>
      <span className="finance-entry-icon"><Icon size={18} aria-hidden="true" /></span>
      <span className="finance-entry-copy"><strong className="finance-entry-label" dir="auto">
        {item.title}
      </strong><small>{meta}</small></span>
      <span className={`finance-entry-value${item.kind === 'income' && posted(item) ? ' finance-entry-income' : ''}`}>
        <strong><FinanceAmount value={isDebt ? item.remaining : item.amount} currency={item.currency} /></strong>
        {isDebt && <small className={item.late ? 'finance-overdue' : undefined}>
          {item.remaining === 0 ? 'مسدّد' : item.due ? `${item.late ? 'متأخر' : 'موعد السداد'} · ${dateLabel(item.due)}` : dateLabel(item.date)}
        </small>}
      </span>
      {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
    </button>
    </SwipeDeleteRow>
    {expanded && <div className="finance-entry-details">
      <p>{dateLabel(item.date)}{item.time && <> · <bdi>{item.time}</bdi></>}</p>
      {context && <p>{context}</p>}
      {isDebt && <p>أصل الدين <FinanceAmount value={item.amount} currency={item.currency} /> · المسدّد <FinanceAmount value={item.paid} currency={item.currency} /></p>}
      {item.reference && <p>المرجع · <bdi>{item.reference}</bdi></p>}
      {item.kind === 'transfer' && <p>{to?.title} استلم <FinanceAmount value={item.received} currency={item.toCurrency} />{item.fee ? <> · رسوم <FinanceAmount value={item.fee} currency={item.currency} /></> : null}</p>}
      {item.splits?.map((part, index) => <p key={index}>{[part.category, part.person].filter(Boolean).join(' · ') || 'جزء'} · <FinanceAmount value={part.amount} currency={item.currency} /></p>)}
      {item.installments?.map((part, index) => <p key={index}>{dateLabel(part.date)} · <FinanceAmount value={part.amount} currency={item.currency} /></p>)}
      {item.note && <p className="finance-note">{item.note}</p>}
      <BankEvidence item={advanceSource ?? item} />
      <EntityNotes kind={`finance-${kind}`} id={item.id} title={item.title} />
      {isDebt && item.payments.length > 0 && <div className="finance-payment-list">
        <h3>الدفعات</h3>
        {item.payments.map(payment => <SwipeDeleteRow key={payment.id} label={`احذف دفعة ${dateLabel(payment.date)}`}
          remove={() => destroy('payment', payment)}>
          <div className="finance-payment">
          <span><strong><FinanceAmount value={payment.amount} currency={item.currency} /></strong><small>{dateLabel(payment.date)}{payment.time && <> · <bdi>{payment.time}</bdi></>}</small>
            {payment.receipt && <small>من سجل {payment.receipt.title}{payment.receipt.reference && ` · ${payment.receipt.reference}`}</small>}
            {payment.note && <small className="finance-note">{payment.note}</small>}
            {payment.receipt && <BankEvidence item={payment.receipt} />}
          </span>
          <div className="finance-inline-actions">
            <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => edit('payment', payment, item)}>تعديل</FinanceButton>
            <FinanceButton icon={Trash2} className="finance-danger" onClick={() => destroy('payment', payment)}>حذف</FinanceButton>
          </div>
          </div>
          <EntityNotes kind="finance-payment" id={payment.id} title={`دفعة ${item.title}`} />
        </SwipeDeleteRow>)}
      </div>}
      <div className="finance-inline-actions">
        {isDebt && item.remaining > 0 && <FinanceButton icon={CheckCheck} className="finance-primary" onClick={() => settle(item)}>
          {item.direction === 'payable' ? 'سدّد الباقي' : 'حصّل الباقي'}</FinanceButton>}
        {isDebt && item.remaining > 0 && <FinanceButton icon={HandCoins} className="finance-quiet" onClick={() => addPayment(item)}>دفعة جزئية</FinanceButton>}
          <FinanceButton icon={Pencil} className="finance-quiet" onClick={() => ['transfer', 'refund'].includes(item.kind) ? movement(item.kind, item, true) : edit(kind, item)}>تعديل</FinanceButton>
          {!isDebt && !linkedAdvance && posted(item) && ['expense', 'income'].includes(item.kind) && <FinanceButton icon={Link2} className="finance-quiet" onClick={() => movement('allocate', item)}>دفعة دين قائم</FinanceButton>}
          {!isDebt && !linkedAdvance && posted(item) && item.kind === 'expense' && <>
            {!item.obligationId && <FinanceButton icon={HandCoins} className="finance-quiet" onClick={() => movement('advance', item)}>دفعت بالنيابة</FinanceButton>}
            <FinanceButton icon={ArrowDownLeft} className="finance-quiet" onClick={() => movement('refund', item)}>استرداد</FinanceButton>
          </>}
          {removable && <FinanceButton icon={Trash2} className="finance-danger" onClick={() => destroy(kind, item)}>حذف</FinanceButton>}
      </div>
    </div>}
  </li>;
}

function RegisterEntries({ items, ledger, expanded, toggle, edit, addPayment, settle, destroy, movement, accounts, advanceBySource, transactionById }) {
  const groups = new Map();
  for (const item of items) {
    const day = ledger ? item.date : '';
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(item);
  }
  return <div className="finance-register-list">{[...groups].map(([day, entries]) => <div className="finance-day" key={day}>
    {day && <h3><time dateTime={day}>{dateLabel(day)}</time></h3>}
    <ul className="finance-list" role="list">
      {entries.map(item => <Entry key={item.id} item={item} expanded={expanded === item.id} toggle={() => toggle(item.id)}
        edit={edit} addPayment={addPayment} settle={settle} destroy={destroy} movement={movement} accounts={accounts}
        linkedAdvance={advanceBySource.get(item.id)} advanceSource={transactionById.get(item.sourceTransactionId)} />)}
    </ul>
  </div>)}</div>;
}

export default function Finance({ state: initialState, update, today, location, focus, headerAddSlot, headerToolsSlot, view, createRequest,
  onCreateRequestConsumed, onDecision, onRegisterChange }) {
  const headingId = useId();
  const state = useMemo(() => withFinanceDefaults(initialState), [initialState]);
  const [localTab, setLocalTab] = useState('ledger');
  const tab = view ?? localTab;
  const priorTab = useRef(tab);
  const [currency, setCurrency] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [filters, setFilters] = useState(focus === 'pending' ? { ...blankFilters, status: 'pending' } : blankFilters);
  const [editor, setEditor] = useState(focus === 'quick' ? { kind: 'transaction', initialKind: 'expense' } : null);
  const [expanded, setExpanded] = useState('');
  const [deletion, setDeletion] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const summary = useMemo(() => financeSummary(state, today, null), [state, today]);
  const balances = useMemo(() => financeOverview(state, today), [state, today]);
  const monthly = useMemo(() => financeSummary({ ...state,
    transactions: state.transactions.filter(item => item.date <= today) }, today).balances, [state, today]);
  const upcoming = useMemo(() => financeObligations(state, today).slice(0, 3), [state, today]);
  const shownBalance = balances.find(row => row.currency === currency) ?? balances[0];
  const needsSetup = financeNeedsSetup(state);
  const openCoverage = () => {
    const shownCurrency = balances.find(row => row.currency === currency)?.currency ?? balances[0]?.currency;
    const cutoff = financeClockTime(location);
    onDecision(shownCurrency === moneyDecisionCurrency ? ledgerMoneyDecisionDraft(state, today, cutoff) : null);
  };
  const processedIds = useMemo(() => bankCaptureProcessed(state), [state]);
  const advanceBySource = useMemo(() => new Map(state.debts.filter(row => row.sourceTransactionId).map(row => [row.sourceTransactionId, row])), [state.debts]);
  const transactionById = useMemo(() => new Map(state.transactions.map(row => [row.id, row])), [state.transactions]);
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const currencies = useMemo(() => [...new Set([state.currency, ...(tab === 'debts' ? state.debts : state.transactions)
    .flatMap(item => [item.currency, item.toCurrency])].filter(Boolean))], [state, tab]);
  const shown = tab === 'ledger'
    ? summary.transactions.filter(item => matchesFinanceFilter(item, filters) && (!filters.kind || item.kind === filters.kind) &&
      (!filters.status || (filters.status === 'posted' ? posted(item) : item.status === filters.status)))
    : summary.debts.filter(item => matchesFinanceFilter(item, filters) && (!filters.dueStatus || (filters.dueStatus === 'open') === (item.remaining > 0)));
  const registerRows = view && tab === 'ledger' && !filters.kind && !filters.status && !filters.account
    ? [...shown, ...summary.debts.filter(item => matchesFinanceFilter(item, filters))]
      .sort((before, after) => after.date.localeCompare(before.date) || (after.time ?? '').localeCompare(before.time ?? ''))
    : shown;
  useEffect(() => {
    if (priorTab.current === tab) return;
    priorTab.current = tab;
    setFilters(blankFilters);
    setExpanded('');
    setFilterOpen(false);
    setAddOpen(false);
  }, [tab]);
  useEffect(() => {
    const kind = createRequest?.kind;
    if (!kind) return;
    if (kind === 'filter') setFilterOpen(true);
    if (Object.hasOwn(headerActions, kind)) {
      setError('');
      setEditor({ ...headerActions[kind] });
    }
    onCreateRequestConsumed?.();
  }, [createRequest, onCreateRequestConsumed]);
  const changeTab = setLocalTab;
  const offer = (kind, initialKind) => { setError(''); setAddOpen(false); setEditor({ kind, initialKind }); };
  function commitMutation(change, title, message = title) {
    let undoId;
    update(value => {
      const current = withFinanceDefaults(value);
      const next = journalFinanceChange(current, change(current), title);
      if (next.journal.at(-1)?.id !== current.journal?.at(-1)?.id) undoId = next.journal.at(-1)?.id;
      return next;
    });
    setNotice({ message, undoId });
  }
  const commit = (next, title) => commitMutation(typeof next === 'function' ? next : () => next, title);
  const save = (next, title) => { commit(next, title); setEditor(null); };
  function undo(undoId) {
    let restored = false;
    try {
      update(current => {
        const latestId = current.journal?.at(-1)?.id;
        if (!latestId || (undoId && latestId !== undoId)) return current;
        restored = true;
        return undoFinanceChange(current);
      });
      setNotice({ message: restored ? 'تم التراجع.' : 'تغيّر التعديل الأخير.' });
    } catch (problem) { setNotice({ message: problem.message, undoId }); }
  }
  const openEntry = id => setExpanded(previous => previous === id ? '' : id);
  const edit = (kind, item, debt) => setEditor({ kind, item, debt });
  const movement = (kind, item, editing) => setEditor({ kind, item: editing ? item : undefined,
    source: kind === 'refund' && editing ? state.transactions.find(row => row.id === item.originalId) : editing ? undefined : item });
  const reviewBankCapture = (capture, intent) => {
    setAddOpen(false);
    if (intent === 'expense' || intent === 'income') setEditor({ kind: 'transaction', initialKind: intent, capture });
    else if (intent === 'advance') setEditor({ kind: 'advance', capture });
    else if (intent === 'debt') setEditor({ kind: 'allocate', capture });
    else if (intent === 'transfer' || intent === 'refund') setEditor({ kind: intent, capture });
  };
  const record = item => setEditor(item.type === 'debt' ? { kind: 'payment', debt: summary.debts.find(row => row.id === item.id) } :
    { kind: 'transaction', initialKind: item.kind, occurrence: item });
  const destroy = (kind, item) => {
    setError('');
    const row = state[financeCollection[kind]].find(record => record.id === item.id);
    const currency = row?.currency ?? (kind === 'payment' ? state.debts.find(debt => debt.id === row?.debtId)?.currency : undefined);
    setDeletion({ kind, row, currency, id: item.id, title: item.title, date: item.date });
  };
  const planKind = ['account', 'obligation'].includes(editor?.kind) ? editor.kind : null;
  const planFocus = focus === 'balance' || focus === 'due' ? focus : null;
  const planView = ['accounts', 'obligations'].includes(tab) ? tab : null;
  const registerView = tab === 'ledger' || tab === 'debts';
  const closeEditor = () => setEditor(null);
  const settle = debt => {
    setError('');
    try {
      commit(current => settleFinanceDebt(current, debt.id, { date: today < debt.date ? debt.date : today, time: financeClockTime(location) }),
        debt.direction === 'payable' ? `سداد ${debt.title}` : `تحصيل ${debt.title}`);
    } catch (problem) { setNotice({ message: problem.message }); }
  };
  const registerProps = { expanded, toggle: openEntry, edit, settle, addPayment: debt => setEditor({ kind: 'payment', debt }),
    destroy, movement, accounts: state.accounts, advanceBySource, transactionById };
  const pendingCount = state.transactions.filter(item => item.status === 'pending').length;
  const toolbar = <div className="finance-toolbar">
    <div className="segments screen-segments finance-switch" role="group" aria-label="السجل المالي">
      <button type="button" data-help="finance-ledger" aria-pressed={tab === 'ledger'} onClick={() => changeTab('ledger')}>العمليات</button>
      <button type="button" data-help="finance-debts" aria-pressed={tab === 'debts'} onClick={() => changeTab('debts')}>الديون</button>
    </div>
    <IconButton className="icon-button finance-filter-toggle" title="فلترة السجل"
      data-help="finance-filters" data-filtered={activeFilters > 0 || undefined} aria-haspopup="dialog" aria-expanded={filterOpen}
      onClick={() => setFilterOpen(true)}><SlidersHorizontal size={18} aria-hidden="true" /></IconButton>
  </div>;

  return <section className="finance-screen" aria-labelledby={headingId}>
    <h1 id={headingId} className={view && tab !== 'overview' ? 'finance-workspace-title' : 'visually-hidden'}>{
      { overview: 'المال', accounts: 'الحسابات', ledger: 'الحركات', debts: view ? 'الحركات' : 'لي وعليّ', obligations: 'الالتزامات' }[tab] ?? 'المال'
    }</h1>
    {!view && <HeaderAdd slot={headerAddSlot} label="إضافة في المالية" aria-haspopup="dialog"
      data-help="finance-add" onClick={() => setAddOpen(true)} />}
    {!view && (headerToolsSlot === undefined ? toolbar : headerToolsSlot && createPortal(toolbar, headerToolsSlot))}
    {(!view || tab === 'overview') && <MoneyOverview balances={balances} monthly={monthly} currency={currency} changeCurrency={setCurrency}
      fallbackCurrency={state.currency || suggestedCurrency(location)} unverified={code => state.accounts.some(account =>
        account.currency === code && !account.checks?.some(check => check.date <= today))} />}
    {tab === 'overview' && !state.accounts.length && !state.transactions.length && !state.debts.length && <div className="finance-empty-start">
      <p className="finance-empty">لا حركات بعد. سجّل أول دخل أو مصروف من زر + في الأسفل، أو ابدأ بإعداد حساباتك.</p>
      {needsSetup && <FinanceButton icon={Sparkles} className="finance-primary" onClick={() => offer('setup')}>أعدّ حساباتك</FinanceButton>}
    </div>}
    {tab === 'overview' && <IncomeSplitCard row={shownBalance} state={state} save={commit} />}
    {tab === 'overview' && <FinancePlansSection state={state} today={today} currency={shownBalance?.currency} commit={commit}
      open={(kind, item) => setEditor({ kind, item })} />}
    {tab === 'overview' && upcoming.length > 0 && <section className="finance-overview-upcoming" aria-label="المواعيد القادمة">
      <h2>المواعيد القادمة</h2>
      {upcoming.map(item => <div className="finance-plan-line" key={item.key}>
        <span><strong dir="auto">{item.title}</strong><small>{item.kind === 'income' ? 'دخل' : 'دفعة'} {item.certainty === 'expected' ? 'متوقّعة' : 'مؤكّدة'}، {dateLabel(item.date)}</small></span>
        <span className="finance-timed-amount"><FinanceAmount value={item.amount} currency={item.currency} />
          <bdi className="finance-amount-unit">{item.currency === 'SAR' ? 'ر.س' : item.currency}</bdi></span>
      </div>)}
    </section>}
    {tab === 'overview' && onDecision && (state.accounts.length > 0 || state.transactions.length > 0) && <FinanceButton icon={CalendarClock} className="finance-quiet finance-decision-link"
      onClick={openCoverage}>تغطية الالتزامات من الجدول</FinanceButton>}
    {registerView && onRegisterChange && <div className="segments finance-register-tags" role="group" aria-label="تصفية الحركات">
      {[['ledger', 'الكل'], ['debts', 'دين']].map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id}
        onClick={() => onRegisterChange(id)}>{label}</button>)}
    </div>}
    {addOpen && <FinanceAddMenu close={() => setAddOpen(false)} offer={offer}
      openBank={() => { changeTab('ledger'); offer('bank'); }}
      canAllocate={summary.openDebts.length > 0} canTransfer={state.accounts.length > 1} />}
    {filterOpen && <Filters tab={tab} state={state} filters={filters} setFilters={setFilters}
      currencies={currencies} count={registerRows.length} close={() => setFilterOpen(false)} />}
    {registerView && activeFilters > 0 && <ActiveFilters filters={filters} state={state}
      clear={key => setFilters(previous => ({ ...previous, [key]: '' }))} />}
    {notice && <div className="finance-notice"><span role="status">{notice.message}</span>
      {notice.undoId && state.journal.at(-1)?.id === notice.undoId &&
        <FinanceButton icon={Undo2} className="finance-quiet" onClick={() => undo(notice.undoId)}>تراجع</FinanceButton>}</div>}
    {!view && <BankCapturePanel processedIds={processedIds} financeState={state} onReview={reviewBankCapture} focus={focus === 'bank'}
      showInbox={tab === 'ledger'} configuring={editor?.kind === 'bank'} closeConfiguration={closeEditor} />}
    {tab === 'ledger' && !activeFilters && pendingCount > 0 &&
      <button type="button" className="finance-review-button" onClick={() => setFilters({ ...blankFilters, status: 'pending' })}>
        <Clock3 size={17} aria-hidden="true" /><span>عمليات معلّقة</span><strong>{number.format(pendingCount)}</strong>
      </button>}
    {view && (planView || planKind) && <FinancePlan state={state} today={today} location={location} save={commit} record={record}
      view={planView ?? 'editor'} addKind={planKind} closeAdd={closeEditor} editSubscription={item => setEditor({ kind: 'subscription', item })}
      editBanks={() => setEditor({ kind: 'banks' })} />}
    {!view && (planFocus || planKind) && <details className="finance-disclosure finance-legacy-tools" open>
      <summary>الحسابات والمواعيد</summary>
      <FinancePlan state={state} today={today} location={location} save={commit} record={record} focus={planFocus}
        addKind={planKind} closeAdd={closeEditor} />
    </details>}
    {registerView && <section className="finance-register" aria-label={tab === 'debts' ? 'سجل الديون' : 'سجل العمليات'}>
      {activeFilters > 0 && registerRows.length > 0 && <p className="finance-result-count" aria-live="polite">النتائج · {number.format(registerRows.length)}</p>}
      {tab === 'debts' && filters.person && shown.length > 0 && <PersonDebts person={filters.person} debts={shown} />}
      {!registerRows.length && <p className="finance-empty">{activeFilters ? 'لا توجد نتائج' : tab === 'debts' ? 'لا ديون مسجّلة' : 'لا عمليات مسجّلة'}</p>}
      {tab === 'ledger' && registerRows.length > 0 && <RegisterEntries items={registerRows} ledger {...registerProps} />}
      {tab === 'debts' && Object.entries(debtLabel).map(([direction, title]) => {
        const debts = shown.filter(row => row.direction === direction).sort((left, right) => Number(right.remaining > 0) - Number(left.remaining > 0));
        if (!debts.length) return null;
        const outstanding = balances.filter(row => row[direction] > 0);
        return <section className="finance-debt-group" aria-label={title} key={direction}>
          <h2>{title}{!activeFilters && outstanding.length === 1 && <FinanceAmount value={outstanding[0][direction]} currency={outstanding[0].currency} />}</h2>
          <RegisterEntries items={debts} ledger={false} {...registerProps} />
        </section>;
      })}
    </section>}
    {!view && !planFocus && !planKind && (state.accounts.length > 0 || state.obligations.length > 0) && <details className="finance-disclosure finance-legacy-tools">
      <summary>الحسابات والمواعيد</summary>
      <FinancePlan state={state} today={today} location={location} save={commit} record={record} />
    </details>}
    {['transfer', 'refund', 'allocate'].includes(editor?.kind) &&
      <FinanceMovements editor={editor} state={state} save={save} close={closeEditor} today={today} location={location}
        currentCurrency={state.currency || suggestedCurrency(location)} />}
    {['transaction', 'debt', 'payment'].includes(editor?.kind) &&
      <Editor editor={editor} state={state} save={save} close={closeEditor} today={today} location={location} />}
    {editor?.kind === 'advance' && <AdvanceEditor editor={editor} state={state} save={save} close={closeEditor} />}
    {editor?.kind === 'category' && <CategoryEditor save={save} close={closeEditor} />}
    {planKinds.includes(editor?.kind) && <PlanItemEditor kind={editor.kind} item={editor.item} state={state} today={today} save={save} close={closeEditor} />}
    {editor?.kind === 'subscription' && <SubscriptionEditor item={editor.item} state={state} today={today} save={save} close={closeEditor} />}
    {editor?.kind === 'setup' && <FinanceSetup state={state} today={today} location={location} save={save} close={closeEditor} />}
    {editor?.kind === 'banks' && <BankSourcesEditor state={state} save={save} close={closeEditor} />}
    {editor?.kind === 'currency' && <CurrencySettings current={state.currency} close={closeEditor} save={value =>
      save(current => setFinanceCurrency(current, value), 'حفظ العملة')} />}
    {deletion && <Dialog title="حذف السجل" close={() => setDeletion(null)} action="احذف السجل" actionIcon={Trash2} destructive submit={event => {
      event.preventDefault();
      try {
        commitMutation(current => {
          const ledger = withFinanceDefaults(current);
          const row = ledger[financeCollection[deletion.kind]].find(item => item.id === deletion.id);
          if (!row || row !== deletion.row) throw Error('تغيّر السجل. أعد فتحه لمراجعته قبل الحذف.');
          return removeFinanceRecord(ledger, deletion.kind, deletion.id);
        }, 'حذف سجل', 'حُذف السجل.');
        if (expanded === deletion.id) setExpanded('');
        setDeletion(null);
      } catch (problem) { setError(problem.message); }
    }}>
      <div className="finance-payment-banner">
        <strong>{deletion.title || 'دفعة دين'}</strong>
        {deletion.row && deletion.currency && <FinanceAmount value={deletion.row.amount} currency={deletion.currency} />}
        {deletion.date && <small>{dateLabel(deletion.date)}</small>}
      </div>
      {error && <p className="finance-error" role="alert">{error}</p>}
    </Dialog>}
  </section>;
}
