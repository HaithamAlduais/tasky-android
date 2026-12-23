import { useState } from 'react';
import { ArrowRight, ChevronLeft, FileUp, Minus, Plus } from 'lucide-react';
import { CurrencyField, Dialog, FinanceButton } from './FinanceFields.jsx';
import { suggestedCurrency } from './finance.mjs';
import { financeBankChoices, financeBankSources, finishFinanceSetup, importMaliMoney, setFinanceBankSources, skipFinanceSetup } from './finance-setup.mjs';

const steps = ['الحسابات', 'الديون', 'المصاريف المتكررة', 'تطبيقات البنوك'];
const repeats = { monthly: 'شهري', weekly: 'أسبوعي', quarterly: 'كل ثلاثة أشهر', yearly: 'سنوي' };
const blank = { accounts: { title: '', balance: '' }, debts: { person: '', direction: 'payable', amount: '' },
  expenses: { title: '', amount: '', repeat: 'monthly', nextDate: '', subscription: false } };

function BankChoices({ value, change }) {
  return <fieldset className="finance-choice-list">
    <legend>اختر البنوك التي تُقرأ إشعاراتها</legend>
    {financeBankChoices.map(bank => <label className="finance-checkbox" key={bank.id}>
      <input type="checkbox" checked={value.includes(bank.id)}
        onChange={event => change(event.target.checked ? [...value, bank.id] : value.filter(id => id !== bank.id))} />{bank.label}
    </label>)}
  </fieldset>;
}

