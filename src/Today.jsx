import { useState } from 'react';
import { CalendarPlus, Clock3, LayoutGrid, RefreshCw } from 'lucide-react';
import { ActionIcon, Field, IconButton, Sheet } from './components.jsx';
import { CatchUpSheet } from './AgendaTaskActions.jsx';
import { catchUpFor, todayCatchUp } from './catch-up.mjs';
import { clockLabel } from './schedule.mjs';
import { dateLabel, mins, num, prayerNames } from './state.mjs';
import { deadlineRiskFor, nextAgendaBooking, reflectionFor } from './today-flow.mjs';
import { deadlineWarningCopy } from './reminders.mjs';
import { upcomingPrayer } from './prayer-context.mjs';
import { TaskyDate } from './TaskyNavigation.jsx';
import { worshipMeals } from './worship.mjs';
import './today.css';

export function HomeMetadata({ state, plan, today, now, locationControl, pinWidget, widgetLabel, openWeekSetup,
  date = today, view = 'day', stepDate }) {
  const location = state.settings.overrides[today]?.location ?? state.settings.location;
  const upcoming = upcomingPrayer(plan, now);
  return <div className="home-metadata">
    <header className="today-heading" aria-label="التاريخ والموقع والصلاة القادمة">
      <div className="today-meta">
        {pinWidget && <IconButton title={widgetLabel} className="icon-button today-utility today-widget" onClick={pinWidget}>
          <LayoutGrid size={18} aria-hidden="true" /></IconButton>}
        <TaskyDate date={date} view={view} weekStart={state.settings.weekStart} step={stepDate} />
        <div className="today-location">
          {openWeekSetup ? <button className="today-location-title" type="button" dir="auto" title={location?.title}
            aria-label="المدينة وأيام العمل" aria-haspopup="dialog" onClick={openWeekSetup}>{location?.title ?? 'اختر المدينة'}</button> :
            <span dir="auto" title={location?.title}>{location?.title ?? 'الموقع'}</span>}
          <IconButton title="حدّث الموقع ومواقيت الصلاة" className="icon-button today-utility today-location-refresh" onClick={locationControl.refresh}
            disabled={locationControl.pending}><RefreshCw size={17} aria-hidden="true" /></IconButton>
        </div>
        <span className="today-next-prayer">
          <span className="visually-hidden">{upcoming ? 'الصلاة القادمة ' : 'مواقيت الصلاة غير متاحة'}</span>
          {upcoming ? <><span>{prayerNames[upcoming.key]}</span><bdi dir="ltr" className="mono">{clockLabel(upcoming.minute)}</bdi></> :
            <span aria-hidden="true">—</span>}
        </span>
      </div>
    </header>
    {(locationControl.pending || locationControl.error) && <p className="today-location-status" role="status">
      {locationControl.pending ? 'جارٍ تحديث الموقع…' : locationControl.error}</p>}
  </div>;
}

export function AgendaDeadlineRisk({ state, plan, today, editTask, withoutTime }) {
  const risk = deadlineRiskFor(state, plan, today);
  if (!risk) return null;
  const warning = deadlineWarningCopy(risk);
  if (!warning && withoutTime.some(row => row.task.id === risk.task.id && row.occurrenceDay === risk.day)) return null;
  return <button type="button" className="line-button agenda-deadline" onClick={() => editTask(risk.task, risk.day)}>
    <Clock3 size={17} aria-hidden="true" /><span><strong dir="auto">{risk.task.title}</strong>
      <small>{warning?.detail ?? `${risk.due < today ? 'تجاوزت موعدها' : `الموعد ${dateLabel(risk.due, true)}`} · ${mins(risk.shortfall)} بدون وقت`}</small></span>
    <ActionIcon action="edit" />
  </button>;
}

