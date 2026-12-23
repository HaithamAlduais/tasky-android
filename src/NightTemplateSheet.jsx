import { useState } from 'react';
import { Sheet } from './components.jsx';
import { changeNightTemplate } from './night-template.mjs';
import { clockLabel, nightSixthsBoundaries } from './schedule.mjs';
import { validTaskDate } from './task-links.mjs';

export function NightTemplateSheet({ state, today, now, close, update }) {
  const [issue, setIssue] = useState('');
  const active = validTaskDate(state.settings.nightSixthsFrom);
  const bounds = nightSixthsBoundaries(today, state.settings);
  const rows = bounds && [
    ['العلاقات والراحة', '٣ أسداس', bounds.sunset, bounds.midpoint],
    ['النوم', 'سُدسان', bounds.midpoint, bounds.lastSixth],
    ['القيام والمحاسبة', 'سُدس', bounds.lastSixth, bounds.dawn],
  ];

  function toggle() {
    setIssue('');
    try { update(current => changeNightTemplate(current, !active, now)); }
    catch (problem) { setIssue(problem.message || 'تعذّر حفظ قالب الليل.'); }
  }

  return <Sheet title="قالب الليل" close={close}>
    <div className="stack">
      {rows ? <div className="rows" aria-label="تقسيم الليلة من المغرب إلى الفجر التالي">
        {rows.map(([title, fraction, start, end]) => <div key={title} className="line-button">
          <span><strong>{title}</strong><small>{fraction}</small></span>
          <bdi dir="ltr" className="mono">{clockLabel(start)}–{clockLabel(end)}</bdi>
        </div>)}
      </div> : <p className="muted">اختر المدينة لحساب أوقات الليلة.</p>}
      <p className="muted">تظهر الصلاة في أوقاتها المحمية داخل التقسيم. يمكنك إضافة مهمة يدويًا في وقت العلاقات.</p>
      <button type="button" className="button button-primary" disabled={!bounds && !active} onClick={toggle}>
        {active ? 'أوقف قالب الليل' : 'فعّل قالب الليل من مغرب اليوم'}
      </button>
      {issue && <p role="alert" className="error">{issue}</p>}
    </div>
  </Sheet>;
}