export function BankSourcesEditor({ state, save, close }) {
  const [sources, setSources] = useState(() => financeBankSources(state));
  const [error, setError] = useState('');
  return <Dialog title="تطبيقات البنوك" close={close} submit={event => {
    event.preventDefault();
    try { save(current => setFinanceBankSources(current, sources), 'تطبيقات البنوك'); } catch (problem) { setError(problem.message); }
  }}>
    <BankChoices value={sources} change={setSources} />
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

function Rows({ field, rows, change, children, addLabel }) {
  const edit = (index, patch) => change(field, rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  return <div className="finance-details-fields">
    {rows.map((row, index) => <div className="finance-fields-grid finance-split-row" key={index}>
      {children(row, patch => edit(index, patch))}
      {rows.length > 1 && <FinanceButton icon={Minus} className="finance-quiet" onClick={() => change(field, rows.filter((_, i) => i !== index))}>أزل</FinanceButton>}
    </div>)}
    <div className="finance-help-heading"><FinanceButton icon={Plus} className="finance-quiet" onClick={() => change(field, [...rows, { ...blank[field] }])}>{addLabel}</FinanceButton></div>
  </div>;
}

export function FinanceSetup({ state, today, location, save, close }) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(() => ({ currency: state.currency || suggestedCurrency(location) || 'SAR',
    accounts: [{ ...blank.accounts }], debts: [{ ...blank.debts }], expenses: [{ ...blank.expenses }], bankSources: financeBankSources(state) }));
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }));
  const last = step === steps.length - 1;
  const [pasted, setPasted] = useState('');
  const importMali = async source => {
    if (!source) return;
    try {
      const text = typeof source === 'string' ? source : await source.text();
      save(current => importMaliMoney(current, text), 'استيراد بيانات مالي');
    } catch (problem) { setError(problem.message); }
  };
  return <Dialog title={`الإعداد المالي · ${steps[step]}`} action={last ? 'إنهاء الإعداد' : 'التالي'} actionIcon={last ? undefined : ChevronLeft} close={close} submit={event => {
    event.preventDefault();
    setError('');
    if (step === 0 && !draft.accounts.some(row => row.title.trim())) { setError('أضف حسابًا واحدًا على الأقل برصيده الحالي.'); return; }
    if (!last) { setStep(step + 1); return; }
    try { save(current => finishFinanceSetup(current, { ...draft, today }), 'الإعداد المالي'); } catch (problem) { setError(problem.message); }
  }}>
    <ol className="finance-steps" aria-label="خطوات الإعداد">{steps.map((label, index) =>
      <li key={label} aria-current={index === step ? 'step' : undefined}>{label}</li>)}</ol>
    {step === 0 && <>
      <CurrencyField currency={draft.currency} change={value => change('currency', value)} />
      <p className="finance-helper">اكتب رصيد كل حساب اليوم.</p>
      <Rows field="accounts" rows={draft.accounts} change={change} addLabel="حساب آخر">{(row, edit) => <>
        <label className="finance-field">اسم الحساب<input value={row.title} maxLength={100} placeholder="مثلاً الراتب" onChange={event => edit({ title: event.target.value })} /></label>
        <label className="finance-field">الرصيد الحالي<input inputMode="decimal" value={row.balance} onChange={event => edit({ balance: event.target.value })} /></label>
      </>}</Rows>
      <label className="finance-field finance-import"><span><FileUp size={16} aria-hidden="true" /> أو استورد بياناتك من تطبيق مالي</span>
        <input type="file" accept=".json,.txt,application/json,text/plain" onChange={event => importMali(event.target.files?.[0])} /></label>
      <details className="finance-disclosure"><summary>الصق البيانات المنسوخة من مالي</summary><div className="finance-details-fields">
        <textarea rows={3} dir="ltr" aria-label="بيانات مالي" value={pasted} onChange={event => setPasted(event.target.value)} />
        <FinanceButton icon={FileUp} className="finance-quiet" disabled={!pasted.trim()} onClick={() => importMali(pasted)}>استورد</FinanceButton>
      </div></details>
    </>}
    {step === 1 && <>
      <p className="finance-helper">الديون القائمة اليوم. لا تغيّر الرصيد لأنه مكتوب بالفعل.</p>
      <Rows field="debts" rows={draft.debts} change={change} addLabel="دين آخر">{(row, edit) => <>
        <label className="finance-field">الشخص أو الجهة<input value={row.person} maxLength={70} onChange={event => edit({ person: event.target.value })} /></label>
        <label className="finance-field">الاتجاه<select value={row.direction} onChange={event => edit({ direction: event.target.value })}>
          <option value="payable">عليّ</option><option value="receivable">لي</option></select></label>
        <label className="finance-field">المبلغ المتبقي<input inputMode="decimal" value={row.amount} onChange={event => edit({ amount: event.target.value })} /></label>
      </>}</Rows>
    </>}
    {step === 2 && <>
      <p className="finance-helper">الإيجار والفواتير والاشتراكات التي تتكرر.</p>
      <Rows field="expenses" rows={draft.expenses} change={change} addLabel="مصروف آخر">{(row, edit) => <>
        <label className="finance-field">الاسم<input value={row.title} maxLength={100} onChange={event => edit({ title: event.target.value })} /></label>
        <label className="finance-field">المبلغ<input inputMode="decimal" value={row.amount} onChange={event => edit({ amount: event.target.value })} /></label>
        <label className="finance-field">التكرار<select value={row.repeat} onChange={event => edit({ repeat: event.target.value })}>
          {Object.entries(repeats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="finance-field">الموعد القادم<input type="date" value={row.nextDate} onChange={event => edit({ nextDate: event.target.value })} /></label>
        <label className="finance-checkbox"><input type="checkbox" checked={row.subscription} onChange={event => edit({ subscription: event.target.checked })} />اشتراك</label>
      </>}</Rows>
    </>}
    {step === 3 && <BankChoices value={draft.bankSources} change={value => change('bankSources', value)} />}
    <div className="finance-inline-actions">
      {step > 0 && <FinanceButton icon={ArrowRight} className="finance-quiet" onClick={() => { setError(''); setStep(step - 1); }}>السابق</FinanceButton>}
      <FinanceButton icon={ChevronLeft} className="finance-quiet" onClick={() => save(current => skipFinanceSetup(current), 'تخطي الإعداد')}>تخطَّ الإعداد</FinanceButton>
    </div>
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}
