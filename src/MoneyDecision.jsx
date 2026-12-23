import { useRef, useState } from 'react';
import { Field, Sheet } from './components.jsx';
import { formatFinanceDisplayAmount } from './finance.mjs';
import { dateLabel, localDay, mins } from './state.mjs';
import { planningProfile } from './profile.mjs';
import { clockLabel, shiftDate } from './schedule.mjs';
import { moneyDecisionCurrency, moneyDecisionDays, moneyProjection, moneyWorkMove, moneyWorkTasks,
  readMoneyDecision, readWorkPayout, reviewMoneySchedule } from './money-decision.mjs';
import './money-decision.css';

function DateAmounts({ title, kind, rows, today, add, remove, edit }) {
  return <fieldset className="money-decision-fields">
    <legend>{title}</legend>
    {rows.map((row, index) => <div className="money-decision-date-amount" key={row.id}>
      <Field label={`مبلغ ${kind} ${index + 1} (ر.س)`}>
        <input value={row.amount} inputMode="decimal" dir="auto" required onChange={event => edit(row.id, 'amount', event.target.value)} />
      </Field>
      <Field label={`تاريخ ${kind} ${index + 1}`}>
        <input value={row.date} type="date" min={today} required onChange={event => edit(row.id, 'date', event.target.value)} />
      </Field>
      {(kind !== 'الدفعة' || rows.length > 1) && <button type="button" className="button button-quiet"
        onClick={() => remove(row.id)} aria-label={`أزل ${kind} ${index + 1}`}>إزالة</button>}
    </div>)}
    {rows.length < 8 && <button type="button" className="button button-quiet" onClick={add}>أضف {kind === 'الدفعة' ? 'دفعة' : 'تحصيلًا مؤكدًا'}</button>}
  </fieldset>;
}

function Amount({ value }) {
  return <span><bdi>{formatFinanceDisplayAmount(Math.abs(value), moneyDecisionCurrency)}</bdi> ر.س</span>;
}

function Position({ balance }) {
  return balance < 0 ? <span className="error">عجز <Amount value={balance} /></span> :
    <span>متبقٍّ <Amount value={balance} /></span>;
}

function Coverage({ rows, withWork }) {
  return <table className="money-decision-result">
    <caption>عند كل استحقاق</caption>
    <thead><tr><th scope="col">الاستحقاق</th><th scope="col">الرصيد الأساسي</th>
      {withWork && <th scope="col">مع العمل المقترح</th>}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={row.date}>
      <th scope="row">{dateLabel(row.date, true)}</th>
      <td><Position balance={row.balance} /></td>
      {withWork && <td><Position balance={withWork[index].balance} /></td>}
    </tr>)}</tbody>
  </table>;
}

function Parts({ list }) {
  if (!list.length) return <span className="muted">بلا حجز</span>;
  return <ul className="money-decision-parts">
    {list.map(part => <li key={`${part.day}:${part.start}:${part.occurrenceDay ?? ''}`}>
      {dateLabel(part.day, true)} · <bdi dir="ltr">{clockLabel(part.start)}–{clockLabel(part.end)}</bdi>
    </li>)}
  </ul>;
}

function Effect({ effect }) {
  const { selected, changes, learning, through } = effect;
  return <section className="money-decision-fields" aria-label="أثر حجز العمل">
    <h3>أثر حجز العمل</h3>
    <strong dir="auto">{selected.title} · {mins(selected.remaining)}</strong>
    <div className="money-decision-comparison">
      <div><span>قبل</span><Parts list={selected.before} /></div>
      <div><span>بعد</span><Parts list={selected.after} /></div>
    </div>
    {changes.map(change => <div className="money-decision-fields" key={change.id}>
      <strong dir="auto">{change.title}</strong>
      <div className="money-decision-comparison">
        <div><span>قبل</span><Parts list={change.previous} /></div>
        <div><span>بعد</span><Parts list={change.current} /></div>
      </div>
    </div>)}
    <p>التعلّم المخطّط حتى {dateLabel(through, true)} · من {mins(learning.before)} إلى {mins(learning.after)}.
      {learning.minimum !== null && <> الحد الأدنى {mins(learning.minimum)}.</>}</p>
    {changes.length === 0 && <p className="muted">يتغيّر موعد مهمة العمل المختارة وحدها.</p>}
  </section>;
}

