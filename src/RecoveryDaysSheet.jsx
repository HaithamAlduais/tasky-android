import { useState } from 'react';
import { ActionIcon, DaysPicker, Sheet } from './components.jsx';
import { normalizeRecoveryDays, recoveryDayPreset } from './recovery-days.mjs';
import { names } from './state.mjs';

export function RecoveryDaysSheet({ settings, close, save }) {
  const [days, setDays] = useState(() => normalizeRecoveryDays(settings.recoveryDays));
  const [error, setError] = useState('');
  const preset = recoveryDayPreset.every(day => days.includes(day)) && days.length === recoveryDayPreset.length;

  function pick(next) {
    setDays(next);
    setError('');
  }

  function submit(event) {
    event.preventDefault();
    setError(save(normalizeRecoveryDays(days)) ?? '');
  }

  return <Sheet title="أيام التعويض" close={close} onSubmit={submit}
    footer={<button type="submit" className="button button-primary"><ActionIcon action="save" />حفظ</button>}>
    <div className="stack">
      <DaysPicker label="أيام الراحة والتعويض" names={names} days={days} start={settings.weekStart} update={pick} />
      <div className="inline-actions">
        <button type="button" className="button button-quiet" aria-pressed={preset} onClick={() => pick([...recoveryDayPreset])}>الخميس والجمعة والسبت</button>
        {days.length > 0 && <button type="button" className="button button-quiet" onClick={() => pick([])}>إلغاء الاختيار</button>}
      </div>
      <p className="muted">تبقى هذه الأيام للراحة وما تحدّده فيها. يستعين المجدول بوقتها المتاح عند ضيق موعد التسليم.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}