export function AgendaCatchUp({ state, plan, move, now, openTask }) {
  const [origin, setOrigin] = useState(null);
  const item = todayCatchUp(state, plan);
  const opened = origin && catchUpFor(state.tasks.find(task => task.id === origin.taskId), origin.occurrenceDay, plan);
  const next = !item && openTask && nextAgendaBooking(state, plan, plan.today, now);
  return <>
    {item && <button type="button" className="line-button agenda-catch-up" aria-haspopup="dialog"
      onClick={() => setOrigin({ taskId: item.task.id, occurrenceDay: item.occurrenceDay })}>
      <CalendarPlus size={18} aria-hidden="true" /><span><strong>تدارك الوقت</strong>
        <small><bdi>{item.task.title}</bdi> · {mins(item.remaining)} متبقية</small></span>
      <ActionIcon action="edit" />
    </button>}
    {next && <button type="button" className="line-button agenda-catch-up" aria-haspopup="dialog"
      onClick={() => openTask(next.task, next.booking)}>
      <Clock3 size={18} aria-hidden="true" /><span><strong>{next.underway ? 'الآن في الأجندة' : 'الحجز القادم'}</strong>
        <small><bdi>{next.task.title}</bdi> · <bdi dir="ltr">{clockLabel(next.booking.start)}–{next.booking.end === 1440 ? '24:00' : clockLabel(next.booking.end)}</bdi>{next.fixed ? ' · مثبّت' : ''}</small></span>
      <ActionIcon action="open" />
    </button>}
    {origin && <CatchUpSheet item={opened} state={state} plan={plan} close={() => setOrigin(null)}
      move={candidate => { setOrigin(null); move(candidate); }} />}
  </>;
}

export function Muhasaba({ state, plan, today, close, save, meals, logMeal }) {
  const open = meals && !meals.closed;
  const view = reflectionFor(state, plan, today);
  const existing = state.reflections?.[today];
  const [notes, setNotes] = useState(() => ({ good: '', yesterday: '', today: '', tomorrow: '', ...existing }));
  // The muhasaba asks for both sides of yesterday: what went well (to thank Allah and keep) and what fell short (to repent and mend).
  const worked = view.worked.map(task => `${task.title}${task.minutes ? `، ${mins(task.minutes)}` : ''}`);
  const fields = [
    ['good', 'ما أحسنت فيه أمس', worked, 'ما الذي أحسنت فيه؟ احمد الله عليه وثبّته.'],
    ['yesterday', 'ما قصّرت فيه أمس', [], 'ما الذي قصّرت فيه؟ تب منه، وما الذي تتداركه؟'],
    ['today', 'اليوم', view.today.map(task => task.taskTitle), 'ما الذي تستخير فيه أو تنويه اليوم؟'],
  ];
  return <Sheet title="المحاسبة" close={close}><form className="stack muhasaba" onSubmit={event => { event.preventDefault(); save(notes); }}>
    <span className="eyebrow">{dateLabel(today)}</span>
    {fields.map(([key, title, titles, question]) => <section className="muhasaba-day" key={key}>
      <h3>{title}</h3>{titles.length ? <ul>{titles.slice(0, 4).map((title, index) => <li key={index}>{title}</li>)}</ul> :
        key !== 'yesterday' && <p className="muted">{key === 'good' ? 'لا يوجد إنجاز مسجّل.' : 'لا توجد مهام محجوزة.'}</p>}
      {titles.length > 4 && <p className="muted">و{num(titles.length - 4)} أخرى</p>}
      <Field label={question}><textarea rows="2" maxLength="500" value={notes[key]} onChange={event => setNotes({ ...notes, [key]: event.target.value })} /></Field>
    </section>)}
    {open && <div className="notice muhasaba-meals" role="alert">
      <p>لا يُغلق اليوم قبل تسجيل {meals.fasting ? 'السحور والإفطار' : 'وجباته'}. الباقي: {meals.missing.map(slot => worshipMeals[slot] ?? slot).join('، ')}.</p>
      {logMeal && <button type="button" className="button button-quiet fit" onClick={logMeal}><ActionIcon action="edit" />سجّل الوجبة</button>}
    </div>}
    <button type="submit" className="button button-primary" disabled={open}><ActionIcon action="save" />{existing ? 'حفظ المراجعة' : 'أتممت المحاسبة'}</button>
  </form></Sheet>;
}
