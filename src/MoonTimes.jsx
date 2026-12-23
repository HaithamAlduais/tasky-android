import { useMemo, useState } from 'react';
import { Moon } from 'lucide-react';
import { Sheet } from './components.jsx';
import { hijriLabel } from './calendar-dates.mjs';
import { moonTimesForDay } from './moon-times.mjs';
import { dateLabel } from './state.mjs';
import './moon-times.css';

const visibilityLabels = { above: 'فوق الأفق طوال اليوم', below: 'تحت الأفق طوال اليوم' };

export function MoonTimes({ day, location, label = hijriLabel(day, true), className = '' }) {
  const [open, setOpen] = useState(false);
  const times = useMemo(() => open ? moonTimesForDay(day, location) : null, [day, location, open]);
  return <>
    <button type="button" className={`moon-times-trigger ${className}`} aria-haspopup="dialog" aria-expanded={open}
      aria-label={[`مواقيت القمر، ${dateLabel(day, true)}`, label].filter(Boolean).join('، ')} onClick={() => setOpen(true)}>
      <Moon size={13} aria-hidden="true" />{label && <span>{label}</span>}
    </button>
    {open && <Sheet title="مواقيت القمر" close={() => setOpen(false)} className="moon-times-sheet">
      <div className="moon-times-date">
        <time dateTime={day}>{dateLabel(day)}</time>
        {hijriLabel(day) && <span>{hijriLabel(day)}</span>}
        {location?.title && <bdi>{location.title}</bdi>}
      </div>
      {times ? <>
        <dl className="moon-times-values">
          <div><dt>طلوع القمر</dt><dd>{times.riseLabel ? <bdi dir="ltr">{times.riseLabel}</bdi> : 'لا طلوع'}</dd></div>
          <div><dt>غروب القمر</dt><dd>{times.setLabel ? <bdi dir="ltr">{times.setLabel}</bdi> : 'لا غروب'}</dd></div>
        </dl>
        {times.visibility && <p className="muted">{visibilityLabels[times.visibility]}</p>}
      </> : <p className="muted">{location ? 'مواقيت القمر غير متاحة لهذا اليوم.' : 'حدّد المدينة لعرض مواقيت القمر.'}</p>}
    </Sheet>}
  </>;
}
