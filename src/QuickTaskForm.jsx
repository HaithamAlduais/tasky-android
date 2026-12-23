
import { CalendarClock, ListPlus, Settings2, Target } from 'lucide-react';
import { ActionIcon, Field, Sheet } from './components.jsx';
import { num } from './state.mjs';
import './quick-task.css';

export function QuickTaskForm({
  close, submit, title, changeTitle, context, reservation, minutes, maxMinutes, changeDuration, category, categories,
  changeCategory, canClearCategory, preview, previewAction, error, canSaveAtRisk, acceptRisk, changeRisk, blocked, openAdvanced,
  batch, batchText, changeBatchText, toggleBatch, batchCount, batchAvailable,
}) {
  const categoryChoices = canClearCategory ? [{ id: '', title: 'بدون فئة' }, ...categories] : categories;
  return <Sheet title={batch ? 'إضافة مهام' : 'إضافة مهمة'} className="quick-task-sheet" close={close} onSubmit={submit}
    headerAction={batchAvailable && <button type="button" className="button button-quiet quick-task-mode" onClick={toggleBatch}>
      <ListPlus size={16} aria-hidden="true" />{batch ? 'مهمة واحدة' : 'عدة مهام'}
    </button>}
    footer={<div className="quick-task-footer">
      <button type="submit" className="button button-primary" disabled={blocked || (batch ? !batchCount : !title.trim())}>
        <ActionIcon action="save" />{batch && batchCount > 0 ? <span>احفظ المهام <bdi>{num(batchCount)}</bdi></span> : 'حفظ'}
      </button>
      {!batch && <button type="button" className="button button-quiet" onClick={openAdvanced}>
        <Settings2 size={17} aria-hidden="true" />خيارات المهمة
      </button>}
    </div>}>
    <div className="quick-task-fields">
      {batch ? <Field label="اكتب اسم مهمة في كل سطر">
        <textarea autoFocus rows={4} required dir="auto" value={batchText} onChange={event => changeBatchText(event.target.value)} />
      </Field> : <Field label="اسم المهمة">
        <input autoFocus required maxLength={120} dir="auto" placeholder="ماذا ستفعل؟" value={title}
          onChange={event => changeTitle(event.target.value)} />
      </Field>}
      {(context || reservation) && <div className="quick-task-context">
        {context && <p><Target size={15} aria-hidden="true" /><span dir="auto">{context}</span></p>}
        {reservation && <p><CalendarClock size={15} aria-hidden="true" /><span>{reservation}</span></p>}
      </div>}
      <div className="quick-task-options" data-paired={categories.length > 0 && Boolean(changeDuration) || undefined}>
        {categories.length > 0 && (categoryChoices.length === 1 && String(category ?? '') === String(categoryChoices[0].id)
          ? <div className="field"><span>الفئة</span><bdi className="quick-task-category-value">{categoryChoices[0].title}</bdi></div>
          : categoryChoices.length <= 2 ? <fieldset className="quick-task-categories">
            <legend>الفئة</legend>
            <div>{categoryChoices.map(item => <button type="button" key={item.id} aria-pressed={String(category ?? '') === String(item.id)}
              onClick={() => changeCategory(String(item.id))}>{item.title}</button>)}</div>
          </fieldset> : <Field label="الفئة">
          <select value={String(category ?? '')} onChange={event => changeCategory(event.target.value)}>
            {(canClearCategory || !category) && <option value="" disabled={!canClearCategory}>{canClearCategory ? 'بدون فئة' : 'اختر فئة'}</option>}
            {categories.map(item => <option key={item.id} value={String(item.id)}>{item.title}</option>)}
          </select>
        </Field>)}
        {changeDuration && <Field label={batch ? 'دقائق لكل مهمة' : 'المدة بالدقائق'}>
          <input required type="number" inputMode="numeric" min={1} max={maxMinutes} value={minutes || ''}
            onChange={event => changeDuration(Number(event.target.value))} />
        </Field>}
      </div>
      {preview && <div className="quick-task-preview" role="status">{preview}</div>}
      {previewAction}
      {canSaveAtRisk && <label className="check-line quick-task-risk"><input type="checkbox" checked={acceptRisk}
        onChange={event => changeRisk(event.target.checked)} />احفظ وأظهر الوقت الناقص في «اليوم»</label>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}

