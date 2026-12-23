import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Ellipsis, Moon } from 'lucide-react';
import { IconButton } from './components.jsx';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item';
import { cn } from '@/lib/utils';
import { MoonTimes } from './MoonTimes.jsx';
import { hijriLabel, hijriMonthsLabel, lunarDate, monthCalendarLabel, monthCalendarRange, shiftMonth } from './calendar-dates.mjs';
import { clockLabel, shiftDate, weekday } from './schedule.mjs';
import { dateLabel, names, num, prayerNames } from './state.mjs';
import './month-calendar.css';

const shortWeekdays = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];
const dayStep = { ArrowLeft: 1, ArrowRight: -1, ArrowUp: -7, ArrowDown: 7 };
const previewLimit = 2;

function monthMarkers(goals, tasks) {
  const markers = new Map();
  function add(due, title, type) {
    if (!due || !title) return;
    if (!markers.has(due)) markers.set(due, []);
    markers.get(due).push({ title, type });
  }
  for (const goal of goals) {
    add(goal.due, goal.title, 'للهدف');
    for (const milestone of goal.milestones ?? []) add(milestone.due, milestone.title, 'للمرحلة');
  }
  for (const task of tasks) {
    if (!task.completed && !task.completedDay && !task.repeat?.days?.length) add(task.due, task.title, 'للمهمة');
  }
  return markers;
}

function uniqueBookings(day, taskById) {
  const tasks = new Map();
  for (const booking of day?.bookings ?? []) {
    const key = `${booking.taskId}:${booking.occurrenceDay ?? day.date}`;
    const task = taskById.get(String(booking.taskId));
    if (task && !tasks.has(key)) tasks.set(key, { key, task, booking });
  }
  return [...tasks.values()];
}

function MonthDay({ date, day, tasks, deadlines, outside, active, isToday, focusDay, select, moveFocus, setDayRef }) {
  const lunarText = hijriLabel(date);
  const count = tasks.length;
  const dhuhr = day?.prayers?.dhuhr;
  const prayer = Number.isFinite(dhuhr) ? `${prayerNames.dhuhr} ${clockLabel(dhuhr)}` : '';
  const accessibleName = [dateLabel(date), lunarText, count > 0 && `المهام المحجوزة ${num(count)}`, prayer,
    ...deadlines.map(item => `آخر موعد ${item.type} «${item.title}»`)].filter(Boolean).join('، ');
  return <div role="gridcell" className="flex">
    <Button type="button" ref={setDayRef} variant={active ? 'default' : 'ghost'} tabIndex={active ? 0 : -1} data-month-date={date}
      className={cn('h-12 w-full flex-col gap-1 px-0', outside && !active && 'text-muted-foreground/40', isToday && !active && 'ring-1 ring-primary')}
      aria-current={isToday ? 'date' : undefined} aria-pressed={active} aria-label={accessibleName}
      onFocus={() => focusDay(date)} onKeyDown={event => moveFocus(event, date)} onClick={() => select(date)}>
      <time className="text-sm font-semibold" dateTime={date}>{num(Number(date.slice(-2)))}</time>
      <span className="flex h-1.5 gap-0.5" aria-hidden="true">
        {deadlines.length > 0 ? <span className={cn('size-1.5 rounded-full', active ? 'bg-primary-foreground' : 'bg-destructive')} /> :
          Array.from({ length: Math.min(count, 3) }, (_, index) => <span key={index} className="size-1.5 rounded-full bg-current opacity-70" />)}
      </span>
    </Button>
  </div>;
}

function MonthDaySummary({ date, tasks, deadlines, openDay, openTask }) {
  const count = tasks.length + deadlines.length;
  return <section aria-label={dateLabel(date, true)} className="border-t border-border pt-4">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="text-xl font-bold">{names[weekday(date)]} {num(Number(date.slice(-2)))}</h3>
        <p className="text-sm text-muted-foreground">{hijriLabel(date)}</p>
      </div>
      <Button variant="outline" size="sm" onClick={() => openDay(date)}>افتح اليوم</Button>
    </div>
    {count === 0 ? <p className="mt-3 text-sm text-muted-foreground">لا شيء محجوز في هذا اليوم.</p> :
    <div className="mt-2 divide-y divide-border">
      {deadlines.map(item => <p key={`${item.type}:${item.title}`} className="py-2.5 text-sm text-destructive" dir="auto">آخر موعد {item.type}: {item.title}</p>)}
      {tasks.map(({ key, task, booking }) => <button key={key} type="button" aria-haspopup="dialog" onClick={() => openTask(task, booking.occurrenceDay, booking)}
        className="flex w-full items-center gap-3 py-2.5 text-start">
        <bdi dir="ltr" className="w-12 shrink-0 text-sm tabular-nums text-muted-foreground">{clockLabel(booking.start)}</bdi>
        <span className="flex-1 font-medium" dir="auto">{task.title}</span>
      </button>)}
    </div>}
  </section>;
}

