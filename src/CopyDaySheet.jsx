import { useDeferredValue, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { Sheet } from './components.jsx';
import { shiftDate, weekday } from './schedule.mjs';
import { dateLabel, names, num } from './state.mjs';
import './copy-day.css';

const shortDays = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];

export function CopyDaySheet({ sourceDate, today, periods, weekStart, workDays, reviewCopy, save, close }) {
  const [weekdays, setWeekdays] = useState([]);
  const [error, setError] = useState('');
  const source = weekday(sourceDate);
  const week = Array.from({ length: 7 }, (_, index) => (weekStart + index) % 7);
  const destinations = week.filter(day => day !== source);
  const otherWorkDays = destinations.filter(day => workDays.includes(day));
  const check = useDeferredValue(weekdays);
  const result = useMemo(() => check.length ? reviewCopy(check) : null, [check, reviewCopy]);
  const checking = check !== weekdays;
  const canSave = !checking && !result?.issue && result?.changed;
  const laterStarts = canSave ? result.targetDays.filter(({ weekday: day, date, added }) =>
    added && date > shiftDate(today, (day - weekday(today) + 7) % 7)).map(({ date }) => dateLabel(date, true)) : [];

  function choose(days) {
    setError('');
    setWeekdays(days);
  }

  function submit(event) {
    event.preventDefault();
    if (!canSave) return;
    const problem = save(weekdays);
    if (problem) setError(problem);
  }

  return <Sheet title="نسخ اليوم" close={close} className="copy-day-sheet" onSubmit={submit}
    footer={<button type="submit" className="button button-primary" disabled={!canSave}><Copy size={17} aria-hidden="true" />نسخ الفترات</button>}>
    <div className="copy-day-fields">
      <p className="copy-day-source"><strong>{dateLabel(sourceDate, true)}</strong>
        <span><bdi>{num(periods.length)}</bdi> فترة</span></p>
      <fieldset className="day-field copy-day-destinations">
        <legend>اختر أيام التكرار الأسبوعي</legend>
        <div className="week-setup-days copy-day-week">
          {week.map(day => <button key={day} type="button" aria-label={names[day]} aria-pressed={weekdays.includes(day)}
            disabled={day === source} aria-current={day === source ? 'true' : undefined}
            onClick={() => choose(weekdays.includes(day) ? weekdays.filter(item => item !== day) : [...weekdays, day])}>
            {shortDays[day]}
          </button>)}
        </div>
        <div className="copy-day-shortcuts">
          {otherWorkDays.length > 1 && otherWorkDays.length < destinations.length && <button type="button" className="button button-quiet"
            onClick={() => choose(otherWorkDays)}>أيام العمل</button>}
          <button type="button" className="button button-quiet" onClick={() => choose(destinations)}>كل الأيام الأخرى</button>
        </div>
      </fieldset>
      <div className="copy-day-review" aria-live="polite">
        {checking && <p className="muted">جارٍ فحص الفترات…</p>}
        {!checking && result?.issue && <p className="error">{result.issue}</p>}
        {!checking && result && !result.issue && !result.changed && <p className="muted">الفترات موجودة في الأيام المختارة.</p>}
        {!checking && canSave && <p className="muted">ستُضاف الفترات إلى جدول الأيام المختارة.</p>}
        {laterStarts.length > 0 && <p className="muted">بعد الترتيب الخاص، تبدأ النسخ في {laterStarts.join('، ')}.</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}