export function MoneyDecisionSheet({ state, now, close, onSchedule, initialDraft }) {
  const today = localDay(state.settings, now);
  const nextRow = useRef(initialDraft?.obligations.length ?? 1);
  const [balance, setBalance] = useState(initialDraft?.balance ?? '');
  const [dues, setDues] = useState(() => initialDraft?.obligations.map((item, id) => ({ ...item, id })) ?? [{ id: 0, date: today, amount: '' }]);
  const [receipts, setReceipts] = useState([]);
  const [includeWork, setIncludeWork] = useState(false);
  const [work, setWork] = useState({ taskId: '', day: today, time: '', amount: '', date: '', confirmed: false,
    allowLearning: false, minimum: '' });
  const [result, setResult] = useState(null);
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const reviewFocus = useRef(null);
  const tasks = moneyWorkTasks(state);

  function reset() { setResult(null); setIssue(''); }
  function changeWork(key, value) {
    setWork(current => ({ ...current, [key]: value }));
    reset();
  }
  function dateAmounts(setRows) {
    return {
      add: () => {
        const id = nextRow.current++;
        setRows(rows => [...rows, { id, date: today, amount: '' }]);
        reset();
      },
      remove: id => { setRows(rows => rows.filter(row => row.id !== id)); reset(); },
      edit: (id, key, value) => { setRows(rows => rows.map(row => row.id === id ? { ...row, [key]: value } : row)); reset(); },
    };
  }

  function preview(event) {
    event.preventDefault();
    setIssue('');
    const decision = readMoneyDecision({ balance, obligations: dues, receipts }, today);
    if (decision.blocked) { setIssue(decision.message); return; }
    const rows = moneyProjection(decision);
    const next = { rows };
    if (includeWork) {
      const payout = work.confirmed && readWorkPayout(work, work.day);
      if (!payout) setIssue('أكد مبلغ التحصيل وتاريخه. لا يُحتسب دخل قبل تنفيذ العمل الذي يخصّه.');
      else {
        const move = moneyWorkMove({ ...work, through: rows.at(-1).date });
        const reviewed = reviewMoneySchedule(planningProfile(state, today), move, { from: today, now });
        if (reviewed.blocked) setIssue(reviewed.message);
        else Object.assign(next, { move, signature: reviewed.moneySignature, effect: reviewed.effect,
          withWork: moneyProjection(decision, payout), payout });
      }
    }
    setResult(next);
    requestAnimationFrame(() => reviewFocus.current?.focus());
  }

  async function approve() {
    setBusy(true);
    try {
      const error = await onSchedule(result.move, result.signature);
      if (error) setIssue(error);
    } catch {
      setIssue('تعذّر اعتماد الحجز. أعد المعاينة.');
    } finally {
      setBusy(false);
    }
  }

  return <Sheet title="المال · تغطية الالتزامات" className="money-decision-sheet" close={close} onSubmit={preview}>
    <div className="money-decision-fields">
      <p className="muted">{initialDraft ? 'اقتراح من رصيد الحسابات المطابق اليوم والمواعيد المؤكدة خلال ٢١ يومًا. راجع الأرقام قبل المعاينة.' :
        'أدخل الأرقام المؤكدة لهذه المعاينة.'}</p>
      <Field label="المتاح بعد الاحتياطي (ر.س)">
        <input value={balance} inputMode="decimal" dir="auto" required onChange={event => { setBalance(event.target.value); reset(); }} />
      </Field>
      <DateAmounts title="الالتزامات القادمة" kind="الدفعة" rows={dues} today={today} {...dateAmounts(setDues)} />
      <DateAmounts title="التحصيلات الأخرى المتوقعة والمؤكدة" kind="التحصيل" rows={receipts} today={today} {...dateAmounts(setReceipts)} />
      <label className="money-decision-check">
        <input type="checkbox" checked={includeWork} onChange={event => { setIncludeWork(event.target.checked); reset(); }} /> اختبر تقديم مهمة عمل لتحصيل دخل
      </label>
      {includeWork && <fieldset className="money-decision-fields">
        <legend>عمل مؤكد</legend>
        {tasks.length === 0 ? <p className="muted">حدّد مهمة مرنة في مجال العمل وفئة حجزها من قائمة المهام.</p> :
          <>
            <Field label="مهمة العمل"><select value={work.taskId} required onChange={event => changeWork('taskId', event.target.value)}>
              <option value="">اختر مهمة</option>
              {tasks.map(task => <option value={task.id} key={task.id}>{task.title} · {mins(task.minutes - (task.doneMinutes ?? 0))}</option>)}
            </select></Field>
            <div className="money-decision-date-amount">
              <Field label="تاريخ العمل"><input type="date" value={work.day} min={today} max={shiftDate(today, moneyDecisionDays - 1)}
                required onChange={event => changeWork('day', event.target.value)} /></Field>
              <Field label="بداية العمل"><input type="time" value={work.time} required onChange={event => changeWork('time', event.target.value)} /></Field>
            </div>
            <div className="money-decision-date-amount">
              <Field label="صافي التحصيل (ر.س)"><input inputMode="decimal" value={work.amount} required onChange={event => changeWork('amount', event.target.value)} /></Field>
              <Field label="تاريخ التحصيل"><input type="date" value={work.date} min={work.day} required onChange={event => changeWork('date', event.target.value)} /></Field>
            </div>
            <label className="money-decision-check">
              <input type="checkbox" checked={work.confirmed} onChange={event => changeWork('confirmed', event.target.checked)} /> المبلغ وتاريخ التحصيل مؤكّدان
            </label>
            <label className="money-decision-check">
              <input type="checkbox" checked={work.allowLearning} onChange={event => changeWork('allowLearning', event.target.checked)} /> اسمح بتحريك حجوزات التعلّم المرنة
            </label>
            {work.allowLearning && <Field label="الحد الأدنى للتعلّم حتى آخر دفعة (دقيقة)">
              <input type="number" min="0" step="1" value={work.minimum} required onChange={event => changeWork('minimum', event.target.value)} />
            </Field>}
          </>}
      </fieldset>}
      <button type="submit" className="button button-primary" disabled={busy}>اعرض تغطية الالتزامات</button>
      {issue && <p className="error" role="alert">{issue}</p>}
      {result && <section className="money-decision-fields" ref={reviewFocus} tabIndex={-1} aria-label="نتيجة المعاينة">
        <Coverage rows={result.rows} withWork={result.withWork} />
        <p className="muted">إذا تزامن التاريخان، تفترض المعاينة أن الاستحقاق يسبق التحصيل.</p>
        {result.effect && <>
          <p>الدخل المشروط بإتمام العمل <Amount value={result.payout.amount} /> · {dateLabel(result.payout.date, true)}.</p>
          <Effect effect={result.effect} />
          {onSchedule && <button type="button" className="button button-primary" disabled={busy} onClick={approve}>اعتمد حجز العمل</button>}
        </>}
      </section>}
    </div>
  </Sheet>;
}
