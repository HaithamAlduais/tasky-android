import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import './task-picker.css';

function searchText(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/ـ/g, '').trim().toLocaleLowerCase('ar');
}

export function TaskPicker({ label, value, options, onChange, placeholder = 'اختر من القائمة', disabled = false, multiple = false,
  summary, freezeOptionsWhileOpen = false, canSelect }) {
  const valueId = useId();
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const selected = multiple ? null : options.find(option => String(option.value) === String(value ?? ''));
  const checked = selected?.disabled && String(selected.value) === '' ? null : selected;
  const selectedLabel = multiple ? summary : selected?.label;
  const query = searchText(search);
  const menuOptions = snapshot ?? options;
  const visible = query ? menuOptions.filter(option => searchText(option.label).includes(query)) : menuOptions;
  const selectedOptions = multiple ? menuOptions.filter(option => draft.includes(String(option.value))) : [];
  function close() {
    setOpen(false);
    setSnapshot(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  function moveFocus(event) {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
    const current = buttons.indexOf(event.target);
    if (current < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
  }
  return <>
    <Field label={label}><button ref={trigger} type="button" className="task-picker-trigger" disabled={disabled}
      aria-haspopup="dialog" aria-expanded={open} aria-describedby={valueId}
      onClick={() => {
        setSearch('');
        if (multiple) setDraft(value.map(String));
        if (freezeOptionsWhileOpen) setSnapshot(options);
        setOpen(true);
      }}>
      <span id={valueId} className={selectedLabel != null ? 'task-picker-value' : 'task-picker-value is-placeholder'} dir="auto">{selectedLabel ?? placeholder}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button></Field>
    {open && createPortal(<Sheet title={label} close={close} className="task-picker-sheet"
      footer={multiple && <div className="actions"><button type="button" className="button button-primary" onClick={() => {
        onChange(draft, selectedOptions);
        close();
      }}>تم</button></div>}>
      {menuOptions.length >= 8 && <label className="task-picker-search">
        <Search size={17} aria-hidden="true" />
        <input type="search" dir="auto" autoComplete="off" aria-label="ابحث في الخيارات" placeholder="ابحث في الخيارات"
          value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }} />
      </label>}
      {visible.length > 0 ? <ul className="task-picker-options" onKeyDown={moveFocus}>
        {visible.map(option => {
          const key = String(option.value);
          const active = multiple ? draft.includes(key) : option === checked;
          const conflicts = multiple && !active && !option.disabled && canSelect && !canSelect(option, selectedOptions);
          return <li key={option.value}>
            <button type="button" className="task-picker-option" disabled={conflicts || option.disabled && !(multiple && active)}
              aria-current={!multiple && active ? true : undefined} aria-pressed={multiple ? active : undefined}
              onClick={() => {
                if (multiple) {
                  setDraft(values => active ? values.filter(value => value !== key) : [...values, key]);
                  return;
                }
                if (option !== selected) onChange(key);
                close();
              }}>
              <span className="task-picker-option-copy">
                <span dir="auto">{option.label}</span>
                {(option.detail || conflicts) && <small dir={option.detailDirection ?? 'auto'}>
                  {option.detail}{conflicts && ' · يتداخل مع اختيارك'}
                </small>}
              </span>
              {multiple ? <span className="task-picker-mark" aria-hidden="true">{active && <Check size={14} />}</span> :
                active && <Check size={19} aria-hidden="true" />}
            </button>
          </li>;
        })}
      </ul> : <p className="task-picker-empty" role="status">لا توجد خيارات مطابقة</p>}
    </Sheet>, document.body)}
  </>;
}
