import { useId } from 'react';
import { CalendarDays, Clock3, LockKeyhole } from 'lucide-react';
import { clockLabel, weekday } from './schedule.mjs';
import { dateLabel, names, num } from './state.mjs';
import './period-editor.css';

const calendarTime = ({ start, end }) => `${clockLabel(start)}–${clockLabel(end)}`;

function atTimes(slot, bounds) {
  const start = Math.max(slot.start, bounds.start);
  const end = Math.min(slot.end, bounds.end);
  const length = bounds.end - bounds.start;
  return { '--relative-top': `${(start - bounds.start) / length * 100}%`, '--relative-size': `${(end - start) / length * 100}%` };
}

function PreviewEvent({ entry, bounds, date, pick }) {
  const accessible = `${entry.title}، ${dateLabel(date)}، ${calendarTime(entry)}`;
  const style = atTimes(entry, bounds);
  const className = 'relative-calendar-event';
  const icon = entry.kind === 'prayer' ? <LockKeyhole size={11} aria-hidden="true" /> : null;
  const label = <span>{icon}<span dir="auto">{entry.title}</span></span>;
  if (!entry.link) return <div className={className} data-kind={entry.kind} style={style} title={accessible}>{label}</div>;
  return <button type="button" className={className} data-kind={entry.kind} style={style} title={accessible} aria-label={accessible}
    onClick={() => pick(date, entry)}>{label}</button>;
}

export function PeriodWeekPreview({ rows, selectedDate, chooseDate, pick, mark, startAt, reference }) {
  const heading = useId();
  const active = rows.find(row => row.date === selectedDate) ?? rows[0];
  if (!active) return null;
  return <section className="relative-calendar" aria-labelledby={heading}>
    <div className="relative-calendar-heading"><h3 id={heading}><CalendarDays size={16} aria-hidden="true" />الحجوزات</h3>
      <span>{dateLabel(active.date, true)}</span></div>
    <div className="relative-calendar-scroll" role="region" aria-label="معاينة حجوزات الأيام" tabIndex={0}>
      <div className="relative-calendar-week" style={{ '--relative-columns': rows.length }}>
        {rows.map(({ date, bounds, entries, proposal, problem }) => <div key={date} className="relative-calendar-day" data-selected={active.date === date || undefined}>
          <button type="button" aria-pressed={active.date === date} className="relative-calendar-date" onClick={() => chooseDate(date)}>
            <span>{names[weekday(date)]}</span><strong>{num(Number(date.slice(-2)))}</strong>
            {problem && <span className="relative-calendar-warning" title="الحجز يحتاج تعديلًا" aria-label="الحجز يحتاج تعديلًا">!</span>}
          </button>
          {bounds && bounds.end > bounds.start ? <>
            <bdi className="relative-calendar-time" dir="ltr">{clockLabel(bounds.start)}</bdi>
            <div className="relative-calendar-track">
              <button type="button" className="relative-calendar-open" title="اختر بداية هنا" aria-label={`اختر بداية في ${dateLabel(date)}`}
                onClick={event => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const minute = event.detail && rect.height ? Math.round((event.clientY - rect.top) / rect.height * (bounds.end - bounds.start) / 5) * 5 : 0;
                  startAt(date, Math.min(bounds.end - 1, bounds.start + minute));
                }} />
              {entries.map(entry => <PreviewEvent key={`${entry.type}:${entry.id}:${entry.start}`} {...{ entry, bounds, date, pick }} />)}
              {proposal?.start < bounds.end && proposal?.end > bounds.start && <div className="relative-calendar-proposal" data-problem={Boolean(problem) || undefined}
                style={atTimes(proposal, bounds)} aria-hidden="true" />}
            </div>
            <bdi className="relative-calendar-time" dir="ltr">{clockLabel(bounds.end)}</bdi>
          </> : <div className="relative-calendar-unavailable">{bounds?.skipped ? 'لا مساحة' : 'الوقت غير متاح'}</div>}
        </div>)}
      </div>
    </div>
    {!!active.entries.length && <div className="relative-calendar-list" aria-label={`الحجوزات في ${names[weekday(active.date)]}`}>
      {active.entries.map(item => {
        const current = mark?.id === item.id && mark.type === item.type && mark.start === item.start && mark.date === active.date;
        const label = <><span dir="auto">{item.title}</span><bdi dir="ltr"><Clock3 size={12} aria-hidden="true" /> {calendarTime(item)}</bdi></>;
        return item.link ? <button key={`${item.type}:${item.id}:${item.start}`} type="button" aria-pressed={current} onClick={() => pick(active.date, item)}>{label}</button>
          : <div key={`${item.type}:${item.id}:${item.start}`}>{label}</div>;
      })}
    </div>}
    {reference}
  </section>;
}
