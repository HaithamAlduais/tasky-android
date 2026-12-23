import { useEffect, useRef, useState } from 'react';
import { calendarEditSlot } from './calendar-edit.mjs';

const snap = minutes => Math.round(minutes / 5) * 5;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const sameRange = (first, second) => first?.day === second?.day && first?.start === second?.start && first?.end === second?.end;

function changeRange(origin, date, delta, edge) {
  const change = snap(delta);
  if (edge === 'start') return { day: origin.day, start: clamp(origin.start + change, 0, origin.end - 1), end: origin.end };
  if (edge === 'end') return { day: origin.day, start: origin.start, end: clamp(origin.end + change, origin.start + 1, 1440) };
  const duration = origin.end - origin.start;
  const start = clamp(origin.start + change, 0, 1440 - duration);
  return { day: date, start, end: start + duration };
}

export function useCalendarGesture({ viewport, days, plan, onMove }) {
  const cleanup = useRef(null);
  const ignoreClickUntil = useRef(0);
  const [preview, setPreview] = useState(null);
  useEffect(() => () => cleanup.current?.(), []);

  function propose(origin, range, edge) {
    if (!sameRange(origin, range)) onMove({ source: origin, target: range, placement: edge ? 'calendar-resize' : 'calendar-move' });
  }

  function start(event, origin, task) {
    if (!event.isPrimary || event.button !== 0 || cleanup.current) return;
    const panel = viewport.current;
    const self = event.currentTarget;
    const lanes = [...panel.querySelectorAll('[data-calendar-lane]')];
    const source = lanes.find(lane => lane.dataset.calendarLane === origin.day);
    const clock = panel.querySelector('.week-time-axis');
    const corner = panel.querySelector('.week-time-corner');
    if (!source || !clock) return;
    const edge = event.target.closest('[data-resize-edge]')?.dataset.resizeEdge;
    const touch = event.pointerType === 'touch';
    const { pointerId, clientX: x, clientY: y } = event;
    const initialMinute = y - source.getBoundingClientRect().top;
    let latest = { clientX: x, clientY: y };
    let active = false;
    let frame;
    let timer;

    function activate() {
      active = true;
      try { self.setPointerCapture?.(pointerId); } catch { /* Window still receives pointer events. */ }
      queueDraw();
    }

    function gridBounds() {
      const bounds = panel.getBoundingClientRect();
      const axis = clock.getBoundingClientRect();
      const axisOnRight = axis.left > (bounds.left + bounds.right) / 2;
      const left = axisOnRight ? bounds.left : axis.right;
      const right = axisOnRight ? axis.left : bounds.right;
      return { left, right, top: corner?.getBoundingClientRect().bottom ?? bounds.top, bottom: bounds.bottom };
    }

    function rangeAt(pointer) {
      const bounds = gridBounds();
      const { clientX, clientY } = pointer;
      if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) return null;
      const lane = edge ? source : lanes.find(node => {
        const rect = node.getBoundingClientRect();
        return rect.left <= clientX && clientX < rect.right;
      });
      if (!lane) return null;
      const rect = source.getBoundingClientRect();
      return changeRange(origin, lane.dataset.calendarLane, (clientY - rect.top - initialMinute) * 1440 / rect.height, edge);
    }

    function draw() {
      frame = undefined;
      const { clientX, clientY } = latest;
      const bounds = gridBounds();
      const onGrid = clientX >= bounds.left && clientX <= bounds.right && clientY >= bounds.top && clientY <= bounds.bottom;
      const scrollX = !onGrid || edge ? 0 : clientX < bounds.left + 30 ? -7 : clientX > bounds.right - 30 ? 7 : 0;
      const scrollY = !onGrid ? 0 : clientY < bounds.top + 26 ? -6 : clientY > bounds.bottom - 25 ? 6 : 0;
      const previousX = panel.scrollLeft;
      const previousY = panel.scrollTop;
      if (scrollX || scrollY) panel.scrollBy(scrollX, scrollY);
      const range = rangeAt(latest);
      const day = range && plan.days.find(item => item.date === range.day);
      const invalid = range && Boolean(calendarEditSlot(day, range, origin, task, Boolean(edge)).issue);
      setPreview(previous => sameRange(previous, range) && previous?.invalid === invalid ? previous : range && { ...range, invalid });
      if (panel.scrollLeft !== previousX || panel.scrollTop !== previousY) queueDraw();
    }

    function queueDraw() {
      if (frame === undefined) frame = window.requestAnimationFrame(draw);
    }

    function move(pointer) {
      if (pointer.pointerId !== pointerId) return;
      latest = pointer;
      if (active) queueDraw();
      else if (Math.hypot(pointer.clientX - x, pointer.clientY - y) > 6) {
        if (touch) stop();
        else activate();
      }
    }

    function stop(clearPreview = true) {
      if (active) ignoreClickUntil.current = performance.now() + 360;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('pointerdown', secondPointer, true);
      window.removeEventListener('touchmove', blockScroll, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      self.removeEventListener('lostpointercapture', cancel);
      if (self.hasPointerCapture?.(pointerId)) self.releasePointerCapture(pointerId);
      if (clearPreview && active) setPreview(null);
      cleanup.current = null;
    }

    function finish(pointer) {
      if (pointer.pointerId !== pointerId) return;
      const range = active && rangeAt(pointer);
      stop();
      if (range) propose(origin, range, edge);
    }

    function cancel(pointer) {
      if (pointer.pointerId == null || pointer.pointerId === pointerId) stop();
    }
    function secondPointer(pointer) {
      if (pointer.pointerId !== pointerId) stop();
    }
    function blockScroll(move) {
      if (active && move.cancelable) move.preventDefault();
    }
    function escape(key) {
      if (key.key !== 'Escape' || !active) return;
      key.preventDefault();
      stop();
    }

    cleanup.current = () => stop(false);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('pointerdown', secondPointer, true);
    window.addEventListener('touchmove', blockScroll, { capture: true, passive: false });
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    self.addEventListener('lostpointercapture', cancel);
    if (touch && edge) activate();
    else if (touch) timer = window.setTimeout(activate, 350);
  }

  function keyboard(event, origin) {
    if (!event.altKey || !event.key.startsWith('Arrow')) return;
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const edge = vertical && event.shiftKey ? 'end' : undefined;
    const direction = getComputedStyle(viewport.current).direction === 'rtl' ? -1 : 1;
    const delta = vertical ? (event.key === 'ArrowUp' ? -5 : 5) : 0;
    const index = days.indexOf(origin.day);
    const day = vertical ? origin.day : days[index + (event.key === 'ArrowRight' ? direction : -direction)];
    if (!day) return;
    event.preventDefault();
    if (!event.repeat) propose(origin, changeRange(origin, day, delta, edge), edge);
  }

  function suppressDragClick(event) {
    if (event.detail > 0 && performance.now() < ignoreClickUntil.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return { start, keyboard, preview, suppressDragClick };
}
