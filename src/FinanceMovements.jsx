import { useState } from 'react';
import { ArrowDownLeft, ArrowLeftRight, HandCoins, Link2, Plus } from 'lucide-react';
import { CurrencyField, Dialog, FinanceAmount, FinanceButton, TagField, financeClockTime } from './FinanceFields.jsx';
import { AccountField } from './FinancePlan.jsx';
import { financeAmountInput, formatFinanceDisplayAmount, parseFinanceAmount, posted } from './finance.mjs';
import { allocateFinancePayment, rankFinanceDebts, saveFinanceRefund, saveFinanceTransfer } from './finance-ledger.mjs';
import { allocateBankPayment, bankCaptureTitle, linkBankTransferEvidence, possibleBankTransferLinks, recordBankRefund, recordBankTransfer } from './finance-bank.mjs';

const inputAmount = (value, currency) => value == null ? '' : financeAmountInput(value, currency);

function CaptureText({ capture }) {
  return <details className="finance-disclosure"><summary>نص الإشعار البنكي</summary>
    <p dir="auto" className="finance-note">{capture.raw}</p>
  </details>;
}

function PaymentAllocation({ editor, state, today, save, close, currentCurrency, location }) {
  const { source, capture } = editor;
  const [draft, setDraft] = useState(() => ({ transactionId: source?.id, currency: source?.currency ?? capture?.currency ?? currentCurrency,
    direction: source?.kind === 'income' || capture?.direction === 'in' ? 'receivable' : 'payable',
    amount: inputAmount(source?.amount ?? capture?.amount, source?.currency ?? capture?.currency),
    person: source?.person ?? '', accountId: source?.accountId ?? '', date: source?.date ?? capture?.date ?? today,
    time: source?.time ?? capture?.time ?? financeClockTime(location), note: source?.note ?? '',
    allocations: [{ debtId: '', amount: '' }],
  }));
  const [error, setError] = useState('');
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }));
  const amount = parseFinanceAmount(draft.amount, draft.currency);
  const debts = draft.currency ? rankFinanceDebts(state, { ...draft, amount, title: source?.title ?? capture?.merchant }) : [];
  const allocated = draft.allocations.reduce((sum, line) => sum + (parseFinanceAmount(line.amount, draft.currency) ?? 0), 0);
  const modify = (index, patch) => setDraft(current => ({ ...current, allocations: current.allocations.map((row, i) => i === index ? { ...row, ...patch } : row) }));
  const select = (index, debtId) => {
    const debt = debts.find(row => row.id === debtId);
    const own = parseFinanceAmount(draft.allocations[index].amount, draft.currency) ?? 0;
    const suggested = Math.min(Math.max((amount ?? 0) - allocated + own, 0), debt?.remaining ?? 0);
    modify(index, { debtId, amount: suggested ? inputAmount(suggested, draft.currency) : '' });
  };
  return <Dialog title={source || capture ? 'تسجيل الحركة كدفعة دين' : 'توزيع دفعة'} actionIcon={HandCoins} close={close} submit={event => {
    event.preventDefault();
    try { save(current => capture ? allocateBankPayment(current, capture, draft) : allocateFinancePayment(current, draft), source || capture ? 'ربط حركة بدين' : 'توزيع دفعة'); }
    catch (problem) { setError(problem.message); }
  }}>
    {source ? <div className="finance-payment-banner"><strong>{source.title}</strong><small><FinanceAmount value={source.amount} currency={source.currency} /></small></div> : <>
      <div className="finance-fields-grid">
        <label className="finance-field">مجموع الدفعة<input inputMode="decimal" value={draft.amount} onChange={event => change('amount', event.target.value)} /></label>
        <label className="finance-field">الاتجاه<select value={draft.direction} disabled={Boolean(capture?.direction)} onChange={event => setDraft(current => ({ ...current, direction: event.target.value, allocations: [{ debtId: '', amount: '' }] }))}>
          <option value="payable">دفعت</option><option value="receivable">استلمت</option>
        </select></label>
      </div>
      <details className="finance-disclosure"><summary>الحساب والتاريخ</summary><div className="finance-details-fields">
        <AccountField state={state} currency={draft.currency} value={draft.accountId} change={value => change('accountId', value)} />
        {!capture && <CurrencyField currency={draft.currency} change={value => { setDraft(current => ({ ...current, currency: value, accountId: '', allocations: [{ debtId: '', amount: '' }] })); }} />}
        <label className="finance-field">التاريخ<input type="date" value={draft.date} onChange={event => change('date', event.target.value)} /></label>
        <TagField label="الشخص" value={draft.person} suggestions={state.people} change={value => change('person', value)} />
      </div></details>
    </>}
    {capture && <CaptureText capture={capture} />}
    {draft.allocations.map((line, index) => <div className="finance-fields-grid finance-split-row" key={index}>
      <label className="finance-field">الدين<select value={line.debtId} onChange={event => select(index, event.target.value)}>
        <option value="">اختر دينًا</option>{debts.filter(debt => debt.id === line.debtId || !draft.allocations.some(item => item.debtId === debt.id)).map(debt =>
          <option value={debt.id} key={debt.id}>{debt.title} · {formatFinanceDisplayAmount(debt.remaining, debt.currency)}{debt.reasons.length ? ` · ${debt.reasons[0]}` : ''}</option>)}
      </select></label>
      <label className="finance-field">نصيبه من الدفعة<input inputMode="decimal" value={line.amount} onChange={event => modify(index, { amount: event.target.value })} /></label>
    </div>)}
    {debts.length > draft.allocations.length && <FinanceButton icon={Plus} className="finance-quiet" onClick={() => change('allocations', [...draft.allocations, { debtId: '', amount: '' }])}>أضف دينًا للتوزيع</FinanceButton>}
    {amount != null && <p role="status" className="finance-helper">موزّع <FinanceAmount value={allocated} currency={draft.currency} /> من <FinanceAmount value={amount} currency={draft.currency} /></p>}
    {!debts.length && <div className="finance-help-heading">
      <span>لا توجد ديون مطابقة.</span>
    </div>}
    {error && <p role="alert" className="finance-error">{error}</p>}
  </Dialog>;
}

