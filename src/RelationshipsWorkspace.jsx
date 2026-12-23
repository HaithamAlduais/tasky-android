import { useState } from 'react';
import { ChevronLeft, Plus } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import { id, mins, num } from './state.mjs';
import { cadenceFromInput, cadenceToInput, cadenceUnits, importanceLevels, relationshipEntries, relationshipGroupList, relationshipGroupOf,
  removeRelationship, saveRelationship, saveRelationshipGroup } from './relationships.mjs';
import './relationships.css';

const importanceNames = { 5: 'عالية جدًا', 4: 'عالية', 3: 'متوسطة', 2: 'منخفضة', 1: 'منخفضة جدًا' };
const NEW_GROUP = '__new-group';

/**
 * Add/edit one person: «داخل فئة الأسرة كل شخص… وكم وقته هو ومتى».
 * The header "+" renders it with no `original` (a new person), optionally inside a category.
 */
export function RelationshipEditor({ original, today, save, close, records, initialGroup, onSaved }) {
  const groups = relationshipGroupList(records);
  const [draft, setDraft] = useState(() => ({ id: original?.id ?? id(), title: '', importance: 3,
    intention: '', weakPoints: '', lastContactDay: '', ...original,
    group: original ? relationshipGroupOf(original, records) : initialGroup ?? 'family',
    minutes: original?.minutes ? String(original.minutes) : '' }));
  const [newGroup, setNewGroup] = useState('');
  const [cadence, setCadence] = useState(() => cadenceToInput(original?.cadenceDays));
  const [issue, setIssue] = useState('');
  const [removing, setRemoving] = useState(false);
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }));

  function submit(event) {
    event.preventDefault();
    const cadenceDays = cadenceFromInput(cadence.amount, cadence.unit);
    if (cadenceDays === null) { setIssue('اختر تكرارًا صحيحًا.'); return; }
    let saved;
    const error = save(current => {
      let list = current;
      let group = draft.group;
      if (group === NEW_GROUP) {
        const created = saveRelationshipGroup(list, { id: id(), title: newGroup });
        if (created.issue) throw Error(created.issue);
        list = created.records;
        group = created.id;
      }
      const { legacyCategory, ...fields } = draft;
      const result = saveRelationship(list, { ...fields, group, cadenceDays, minutes: draft.minutes }, today);
      if (result.issue) throw Error(result.issue);
      saved = result.records.find(item => item.id === draft.id);
      return result.records;
    });
    if (error) setIssue(error);
    else { onSaved?.(saved); close(); }
  }

  function remove() {
    const error = save(current => removeRelationship(current, draft.id));
    if (error) setIssue(error);
    else close();
  }

  return <Sheet title={original ? 'تعديل الشخص' : 'شخص جديد'} close={close} onSubmit={submit}
    footer={<button className="button button-primary" type="submit">حفظ</button>}>
    <div className="stack">
      <Field label="الاسم"><input required autoFocus maxLength={60} dir="auto" value={draft.title} onChange={event => change('title', event.target.value)} /></Field>
      <Field label="الفئة"><select value={draft.group} onChange={event => change('group', event.target.value)}>
        {!draft.group && <option value="">بلا فئة</option>}
        {groups.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        <option value={NEW_GROUP}>فئة جديدة…</option>
      </select></Field>
      {draft.group === NEW_GROUP && <Field label="اسم الفئة الجديدة"><input required maxLength={40} dir="auto" value={newGroup}
        placeholder="مثل: زملاء الدراسة" onChange={event => setNewGroup(event.target.value)} /></Field>}
      <div className="form-grid">
        <Field label="كم وقته بالدقائق"><input type="number" inputMode="numeric" min="5" max="600" placeholder="٣٠"
          value={draft.minutes} onChange={event => change('minutes', event.target.value)} /></Field>
        <Field label="متى · كل"><input type="number" inputMode="numeric" min="1" max={cadence.unit === 'weeks' ? 52 : 365}
          placeholder="عند الحاجة" value={cadence.amount} onChange={event => setCadence(current => ({ ...current, amount: event.target.value }))} /></Field>
        <Field label="الوحدة"><select value={cadence.unit} onChange={event => setCadence(current => ({ ...current, unit: event.target.value }))}>
          {cadenceUnits.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></Field>
        <Field label="الأهمية"><select value={draft.importance} onChange={event => change('importance', Number(event.target.value))}>
          {importanceLevels.map(level => <option value={level} key={level}>{num(level)} · {importanceNames[level]}</option>)}
        </select></Field>
      </div>
      <details className="relationships-more">
        <summary>تفاصيل</summary>
        <div className="stack">
          <Field label="الخطوة القادمة"><input maxLength={160} dir="auto" value={draft.intention} onChange={event => change('intention', event.target.value)} /></Field>
          <Field label="نقاط الضعف التي أساعده فيها"><textarea maxLength={500} rows={3} dir="auto" value={draft.weakPoints ?? ''}
            onChange={event => change('weakPoints', event.target.value)} /></Field>
          <Field label="آخر تواصل"><input type="date" max={today} value={draft.lastContactDay} onChange={event => change('lastContactDay', event.target.value)} /></Field>
        </div>
      </details>
      {original && <div className="actions">
        {removing ? <>
          <button className="button button-danger" type="button" onClick={remove}>تأكيد الحذف</button>
          <button className="button button-quiet" type="button" onClick={() => setRemoving(false)}>إلغاء الحذف</button>
        </> : <button className="button button-quiet" type="button" onClick={() => setRemoving(true)}>حذف الشخص</button>}
      </div>}
      {issue && <p className="error" role="alert">{issue}</p>}
    </div>
  </Sheet>;
}

/**
 * Tapping «العلاقات والراحة» in the calendar: pick the person (or add one), then their time is booked there,
 * the same way a tap in «فترة العمل» adds a task.
 */
export function RelationshipTimeSheet({ records, today, save, close, slotLabel, choose }) {
  const [adding, setAdding] = useState(false);
  const items = relationshipEntries(records);
  const groups = relationshipGroupList(records);
  if (adding) return <RelationshipEditor today={today} save={save} records={records} close={() => setAdding(false)}
    onSaved={person => person && choose(person)} />;
  return <Sheet title="وقت في العلاقات" close={close}>
    <div className="stack">
      {slotLabel && <small className="muted">{slotLabel}</small>}
      {groups.map(([key, label]) => {
        const people = items.filter(item => relationshipGroupOf(item, records) === key);
        return people.length ? <div className="relationships-group" key={key}><h3>{label}</h3>
          <ul className="relationships-list rows">{people.map(person => <li key={person.id}>
            <button type="button" className="line-button" onClick={() => choose(person)}>
              <span><strong dir="auto">{person.title}</strong>{person.minutes ? <small>{mins(person.minutes)}</small> : null}</span>
              <ChevronLeft size={17} aria-hidden="true" />
            </button></li>)}</ul></div> : null;
      })}
      <button type="button" className="button" onClick={() => setAdding(true)}><Plus size={17} aria-hidden="true" />شخص جديد</button>
    </div>
  </Sheet>;
}

