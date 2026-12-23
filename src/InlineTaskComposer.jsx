import { useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { importanceValues } from './task-priority.mjs';
import { num } from './state.mjs';
import './inline-task-composer.css';

export function InlineTaskComposer({ label = 'إضافة مهمة', categories = [], categoryId = '', onSave }) {
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('30');
  const [chosenCategory, setChosenCategory] = useState();
  const [importance, setImportance] = useState('1');
  const [error, setError] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const titleInput = useRef(null);
  const minutesInput = useRef(null);
  const preferredCategory = String(chosenCategory ?? categoryId);
  const category = categories.some(item => String(item.id) === preferredCategory) ? preferredCategory : '';

  function save(event) {
    event.preventDefault();
    const name = title.trim();
    if (!name) { setExpanded(true); titleInput.current?.focus(); return; }
    const duration = Number(minutes);
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
      setError('أدخل مدة من دقيقة إلى ١٤٤٠ دقيقة.');
      minutesInput.current?.focus();
      return;
    }
    const problem = onSave({ title: name, minutes: duration, categoryId: category, importance: Number(importance) });
    if (problem) { setError(problem); return; }
    setTitle('');
    setError('');
    setSavedCount(count => count + 1);
    titleInput.current?.focus();
  }

  function escape(event) {
    if (!expanded || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    titleInput.current?.focus();
    setError('');
    setExpanded(false);
  }

  function leave(event) {
    if (title.trim() || error || !event.relatedTarget || event.currentTarget.contains(event.relatedTarget)) return;
    setExpanded(false);
  }

  return <div className="inline-task-composer">
    <form aria-label={label} className={expanded ? 'inline-task-entry inline-task-fields' : 'inline-task-entry'}
      onSubmit={save} onKeyDown={escape} onBlur={leave} noValidate>
      <label className="inline-task-name">
        <span className="visually-hidden">اسم المهمة</span>
        <input ref={titleInput} value={title} placeholder="اسم المهمة…" dir="auto" maxLength={120} enterKeyHint="done" autoComplete="off"
          onFocus={() => setExpanded(true)} onChange={event => { setTitle(event.target.value); setExpanded(true); setError(''); }} />
      </label>
      {expanded && <>
        <label className="inline-task-minutes">
          <span className="visually-hidden">المدة بالدقائق</span>
          <input ref={minutesInput} type="number" min={1} max={1440} step={1} inputMode="numeric" dir="ltr" value={minutes} enterKeyHint="done"
            onChange={event => { setMinutes(event.target.value); setError(''); }} />
          <small aria-hidden="true">د</small>
        </label>
        <label className="inline-task-choice">
          <span>الفئة</span>
          <select value={category} disabled={!categories.length} onChange={event => { setChosenCategory(event.target.value); setError(''); }}>
            <option value="">بدون فئة</option>
            {categories.map(item => <option value={String(item.id)} key={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label className="inline-task-choice">
          <span>الأولوية</span>
          <select value={importance} onChange={event => { setImportance(event.target.value); setError(''); }}>
            {importanceValues.map(value => <option value={value} key={value}>{num(value)}</option>)}
          </select>
        </label>
        <button type="submit" className="button button-primary inline-task-save" aria-label="حفظ" title="حفظ" disabled={!title.trim()}>
          <Check size={20} aria-hidden="true" />
        </button>
        {error && <p className="error inline-task-error" role="alert">{error}</p>}
      </>}
    </form>
    <span className="visually-hidden" role="status">{savedCount > 0 && <span key={savedCount}>حُفظت المهمة.</span>}</span>
  </div>;
}
