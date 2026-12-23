import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Flag, ListTodo, Tag, Target } from 'lucide-react';
import { hijriLabel, hijriMonthsLabel, monthCalendarLabel, monthCalendarRange } from './calendar-dates.mjs';
import { shiftDate, weekStartFor } from './schedule.mjs';
import { dateLabel, num } from './state.mjs';
import './tasky-navigation.css';

const views = [['day', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر']];
const groups = [['goals', 'الهدف', Target], ['priority', 'الأولوية', Flag], ['category', 'الفئة', Tag]];
const shortDate = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = date => shortDate.format(new Date(`${date}T12:00:00Z`));

export function TaskyNavigation({ mode, setMode, view, setView }) {
  const calendar = mode === 'period';
  return <div className="tasky-nav">
    <div className="tasky-nav-pill tasky-workspaces" role="group" aria-label="مساحة العمل">
      <button type="button" aria-label="التقويم" title="التقويم" aria-pressed={calendar} onClick={() => setMode('period')}>
        <CalendarDays size={18} aria-hidden="true" />
      </button>
      <button type="button" aria-label="المهام" title="المهام" aria-pressed={!calendar} onClick={() => calendar && setMode('goals')}>
        <ListTodo size={18} aria-hidden="true" />
      </button>
    </div>
    {calendar ? <div className="tasky-nav-pill tasky-views agenda-scope-switch" role="group" aria-label="نطاق التقويم">
      {views.map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}>{label}</button>)}
    </div> : <div className="tasky-nav-pill tasky-task-groups agenda-grouping" role="group" aria-label="ترتيب المهام">
      {groups.map(([value, label, Icon]) => <button key={value} type="button" aria-label={label} title={label} aria-pressed={mode === value}
        onClick={() => setMode(value)}><Icon size={17} aria-hidden="true" /></button>)}
    </div>}
  </div>;
}

function dateText(date, view, weekStart) {
  if (view === 'month') {
    const { first, last } = monthCalendarRange(date, weekStart);
    const gregorian = monthCalendarLabel(date);
    return { gregorian, full: gregorian, hijri: hijriMonthsLabel(first, last) };
  }
  if (view === 'week') {
    const start = weekStartFor(date, weekStart);
    const end = shiftDate(start, 6);
    const from = start.slice(0, 7) === end.slice(0, 7) ? num(Number(start.slice(-2))) : shortDay(start);
    const gregorian = `${from} – ${shortDay(end)}`;
    return { gregorian, full: `الأسبوع من ${dateLabel(start, true)} إلى ${dateLabel(end, true)}`,
      hijri: `${hijriLabel(start, true)} – ${hijriLabel(end, true)}` };
  }
  return { gregorian: shortDay(date), full: dateLabel(date, true), hijri: hijriLabel(date, true) };
}

export function TaskyDate({ date, view, weekStart, step }) {
  const [hijri, setHijri] = useState(false);
  const button = useRef(null);
  const gesture = useRef(null);
  const suppressClick = useRef(false);
  const stepRef = useRef(step);
  stepRef.current = step;
  const text = dateText(date, view, weekStart);

  useEffect(() => {
    const element = button.current;
    let sum = 0;
    let last = 0;
    let lock = 0;
    const wheel = event => {
      if (event.ctrlKey || (!event.deltaX && !event.deltaY)) return;
      event.preventDefault();
      const now = performance.now();
      if (now < lock) return;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
      if (now - last > 200) sum = 0;
      last = now;
      sum += (horizontal ? event.deltaX || event.deltaY : event.deltaY) * (event.deltaMode ? 20 : 1);
      if (Math.abs(sum) < 24) return;
      if (horizontal) stepRef.current?.(Math.sign(sum));
      else setHijri(sum > 0);
      sum = 0;
      lock = now + 350;
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  return <button ref={button} type="button" className="today-date tasky-date" title={hijri ? text.hijri : text.full}
    aria-label={hijri && text.hijri ? text.hijri : text.full} aria-live="polite" data-hijri={hijri || undefined}
    aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown PageUp PageDown" data-help="tasky-date"
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      suppressClick.current = false;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }} onPointerCancel={() => { gesture.current = null; }} onPointerUp={event => {
      const start = gesture.current;
      if (start?.id !== event.pointerId) return;
      gesture.current = null;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      if (Math.max(Math.abs(x), Math.abs(y)) < 24) return;
      suppressClick.current = true;
      if (Math.abs(x) > Math.abs(y)) step?.(x < 0 ? 1 : -1);
      else setHijri(y < 0);
    }} onClick={event => {
      if (event.detail === 0 || !suppressClick.current) setHijri(value => !value);
      suppressClick.current = false;
    }} onKeyDown={event => {
      if (['ArrowLeft', 'PageDown', 'ArrowRight', 'PageUp'].includes(event.key)) {
        event.preventDefault();
        step?.(event.key === 'ArrowLeft' || event.key === 'PageDown' ? 1 : -1);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        setHijri(event.key === 'ArrowUp');
      }
    }}>
    <time key={hijri ? 'hijri' : 'gregorian'} dateTime={date}>{hijri && text.hijri ? text.hijri : text.gregorian}</time>
  </button>;
}
