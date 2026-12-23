import { cloneElement, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Bell, Calendar, Check, ChevronDown, ChevronLeft, Clock3, Download, Filter, FolderOpen,
  List, Pencil, Plus, RotateCcw, Save, Settings2, Trash2, Undo2, X } from 'lucide-react';

const actionIcons = { next: ArrowLeft, back: ArrowRight, alerts: Bell, calendar: Calendar, confirm: Check, open: ChevronLeft,
  time: Clock3, install: Download, filter: Filter, folder: FolderOpen, list: List,
  edit: Pencil, add: Plus, reset: RotateCcw, save: Save, settings: Settings2, remove: Trash2, undo: Undo2, close: X };

export function ActionIcon({ action, size = 17 }) {
  const Icon = actionIcons[action];
  return Icon ? <Icon className="action-icon" size={size} aria-hidden="true" focusable="false" /> : null;
}

export function ActionMenu({ label, icon = 'list', iconOnly = false, children, ...props }) {
  const menu = useRef(null);
  const trigger = useRef(null);
  return <details ref={menu} className={`action-menu${iconOnly ? ' action-menu-icon' : ''}`} {...props} onKeyDown={event => {
    if (event.key !== 'Escape' || !menu.current.open || !menu.current.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    menu.current.open = false;
    trigger.current.focus();
  }}>
    <summary ref={trigger} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}>
      <ActionIcon action={icon} size={iconOnly ? 19 : 17} />
      {!iconOnly && <><span>{label}</span><ChevronDown className="action-menu-caret" size={15} aria-hidden="true" /></>}
    </summary>
    <div className="action-menu-options" onClick={event => {
      const button = event.target.closest?.('button');
      if (!button || !event.currentTarget.contains(button) || button.disabled || button.closest('form') || button.matches('[aria-pressed], [aria-expanded]')) return;
      menu.current.open = false;
      trigger.current.focus();
    }}>{children}</div>
  </details>;
}

export function Header({ title, detail, right, className = '', as: Heading = 'h2' }) {
  return <div className={`section-head${right ? ' section-head-tools' : ''} ${className}`}><div><Heading>{title}</Heading>{detail && <p className="muted">{detail}</p>}</div>{right}</div>;
}

export function Field({ label, children, hint, aside }) {
  const id = useId();
  const control = cloneElement(children, {
    ...(aside && { id }),
    'aria-labelledby': `${id}-label`, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}),
  });
  const detail = hint && <small id={`${id}-hint`}>{hint}</small>;
  if (aside) return <div className="field"><div className="field-heading"><label id={`${id}-label`} htmlFor={id}>{label}</label>{aside}</div>
    {control}{detail}</div>;
  return <label className="field"><span id={`${id}-label`}>{label}</span>{control}{detail}</label>;
}

export function IconButton({ title, children, ...props }) {
  return <button className="icon-button" type="button" aria-label={title} title={title} {...props}>{children}</button>;
}

export function AddButton({ label, onClick, iconOnly = false, ...props }) {
  if (iconOnly) return <IconButton title={label} className="icon-button button-primary" onClick={onClick} {...props}><ActionIcon action="add" size={21} /></IconButton>;
  return <button type="button" className="button button-primary" onClick={onClick} {...props}><ActionIcon action="add" size={18} />{label}</button>;
}

export function HeaderAdd({ slot, label = 'إضافة', ...props }) {
  const button = <IconButton title={label} className="icon-button header-add" {...props}><ActionIcon action="add" size={22} /></IconButton>;
  return slot === undefined ? button : slot && createPortal(button, slot);
}

export function Empty({ icon: Icon, title, detail, action }) {
  return <div className="empty-state">{Icon && <Icon size={26} strokeWidth={1.6} />}<strong>{title}</strong>{detail && <p>{detail}</p>}{action}</div>;
}

export function Sheet({ title, close, children, className = '', headerAction, footer, onSubmit }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const element = ref.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  const dismiss = () => {
    if (ref.current.open) ref.current.close();
    close();
  };
  const Frame = onSubmit ? 'form' : 'article';
  return <dialog ref={ref} className={`sheet ${className}`} aria-label={title} onCancel={event => { event.stopPropagation(); event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) { event.stopPropagation(); dismiss(); } }}>
    <Frame className={`sheet-frame${footer ? ' sheet-frame-with-footer' : ''}`} onSubmit={onSubmit}>
      <header><h2>{title}</h2><div className="sheet-actions">{headerAction}<IconButton title="إغلاق" onClick={dismiss}><ActionIcon action="close" size={20} /></IconButton></div></header>
      <div className="sheet-body">{children}</div>
      {footer && <footer className="sheet-footer">{footer}</footer>}
    </Frame>
  </dialog>;
}

export function DaysPicker({ label, days, update, names, start = 6 }) {
  return <fieldset className="day-field"><legend>{label}</legend><div className="day-options">
    {Array.from({ length: 7 }, (_, index) => (start + index) % 7).map(day =>
      <button key={day} type="button" aria-pressed={days.includes(day)}
        onClick={() => update(days.includes(day) ? days.filter(value => value !== day) : [...days, day])}>{names[day]}</button>)}
  </div></fieldset>;
}
