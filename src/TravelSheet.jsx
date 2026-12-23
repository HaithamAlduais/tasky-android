import { useState } from 'react';
import { ActionIcon, Field, Sheet } from './components.jsx';
import { cities, dateLabel } from './state.mjs';
import { endTravel, setTravel, travelDays } from './travel.mjs';

// Travel: light days, prayers by the city of travel; the app keeps booking what fits.
export function TravelSheet({ settings, today, close, save }) {
  const planned = travelDays(settings, today);
  const [from, setFrom] = useState(planned[0] ?? today);
  const [until, setUntil] = useState(planned.at(-1) ?? today);
  const [city, setCity] = useState(settings.overrides?.[planned[0]]?.location?.key ?? '');
  const [error, setError] = useState('');
  function submit(event) {
    event.preventDefault();
    try { setError(save(setTravel(endTravel(settings, today), { from, until, city })) ?? ''); } catch (problem) { setError(problem.message); }
  }
  return <Sheet title="السفر" close={close} onSubmit={submit}
    footer={<button type="submit" className="button button-primary"><ActionIcon action="save" />{planned.length ? 'حفظ السفر' : 'ابدأ السفر'}</button>}>
    <div className="stack">
      {planned.length > 0 && <p>مسافر من {dateLabel(planned[0], true)} إلى {dateLabel(planned.at(-1), true)}.</p>}
      <div className="task-field-pair">
        <Field label="يوم السفر"><input type="date" dir="ltr" min={today} value={from} onChange={event => { setFrom(event.target.value); setError(''); }} /></Field>
        <Field label="يوم العودة"><input type="date" dir="ltr" min={from} value={until} onChange={event => { setUntil(event.target.value); setError(''); }} /></Field>
      </div>
      <Field label="مدينة السفر"><select value={city} onChange={event => setCity(event.target.value)}>
        <option value="">نفس مدينتي</option>
        {cities.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></Field>
      <p className="muted">أيام السفر مخفّفة: لكل مهمة حدها الأدنى فقط، والصلوات بمواقيت مدينة السفر. أوقات الدين والنوم تبقى كما هي.</p>
      {planned.length > 0 && <button type="button" className="button button-quiet fit" onClick={() => setError(save(endTravel(settings, today)) ?? '')}>
        <ActionIcon action="close" />أنهِ السفر</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}
