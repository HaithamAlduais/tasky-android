import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpLeft, Calendar, Check, ChevronDown, Clock3, Ellipsis, LockKeyhole, Pencil, Plus, Zap } from 'lucide-react';
import { Empty } from './components.jsx';
import { clockLabel, protectedWorshipBlock, timestampForMinute, weekday } from './schedule.mjs';
import { dateLabel, mins, names, num } from './state.mjs';
import { useCalendarGesture } from './CalendarGesture.jsx';
import { canEditCalendarBooking } from './calendar-edit.mjs';
import { directPeriodTime, unallocatedCalendarTime, urgentCalendarTime } from './calendar-availability.mjs';
import './calendar.css';

const shortDays = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمس', 'جمع', 'سبت'];
const compactDays = ['أح', 'اث', 'ثل', 'أر', 'خم', 'جم', 'سب'];
const minutesInDay = 1440;
const periodActionMinutes = 37;
const hoursInDay = Array.from({ length: 25 }, (_, index) => index);
const routineLinks = { quran: 'quran', training: 'training', habit: 'habits' };
const calendarClock = minute => minute === minutesInDay ? '24:00' : clockLabel(minute);
// The work period and the relationships half of the night are named periods: their free time carries the period's own name.
const namedPeriod = block => Boolean(block?.workPeriod || block?.nightPhase === 'relationships');
const freeLabel = block => namedPeriod(block) ? block.title : 'وقت متاح';
export const quranNote = block => Number.isFinite(block?.quranUntil) && block.quranUntil > block.start ? `الإقامة ${calendarClock(block.quranUntil)}` : undefined;
const timeRange = (start, end) => `${calendarClock(start)}–${calendarClock(end)}`;
const dayFraction = minute => `${minute / minutesInDay * 100}%`;

const legacyPrayerReading = block => block.kind === 'quran' && block.startAnchor?.prayer;
const overlaps = (first, second) => first.start < second.end && first.end > second.start;

export function WeekStrip({ days, plan, today, selected, select, showBooking }) {
  return <div className="calendar-week" role="group" aria-label="أيام الأسبوع" data-help="week-days">
    {days.map(date => {
      const day = plan.days.find(item => item.date === date);
      const total = day?.bookings?.filter(showBooking).length ?? 0;
      return <button key={date} type="button" className="calendar-day-button"
        aria-pressed={selected === date} aria-current={today === date ? 'date' : undefined}
        aria-label={`${dateLabel(date)}${day ? `، يوم ${day.recovery ? 'تعويض' : day.type === 'rest' ? 'راحة' : 'عمل'}` : ''}${total ? `، الحجوزات ${num(total)}` : ''}`}
        onClick={() => select(date)}>
        <span className="calendar-day-name" aria-hidden="true">
          <span className="calendar-name-short">{shortDays[weekday(date)]}</span>
          <span className="calendar-name-compact">{compactDays[weekday(date)]}</span>
          <span className="calendar-name-full">{names[weekday(date)]}</span>
        </span>
        <strong className="calendar-day-number" aria-hidden="true">{num(Number(date.slice(-2)))}</strong>
        <span className="calendar-day-marker" data-booked={total > 0 || undefined} aria-hidden="true" />
      </button>;
    })}
  </div>;
}

export function minuteAt(now, zone) {
  const localClock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone });
  const [hour, minute] = localClock.format(now).split(':').map(Number);
  return hour * 60 + minute;
}

function eventStyle(start, end) {
  return { '--week-event-start': dayFraction(start), '--week-event-size': dayFraction(end - start), '--week-event-offset': -(start % 60) / 60 };
}

function pickedMinute(event, start, end, fallback = start) {
  const minute = event.detail > 0 ? minuteInSlot(event.clientY, event.currentTarget, start, end) : fallback;
  return Math.max(start, Math.min(minute, end - 1));
}

function minuteInSlot(y, element, start, end) {
  const { top, height } = element.getBoundingClientRect();
  const minute = height > 0 ? start + Math.round((y - top) / height * (end - start)) : start;
  return Math.max(start, Math.min(minute, end));
}

export function urgentStart(day, today, now) {
  if (day.date > today) return 0;
  if (day.date < today) return minutesInDay;
  return minuteAt(now, day.timeZone) + Number(now.getSeconds() > 0 || now.getMilliseconds() > 0);
}

