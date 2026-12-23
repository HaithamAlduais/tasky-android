import { CheckIcon, LockIcon, MoonIcon, PencilIcon, PlusIcon, BedIcon, ZapIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from '@/components/ui/item';
import { Progress, ProgressLabel } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { clockLabel, protectedWorshipBlock, shiftDate, weekStartFor, weekday } from './schedule.mjs';
import { mins, num } from './state.mjs';
import { calendarDayContents, defaultsForGap, minuteAt, quranNote, urgentStart } from './WeekCalendar.jsx';

const clock = minute => (minute >= 1440 ? '24:00' : clockLabel(minute));
const range = (start, end) => `${clock(start)} – ${clock(end)}`;
const shortNames = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const isSleep = block => block.kind === 'sleep' || block.nightPhase === 'sleep';
const tone = block => block.workPeriod ? 'bg-work' : block.nightPhase === 'relationships' ? 'bg-rest' : block.kind === 'habit' ? 'bg-habit' : 'bg-muted-foreground/40';
const freeTitle = block => (block.workPeriod || block.nightPhase === 'relationships') ? `وقت فارغ · ${block.title}` : 'وقت فارغ';

function bookingDone(task, booking) {
  if (!task) return false;
  if (!booking.occurrenceDay) return Boolean(task.completed);
  const instance = task.occurrenceProgress?.[booking.occurrenceDay];
  return (instance?.doneMinutes ?? 0) >= (instance?.estimateMinutes ?? task.minutes ?? Infinity);
}

/** Rows of one day, in time order, grouped under the named period they fall in. */
export function dayRows(day, categories, earliest) {
  const { periods, bookings, periodForBooking } = calendarDayContents(day, categories, earliest);
  const rows = [];
  for (const { block, reserved, gaps } of periods) {
    if (reserved) rows.push({ type: 'prayer', start: block.start, end: block.end, block });
    else if (isSleep(block)) { if (block.start > 0) rows.push({ type: 'sleep', start: block.start, end: block.end, block }); }
    else if (!block.general) rows.push({ type: 'header', start: block.start, end: block.end, block, gaps });
    for (const gap of gaps) if (gap.slot.end - gap.slot.start >= 10) rows.push({ type: 'gap', start: gap.slot.start, end: gap.slot.end, block, gap });
  }
  for (const booking of bookings) rows.push({ type: 'booking', start: booking.start, end: booking.end, booking, block: periodForBooking.get(booking) });
  const order = { header: 0, prayer: 1, booking: 2, gap: 3, sleep: 4 };
  rows.sort((a, b) => a.start - b.start || order[a.type] - order[b.type]);
  const groups = [];
  let current = null;
  for (const row of rows) {
    if (row.type === 'header') { current = { header: row, rows: [] }; groups.push(current); continue; }
    if (!current || (current.header && row.start >= current.header.end)) { current = { header: null, rows: [] }; groups.push(current); }
    current.rows.push(row);
  }
  return groups.filter(group => group.rows.length || group.header);
}

// The sky over the day: night, dawn, day, afternoon, dusk, from the day's own prayer times.
const skyTone = { night: 'bg-sky-night text-white', dawn: 'bg-sky-dawn text-white', day: 'bg-sky-day text-[#10283a]',
  afternoon: 'bg-sky-afternoon text-[#2e2108]', dusk: 'bg-sky-dusk text-white' };
const skyEdge = { night: 'border-sky-night', dawn: 'border-sky-dawn', day: 'border-sky-day', afternoon: 'border-sky-afternoon', dusk: 'border-sky-dusk' };
export function skyAt(day, minute) {
  const p = day?.prayers ?? {};
  const fajr = p.fajr ?? 300, sunrise = p.sunrise ?? fajr + 80, asr = p.asr ?? 930, maghrib = p.maghrib ?? 1050, isha = p.isha ?? 1140;
  if (minute < fajr || minute >= isha) return 'night';
  if (minute < sunrise) return 'dawn';
  if (minute < asr) return 'day';
  if (minute < maghrib - 30) return 'afternoon';
  return 'dusk';
}

function WeekDays({ selected, today, weekStart, plan, select }) {
  const start = weekStartFor(selected, weekStart);
  const days = Array.from({ length: 7 }, (_, index) => shiftDate(start, index));
  return <ToggleGroup value={[selected]} onValueChange={value => value[0] && select(value[0])} className="w-full" aria-label="أيام الأسبوع">
    {days.map(date => {
      const load = plan.days.find(day => day.date === date)?.bookings?.length ?? 0;
      return <ToggleGroupItem key={date} value={date} aria-label={`${shortNames[weekday(date)]} ${num(Number(date.slice(-2)))}`}
        className="relative h-auto flex-1 flex-col gap-0.5 rounded-none border-b-2 border-transparent px-0 pt-1 pb-2 text-muted-foreground hover:bg-transparent data-[pressed]:border-primary data-[pressed]:bg-transparent data-[pressed]:text-foreground">
        <span className="text-[11px]">{shortNames[weekday(date)]}</span>
        <span className="text-lg font-semibold tabular-nums">{num(Number(date.slice(-2)))}</span>
        <span className="flex h-1 gap-0.5">
          {date === today ? <span className="size-1 rounded-full bg-now" /> :
            Array.from({ length: Math.min(load, 3) }, (_, i) => <span key={i} className="size-1 rounded-full bg-current opacity-50" />)}
        </span>
      </ToggleGroupItem>;
    })}
  </ToggleGroup>;
}

const rowTitle = row => row.type === 'booking' ? row.booking.taskTitle || 'مهمة' : row.type === 'gap' ? 'وقت فارغ' : row.block?.title ?? '';

// The one loud element: the current moment, painted in the colour of the sky outside.
function SkyBand({ sky, row, next, minute, open }) {
  const elapsed = Math.min(100, Math.max(0, ((minute - row.start) / Math.max(1, row.end - row.start)) * 100));
  const Title = open ? 'button' : 'span';
  return <section className={cn('relative overflow-hidden rounded-2xl px-5 pt-5 pb-4', skyTone[sky])} aria-label="الآن">
    <Title {...(open && { type: 'button', onClick: open })} className="block text-start text-3xl leading-tight font-bold text-balance">{rowTitle(row)}</Title>
    {row.type === 'booking' && row.block && !row.block.general && <p className="mt-1 text-sm opacity-80">في {row.block.title}</p>}
    <div className="mt-5 flex items-baseline justify-between gap-3 text-sm">
      <span>باقي {mins(row.end - minute)}</span>
      <bdi dir="ltr" className="tabular-nums opacity-80">{range(row.start, row.end)}</bdi>
    </div>
    <div className="mt-2 h-1 overflow-hidden rounded-full bg-current/20" role="progressbar" aria-valuenow={Math.round(elapsed)} aria-valuemin={0} aria-valuemax={100} aria-label="مضى من الوقت">
      <div className="h-full rounded-full bg-now" style={{ inlineSize: `${elapsed}%` }} />
    </div>
    {next && <p className="mt-4 text-sm opacity-90">بعده {rowTitle(next)} الساعة <bdi dir="ltr" className="tabular-nums">{clock(next.start)}</bdi></p>}
  </section>;
}

function Totals({ groups }) {
  const rows = groups.flatMap(group => group.rows);
  const bookings = rows.filter(row => row.type === 'booking');
  const booked = bookings.reduce((sum, row) => sum + row.end - row.start, 0);
  const free = rows.filter(row => row.type === 'gap').reduce((sum, row) => sum + row.end - row.start, 0);
  return <p className="text-sm text-muted-foreground">
    {bookings.length ? `${num(bookings.length)} مهام في ${mins(booked)}` : 'لا مهام محجوزة'}، ووقت فارغ {mins(free)}
  </p>;
}

function Row({ row, day, task, now, openBooking, toggle, addTask, openPeriod }) {
  const time = <bdi dir="ltr" className="w-12 shrink-0 pt-0.5 text-sm tabular-nums text-muted-foreground">{clock(row.start)}</bdi>;
  if (row.type === 'gap') return <div className="flex items-center gap-3 py-2">
    {time}
    <span className="flex-1 text-sm text-muted-foreground">وقت فارغ، {mins(row.end - row.start)}</span>
    {addTask && <Button variant="ghost" size="sm" className="text-primary" onClick={() => addTask(defaultsForGap(day, row.block, row.gap))}><PlusIcon data-icon="inline-start" />أضف</Button>}
  </div>;
  if (row.type === 'prayer') return <button type="button" onClick={() => openPeriod?.(row.block)} className="flex w-full items-start gap-3 py-3 text-start">
    {time}
    <span className="flex flex-1 flex-col">
      <span className="font-semibold text-prayer">{row.block.title}</span>
      <span className="text-sm text-muted-foreground">{quranNote(row.block) ?? `حتى ${clock(row.end)}`}</span>
    </span>
  </button>;
  if (row.type === 'sleep') return <div className="flex items-center gap-3 py-3 text-muted-foreground">
    {time}<BedIcon className="size-4" aria-hidden="true" /><span className="text-sm">{row.block.title || 'النوم'} حتى <bdi dir="ltr">{clock(row.end)}</bdi></span>
  </div>;
  const { booking } = row;
  const done = bookingDone(task, booking);
  const current = now >= row.start && now < row.end;
  return <div className={cn('flex items-start gap-3 py-3', current && '-mx-2 rounded-lg bg-now/12 px-2')}>
    {time}
    <button type="button" className="flex flex-1 flex-col text-start" onClick={() => openBooking(booking)}>
      <span className={cn('font-medium', done && 'text-muted-foreground line-through', booking.urgent && !done && 'text-destructive')} dir="auto">{booking.taskTitle || 'مهمة محجوزة'}</span>
      <span className="text-sm text-muted-foreground">{mins(row.end - row.start)}</span>
    </button>
    {task && toggle && <Checkbox checked={done} onCheckedChange={() => toggle(task, booking.occurrenceDay)} className="mt-0.5 size-5 rounded-full"
      aria-label={`${done ? 'أعد فتح' : 'أنجز'} ${booking.taskTitle}`} />}
  </div>;
}

export function DayAgenda({ tools, date, today, now, plan, state, taskById, openBooking, toggle, addTask, openPeriodActions, loggable, select }) {
  const day = plan.days.find(item => item.date === date);
  let minute;
  try { minute = minuteAt(now, day?.timeZone); } catch { minute = minuteAt(now, undefined); }
  const groups = day ? dayRows(day, state.categories, addTask ? urgentStart(day, today, now) : 1440) : [];
  const flat = groups.flatMap(group => group.rows).filter(row => row.type !== 'sleep');
  const isToday = date === today;
  const headers = groups.map(group => group.header).filter(Boolean);
  const currentRow = isToday ? flat.find(row => row.start <= minute && minute < row.end && row.type !== 'gap')
    ?? headers.find(row => row.start <= minute && minute < row.end) ?? flat.find(row => row.start <= minute && minute < row.end) : null;
  const next = isToday ? [...flat, ...headers].filter(row => row.start > minute && row.type !== 'gap').sort((a, b) => a.start - b.start)[0] : null;
  const openPeriod = block => openPeriodActions?.(block, date, []);

  return <div className="flex flex-col gap-5">
    <WeekDays selected={date} today={today} weekStart={state.settings.weekStart} plan={plan} select={select} />
    {currentRow && <SkyBand sky={skyAt(day, minute)} row={currentRow} next={next} minute={minute}
      open={currentRow.type === 'booking' ? () => openBooking(currentRow.booking) : undefined} />}
    <div className="flex items-center justify-between gap-3">
      {day ? <Totals groups={groups} /> : <p className="text-sm text-muted-foreground">لا يوجد جدول لهذا اليوم.</p>}
      {tools}
    </div>
    {groups.map(group => {
      const header = group.header?.block;
      const start = group.header?.start ?? group.rows[0]?.start ?? 0;
      const editable = header && openPeriodActions && (loggable?.(header) || !protectedWorshipBlock(header));
      const act = () => openPeriodActions(header, date, (group.header.gaps ?? []).map(gap => defaultsForGap(day, header, gap)));
      return <section key={`${header?.id ?? 'free'}:${start}`} className={cn('border-s-4 ps-3', skyEdge[skyAt(day, start)])}>
        {header && <div className="flex items-center justify-between gap-2 pb-1">
          <div className="flex flex-col">
            <h3 className="text-base font-semibold">{header.title}</h3>
            <bdi dir="ltr" className="self-start text-xs tabular-nums text-muted-foreground">{range(header.start, header.end)}</bdi>
          </div>
          {editable && <Button variant="outline" size="sm" onClick={act}>
            {loggable?.(header) ? <><CheckIcon data-icon="inline-start" />سجّل</> : <><PencilIcon data-icon="inline-start" />عدّل</>}
          </Button>}
        </div>}
        {group.rows.length > 0 && <div className="divide-y divide-border">
          {group.rows.map(row => <Row key={`${row.type}:${row.start}:${row.booking?.taskId ?? row.block?.id ?? ''}`}
            row={row} day={day} task={row.booking && taskById.get(row.booking.taskId)} now={isToday ? minute : -1}
            openBooking={openBooking} toggle={toggle} addTask={addTask} openPeriod={openPeriod} />)}
        </div>}
      </section>;
    })}
  </div>;
}

/** Deadlines by date: goals, milestones and one-off tasks. */
export function deadlinesByDate(goals = [], tasks = []) {
  const map = new Map();
  const add = (due, title) => { if (!due || !title) return; if (!map.has(due)) map.set(due, []); map.get(due).push(title); };
  for (const goal of goals) { add(goal.due, goal.title); for (const milestone of goal.milestones ?? []) add(milestone.due, milestone.title); }
  for (const task of tasks) if (!task.completed && !task.completedDay && !task.repeat?.days?.length) add(task.due, task.title);
  return map;
}

/** The week as a list: one row per day with its load, its tasks and any deadline; a tap opens the day. */
export function WeekAgenda({ tools, days, today, plan, state, select }) {
  const deadlines = deadlinesByDate(state.goals, state.tasks);
  const summary = days.map(date => {
    const day = plan.days.find(item => item.date === date);
    const rows = day ? dayRows(day, state.categories, 0).flatMap(group => group.rows) : [];
    const bookings = rows.filter(row => row.type === 'booking');
    const booked = bookings.reduce((sum, row) => sum + row.end - row.start, 0);
    const free = rows.filter(row => row.type === 'gap').reduce((sum, row) => sum + row.end - row.start, 0);
    const titles = [...new Set(bookings.map(row => row.booking.taskTitle).filter(Boolean))];
    return { date, booked, free, titles, deadlines: deadlines.get(date) ?? [], load: booked + free ? Math.round((booked / (booked + free)) * 100) : 0 };
  });
  const totalBooked = summary.reduce((sum, day) => sum + day.booked, 0);
  const totalTasks = summary.reduce((sum, day) => sum + day.titles.length, 0);
  const totalDeadlines = summary.reduce((sum, day) => sum + day.deadlines.length, 0);
  return <div className="flex flex-col gap-3">
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">{totalTasks ? `${num(totalTasks)} مهام في ${mins(totalBooked)}` : 'لا مهام محجوزة هذا الأسبوع'}{totalDeadlines > 0 && `، و${num(totalDeadlines)} موعد نهائي`}</p>
      {tools}
    </div>
    <div className="divide-y divide-border border-y border-border">
      {summary.map(day => {
        const isToday = day.date === today;
        return <button key={day.date} type="button" onClick={() => select(day.date)} className="flex w-full items-center gap-4 py-3 text-start hover:bg-muted/40">
          <span className="flex w-10 shrink-0 flex-col items-center">
            <span className={cn('text-xs', isToday ? 'text-foreground' : 'text-muted-foreground')}>{shortNames[weekday(day.date)]}</span>
            <span className={cn('text-2xl leading-tight tabular-nums', isToday ? 'font-bold' : 'font-medium')}>{num(Number(day.date.slice(-2)))}</span>
            {isToday && <span className="size-1 rounded-full bg-now" aria-label="اليوم" />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate font-medium" dir="auto">{day.titles.length ? day.titles.slice(0, 2).join('، ') + (day.titles.length > 2 ? ` و${num(day.titles.length - 2)} غيرها` : '') : 'لا مهام محجوزة'}</span>
            {day.deadlines.length > 0 && <span className="truncate text-sm text-destructive">آخر موعد: {day.deadlines[0]}</span>}
            <span className="h-1 w-full overflow-hidden rounded-full bg-muted" aria-label={`مشغول ${num(day.load)}٪`}>
              <span className="block h-full rounded-full bg-primary" style={{ inlineSize: `${day.load}%` }} />
            </span>
          </span>
          <span className="w-12 shrink-0 text-end text-sm tabular-nums text-muted-foreground">{day.booked ? mins(day.booked) : ''}</span>
        </button>;
      })}
    </div>
  </div>;
}