export function MonthCalendar({ selected, today, plan, state, selectMonth, openDay, openTask,
  headingId = 'calendar-selected-date', compact = false, externalDate = false }) {
  const range = useMemo(() => monthCalendarRange(selected, state.settings.weekStart), [selected, state.settings.weekStart]);
  const taskById = useMemo(() => new Map(state.tasks.map(task => [String(task.id), task])), [state.tasks]);
  const deadlines = useMemo(() => monthMarkers(state.goals, state.tasks), [state.goals, state.tasks]);
  const dayByDate = useMemo(() => new Map(plan.days.map(day => [day.date, day])), [plan.days]);
  const daysRef = useRef(new Map());
  const pendingFocus = useRef(null);
  const [focus, setFocus] = useState({ month: range.first, day: selected });
  const activeDate = focus.month === range.first ? focus.day : selected;
  const label = monthCalendarLabel(selected);
  const lunarMonths = hijriMonthsLabel(range.first, range.last);
  const location = state.settings.overrides?.[activeDate]?.location ?? state.settings.location;
  const weeks = Array.from({ length: range.days.length / 7 }, (_, index) => range.days.slice(index * 7, index * 7 + 7));

  useLayoutEffect(() => {
    if (pendingFocus.current !== activeDate) return;
    pendingFocus.current = null;
    daysRef.current.get(activeDate)?.focus();
  }, [activeDate]);

  function moveFocus(event, date) {
    const index = range.days.indexOf(date) % 7;
    const { key } = event;
    const delta = key === 'Home' ? -index : key === 'End' ? 6 - index : dayStep[key];
    if (delta == null) return;
    event.preventDefault();
    if (!delta) return;
    const next = shiftDate(date, delta);
    const visible = range.days.includes(next);
    pendingFocus.current = next;
    setFocus({ month: visible ? range.first : `${next.slice(0, 7)}-01`, day: next });
    if (!visible) selectMonth(next);
  }

  return <section className="month-calendar" aria-label="تقويم الشهر" data-help="month-calendar">
    {!externalDate && <div className="month-calendar-toolbar">
      <div className="month-title-group">
        <h2 className="month-calendar-title" id={headingId} aria-live="polite">{label}</h2>
        {!compact ? <MoonTimes day={activeDate} location={location} className="month-lunar-range" /> :
          lunarMonths && <span className="month-lunar-range" title="التقويم الهجري حسب أم القرى">
          <Moon size={13} aria-hidden="true" /><span>{lunarMonths}</span>
        </span>}
      </div>
      {!compact && <div className="month-calendar-navigation">
        <button type="button" className="month-today" aria-label="هذا الشهر" onClick={() => {
          setFocus({ month: `${today.slice(0, 7)}-01`, day: today });
          selectMonth(today);
        }}><CalendarDays size={16} aria-hidden="true" /><span aria-hidden="true">هذا الشهر</span></button>
        <IconButton title="الشهر السابق" className="month-nav-arrow" onClick={() => selectMonth(shiftMonth(selected, -1))}>
          <ChevronRight size={18} aria-hidden="true" />
        </IconButton>
        <IconButton title="الشهر التالي" className="month-nav-arrow" onClick={() => selectMonth(shiftMonth(selected, 1))}>
          <ChevronLeft size={18} aria-hidden="true" />
        </IconButton>
      </div>}
    </div>}
    <div className="mb-4" role="grid" aria-labelledby={externalDate ? undefined : headingId} aria-label={externalDate ? label : undefined}>
      <div className="grid grid-cols-7 gap-1" role="row">
        {weeks[0].map(date => <div key={date} role="columnheader" aria-label={names[weekday(date)]} className="py-1 text-center text-[11px] text-muted-foreground">
          <span aria-hidden="true">{shortWeekdays[weekday(date)]}</span>
        </div>)}
      </div>
      {weeks.map(week => <div className="mt-1 grid grid-cols-7 gap-1" key={week[0]} role="row">
        {week.map(date => {
          const day = dayByDate.get(date);
          return <MonthDay key={date} date={date} day={day} tasks={uniqueBookings(day, taskById)} deadlines={deadlines.get(date) ?? []}
            outside={date < range.first || date > range.last} active={activeDate === date} isToday={date === today}
            focusDay={next => setFocus(current => current.month === range.first && current.day === next ? current : { month: range.first, day: next })}
            setDayRef={element => {
              if (element) daysRef.current.set(date, element);
              else daysRef.current.delete(date);
            }}
            select={next => { pendingFocus.current = next; setFocus({ month: range.first, day: next }); }} moveFocus={moveFocus} />;
        })}
      </div>)}
    </div>
    {!compact && <MonthDaySummary date={activeDate} tasks={uniqueBookings(dayByDate.get(activeDate), taskById)}
      deadlines={deadlines.get(activeDate) ?? []} openDay={openDay} openTask={openTask} />}
    <div className="mt-3 flex justify-center gap-4 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-foreground/70" />مهام</span>
      {deadlines.size > 0 && <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-destructive" />موعد نهائي</span>}
    </div>
  </section>;
}
