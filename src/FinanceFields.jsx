import { useId, useState } from 'react';
import { Check } from 'lucide-react';
import { financeCurrencies, formatFinanceDisplayAmount } from './finance.mjs';
import { Sheet } from './components.jsx';

export function financeClockTime(location) {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    timeZone: location?.timeZone }).format(new Date());
}

export function FinanceButton({ icon: Icon, className = '', type = 'button', children, ...props }) {
  return <button type={type} className={['finance-button', className].filter(Boolean).join(' ')} {...props}>
    <Icon size={16} aria-hidden="true" /><span>{children}</span>
  </button>;
}

export function FinanceAmount({ value, currency }) {
  return <bdi className="finance-amount" dir="ltr">{formatFinanceDisplayAmount(value, currency).replace(/[\u00a0\u202f]/g, ' ')}</bdi>;
}

export function Dialog({ title, close, submit, action = 'حفظ', actionIcon = Check, destructive = false, children }) {
  const submitButton = <FinanceButton type="submit" icon={actionIcon} className={destructive ? 'finance-primary finance-primary-danger' : 'finance-primary'}>{action}</FinanceButton>;
  return <Sheet title={title} close={close} className="finance-dialog" onSubmit={submit} footer={submitButton}>
    {children}
  </Sheet>;
}

export function CurrencyField({ currency, change }) {
  const listed = financeCurrencies.some(([code]) => code === currency);
  const [custom, setCustom] = useState(Boolean(currency && !listed));
  const currencyId = useId();
  return <>
    <div className="finance-field">
      <div className="finance-help-heading"><label htmlFor={currencyId}>العملة</label></div>
      <select id={currencyId} value={custom ? 'other' : currency} onChange={event => {
        setCustom(event.target.value === 'other');
        change(event.target.value === 'other' ? '' : event.target.value);
      }}>
        <option value="">اختر عملة</option>
        {financeCurrencies.map(([code, label]) => <option key={code} value={code}>{label}{code !== 'SAR' && ` (${code})`}</option>)}
        <option value="other">عملة أخرى</option>
      </select>
    </div>
    {custom && <label className="finance-field">رمز العملة
      <input dir="ltr" value={currency} placeholder="USD" maxLength={3} onChange={event => change(event.target.value.toUpperCase())} />
    </label>}
  </>;
}

export function CurrencySettings({ current, save, close }) {
  const [currency, setCurrency] = useState(current);
  const [error, setError] = useState('');
  return <Dialog title="عملة السجلات الجديدة" close={close} submit={event => {
    event.preventDefault();
    try { save(currency); } catch (problem) { setError(problem.message); }
  }}>
    <CurrencyField currency={currency} change={setCurrency} />
    {error && <p className="finance-error" role="alert">{error}</p>}
  </Dialog>;
}

export function TagField({ label, placeholder, value, suggestions, change }) {
  const id = useId();
  return <label className="finance-field">{label}
    <input value={value} placeholder={placeholder} list={id} maxLength={70} onChange={event => change(event.target.value)} />
    <datalist id={id}>{suggestions.map(item => <option key={item} value={item} />)}</datalist>
  </label>;
}

