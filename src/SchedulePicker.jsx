import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { Sheet } from './components.jsx';
import './schedule-picker.css';

export function SchedulePicker({ label, valueLabel, disabled = false, children }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const description = useId();
  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  return <>
    <button type="button" ref={trigger} className="schedule-picker" aria-label={label} aria-describedby={description}
      aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen(true)}>
      <span>{label}</span>
      <strong id={description}>{valueLabel}</strong>
      {!disabled && <ChevronDown size={14} aria-hidden="true" />}
    </button>
    {open && createPortal(<Sheet title={label} close={close} className="schedule-picker-sheet">{children(close)}</Sheet>, document.body)}
  </>;
}

export function ScheduleChoices({ groups, value, choose }) {
  return <div className="schedule-choices">{groups.filter(group => group.options.length > 0).map(({ label, options }) =>
    <div role="group" aria-label={label} key={label ?? 'options'}>
      {label && <h3>{label}</h3>}
      <div className="schedule-choice-list">{options.map(item => <button key={item.value} type="button" aria-pressed={value === item.value}
        disabled={item.disabled} onClick={() => choose(item.value)}>
        <span>{item.label}</span>{value === item.value && <Check size={16} aria-hidden="true" />}
      </button>)}</div>
    </div>)}</div>;
}
