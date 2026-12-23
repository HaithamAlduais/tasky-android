import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import { SchedulePicker } from './SchedulePicker.jsx';
import { applyPeriodSettings } from './Setup.jsx';
import { id } from './state.mjs';
import { categoriesForTask } from './task-links.mjs';

const palette = ['#4f8f73', '#7865ae', '#4e82a6', '#a56253', '#887a40'];
const titleKey = title => title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');

function changePeriods(settings, categoryId, add, remove, removeAll = false) {
  if (!add.size && !remove.size && !removeAll) return settings;
  const edit = periods => periods.map(period => {
    const members = period.categoryIds ?? [];
    const id = String(period.id);
    if (!removeAll && !add.has(id) && !remove.has(id)) return period;
    const chosen = !removeAll && add.has(id);
    if (members.some(id => String(id) === String(categoryId)) === chosen) return period;
    return { ...period, categoryIds: chosen ? [...members, categoryId] : members.filter(id => String(id) !== String(categoryId)) };
  });
  return { ...settings,
    schedules: Object.fromEntries(Object.entries(settings.schedules).map(([key, periods]) => [key, edit(periods)])),
    overrides: Object.fromEntries(Object.entries(settings.overrides ?? {}).map(([date, value]) =>
      [date, value.blocks ? { ...value, blocks: edit(value.blocks) } : value])),
  };
}

export function AgendaCategoryEditor({ state, original, today, update, close, onCreate }) {
  const [categoryId, setCategoryId] = useState(original?.id);
  const category = state.categories.find(item => item.id === categoryId);
  const upcomingOverrides = Object.entries(state.settings.overrides ?? {}).filter(([date]) => date >= today)
    .flatMap(([, value]) => value.blocks ?? []);
  const periods = new Map();
  for (const period of [...Object.values(state.settings.schedules).flat(), ...upcomingOverrides]) {
    if (!['free', 'work', 'study', 'family'].includes(period.kind ?? 'free') || period.endsOn && period.endsOn < today) continue;
    const id = String(period.id);
    const links = periods.get(id)?.categoryIds ?? [];
    periods.set(id, { ...period, categoryIds: [...new Set([...links, ...(period.categoryIds ?? [])].map(String))] });
  }
  const linked = current => current ? [...periods].filter(([, period]) => period.categoryIds.includes(String(current.id))).map(([id]) => id) : [];
  const [title, setTitle] = useState(original?.title ?? '');
  const [periodIds, setPeriodIds] = useState(() => linked(original));
  const [problem, setProblem] = useState('');
  const [confirm, setConfirm] = useState(false);
  const removable = category && !state.tasks.some(task => categoriesForTask(task).includes(String(category.id))) &&
    !state.goals.some(goal => String(goal.categoryId) === String(category.id));

  function selectCategory(next) {
    setCategoryId(next?.id);
    setTitle(next?.title ?? '');
    setPeriodIds(linked(next));
    setProblem('');
    setConfirm(false);
  }

  function submit(event) {
    event.preventDefault();
    const label = title.trim();
    if (!label) return;
    if (state.categories.some(item => item.id !== categoryId && titleKey(item.title) === titleKey(label))) {
      setProblem('توجد فئة بهذا الاسم.');
      return;
    }
    const item = { ...(category ?? { id: id(), startDate: today, days: [0, 1, 2, 3, 4, 5, 6], split: true,
      minPart: 15, color: palette[state.categories.length % palette.length] }), title: label };
    const previous = linked(category);
    const add = new Set(periodIds.filter(id => !previous.includes(id)));
    const remove = new Set(previous.filter(id => !periodIds.includes(id)));
    if (add.size || remove.size) {
      item.linkedOnly = Boolean(periodIds.length);
      item.generalAccess = !periodIds.length;
    }
    update(current => applyPeriodSettings(current, changePeriods(current.settings, item.id, add, remove), today, new Date(),
      category ? current.categories.map(row => row.id === item.id ? item : row) : [...current.categories, item]));
    if (!category) onCreate?.(item.id);
    close();
  }

  function remove() {
    if (!removable) { setProblem('هذه الفئة مرتبطة بمهام أو أهداف. غيّر فئتها قبل الحذف.'); return; }
    if (!confirm) { setConfirm(true); return; }
    update(current => applyPeriodSettings(current, changePeriods(current.settings, categoryId, new Set(), new Set(), true), today, new Date(),
      current.categories.filter(item => item.id !== categoryId)));
    close();
  }

  return <Sheet title={category ? 'تعديل الفئة' : 'فئة جديدة'} close={close} onSubmit={submit}
    footer={<div className="actions relative-period-footer"><button className="button button-primary" type="submit">حفظ الفئة</button>
      {category && <button className="button button-quiet relative-period-delete" aria-label={confirm ? 'تأكيد حذف الفئة' : 'حذف الفئة'}
        type="button" onClick={remove}><Trash2 size={17} aria-hidden="true" />{confirm && 'تأكيد الحذف'}</button>}</div>}>
    <div className="stack">
      {state.categories.length > 0 && <SchedulePicker label="الفئات" valueLabel={category?.title ?? 'فئة جديدة'}>{closePicker => <div className="schedule-choice-list">
        <button type="button" onClick={() => { selectCategory(null); closePicker(); }}>فئة جديدة<Plus size={17} aria-hidden="true" /></button>
        {state.categories.map(item => <button key={item.id} type="button" aria-pressed={item.id === categoryId}
          onClick={() => { selectCategory(item); closePicker(); }}><bdi>{item.title}</bdi><Pencil size={16} aria-hidden="true" /></button>)}
      </div>}</SchedulePicker>}
      <Field label="اسم الفئة"><input required autoFocus value={title} maxLength={80}
        onChange={event => { setTitle(event.target.value); setProblem(''); }} /></Field>
      {periods.size > 0 && <SchedulePicker label="فترات الحجز" valueLabel={periodIds.length === 1 ? periods.get(periodIds[0])?.title :
        periodIds.length === 2 ? 'فترتان' : periodIds.length ? `${periodIds.length.toLocaleString('ar')} فترات` : 'أي فترة متاحة'}>{closePicker => <>
        <div className="schedule-choice-list" role="group" aria-label="ربط الفترات">
          <button type="button" aria-pressed={!periodIds.length} onClick={() => setPeriodIds([])}>أي فترة متاحة</button>
          {[...periods].map(([id, period]) => <label key={id} className="check-line category-period-choice">
            <input type="checkbox" checked={periodIds.includes(id)} onChange={event => {
              const selected = event.target.checked;
              setPeriodIds(current => selected ? [...current, id] : current.filter(item => item !== id));
            }} /><bdi>{period.title}</bdi>
          </label>)}
        </div>
        <button className="button button-primary" type="button" onClick={closePicker}>تم</button>
      </>}</SchedulePicker>}
      {problem && <p className="error" role="alert">{problem}</p>}
    </div>
  </Sheet>;
}
