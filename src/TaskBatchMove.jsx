
import { useId, useState } from 'react';
import { Target } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import { num } from './state.mjs';

const targetKey = ({ goalId, milestoneId }) => JSON.stringify([String(goalId), String(milestoneId ?? '')]);
const matches = (task, target) => String(task.goalId) === String(target.goalId) &&
  String(task.milestoneId ?? '') === String(target.milestoneId ?? '');

export function TaskBatchMove({ rows, goals, initialTarget, apply, close }) {
  const instructions = useId();
  const [target, setTarget] = useState(() => initialTarget ? targetKey(initialTarget) : '');
  const [selected, setSelected] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const destinations = goals.map(goal => ({ goal, choices: [
    { goalId: goal.id, milestoneId: '' },
    ...(goal.milestones ?? []).map(stage => ({ goalId: goal.id, milestoneId: stage.id, title: stage.title })),
  ] }));
  const destination = destinations.flatMap(item => item.choices).find(item => targetKey(item) === target);
  const visible = query.trim() ? rows.filter(({ task }) => task.title.toLocaleLowerCase('ar').includes(query.trim().toLocaleLowerCase('ar'))) : rows;
  const chosen = rows.filter(({ task }) => selected.has(String(task.id)));
  const eligible = destination ? chosen.filter(({ task }) => !matches(task, destination)) : [];
  const submit = event => {
    event.preventDefault();
    if (!destination || !eligible.length) return;
    const problem = apply(eligible.map(({ task, occurrenceDay }) => ({ taskId: task.id, occurrenceDay })),
      { goalId: destination.goalId, milestoneId: destination.milestoneId });
    if (problem) setError(problem);
    else close();
  };
  return <Sheet title="نقل عدة مهام" close={close} onSubmit={submit} className="task-batch-sheet"
    footer={<button type="submit" className="button button-primary" disabled={!eligible.length}>
      <Target size={17} aria-hidden="true" />انقل {eligible.length > 0 && <><bdi>{num(eligible.length)}</bdi> مهام</>}
    </button>}>
    <div className="task-batch-fields">
      <Field label="الوجهة">
        <select value={target} onChange={event => { setTarget(event.target.value); setError(''); }} required>
          <option value="">اختر هدفًا أو مرحلة</option>
          {destinations.map(({ goal, choices }) => <optgroup key={goal.id} label={goal.title}>
            {choices.map(item => <option key={targetKey(item)} value={targetKey(item)}>{item.title ?? goal.title}</option>)}
          </optgroup>)}
        </select>
      </Field>
      {rows.length >= 8 && <Field label="ابحث في المهام"><input type="search" value={query}
        onChange={event => setQuery(event.target.value)} /></Field>}
      <fieldset className="task-batch-choices" aria-describedby={instructions}>
        <legend>اختر المهام</legend>
        <small id={instructions} role="status">المحدد <bdi>{num(chosen.length)}</bdi></small>
        {visible.map(({ task }) => {
          const id = String(task.id);
          return <label className="task-batch-row" key={id}>
            <input type="checkbox" checked={selected.has(id)} onChange={event => {
              const checked = event.target.checked;
              setSelected(current => {
                const next = new Set(current);
                if (checked) next.add(id);
                else next.delete(id);
                return next;
              });
              setError('');
            }} />
            <span><bdi>{task.title}</bdi>{task.repeat && <small>السلسلة المتكررة</small>}</span>
          </label>;
        })}
        {!visible.length && <p className="muted">لا توجد مهام مطابقة.</p>}
      </fieldset>
      {destination && chosen.length > 0 && !eligible.length && <p className="muted">المهام المحددة موجودة في هذه الوجهة.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}

