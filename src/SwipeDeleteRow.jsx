import { useRef, useState } from 'react';
import { ActionIcon, IconButton } from './components.jsx';

const measureSwipe = (event, start) => ({ x: event.clientX - start.x, y: event.clientY - start.y });

export function SwipeDeleteRow({ children, label, remove }) {
  const gesture = useRef(null);
  const ignoreClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  if (!remove) return children;

  function removeItem() {
    const problem = remove();
    setError(typeof problem === 'string' ? problem : '');
  }

  function begin(event) {
    if (!event.isPrimary || event.button !== 0 || event.target.closest?.('.swipe-delete-keyboard')) return;
    ignoreClick.current = false;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
      width: event.currentTarget.clientWidth, horizontal: false };
  }

  function slide(event) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    const { x, y } = measureSwipe(event, start);
    if (!start.horizontal) {
      if (Math.abs(y) >= 10 && Math.abs(y) > Math.abs(x)) {
        gesture.current = null;
        ignoreClick.current = true;
        return;
      }
      if (Math.abs(x) < 12 || Math.abs(x) <= Math.abs(y) * 1.35) return;
      start.horizontal = true;
      ignoreClick.current = true;
      setError('');
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setOffset(Math.min(start.width, Math.max(-start.width, x)));
  }

  function finish(event) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    setOffset(0);
    if (event.type !== 'pointerup' || !start.horizontal) return;
    const { x, y } = measureSwipe(event, start);
    const threshold = Math.min(132, Math.max(80, start.width * 0.36));
    if (Math.abs(x) >= threshold && Math.abs(x) >= Math.abs(y) * 1.35) removeItem();
  }

  return <div className="swipe-delete-row" data-swipe={offset < 0 ? 'left' : offset > 0 ? 'right' : undefined}
    onPointerDown={begin} onPointerMove={slide} onPointerUp={finish} onPointerCancel={finish}
    onLostPointerCapture={event => { if (event.target === event.currentTarget) finish(event); }}
    onPointerLeave={event => {
      if (gesture.current?.id === event.pointerId && !gesture.current.horizontal) gesture.current = null;
    }}
    onClickCapture={event => {
      if (!ignoreClick.current || event.detail === 0) return;
      ignoreClick.current = false;
      event.stopPropagation();
      event.preventDefault();
    }}>
    {offset !== 0 && <div className="swipe-delete-track" aria-hidden="true"><ActionIcon action="remove" />حذف</div>}
    <div className="swipe-delete-content" style={offset ? { transform: `translateX(${offset}px)` } : undefined}>
      {children}{error && <p className="error" role="alert">{error}</p>}
    </div>
    <IconButton title={label} className="icon-button swipe-delete-keyboard" onClick={removeItem}><ActionIcon action="remove" /></IconButton>
  </div>;
}
