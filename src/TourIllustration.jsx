
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, Check, LayoutGrid, Repeat, Target, Timer, Volume2 } from 'lucide-react';
import { CalendarDay, WeekStrip, WeekTimeGrid } from './WeekCalendar.jsx';
import { MonthCalendar } from './MonthCalendar.jsx';
import { hijriLabel } from './calendar-dates.mjs';
import { clockLabel } from './schedule.mjs';
import { dateLabel, mins } from './state.mjs';
import { tourDay, tourExample, tourNow } from './tour-demo.mjs';

const showBooking = () => true;
const nameLabel = booking => booking.taskTitle;

function useBookingMotion(ref) {
  const previous = useRef(new Map());
  useLayoutEffect(() => {
    const current = new Map();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const element of ref.current?.querySelectorAll('[data-demo-booking]') ?? []) {
      const key = element.dataset.demoBooking;
      const destination = element.getBoundingClientRect();
      const from = previous.current.get(key);
      current.set(key, destination);
      if (reduced) continue;
      const delta = from ? from.top - destination.top : 8;
      if (delta || !from) {
        element.animate([{ transform: 'translateY(' + delta + 'px)', opacity: from ? 1 : 0 },
          { transform: 'translateY(0)', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.75,.25,1)' });
      }
    }
    previous.current = current;
  });
}

function CalendarExample({ example }) {
  const container = useRef(null);
  useBookingMotion(container);
  const selected = example.plan.tasks[example.taskId];
  const waiting = example.plan.tasks[example.dependencyId]?.waitingOn;
  const task = example.state.tasks.find(item => item.id === example.taskId);
  const completelyDone = selected.remaining === 0;
  const later = selected.bookings.filter(booking => booking.day > tourDay).reduce((sum, booking) => sum + booking.minutes, 0);
  const result = completelyDone ? 'اكتملت المهمة' : selected.unscheduled > 0
    ? mins(selected.unscheduled) + ' ما زالت بدون وقت'
    : waiting ? example.waitingLabel ?? 'تبدأ كتابة الملخّص بعد القراءة' : later ? mins(later) + ' في اليوم التالي'
      : mins(selected.bookings.reduce((sum, booking) => sum + booking.minutes, 0)) + ' محجوزة';
  return <>
    <div className="tour-demo-result" aria-live="polite">
      <span>{example.situation}</span><strong>{result}</strong>
    </div>
    <div className="tour-calendar" ref={container}>
      {example.days.slice(0, example.showReflowDays ? 2 : 1).map(raw => {
        const blocks = example.focusBlocks ? example.focusBlocks(raw) : raw.blocks.filter(block => !block.general || raw.bookings.some(booking => booking.blockId === block.id));
        return <div key={raw.date}>
          {example.showReflowDays && <div className="tour-demo-result"><span>{dateLabel(raw.date, true)}</span></div>}
          {blocks.length ? <CalendarDay day={{ ...raw, blocks, free: [] }} categories={[]} today={tourDay} now={tourNow} showBooking={showBooking}
            renderBooking={booking => <div className="tour-booking" data-demo-booking={`${booking.taskId}:${booking.blockId}:${booking.day}`}>
              <span>{nameLabel(booking)}</span><bdi dir="ltr">{clockLabel(booking.start)}–{clockLabel(booking.end)}</bdi>
            </div>} /> : <p className="tour-empty-day">لا توجد فترات للحجز.</p>}
        </div>;
      })}
      {task?.completed && <div className="tour-done-row"><Check size={15} aria-hidden="true" />{task.title}</div>}
    </div>
  </>;
}

function RepeatExample({ example }) {
  const [selected, setSelected] = useState(tourDay);
  const day = example.days.find(row => row.date === selected);
  const row = example.plan.tasks[example.taskId].occurrences[selected];
  const habit = example.habit[example.days.indexOf(day)];
  const done = row?.remaining === 0;
  return <div className="tour-repeat">
    <WeekStrip days={example.days.map(row => row.date)} plan={example.plan} today={tourDay} selected={selected} select={setSelected} showBooking={showBooking} />
    <div className="tour-mini-list">
      <div><Repeat size={16} aria-hidden="true" /><span>تمرين الكتابة</span><small>{done ? 'مكتملة' : row?.bookings[0] ? mins(row.bookings[0].minutes) : 'بدون وقت'}</small></div>
      <div><Check size={16} aria-hidden="true" /><span>قراءة يومية</span><small>{habit ? 'سُجّلت' : 'بانتظار التسجيل'}</small></div>
    </div>
  </div>;
}

function CalendarViewsExample({ example }) {
  const [selected, select] = useState(tourDay);
  if (example.stage === 2) return <MonthCalendar selected={selected} today={tourDay} plan={example.plan} state={example.state}
    selectMonth={select} openDay={select} openTask={() => {}} headingId="tour-calendar-date" compact />;
  if (example.stage === 1) return <div className="tour-repeat">
    <WeekStrip days={example.days.map(day => day.date)} plan={example.plan} today={tourDay} selected={selected} select={select} showBooking={showBooking} />
    <small className="calendar-hijri-date">{hijriLabel(selected)}</small>
  </div>;
  return <CalendarExample example={{ ...example, situation: hijriLabel(tourDay) }} />;
}

function CalendarGesturesExample({ example }) {
  const booking = example.plan.tasks[example.taskId].bookings[0];
  return <div className="tour-grid-example">
    <div className="tour-demo-result" aria-live="polite">
      <span><bdi dir="ltr">{clockLabel(booking.start)}–{clockLabel(booking.end)}</bdi></span>
      <strong>{mins(booking.minutes)}</strong>
    </div>
    <WeekTimeGrid days={[tourDay]} plan={example.plan} today={tourDay} selected={tourDay}
      now={new Date(tourDay + 'T09:45:00+03:00')} timeZone="Asia/Riyadh" select={() => {}}
      openBooking={() => {}} showBooking={showBooking} />
  </div>;
}

function QuickAddExample({ example }) {
  return <div className="tour-mini-list tour-quick-add" aria-live="polite">
    {example.stage === 0 ? <strong className="muted">اسم المهمة…</strong> : <>
      <strong>{example.title}</strong>
      <div><span>{example.stage === 2 ? <>{example.goal}<small>{example.milestone}</small></> : 'الدراسة · هام'}</span>
        <small>{mins(example.minutes)}</small></div>
    </>}
  </div>;
}

function TaskOrderExample({ example }) {
  return <div className="tour-mini-list tour-task-order" aria-live="polite">
    {example.tasks.map(task => <div key={task.id} data-target={example.targetId === task.id || undefined}><span>{task.title}</span></div>)}
    {example.message && <p>{example.message}</p>}
  </div>;
}

function WeekSetupExample({ example }) {
  return example.stage === 0 ? <div className="tour-mini-list tour-week-setup">
    <strong>وقت متاح</strong>
    <div className="tour-calendar-choices"><span>مهمة</span><strong>فترة</strong><span>عادة</span></div>
  </div> : <div className="tour-mini-list tour-week-setup" aria-live="polite">
    <div><span><strong>{example.title}</strong><small>{example.anchor}</small></span>
      <bdi dir="ltr">{clockLabel(example.timing.start)}–{clockLabel(example.timing.end)}</bdi></div>
  </div>;
}

function CopyDayExample({ example }) {
  return <div className="tour-mini-list tour-week-setup" aria-live="polite">
    {example.rows.map(({ date, period }) => <div key={date}>
      <span><strong>{dateLabel(date, true)}</strong><small>{period.title}</small></span>
      <bdi dir="ltr">{clockLabel(period.start)}–{clockLabel(period.end)}</bdi>
    </div>)}
    {example.issue && <p className="error">{example.issue}</p>}
  </div>;
}

function GoalTreeExample({ example }) {
  return <div className="tour-tree" role="list">
    {example.nodes.map(node => <div key={node.id} role="listitem" className="tour-tree-node" data-kind={node.kind}
      data-state={node.state} data-focus={node.id === example.focus || undefined}>
      <span className="tour-tree-dot" aria-hidden="true" />
      <span>{node.title}</span>
      {node.state === 'locked' && <small>بعد «كتابة الفصل»</small>}
    </div>)}
  </div>;
}

function AssistantExample({ example }) {
  return <div className="tour-chat">
    {example.messages.map((message, index) => message.preview ?
      <div key={index} className="tour-chat-preview"><small>معاينة · لم يُحفظ بعد</small><strong>{message.title}</strong><span>{message.detail}</span></div> :
      <p key={index} className="tour-chat-bubble" data-owner={message.from === 'owner' || undefined}>{message.text}</p>)}
  </div>;
}

function AlarmExample({ example }) {
  const Icon = example.prayer ? Volume2 : Bell;
  return <div className="tour-alarm">
    <div className={'tour-alarm-icon' + (example.prayer ? ' tour-ringing' : '')}><Icon size={24} aria-hidden="true" /></div>
    <div>
      <strong>{example.title}</strong>
      <small>{example.detail}</small>
    </div>
    <bdi dir="ltr">{clockLabel(example.start)}</bdi>
  </div>;
}

function WidgetExample({ example }) {
  const row = example.widget.sections.today?.rows[example.expanded ? 1 : 0];
  return <div className="tour-widget">
    <div><LayoutGrid size={16} aria-hidden="true" /><strong>Tasky</strong></div>
    <div key={row?.title} className="tour-widget-event">
      <span>{row?.title}</span><small>{row?.subtitle}</small>
    </div>
  </div>;
}

function FocusExample({ example }) {
  return <div className="tour-mini-list tour-week-setup" aria-live="polite">
    <strong>{example.phase === 'break' ? 'استراحة' : 'تركيز'} · {mins(example.phaseRemainingMs / 60_000)}</strong>
    {example.timers.map(timer => <div key={timer.taskId}><span>{timer.title}</span><small>{mins(timer.remainingMs / 60_000)}</small></div>)}
  </div>;
}

function AppMap() {
  return <div className="tour-map" aria-label="جولة Tasky">
    {[[CalendarDays, 'التقويم'], [Target, 'المهام والأهداف'], [Timer, 'الصلاة والتنبيهات']].map(([Icon, title]) =>
      <div key={title}><Icon size={23} aria-hidden="true" /><span>{title}</span></div>)}
  </div>;
}

export function TourIllustration({ step }) {
  const [stage, setStage] = useState(0);
  const example = useMemo(() => tourExample(step.id, stage), [step.id, stage]);
  const Diagram = { calendar: CalendarExample, 'calendar-views': CalendarViewsExample, 'calendar-gestures': CalendarGesturesExample,
    'week-setup': WeekSetupExample, 'copy-day': CopyDayExample, 'quick-add': QuickAddExample, 'task-order': TaskOrderExample,
    focus: FocusExample, repeat: RepeatExample, alarm: AlarmExample, widget: WidgetExample, intro: AppMap, 'goal-tree': GoalTreeExample, assistant: AssistantExample }[example.kind];
  return <div className="tour-illustration">
    {step.actions && <div className="tour-options" role="group" aria-label="جرّب المثال">
      {step.actions.map((label, index) => <button key={label} type="button" aria-pressed={index === stage}
        onClick={() => setStage(index)}>{label}</button>)}
    </div>}
    <div className="tour-visual"><Diagram example={example} /></div>
  </div>;
}