function WeekGridEvent({ date, title, kind, start, end, protectedPeriod, labelMinutes = end - start, open, booking = false, available = false,
  context, edit, hideLabel = false, menu = false, besidePeriodAction = false }) {
  const range = timeRange(start, end);
  const locked = !booking && protectedWorshipBlock({ kind });
  const accessibleName = `${title}، ${dateLabel(date)}، ${range}${context ? `، ${context}` : ''}${protectedPeriod ? '، وقت محمي' : ''}`;
  const Event = open ? 'button' : 'div';
  const compactBooking = booking && labelMinutes < 15;
  const showLabel = !hideLabel && title && labelMinutes >= (booking ? 10 : 15);
  return <Event className={`week-time-event week-time-${kind}${booking ? ' week-time-booking' : ''}`} data-available={available || undefined}
    data-compact-booking={compactBooking || undefined} data-compact-action={menu && labelMinutes < 15 || undefined}
    data-beside-period-action={besidePeriodAction || undefined}
    style={eventStyle(start, end)} type={open ? 'button' : undefined} role={locked && !open ? 'group' : undefined}
    aria-label={open || locked ? accessibleName : undefined} aria-hidden={!open && !locked || undefined}
    aria-haspopup={menu ? 'dialog' : undefined}
    aria-keyshortcuts={edit ? 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight Alt+Shift+ArrowUp Alt+Shift+ArrowDown' : undefined}
    data-calendar-editable={edit ? '' : undefined}
    title={open || locked ? `${title} · ${range}` : undefined} onClick={open} onPointerDown={edit?.pointer} onKeyDown={edit?.keyboard}
    onContextMenu={edit && (event => event.preventDefault())}>
    {(showLabel || menu) && <span className="week-time-event-copy" aria-hidden="true">
      {locked ? <span className="week-time-prayer-name">
        <span className="week-time-event-title" dir="auto">{title}</span>
        <LockKeyhole size={11} />
      </span> : <span className="week-time-event-topline">
        {showLabel && <span className={`week-time-event-title${labelMinutes >= 60 ? ' week-time-event-line-two' : ''}`} dir="auto">{title}</span>}
        {menu && <Ellipsis className="calendar-more" size={16} aria-hidden="true" />}
      </span>}
      {showLabel && labelMinutes >= 38 && <bdi dir="ltr">{range}</bdi>}
      {showLabel && context && (labelMinutes >= 50 || locked && labelMinutes >= 25) && <span className="week-time-context" dir="auto">{context}</span>}
    </span>}
    {edit && labelMinutes >= 26 && <>
      <span className="week-grid-resize-edge" data-resize-edge="start" aria-hidden="true" />
      <span className="week-grid-resize-edge" data-resize-edge="end" aria-hidden="true" />
    </>}
  </Event>;
}

function WeekGridSlot({ day, block, gap, addTask, openCalendarRange, agendaDrag, showPeriod, besidePeriodAction }) {
  const { slot } = gap;
  const defaults = defaultsForGap(day, block, gap);
  const chooseEntity = block.general && openCalendarRange;
  const showLabel = slot.end - slot.start >= (openCalendarRange ? 15 : 30);
  const dragProps = defaults.calendarSlot && slotDragProps(agendaDrag, defaults.calendarSlot, defaults.categoryId, 'week');
  const cleanup = useRef(null);
  const ignoreClickUntil = useRef(0);
  const [selection, setSelection] = useState(null);
  useEffect(() => () => cleanup.current?.(), []);

  function reserve(start, minutes) {
    if (!chooseEntity) {
      addTask(defaultsForGap(day, block, gap, start, minutes, true));
      return;
    }
    const duration = Math.min(minutes ?? 30, slot.end - start);
    openCalendarRange({ day: day.date, start, end: start + duration,
      taskDefaults: defaultsForGap(day, block, gap, start, duration, true) });
  }
  function addAt(event) {
    if (event.detail > 0 && performance.now() < ignoreClickUntil.current) return;
    reserve(pickedMinute(event, slot.start, slot.end));
  }
  function hold(event) {
    const duration = slot.end - slot.start;
    if (!event.isPrimary || event.button !== 0 || duration < 1 || cleanup.current) return;
    const self = event.currentTarget;
    const { clientX: x, clientY: y, pointerId, pointerType } = event;
    const minuteAtPointer = clientY => minuteInSlot(clientY, self, slot.start, slot.end);
    const initial = Math.min(minuteAtPointer(y), slot.end - 1);
    let active = false;
    const timer = pointerType === 'touch' ? window.setTimeout(() => activate(initial), 350) : undefined;

    function activate(minute) {
      active = true;
      try { self.setPointerCapture?.(pointerId); } catch { /* Window handles a pointer without capture. */ }
      setSelection(rangeAt(minute));
    }

    function rangeAt(minute) {
      const start = Math.min(initial, minute);
      const end = Math.max(initial, minute);
      return [start, Math.max(start + 1, end)];
    }
    function move(pointer) {
      if (pointer.pointerId !== pointerId) return;
      if (active) { setSelection(rangeAt(minuteAtPointer(pointer.clientY))); return; }
      if (Math.hypot(pointer.clientX - x, pointer.clientY - y) > 8) {
        if (pointerType === 'touch') stop();
        else activate(minuteAtPointer(pointer.clientY));
      }
    }
    function blockTouchScroll(touch) {
      if (touch.touches.length !== 1) { cancel(); return; }
      if (active && touch.cancelable) touch.preventDefault();
    }
    function stop() {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('touchmove', blockTouchScroll, true);
      window.removeEventListener('pointerdown', secondPointer, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', escape, true);
      self.removeEventListener('lostpointercapture', lostCapture);
      if (self.hasPointerCapture?.(pointerId)) self.releasePointerCapture(pointerId);
      cleanup.current = null;
    }
    function cancel() {
      if (active) ignoreClickUntil.current = performance.now() + 450;
      stop();
      setSelection(null);
    }
    function secondPointer(pointer) {
      if (pointer.pointerId !== pointerId) cancel();
    }
    function lostCapture(pointer) {
      if (pointer.pointerId === pointerId) cancel();
    }
    function escape(key) {
      if (key.key !== 'Escape' || !active) return;
      key.preventDefault();
      cancel();
    }
    function finish(pointer) {
      if (pointer.pointerId !== pointerId) return;
      const reserveRange = active && pointer.type === 'pointerup';
      const minute = reserveRange ? minuteAtPointer(pointer.clientY) : initial;
      cancel();
      if (reserveRange) {
        const [start, end] = rangeAt(minute);
        reserve(start, minute === initial ? undefined : end - start);
      }
    }
    cleanup.current = stop;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('touchmove', blockTouchScroll, { capture: true, passive: false });
    window.addEventListener('pointerdown', secondPointer, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', escape, true);
    self.addEventListener('lostpointercapture', lostCapture);
  }
  return <button {...dragProps} type="button" className="week-time-available" style={eventStyle(slot.start, slot.end)}
    data-period-label={showLabel || undefined}
    data-beside-period-action={besidePeriodAction || undefined}
    data-free-time=""
    data-help={chooseEntity ? 'calendar-create' : undefined}
    aria-label={`${chooseEntity ? 'إضافة' : 'أضف مهمة'} في ${block.title}، ${dateLabel(day.date)}، ${timeRange(slot.start, slot.end)}`}
    aria-haspopup={chooseEntity ? 'dialog' : undefined}
    title={chooseEntity ? 'إضافة في الوقت المتاح' : 'أضف مهمة'} onClick={addAt} onPointerDown={hold}
    onContextMenu={event => { if (selection) event.preventDefault(); }}>
    {selection ? <span className="week-time-duration-preview" style={{
      insetBlockStart: `${(selection[0] - slot.start) / (slot.end - slot.start) * 100}%`,
      blockSize: `${(selection[1] - selection[0]) / (slot.end - slot.start) * 100}%`,
    }} aria-hidden="true"><bdi dir="ltr">{timeRange(...selection)}</bdi></span> :
      <>{showLabel && <span className="week-time-gap-label" aria-hidden="true">
        <span>{freeLabel(block)}</span>
        {showPeriod && !namedPeriod(block) && slot.end - slot.start >= 50 && <small className="week-time-context" dir="auto">{block.title}</small>}
      </span>}
        {!openCalendarRange && slot.end - slot.start >= 15 && <Plus size={14} className="week-time-add-icon" aria-hidden="true" />}</>}
  </button>;
}

export function WeekTimeGrid({ days, plan, today, selected, now = new Date(), timeZone, select, openPeriod, openBooking, categories = [], addTask,
  showBooking, pickUrgent, agendaDrag, editablePeriod, editPeriod, taskById, onCalendarMove, openPeriodActions, openCalendarRange, omitSingleDayHeader = false, loggable }) {
  const viewport = useRef(null);
  const positioned = useRef('');
  const calendarGesture = useCalendarGesture({ viewport, days, plan, onMove: onCalendarMove });
  const weekStart = days[0];
  const showDayHeaders = !omitSingleDayHeader || days.length !== 1;
  const selectedDay = plan.days.find(day => day.date === selected);
  const todayDay = plan.days.find(day => day.date === today);
  const zone = todayDay?.timeZone ?? timeZone;
  let currentMinute;
  try {
    currentMinute = minuteAt(now, zone);
  } catch {
    currentMinute = minuteAt(now, undefined);
  }
  const morning = selectedDay?.prayers?.fajr ?? selectedDay?.blocks.find(block => block.kind !== 'sleep')?.start ?? 360;
  const firstVisibleMinute = selected === today ? Math.max(0, currentMinute - 60) : morning;

  useLayoutEffect(() => {
    const panel = viewport.current;
    const header = [...panel.querySelectorAll('[data-week-date]')].find(node => node.dataset.weekDate === selected);
    const corner = panel.querySelector('.week-time-corner');
    const lane = panel.querySelector('.week-time-axis');
    let width = panel.clientWidth;
    let height = lane.offsetHeight;
    function revealSelected() {
      if (!header || !corner) return;
      const headerRect = header.getBoundingClientRect();
      const right = corner.getBoundingClientRect().left;
      panel.scrollLeft += headerRect.right - right;
    }
    revealSelected();
    const resize = new ResizeObserver(() => {
      if (width !== panel.clientWidth || height !== lane.offsetHeight) revealSelected();
      if (height && height !== lane.offsetHeight) panel.scrollTop *= lane.offsetHeight / height;
      height = lane.offsetHeight;
      width = panel.clientWidth;
    });
    resize.observe(panel);
    resize.observe(lane);
    return () => resize.disconnect();
  }, [weekStart, selected]);

  useLayoutEffect(() => {
    const key = `${weekStart}:${selected}`;
    if (positioned.current === key) return;
    const panel = viewport.current;
    const lane = panel.querySelector('.week-time-axis');
    panel.scrollTop = Math.floor(firstVisibleMinute / 60) * (lane.offsetHeight / 24);
    positioned.current = key;
  }, [weekStart, selected, firstVisibleMinute]);

  const reveal = (date, block) => openPeriod && block ? openPeriod(date, block) : select(date);
  return <div ref={viewport} className="week-time-window" role="region" aria-label={days.length === 1 ? 'ساعات اليوم' : 'ساعات الأسبوع'}
    tabIndex={0} data-help="week-days" data-single-day={!showDayHeaders || undefined} onClickCapture={calendarGesture.suppressDragClick}>
    <div className="week-time-grid" style={{ '--week-day-count': days.length }}>
      {showDayHeaders && <div className="week-time-corner" aria-hidden="true">الوقت</div>}
      {showDayHeaders && days.map(date => <div key={date} className="week-time-heading">
        <button type="button" className="week-time-date" data-week-date={date} aria-current={today === date ? 'date' : undefined}
          aria-label={`${dateLabel(date)}${plan.days.find(day => day.date === date)?.recovery ? '، يوم تعويض' : ''}`}
          data-selected={selected === date || undefined} onClick={() => select(date)}>
          <span aria-hidden="true">{names[weekday(date)]}</span>
          <strong aria-hidden="true">{num(Number(date.slice(-2)))}</strong>
        </button>
      </div>)}
      <div className="week-time-axis" aria-hidden="true">
        {hoursInDay.map(hour => <bdi dir="ltr" className="week-time-tick" key={hour} style={{ '--week-tick': dayFraction(hour * 60) }}>{calendarClock(hour * 60)}</bdi>)}
      </div>
      {days.map(date => {
        const day = plan.days.find(item => item.date === date);
        const { periods, bookings, periodForBooking } = calendarDayContents(day, categories, addTask ? day && urgentStart(day, today, now) : minutesInDay);
        const earliest = pickUrgent && day ? urgentStart(day, today, now) : minutesInDay;
        const preview = calendarGesture.preview?.day === date ? calendarGesture.preview : null;
        const separateActions = new Set();
        return <div key={date} className="week-time-column" data-calendar-lane={date} data-selected={selected === date || undefined}>
          {periods.map(({ block, reserved, bookings: inPeriod, gaps }) => {
            if (block.general && !inPeriod.length && !gaps.length && !pickUrgent) return null;
            const firstBooking = inPeriod[0];
            const labelMinutes = (firstBooking?.start ?? block.end) - block.start;
            const openSlots = addTask && !pickUrgent ? gaps : [];
            const onlyAdd = openSlots.length === 1 && openSlots[0].slot.start === block.start && openSlots[0].slot.end === block.end;
            const labelCovered = openSlots.some(({ slot }) => slot.start < block.start + 30 && slot.end - slot.start >= 15);
            const open = () => editablePeriod?.(block, date) && editPeriod ? editPeriod(block, date) : reveal(date, block);
            const contextual = openPeriodActions && !block.general && !pickUrgent &&
              (reserved || editablePeriod?.(block, date) || block.kind === 'habit' || Boolean(loggable?.(block)));
            const showOverlay = contextual && !reserved && (inPeriod.length > 0 || openSlots.length > 0);
            const openContext = contextual ? () => openPeriodActions(block, date, openSlots.map(gap => defaultsForGap(day, block, gap))) : undefined;
            if (showOverlay) separateActions.add(block);
            const overlayEnd = Math.min(block.end, block.start + periodActionMinutes);
            return <Fragment key={`${block.id}:${block.start}`}>
              <WeekGridEvent date={date} title={block.title} kind={block.kind} start={block.start} end={block.end}
                protectedPeriod={block.protected} labelMinutes={labelMinutes} context={quranNote(block)}
                open={contextual ? (showOverlay ? undefined : openContext) : reserved || onlyAdd || pickUrgent || block.general ? undefined : open}
                available={openSlots.length > 0} hideLabel={labelCovered || Boolean(block.general) && !block.workPeriod} />
              {openSlots.map(gap => <WeekGridSlot key={gap.slot.start} {...{ day, block, gap, addTask, openCalendarRange, agendaDrag }}
                besidePeriodAction={showOverlay && gap.slot.start < overlayEnd}
                showPeriod={!block.general && (labelCovered || firstBooking)} />)}
              {showOverlay && <button type="button" className="week-period-context" style={eventStyle(block.start, overlayEnd)}
                aria-label={loggable?.(block) ? `تسجيل ${block.title}` : `فتح ${block.title}`} aria-haspopup="dialog" title={block.title} onClick={openContext}>
                {loggable?.(block) ? <Check className="calendar-more" size={14} aria-hidden="true" /> : <Pencil className="calendar-more" size={14} aria-hidden="true" />}
              </button>}
            </Fragment>;
          })}
          {bookings.map(booking => {
            const block = periodForBooking.get(booking);
            const visible = showBooking(booking);
            const task = taskById?.get(booking.taskId);
            const projection = plan.tasks[booking.taskId];
            const editable = onCalendarMove && visible && !pickUrgent && canEditCalendarBooking(task, projection, booking, today);
            const bookingKey = projection?.bookings.length === 1 ? booking.taskId : `${booking.taskId}:${booking.start}`;
            return <WeekGridEvent key={bookingKey} date={date} title={visible ? booking.taskTitle || 'مهمة محجوزة' : ''}
              kind={visible ? booking.urgent && !booking.overflowPrefix ? 'urgent-task' : 'task' : 'filtered'} start={booking.start} end={booking.end}
              context={block && !block.general ? block.title : undefined}
              menu={visible && !pickUrgent && Boolean(openPeriodActions && openBooking)}
              besidePeriodAction={separateActions.has(block) && booking.start < block.start + periodActionMinutes}
              edit={editable ? { pointer: event => calendarGesture.start(event, booking, task), keyboard: event => calendarGesture.keyboard(event, booking) } : undefined}
              open={visible && !pickUrgent ? () => openBooking ? openBooking(booking) : reveal(date, block) : undefined} booking />;
          })}
          {preview && <div className="week-grid-gesture-preview" style={eventStyle(preview.start, preview.end)} data-invalid={preview.invalid || undefined}
            aria-hidden="true"><bdi dir="ltr">{timeRange(preview.start, preview.end)}</bdi></div>}
          {earliest < minutesInDay && urgentCalendarTime(day, earliest).map(window => <button key={window.start} type="button" className="week-urgent-pick"
            style={eventStyle(window.start, window.end)} aria-label={`حدّد وقت مهمة عاجلة، ${dateLabel(date)}، ${timeRange(window.start, window.end)}`} onClick={event => {
              const start = pickedMinute(event, window.start, window.end, Math.max(window.start, firstVisibleMinute));
              pickUrgent(day, start, periods.find(({ block }) => block.start <= start && start < block.end)?.block);
            }} />)}
          {date === today && <span className="week-time-now" aria-hidden="true" style={{ '--week-tick': dayFraction(currentMinute) }} />}
        </div>;
      })}
    </div>
  </div>;
}

function categoriesForSlot(day, slot, categories) {
  return categories.filter(({ id, days, daysOnly, startDate }) => slot.categoryIds.includes(String(id)) &&
    (!Array.isArray(days) || day.flexible && !daysOnly || days.includes(day.weekday)) && (!startDate || startDate <= day.date));
}

export function calendarDayContents(day, categories, earliest = minutesInDay) {
  const blocks = (day?.blocks ?? []).filter(block => !legacyPrayerReading(block));
  const protection = blocks.filter(protectedWorshipBlock);
  // Religious tasks are booked inside the prayer and qiyam windows themselves; anything else overlapping them stays hidden.
  const ownWindow = (block, booking) => String(booking.blockId) === String(block.id);
  const bookings = (day?.bookings ?? []).filter(booking => !protection.some(block => overlaps(block, booking) && !ownWindow(block, booking)));
  const periodForBooking = new Map();
  const periods = blocks.map(block => {
    if (protectedWorshipBlock(block)) {
      const inside = bookings.filter(booking => ownWindow(block, booking));
      for (const booking of inside) periodForBooking.set(booking, block);
      return { block, reserved: true, bookings: inside, gaps: [] };
    }
    const inside = entry => entry.blockId === block.id && entry.start >= block.start && entry.end <= block.end;
    const assigned = bookings.filter(booking => inside(booking) && !periodForBooking.has(booking));
    for (const booking of assigned) periodForBooking.set(booking, block);
    const regular = day.free.filter(slot => inside(slot) && slot.end > earliest)
      .map(slot => ({ slot: { ...slot, start: Math.max(slot.start, earliest) }, categories: categoriesForSlot(day, slot, categories) }))
      .filter(item => item.categories.length > 0);
    const direct = directPeriodTime(day, block, earliest, regular.map(gap => gap.slot)).map(slot => ({ slot, manual: true }));
    const gaps = [...regular, ...direct].sort((first, second) => first.slot.start - second.slot.start);
    return { block, reserved: false, bookings: assigned.sort((first, second) => first.start - second.start), gaps };
  });
  if (day) for (const slot of unallocatedCalendarTime(day, earliest)) {
    periods.push({
      block: { ...slot, id: `available:${day.date}:${slot.start}`, title: 'وقت متاح', general: true, kind: 'free' },
      reserved: false, bookings: [], gaps: [{ slot, manual: true }],
    });
  }
  return { periods, bookings, periodForBooking };
}

function defaultsForSlot(day, block, slot, categories, start = slot.start) {
  const anchorStart = slot.anchorStart ?? block.anchorStart ?? block.start;
  return { categoryId: categories.length === 1 ? categories[0].id : undefined,
    calendarSlot: { day: day.date, blockId: block.id, start, end: slot.end, windowStart: slot.start,
      offset: start - anchorStart, categoryIds: categories.map(item => item.id), title: block.title, anchorBasis: block.anchorBasis } };
}

export function defaultsForGap(day, block, { slot, categories, manual }, start = slot.start, minutes, pinCalendarSlot) {
  if (manual) return {
    ...(block.nightPhase === 'relationships' && { relationshipTime: true }),
    urgentSlot: { day: day.date, start }, urgentTitle: block.title, directCalendar: true,
    directCalendarEnd: slot.end,
    minutes: Math.min(minutes ?? 30, slot.end - start),
  };
  return { ...defaultsForSlot(day, block, slot, categories, start), pinCalendarSlot, minutes };
}

function slotDragProps(agendaDrag, calendarSlot, categoryId, view) {
  return agendaDrag?.slotProps?.(`${view}:${calendarSlot.day}:${calendarSlot.blockId}:${calendarSlot.start}`,
    { kind: view === 'period' ? 'period' : 'slot', calendarSlot, categoryId, title: calendarSlot.title });
}

function TimelinePoint({ minute }) {
  return <>
    <bdi className="agenda-timeline-time" dir="ltr">{calendarClock(minute)}</bdi>
    <span className="agenda-dot agenda-timeline-dot" aria-hidden="true" />
  </>;
}

function TimelineGap({ day, block, gap, addTask, agendaDrag }) {
  const { slot } = gap;
  const defaults = defaultsForGap(day, block, gap, slot.start, undefined, true);
  return <button {...(defaults.calendarSlot && slotDragProps(agendaDrag, defaults.calendarSlot, defaults.categoryId, 'day'))}
    type="button" className="agenda-timeline-line agenda-timeline-gap" aria-haspopup="dialog"
    aria-label={`أضف مهمة في ${block.title}، ${timeRange(slot.start, slot.end)}`}
    onClick={() => addTask(defaults)}>
    <TimelinePoint minute={slot.start} />
    <span className="agenda-timeline-copy">
      <span>{freeLabel(block)}</span><small>حتى <bdi dir="ltr">{calendarClock(slot.end)}</bdi></small>
    </span>
  </button>;
}

export function CalendarDay({ day, categories, addTask, renderBooking, openRoutine, openPlan, showBooking, pickUrgent, today, now,
  editablePeriod, editPeriod, openPeriodActions, activePrayer, prayerTasks, collapseElapsed = false, agendaDrag, needsLocation = false }) {
  const earliest = pickUrgent && day ? urgentStart(day, today, now) : minutesInDay;
  const { periods: projectedPeriods, bookings: projectedBookings, periodForBooking } = calendarDayContents(day, categories,
    addTask && day && !pickUrgent ? urgentStart(day, today, now) : minutesInDay);
  const periods = projectedPeriods.filter(({ block, bookings, gaps }) => !block.general || bookings.length || gaps.length || pickUrgent)
    .map(period => ({ ...period, bookings: period.bookings.filter(showBooking) }));
  for (const booking of projectedBookings) {
    if (periodForBooking.has(booking) || !showBooking(booking)) continue;
    periods.push({ block: { id: `booking:${booking.taskId}:${booking.occurrenceDay ?? ''}`, start: booking.start, end: booking.end, general: true, kind: 'booking' },
      reserved: false, bookings: [booking], gaps: [] });
  }
  periods.sort((first, second) => first.block.start - second.block.start || first.block.end - second.block.end);
  if (!periods.length) return <Empty icon={Calendar} title="لا توجد فترات لهذا اليوم"
    action={earliest < minutesInDay ? <button className="button" type="button" onClick={() => pickUrgent(day, Math.max(earliest, 480))}>
      <Zap size={17} aria-hidden="true" />حدّد وقت مهمة عاجلة</button> : undefined}
    detail={needsLocation ? 'اختر المدينة من زر الموقع في الأعلى ليبدأ جدولك.' : undefined} />;
  const minute = day.date === today ? minuteAt(now, day.timeZone) : -1;
  const elapsed = collapseElapsed && minute >= 0 && !pickUrgent ? periods.filter(({ block }) => block.end <= minute) : [];
  const upcoming = elapsed.length ? periods.filter(({ block }) => block.end > minute) : periods;
  const urgentTime = earliest < minutesInDay ? urgentCalendarTime(day, earliest) : [];

  function renderPeriod({ block, reserved, bookings, gaps }) {
    const prayer = block.kind === 'muhasaba' ? 'qiyam' : block.prayer;
    const currentPrayer = prayerTasks && prayer && day.date === today && reserved && activePrayer?.prayer === prayer &&
      activePrayer.day === (block.origin ?? day.date) && activePrayer.startAt === timestampForMinute(day.date, block.start, day.timeZone);
    const routine = reserved ? undefined : routineLinks[block.kind];
    const legacyHabit = routine === 'habits' && /^habit-(.+)-\d{4}-\d{2}-\d{2}$/.exec(block.id);
    const target = routine === 'quran' ? block.id : legacyHabit ? `legacy-habit-${legacyHabit[1]}~${block.origin ?? day.date}` : block.prayer;
    const configurable = !reserved && editablePeriod?.(block, day.date);
    const directEdit = !pickUrgent && !routine && configurable && editPeriod;
    const showActions = !pickUrgent && !routine && (configurable || gaps.length > 1) && openPeriodActions;
    const openGaps = !pickUrgent && !routine && day.date >= today ? gaps : [];
    const firstGap = openGaps[0];
    const currentPeriod = block.start <= minute && minute < block.end;
    const showHeader = !block.general || block.workPeriod || pickUrgent || showActions;
    const firstDefaults = firstGap && defaultsForGap(day, block, firstGap, firstGap.slot.start, undefined, true);
    const periodDrag = firstDefaults?.calendarSlot && slotDragProps(agendaDrag, firstDefaults.calendarSlot, firstDefaults.categoryId, 'period');
    const items = [...bookings.map(booking => ({ start: booking.start, booking })),
      ...openGaps.map(gap => ({ start: gap.slot.start, gap }))].sort((first, second) => first.start - second.start);
    const reservedKind = block.kind === 'family' || block.kind === 'sleep';
    const timing = <small>{reserved ? <>{mins(block.end - block.start)}{quranNote(block) && <span> · {quranNote(block)}</span>}</> : <>حتى <bdi dir="ltr">{calendarClock(block.end)}</bdi>
      {reservedKind && !openGaps.length && !bookings.length && <span> · وقت مخصص</span>}</>}</small>;
    const openActions = () => openPeriodActions(block, gaps.map(gap => defaultsForGap(day, block, gap)));
    const urgentWindow = urgentTime.find(window => overlaps(window, block));
    return <section className={`agenda-period agenda-${block.kind}`} key={`${block.id}:${block.start}`} data-period-key={`${block.id}:${block.start}`}
      data-active-prayer={currentPrayer || undefined} data-current-period={currentPeriod || undefined}
      data-protected-period={reserved || undefined} tabIndex={-1}>
      {showHeader && <header {...periodDrag} className="agenda-timeline-line agenda-timeline-period">
        <TimelinePoint minute={block.start} />
        {routine ? <button className="agenda-timeline-title" type="button" onClick={() => openRoutine(routine, target,
            routine === 'quran' ? block.origin ?? day.date : day.date)}>
          <span className="agenda-timeline-copy"><strong dir="auto">{block.title}</strong>{timing}</span><ArrowUpLeft size={14} aria-hidden="true" /></button> :
          directEdit ? <div className="agenda-period-controls">
            <button type="button" className="agenda-timeline-title" aria-label={`تعديل فترة ${block.title}`} aria-haspopup="dialog"
              onClick={() => editPeriod(block, day.date)}>
              <span className="agenda-timeline-copy"><strong dir="auto">{block.title}</strong>{timing}</span><Pencil size={15} aria-hidden="true" />
            </button>
          </div> : showActions ? <button type="button" className="agenda-timeline-title" aria-label={`خيارات فترة ${block.title}`}
            aria-haspopup="dialog" onClick={openActions}>
            <span className="agenda-timeline-copy"><strong dir="auto">{block.title}</strong>{timing}</span><ChevronDown size={14} aria-hidden="true" />
          </button> : <div className="agenda-timeline-copy"><h3 dir="auto">{block.title}</h3>{timing}</div>}
        {reserved ? <span className="calendar-lock agenda-timeline-action" title="وقت محمي">
          <LockKeyhole size={14} aria-hidden="true" /><span className="calendar-sr-only">وقت محمي</span></span> :
          urgentWindow ? <button className="agenda-timeline-urgent agenda-timeline-action" type="button"
            aria-label={`احجز مهمة عاجلة في ${block.title}، ${timeRange(block.start, block.end)}`}
            onClick={() => pickUrgent(day, Math.max(urgentWindow.start, block.start), block)}><Zap size={17} aria-hidden="true" /></button> :
            currentPeriod && <small className="agenda-timeline-now agenda-timeline-action">الآن</small>}
      </header>}
      {currentPrayer && <div className="agenda-timeline-prayer">{prayerTasks}</div>}
      {items.map(({ booking, gap, start }) => booking ?
        <div key={`${booking.taskId}:${booking.occurrenceDay ?? ''}:${start}`} className="agenda-booking" data-current-booking={start <= minute && minute < booking.end || undefined}>
          {renderBooking(booking, { timeline: true })}
        </div> : <TimelineGap key={`gap:${start}`} {...{ day, block, gap, addTask, agendaDrag }} />)}
    </section>;
  }
  return <div className="agenda agenda-timeline" role="group" aria-label="فترات اليوم">
    {addTask && !pickUrgent && day.date >= today && !upcoming.some(period => period.gaps.length) &&
      <p className="agenda-no-free-time">{day.closed ? 'حجز المهام متوقف لهذا اليوم' : 'لا يوجد وقت متاح لإضافة مهمة'}</p>}
    {elapsed.length > 0 && <details className="agenda-timeline-elapsed">
      <summary><ChevronDown size={16} aria-hidden="true" />قبل الآن <span>{num(elapsed.length)} {elapsed.length === 1 ? 'فترة' : 'فترات'}</span></summary>
      <div className="agenda-timeline-flow">{elapsed.map(renderPeriod)}</div>
    </details>}
    <div className="agenda-timeline-flow">{upcoming.map(renderPeriod)}</div>
  </div>;
}

export function CalendarSlotNote({ slot }) {
  return <div className="calendar-slot-note">
    <Clock3 size={19} aria-hidden="true" />
    <span><strong>{dateLabel(slot.day, true)}</strong>{slot.title && <small>{slot.title}</small>}</span>
  </div>;
}