export function FinanceMovements({ editor, state, today, currentCurrency, save, close, location }) {
  if (editor.kind === 'allocate') return <PaymentAllocation {...{ editor, state, today, currentCurrency, save, close, location }} />;
  return <MovementEditor {...{ editor, state, today, save, close, location }} />;
}

function MovementEditor({ editor, state, today, save, close, location }) {
  const { item: prior, source, capture } = editor;
  const transfer = editor.kind === 'transfer';
  const incoming = capture?.direction === 'in';
  const received = inputAmount(capture?.amount, capture?.currency);
  const [draft, setDraft] = useState(() => ({ id: prior?.id, originalId: source?.id ?? '',
    accountId: prior?.accountId ?? source?.accountId ?? '', toAccountId: prior?.toAccountId ?? '',
    amount: inputAmount(prior?.amount, prior?.currency) || (transfer && incoming ? '' : received),
    received: inputAmount(prior?.received, prior?.toCurrency) || (transfer && incoming ? received : ''),
    fee: inputAmount(prior?.fee, prior?.currency), date: prior?.date ?? capture?.date ?? today,
    time: prior?.time ?? capture?.time ?? financeClockTime(location), note: prior?.note ?? '',
  }));
  const [error, setError] = useState('');
  const account = state.accounts.find(row => row.id === draft.accountId);
  const destination = state.accounts.find(row => row.id === draft.toAccountId);
  const original = source ?? state.transactions.find(row => row.id === draft.originalId);
  const currency = account?.currency ?? original?.currency ?? prior?.currency ?? (transfer && incoming ? undefined : capture?.currency);
  const sameCurrencyIncoming = transfer && incoming && account?.currency === capture?.currency;
  const links = transfer && capture ? possibleBankTransferLinks(state, capture) : [];
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }));
  const label = transfer ? 'تحويل بين حساباتي' : 'استرداد من مصروف';
  return <Dialog title={label}
    actionIcon={transfer ? ArrowLeftRight : ArrowDownLeft} close={close} submit={event => {
    event.preventDefault();
    const movement = sameCurrencyIncoming ? { ...draft, amount: draft.received } : draft;
    try { save(current => capture ? (transfer ? recordBankTransfer : recordBankRefund)(current, capture, movement)
      : (transfer ? saveFinanceTransfer : saveFinanceRefund)(current, movement), label); }
    catch (problem) { setError(problem.message); }
  }}>
    {capture && <div className="finance-payment-banner"><strong>{bankCaptureTitle(capture)}</strong>{capture.amount != null && <small><FinanceAmount value={capture.amount} currency={capture.currency} /></small>}</div>}
    {links.map(row => <FinanceButton icon={Link2} key={row.id} onClick={() => {
      try { save(current => linkBankTransferEvidence(current, capture, row.id), 'ربط إشعار بتحويل محفوظ'); } catch (problem) { setError(problem.message); }
    }}>اربط بالتحويل المحفوظ · {row.title} · {row.time}</FinanceButton>)}
    {transfer ? <>
      <AccountField state={state} label="من حساب" optional={false} currency={prior?.currency ?? (!incoming ? capture?.currency : undefined)} value={draft.accountId}
        change={value => setDraft(current => ({ ...current, accountId: value, toAccountId: current.toAccountId === value ? '' : current.toAccountId }))} />
      <AccountField state={{ accounts: state.accounts.filter(row => row.id !== draft.accountId) }} label="إلى حساب" optional={false} currency={incoming ? capture.currency : undefined} value={draft.toAccountId} change={value => change('toAccountId', value)} />
    </> : capture ? <label className="finance-field">المصروف الأصلي<select required value={draft.originalId} onChange={event => {
      const row = state.transactions.find(item => item.id === event.target.value);
      setDraft(current => ({ ...current, originalId: event.target.value, accountId: row?.accountId ?? '' }));
    }}><option value="">اختر مصروفًا</option>{state.transactions.filter(row => row.kind === 'expense' && posted(row) && row.currency === capture.currency && row.date <= draft.date)
      .toSorted((a, b) => b.date.localeCompare(a.date)).map(row => <option key={row.id} value={row.id}>{row.title} · {formatFinanceDisplayAmount(row.amount, row.currency)} · {row.date}</option>)}</select></label>
      : <div className="finance-payment-banner"><strong>{original?.title}</strong><small>{original && <>المصروف <FinanceAmount value={original.amount} currency={original.currency} /></>}</small></div>}
    <label className="finance-field">المبلغ {currency !== 'SAR' && currency}<input inputMode="decimal" value={sameCurrencyIncoming ? draft.received : draft.amount} onChange={event => change(sameCurrencyIncoming ? 'received' : 'amount', event.target.value)} /></label>
    {transfer && destination && account && destination.currency !== account.currency && <label className="finance-field">
      <span>المبلغ الذي وصل فعليًا{destination.currency !== 'SAR' && <> · {destination.currency}</>}</span>
      <input inputMode="decimal" value={draft.received} onChange={event => change('received', event.target.value)} /></label>}
    <details className="finance-disclosure"><summary>التفاصيل</summary><div className="finance-details-fields">
      {transfer ? <label className="finance-field">الرسوم {currency !== 'SAR' && currency}<input inputMode="decimal" value={draft.fee} onChange={event => change('fee', event.target.value)} /></label> :
        <AccountField state={state} currency={currency} value={draft.accountId} change={value => change('accountId', value)} />}
      <div className="finance-fields-grid"><label className="finance-field">التاريخ<input type="date" value={draft.date} onChange={event => change('date', event.target.value)} /></label>
        <label className="finance-field">الوقت<input type="time" value={draft.time} onChange={event => change('time', event.target.value)} /></label></div>
      <label className="finance-field">ملاحظة<textarea maxLength={500} rows={2} value={draft.note} onChange={event => change('note', event.target.value)} /></label>
    </div></details>
    {capture && <CaptureText capture={capture} />}
    {error && <p role="alert" className="finance-error">{error}</p>}
  </Dialog>;
}
