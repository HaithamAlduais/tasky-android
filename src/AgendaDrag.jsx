import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './agenda-drag.css';

const holdDuration = 360;
const holdSlop = 9;
const clickGrace = 600;
const previewDwell = 70;
const dropSelector = '[data-agenda-drop-key]';
const intentLabels = {
  before: 'قبلها',
  after: 'إدراج بعدها',
  'depends-on': 'بعدها · ربط',
  slot: 'هذا الوقت',
  assignment: 'هذه المرحلة',
};
const clamp = (number, min, max) => Math.max(min, Math.min(number, max));
const labelOf = payload => payload?.title || payload?.task?.title || payload?.label || 'المهمة';
const scopedSequence = (source, landing) => source.orderScope && landing?.placement === 'depends-on' &&
  `«${labelOf(source)}» بعد اكتمال «${labelOf(landing.item.payload)}»`;

function scrollViewport(container) {
  for (let node = container; node && node !== document.body; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return document.scrollingElement;
}

function viewportBounds(viewport) {
  if (viewport === document.scrollingElement) return { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
  return viewport.getBoundingClientRect();
}

function rowPlacement(node, y) {
  const { top, bottom, height } = node.getBoundingClientRect();
  const edge = Math.min(height / 3, clamp(height / 4, 12, 20));
  if (y < top + edge) return 'before';
  return y >= bottom - edge ? 'after' : 'depends-on';
}

function canLift(element) {
  const button = element.closest('button');
  return (!button || button.matches('.task-copy, [data-agenda-drag-handle]')) &&
    !element.closest('input, textarea, select, a, label, summary, [contenteditable], [data-agenda-no-drag]');
}

function Feedback({ previewRef, announcementRef }) {
  return <>
    <span ref={announcementRef} className="visually-hidden" role="status" />
    {createPortal(
      <div ref={previewRef} className="agenda-drag-preview" dir="rtl" aria-hidden="true" hidden>
        <strong dir="auto" />
        <span />
        <small dir="auto" hidden />
      </div>,
      document.body,
    )}
  </>;
}

/**
 * Draggable task rows and read-only destinations inside one scrollable agenda.
 * Fall back to normal editor and menu actions for keyboard or simple taps.
 */
export function useAgendaDrag({ onDrop, previewMove, onSwipe } = {}) {
  const containerRef = useRef(null);
  const entries = useRef(new Map());
  const controller = useRef(null);
  const callbacks = useRef({ onDrop, previewMove, onSwipe });
  const previewRef = useRef(null);
  const announcementRef = useRef(null);

  useLayoutEffect(() => { callbacks.current = { onDrop, previewMove, onSwipe }; }, [onDrop, previewMove, onSwipe]);

  useEffect(() => {
    let gesture = null;
    let motionFrame = 0;
    let preventClick = null;

    function announce(message) {
      const element = announcementRef.current;
      if (element && element.textContent !== message) element.textContent = message;
    }

    function clearTarget(held) {
      held.targetElement?.removeAttribute('data-agenda-drop-zone');
      held.targetElement?.removeAttribute('data-agenda-drop-blocked');
      held.targetElement?.removeAttribute('data-agenda-drop-sequence');
    }

    function stop() {
      const held = gesture;
      gesture = null;
      cancelAnimationFrame(motionFrame);
      motionFrame = 0;
      if (!held) return null;
      clearTimeout(held.timer);
      clearTimeout(held.previewTimer);
      clearTarget(held);
      held.source.element.removeAttribute('data-agenda-lifted');
      if (previewRef.current) previewRef.current.hidden = true;
      if (held.capture.hasPointerCapture?.(held.pointerId)) {
        held.capture.releasePointerCapture(held.pointerId);
      }
      return held;
    }

    function eventFor(held, target, placement) {
      return { source: held.source.payload, target: target.payload, placement };
    }

    function targetAt(held) {
      const root = containerRef.current;
      let node = document.elementFromPoint(held.x, held.y)?.closest(dropSelector);
      while (node && root?.contains(node)) {
        const item = entries.current.get(node.dataset.agendaDropKey);
        if (item?.element === node && item.target && item.key !== held.source.key) {
          const scope = held.source.payload.orderScope;
          if (scope && item.kind === 'row') {
            const peer = item.payload.orderScope;
            if (!peer || peer.kind !== scope.kind || String(peer.id) !== String(scope.id) ||
                String(item.payload.taskId) === String(held.source.payload.taskId)) return null;
            return { item, placement: 'depends-on' };
          }
          const placement = item.kind === 'row' ? rowPlacement(node, held.y) : item.kind;
          return { item, placement };
        }
        if (item?.key === held.source.key && item.kind === 'row') break;
        node = node.parentElement?.closest(dropSelector);
      }
      return null;
    }

    function targetKey(landing) {
      return landing && `${landing.placement}:${landing.item.key}`;
    }

    function showIntent(held, landing, review) {
      const ghost = previewRef.current;
      const sequence = scopedSequence(held.source.payload, landing);
      const label = landing && intentLabels[landing.placement];
      const detail = (!sequence || review?.blocked) && review?.message;
      if (ghost) {
        const [heading, intent, details] = ghost.children;
        heading.textContent = sequence || labelOf(held.source.payload);
        intent.textContent = label || 'اختر موضع المهمة';
        intent.hidden = Boolean(sequence);
        details.textContent = detail || '';
        details.hidden = !detail;
        ghost.toggleAttribute('data-blocked', Boolean(review?.blocked));
      }
      held.targetElement?.toggleAttribute('data-agenda-drop-blocked', Boolean(review?.blocked));
      if (landing) announce(`${sequence || `${label} · ${labelOf(landing.item.payload)}`}${detail ? `. ${detail}` : ''}`);
      else announce('اختر موضع المهمة.');
    }

    function changeTarget(held, landing) {
      const key = targetKey(landing);
      if (held.targetKey === key && held.targetElement === landing?.item.element) return;
      clearTimeout(held.previewTimer);
      clearTarget(held);
      held.targetKey = key;
      held.targetElement = landing?.item.element;
      const version = ++held.previewVersion;
      if (landing) {
        held.targetElement.dataset.agendaDropZone = landing.placement;
        held.targetElement.toggleAttribute('data-agenda-drop-sequence', Boolean(scopedSequence(held.source.payload, landing)));
      }
      showIntent(held, landing, held.previewCache.get(key));
      if (!landing || !callbacks.current.previewMove || held.previewCache.has(key)) return;

      // Paint the destination before calculating a schedule.
      held.previewTimer = setTimeout(async () => {
        if (gesture !== held || held.targetKey !== key) return;
        const latest = targetAt(held);
        if (targetKey(latest) !== key) return;
        try {
          const review = await callbacks.current.previewMove?.(eventFor(held, latest.item, latest.placement));
          if (gesture !== held || held.previewVersion !== version || targetKey(targetAt(held)) !== key) return;
          if (review) held.previewCache.set(key, review);
          showIntent(held, latest, review);
        } catch {
          // Keep the current destination visible. Releasing still runs the full validation.
        }
      }, previewDwell);
    }

    function render(held) {
      changeTarget(held, targetAt(held));
      const ghost = previewRef.current;
      if (ghost) {
        const width = Math.max(0, Math.min(224, innerWidth - 24));
        const below = held.y < 110;
        const x = clamp(held.x, width / 2 + 12, innerWidth - width / 2 - 12);
        const y = clamp(held.y + (below ? 16 : -16), 10, innerHeight - 10);
        ghost.style.setProperty('--drag-x', `${x}px`);
        ghost.style.setProperty('--drag-y', `${y}px`);
        ghost.toggleAttribute('data-below', below);
      }
    }

    function finish(commit) {
      if (!gesture) return;
      const landing = commit && gesture.lifted && targetAt(gesture);
      const held = stop();
      if (!held.lifted && !held.swiping) return;
      preventClick = { until: performance.now() + clickGrace, x: held.x, y: held.y, pointerId: held.pointerId };
      if (held.swiping) {
        const delta = held.x - held.startX;
        const threshold = clamp(held.source.element.clientWidth * .2, 45, 82);
        if (commit && Math.abs(delta) >= threshold && Math.abs(delta) > Math.abs(held.y - held.startY) * 1.4 &&
            held.source.element.isConnected) {
          const leftToRight = getComputedStyle(held.source.element).direction === 'ltr';
          callbacks.current.onSwipe?.(held.source.payload, (delta < 0) === leftToRight ? 'start' : 'end');
        }
        return;
      }
      if (!landing) {
        announce('أُلغي النقل.');
        return;
      }
      const change = eventFor(held, landing.item, landing.placement);
      const preview = held.previewCache.get(targetKey(landing));
      announce(preview?.message || scopedSequence(held.source.payload, landing) || `اختير الموضع ${intentLabels[landing.placement]}.`);
      callbacks.current.onDrop?.({ ...change, preview });
    }

    function scrollAtEdge(held) {
      if (!held.viewport) return false;
      const bounds = viewportBounds(held.viewport);
      const edge = Math.min(55, (bounds.bottom - bounds.top) / 4);
      if (!edge || held.x < bounds.left || held.x > bounds.right || held.y < bounds.top - 22 || held.y > bounds.bottom + 22) return false;
      const above = clamp((bounds.top + edge - held.y) / edge, 0, 1);
      const below = clamp((held.y - bounds.bottom + edge) / edge, 0, 1);
      const distance = Math.round((below - above) * 16);
      if (!distance) return false;
      const before = held.viewport.scrollTop;
      held.viewport.scrollTop += distance;
      return held.viewport.scrollTop !== before;
    }

    function paintFrame() {
      motionFrame = 0;
      const held = gesture;
      if (!held?.lifted) return;
      if (!held.source.element.isConnected) { finish(false); return; }
      const scrolling = scrollAtEdge(held);
      render(held);
      if (scrolling) queueFrame();
    }

    function queueFrame() {
      if (!motionFrame) motionFrame = requestAnimationFrame(paintFrame);
    }

    function lift(held) {
      if (gesture !== held) return;
      const underPointer = document.elementFromPoint(held.x, held.y)?.closest(dropSelector);
      if (underPointer !== held.source.element || !containerRef.current?.contains(held.source.element)) {
        finish(false);
        return;
      }
      held.lifted = true;
      try { held.capture.setPointerCapture?.(held.pointerId); } catch { /* Window listeners still receive pointer events. */ }
      if (held.pointerType !== 'mouse') {
        try { navigator.vibrate?.(20); } catch { /* Optional haptics may be disabled by the device. */ }
      }
      held.source.element.setAttribute('data-agenda-lifted', '');
      const label = labelOf(held.source.payload);
      const ghost = previewRef.current;
      if (ghost) ghost.firstElementChild.textContent = label;
      render(held);
      if (ghost) ghost.hidden = false;
      announce(`رُفعت ${label}. اختر موضعها.`);
      queueFrame();
    }

    function begin(event, key) {
      const source = entries.current.get(key);
      const node = event.target;
      if (!event.isPrimary || event.button !== 0 || gesture || !source?.source || !(node instanceof Element) || !canLift(node)) return;
      if (event.pointerType === 'touch' && Math.min(event.clientX, innerWidth - event.clientX) < 18) return;
      const canDrop = callbacks.current.onDrop && [...entries.current.values()].some(item => item.key !== key && item.target);
      if (!canDrop && !callbacks.current.onSwipe) return;
      const held = { pointerId: event.pointerId, pointerType: event.pointerType, source, capture: node,
        x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
        viewport: scrollViewport(containerRef.current), previewCache: new Map(), previewVersion: 0 };
      gesture = held;
      if (canDrop) held.timer = setTimeout(() => lift(held), holdDuration);
    }

    function anotherPointer(event) {
      preventClick = null;
      if (gesture && gesture.pointerId !== event.pointerId) finish(false);
    }

    function move(event) {
      const held = gesture;
      if (!held || event.pointerId !== held.pointerId) return;
      held.x = event.clientX;
      held.y = event.clientY;
      if (!held.lifted && !held.swiping) {
        const x = Math.abs(held.x - held.startX), y = Math.abs(held.y - held.startY);
        if (Math.hypot(x, y) <= holdSlop) return;
        if (!callbacks.current.onSwipe || x <= y * 1.4) { finish(false); return; }
        held.swiping = true;
        clearTimeout(held.timer);
        try { held.capture.setPointerCapture?.(held.pointerId); } catch { /* Window listeners own the gesture. */ }
      }
      if (!held.source.element.isConnected) { finish(false); return; }
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      if (held.lifted) queueFrame();
    }

    function end(event) {
      const held = gesture;
      if (!held || event.pointerId !== held.pointerId) return;
      const drop = event.type === 'pointerup';
      if (held.lifted || held.swiping) {
        if (drop) {
          held.x = event.clientX;
          held.y = event.clientY;
        }
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
      }
      finish(drop);
    }

    function touchMove(event) {
      if (!gesture || (!gesture.lifted && !gesture.swiping) || gesture.pointerType !== 'touch') return;
      if (event.touches.length > 1) { finish(false); return; }
      if (event.cancelable) event.preventDefault();
    }

    function keyDown(event) {
      if (event.key !== 'Escape' || !gesture?.lifted) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }

    function appBack(event) {
      if (!gesture?.lifted && !gesture?.swiping) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish(false);
    }

    function click(event) {
      if (!preventClick || event.detail === 0 || performance.now() > preventClick.until) return;
      const samePointer = event.pointerId === preventClick.pointerId;
      const samePoint = Math.hypot(event.clientX - preventClick.x, event.clientY - preventClick.y) < holdSlop;
      if (!samePointer && !samePoint) return;
      preventClick = null;
      event.preventDefault();
      event.stopPropagation();
    }

    function contextMenu(event) {
      if (!gesture?.lifted || !gesture.source.element.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
    }

    function lostCapture(event) {
      if (event.target === gesture?.capture && event.pointerId === gesture.pointerId) finish(false);
    }

    const blur = () => finish(false);
    const visibility = () => { if (document.hidden) finish(false); };
    controller.current = { begin, cancel: blur };
    window.addEventListener('pointerdown', anotherPointer, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('lostpointercapture', lostCapture, true);
    window.addEventListener('touchmove', touchMove, { capture: true, passive: false });
    window.addEventListener('contextmenu', contextMenu, true);
    window.addEventListener('keydown', keyDown, true);
    window.addEventListener('baytna-back', appBack, true);
    window.addEventListener('click', click, true);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stop();
      controller.current = null;
      window.removeEventListener('pointerdown', anotherPointer, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('lostpointercapture', lostCapture, true);
      window.removeEventListener('touchmove', touchMove, true);
      window.removeEventListener('contextmenu', contextMenu, true);
      window.removeEventListener('keydown', keyDown, true);
      window.removeEventListener('baytna-back', appBack, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  function bind(key, payload, kind, { source = false, target = true } = {}) {
    const entry = { key: String(key), payload, kind, source, target };
    return {
      ref: element => {
        if (element) {
          entry.element = element;
          entries.current.set(entry.key, entry);
        } else if (entries.current.get(entry.key) === entry) entries.current.delete(entry.key);
      },
      'data-agenda-drop-key': entry.key,
      'data-agenda-drag-source': source || undefined,
      ...(source && { onPointerDown: event => controller.current?.begin(event, entry.key) }),
    };
  }

  return {
    containerRef,
    rowProps: (key, payload, options) => bind(key, payload, 'row', { source: true, ...options }),
    slotProps: (key, payload) => bind(key, payload, 'slot'),
    destinationProps: (key, payload) => bind(key, payload, 'assignment'),
    cancel: () => controller.current?.cancel(),
    feedback: <Feedback previewRef={previewRef} announcementRef={announcementRef} />,
  };
}
