import { useCallback, useEffect, useRef, useState } from 'react';
import './goal-drag-order.css';

function moveBefore(ids, id, beforeId) {
  if (!ids.includes(id)) return ids;
  const others = ids.filter(other => other !== id);
  const index = beforeId == null ? others.length : others.indexOf(beforeId);
  if (index < 0) return ids;
  return [...others.slice(0, index), id, ...others.slice(index)];
}

function sortableRows(container) {
  return Array.from(container?.children ?? []).filter(row => Object.hasOwn(row.dataset, 'goalOrderId'));
}

export function useGoalDragOrder(ids, onReorder, { labelFor }) {
  const containerRef = useRef(null);
  const gestureRef = useRef(null);
  const scrollFrame = useRef(0);
  const [preview, setPreview] = useState(null);
  const [announcement, setAnnouncement] = useState('');

  const clearGesture = useCallback(() => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = 0;
    if (gesture?.pointerId != null && gesture.handle.hasPointerCapture(gesture.pointerId)) {
      gesture.handle.releasePointerCapture(gesture.pointerId);
    }
    return gesture;
  }, []);

  useEffect(() => () => { clearGesture(); }, [clearGesture]);

  useEffect(() => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.ids.length === ids.length && gesture.ids.every((id, index) => id === ids[index])) return;
    clearGesture();
    setPreview(null);
    if (gesture.lifted) setAnnouncement('أُلغي تغيير الترتيب.');
  }, [ids, clearGesture]);

  function finish(commit) {
    const gesture = clearGesture();
    if (!gesture) return;
    setPreview(null);
    const { id, beforeId, handle, lifted } = gesture;
    if (!lifted) return;
    if (!commit) {
      setAnnouncement('أُلغي تغيير الترتيب.');
      return;
    }
    const next = moveBefore(ids, id, beforeId);
    const position = next.indexOf(id);
    if (position < 0 || position === ids.indexOf(id)) {
      setAnnouncement('الهدف في موضعه الحالي.');
      return;
    }
    onReorder(next);
    setAnnouncement(`انتقل «${labelFor(id)}» إلى الموضع ${position + 1}.`);
    requestAnimationFrame(() => {
      if (!handle.isConnected) return;
      handle.focus({ preventScroll: true });
      handle.scrollIntoView({ block: 'nearest' });
    });
  }

  function updateTarget(gesture) {
    const before = sortableRows(containerRef.current).find(row => {
      if (row.dataset.goalOrderId === gesture.id) return false;
      const bounds = (row.querySelector(':scope > .task-tree-row') ?? row).getBoundingClientRect();
      return gesture.y < bounds.top + bounds.height / 2;
    });
    const beforeId = before?.dataset.goalOrderId ?? null;
    if (gesture.beforeId === beforeId) return;
    gesture.beforeId = beforeId;
    setPreview({ id: gesture.id, beforeId });
  }

  function scrollAtEdge() {
    scrollFrame.current = 0;
    const gesture = gestureRef.current;
    const viewport = gesture?.scrollport;
    if (!gesture?.lifted || !viewport) return;
    const { top, bottom, height } = viewport.getBoundingClientRect();
    const edge = Math.min(54, height / 4);
    const fromTop = Math.max(0, Math.min(1, (top + edge - gesture.y) / edge));
    const fromBottom = Math.max(0, Math.min(1, (gesture.y - bottom + edge) / edge));
    const step = Math.round((fromBottom - fromTop) * 18);
    const before = viewport.scrollTop;
    viewport.scrollTop += step;
    if (viewport.scrollTop === before) return;
    updateTarget(gesture);
    scrollFrame.current = requestAnimationFrame(scrollAtEdge);
  }

  function startPointer(event, id) {
    if (ids.length < 2 || !event.isPrimary || event.button !== 0 || gestureRef.current) return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    handle.focus({ preventScroll: true });
    event.preventDefault();
    gestureRef.current = { id, ids, handle, pointerId: event.pointerId, startY: event.clientY, y: event.clientY,
      beforeId: ids[ids.indexOf(id) + 1] ?? null, scrollport: containerRef.current?.closest('.main-content') };
  }

  function movePointer(event) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gesture.y = event.clientY;
    if (!gesture.lifted) {
      if (Math.abs(gesture.y - gesture.startY) < 6) return;
      gesture.lifted = true;
      setPreview({ id: gesture.id, beforeId: gesture.beforeId });
    }
    updateTarget(gesture);
    if (!scrollFrame.current) scrollFrame.current = requestAnimationFrame(scrollAtEdge);
  }

  function endPointer(event) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const drop = event.type === 'pointerup';
    if (drop && gesture.lifted) {
      gesture.y = event.clientY;
      updateTarget(gesture);
    }
    finish(drop);
  }

  function onKeyDown(event, id) {
    const gesture = gestureRef.current;
    if (event.key === 'Escape' && gesture) {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    } else if ([' ', 'Enter'].includes(event.key) && (!gesture || gesture.pointerId == null)) {
      event.preventDefault();
      if (event.repeat || ids.length < 2) return;
      if (gesture) finish(true);
      else {
        const beforeId = ids[ids.indexOf(id) + 1] ?? null;
        gestureRef.current = { id, ids, beforeId, handle: event.currentTarget, lifted: true };
        setPreview({ id, beforeId });
        setAnnouncement(`تم اختيار «${labelFor(id)}». استخدم السهمين لنقله، ثم اضغط الإدخال لتثبيت الموضع.`);
      }
    } else if (gesture?.id === id && gesture.pointerId == null && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const shown = moveBefore(ids, id, gesture.beforeId);
      const moveTo = shown.indexOf(id) + (event.key === 'ArrowUp' ? -1 : 1);
      if (moveTo < 0 || moveTo >= shown.length) return;
      const beforeId = ids.filter(other => other !== id)[moveTo] ?? null;
      gesture.beforeId = beforeId;
      setPreview({ id, beforeId });
      setAnnouncement(`الموضع ${moveTo + 1} من ${shown.length}.`);
      const edgeId = beforeId ?? shown.filter(other => other !== id).at(-1);
      sortableRows(containerRef.current).find(row => row.dataset.goalOrderId === edgeId)?.scrollIntoView({ block: 'nearest' });
    }
  }

  const reordered = preview ? moveBefore(ids, preview.id, preview.beforeId) : ids;
  const positionChanged = preview && ids.indexOf(preview.id) !== reordered.indexOf(preview.id);
  const markerId = positionChanged ? preview.beforeId ?? ids.filter(other => other !== preview.id).at(-1) : null;
  return {
    containerRef, announcement,
    rowProps: id => ({
      'data-goal-order-id': id,
      'data-goal-order-dragging': preview?.id === id ? '' : undefined,
      'data-goal-order-edge': markerId === id ? preview.beforeId == null ? 'after' : 'before' : undefined,
    }),
    handleProps: id => ({
      type: 'button',
      className: 'icon-button goal-drag-handle',
      'aria-label': `اسحب لترتيب ${labelFor(id)}`,
      'aria-pressed': preview?.id === id,
      'aria-keyshortcuts': 'Space ArrowUp ArrowDown Enter Escape',
      title: 'اسحب لتغيير الترتيب',
      onPointerDown: event => startPointer(event, id),
      onPointerMove: movePointer,
      onPointerUp: endPointer,
      onPointerCancel: endPointer,
      onLostPointerCapture: endPointer,
      onKeyDown: event => onKeyDown(event, id),
      onBlur: () => {
        const gesture = gestureRef.current;
        if (gesture?.id === id && gesture.pointerId == null) finish(false);
      },
    }),
  };
}
