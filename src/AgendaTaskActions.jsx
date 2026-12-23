import { useState } from 'react';
import { CalendarPlus, Check, ChevronLeft, Clock3, CornerDownLeft, Link2, ListOrdered, Pencil, Repeat, Target, Trash2 } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import { TaskPicker } from './TaskPicker.jsx';
import { clockLabel, shiftDate } from './schedule.mjs';
import { dateLabel, mins } from './state.mjs';
import { categoriesForTask, linksForTask } from './task-links.mjs';
import { canOrderTasksTogether } from './agenda-move.mjs';
import { catchUpFor, catchUpMoveIssue, catchUpSlots } from './catch-up.mjs';

const targetNames = {
  before: 'قدّمها قبل مهمة',
  after: 'ضعها بعد مهمة',
  'depends-on': 'ابدأ بعد اكتمال مهمة',
  assignment: 'انقل إلى هدف أو مرحلة',
  link: 'اربط بهدف أو مرحلة أخرى',
  slot: 'انقل إلى وقت متاح',
};
const isDone = task => task.completed || !task.anyTime && (task.doneMinutes ?? 0) >= task.minutes;
const timeRange = (start, end) => `${clockLabel(start)}–${end === 1440 ? '24:00' : clockLabel(end)}`;

export function AgendaTaskActions({ task, origin, state, plan, focusAction, close, move, addAdjacent, edit, repeat, progress, remove, toggleCompleted }) {
  const [kind, setKind] = useState(null);
  const [targetId, setTargetId] = useState('');
  const [goalFilter, setGoalFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [amount, setAmount] = useState('');
  const [issue, setIssue] = useState('');
  const completed = origin.occurrenceDay ? Boolean(task.occurrenceProgress?.[origin.occurrenceDay]?.completedDay) : isDone(task);
  const recovery = catchUpFor(task, origin.occurrenceDay, plan);
  const projection = plan.tasks[task.id];
  const sessions = (origin.occurrenceDay ? projection?.occurrences?.[origin.occurrenceDay] : projection)?.bookings ?? [];
  const goalMode = kind === 'assignment' || kind === 'link';
  const reorder = kind === 'before' || kind === 'after' || kind === 'depends-on';
  const orderScope = origin.orderScope;
  const requiredOrder = kind === 'depends-on' || orderScope && reorder;
  const goalTitles = new Map(state.goals.map(item => [String(item.id), item.title]));
  const predecessor = state.tasks.find(item => String(item.id) === String(task.dependsOn));
  const choices = goalMode ? state.goals.flatMap(goal => [
    { goalId: goal.id, label: goal.title },
    ...(goal.milestones ?? []).map(stage => ({ goalId: goal.id, milestoneId: stage.id, label: stage.title, detail: goal.title })),
  ]) : kind === 'slot' ? nextSlots(task, plan) : reorder ? state.tasks.filter(item => String(item.id) !== String(task.id) && !isDone(item) &&
    (!requiredOrder || canOrderTasksTogether(task, item, orderScope)) &&
    (kind !== 'depends-on' || item !== predecessor) &&
    (!goalFilter || linksForTask(item).some(link => link.goalId === goalFilter)) &&
    (!categoryFilter || categoriesForTask(item).includes(categoryFilter))).map(item => ({ taskId: item.id, label: item.title,
      detail: orderScope?.kind === 'category' ? [...new Set(linksForTask(item).map(link => goalTitles.get(link.goalId)).filter(Boolean))].join(' · ') : undefined,
    })) : [];
  const valueFor = (item, index) => String(reorder ? item.taskId : index);
  const next = choices.find((item, index) => valueFor(item, index) === targetId);
  function choose(value) { setKind(value); setTargetId(''); setIssue(''); }
  const action = (Icon, label, activate, hasSubmenu = false) => <button type="button" className="agenda-action-row" onClick={activate}>
    <Icon size={17} aria-hidden="true" /><span>{label}</span>
    {hasSubmenu && <ChevronLeft size={15} className="agenda-action-detail" aria-hidden="true" />}
  </button>;
  return <Sheet title={targetNames[kind] ?? (kind === 'catch-up' ? 'تدارك الوقت' : kind === 'progress' ? 'تسجيل التقدّم' : kind === 'delete' ? 'حذف المهمة' : task.title)}
    className="agenda-action-sheet" close={close} headerAction={!kind && focusAction}>
    {!kind && <div className="agenda-action-list">
      {action(Pencil, 'تعديل المهمة', () => edit())}
      {toggleCompleted && (task.habit ? action(Repeat, 'سجّل إنجاز العادة', toggleCompleted) :
        action(Check, completed ? 'أعد فتح المهمة' : 'أكمل المهمة', toggleCompleted))}
      {!completed && <>
        {orderScope && action(ListOrdered, predecessor ? 'غيّر المهمة السابقة' : targetNames['depends-on'], () => choose('depends-on'), true)}
        {action(Clock3, 'سجّل التقدّم', () => task.habit ? progress() : choose('progress'))}
        {recovery && action(CalendarPlus, 'تدارك الوقت', () => choose('catch-up'), true)}
        {action(ListOrdered, 'انقل أو اربط', () => choose('move'), true)}
        {!task.repeat && !task.calendarSlot && !task.urgentSlot && !task.fixedDay && !task.approvedSlot && Number(task.priority) !== 0 &&
          action(CalendarPlus, 'أجّل إلى الغد', () => move({ source: origin, target: { day: shiftDate(plan.today, 1) }, placement: 'postpone' }))}
        {!task.repeat && !task.habit && action(Repeat, 'كرّر المهمة', repeat)}
        {!task.repeat && action(CalendarPlus, 'أضف مهمة بعدها', addAdjacent)}
      </>}
      {action(Trash2, 'حذف', () => choose('delete'))}
      {sessions.length > 1 && <details className="agenda-session-list">
        <summary>الحجوزات · {sessions.length}</summary>
        {sessions.map(part => <div key={`${part.day}:${part.start}`}><span>{dateLabel(part.day, true)}</span><bdi dir="ltr">{timeRange(part.start, part.end)}</bdi></div>)}
      </details>}
    </div>}
    {kind === 'catch-up' && <CatchUpContent item={recovery} state={state} plan={plan} move={move}
      back={() => choose(null)} />}
    {kind === 'move' && <div className="agenda-action-list">
      {action(ListOrdered, targetNames.before, () => choose('before'), true)}
      {!orderScope && action(CornerDownLeft, targetNames.after, () => choose('after'), true)}
      {!orderScope && action(Link2, targetNames['depends-on'], () => choose('depends-on'), true)}
      {action(CalendarPlus, targetNames.slot, () => choose('slot'), true)}
      {state.goals.length > 0 && action(Target, targetNames.assignment, () => choose('assignment'), true)}
      {state.goals.length > 0 && action(Link2, targetNames.link, () => choose('link'), true)}
      <button type="button" className="button button-quiet" onClick={() => choose(null)}>رجوع</button>
    </div>}
    {kind && targetNames[kind] && <div className="agenda-action-select">
      {reorder && !orderScope && (state.goals.length > 0 || state.categories.length > 0) && <div className="agenda-action-filters">
        {state.goals.length > 0 && <TaskPicker label="الهدف" value={goalFilter} onChange={value => { setGoalFilter(value); setTargetId(''); }}
          options={[{ value: '', label: 'كل الأهداف' }, ...state.goals.map(item => ({ value: item.id, label: item.title }))]} />}
        {state.categories.length > 0 && <TaskPicker label="الفئة" value={categoryFilter} onChange={value => { setCategoryFilter(value); setTargetId(''); }}
          options={[{ value: '', label: 'كل الفئات' }, ...state.categories.map(item => ({ value: item.id, label: item.title }))]} />}
      </div>}
      {kind === 'depends-on' && predecessor && <p className="muted">المهمة السابقة · <bdi>{predecessor.title}</bdi></p>}
      <TaskPicker label={goalMode ? 'الوجهة' : kind === 'slot' ? 'الوقت المتاح' : !requiredOrder ? 'المهمة الأخرى' :
        kind === 'before' ? 'المهمة التالية' : 'المهمة السابقة'} value={targetId} onChange={setTargetId}
        disabled={!choices.length} placeholder={choices.length ? 'اختر' : orderScope?.kind === 'category' ? 'لا مهام أخرى في هذه الفئة' :
          orderScope?.kind === 'goal' ? 'لا مهام أخرى في هذا الهدف' : 'لا خيارات متاحة'}
        options={choices.map((item, index) => ({ value: valueFor(item, index), label: item.label, detail: item.detail }))} />
      <div className="actions"><button type="button" className="button button-primary" disabled={!next}
        onClick={() => move({ source: origin, target: next, placement: kind })}>معاينة</button>
      <button type="button" className="button button-quiet" onClick={() => choose(orderScope && kind === 'depends-on' ? null : 'move')}>رجوع</button></div>
      {kind === 'depends-on' && task.dependsOn && <button type="button" className="button button-quiet" onClick={() =>
        move({ source: origin, target: {}, placement: 'clear-dependency' })}>أزل المهمة السابقة</button>}
    </div>}
    {kind === 'progress' && <form className="agenda-action-select" onSubmit={event => {
      event.preventDefault();
      progress(Number(amount));
    }}><Field label="كم دقيقة أنجزت؟"><input autoFocus type="number" min="1" max={Math.max(1, task.minutes)}
      inputMode="numeric" value={amount} required onChange={event => setAmount(event.target.value)} /></Field>
      <div className="actions"><button type="submit" className="button button-primary">سجّل</button>
        <button type="button" className="button button-quiet" onClick={() => choose(null)}>رجوع</button></div>
    </form>}
    {kind === 'delete' && <div className="agenda-action-select">
      <strong dir="auto">{task.title}</strong>
      {issue && <p className="error" role="alert">{issue}</p>}
      <div className="actions"><button type="button" className="button button-danger" onClick={() => setIssue(remove() ?? '')}>تأكيد الحذف</button>
        <button type="button" className="button button-quiet" onClick={() => choose(null)}>رجوع</button></div>
    </div>}
  </Sheet>;
}

function nextSlots(task, plan) {
  const categories = categoriesForTask(task);
  return plan.days.flatMap(day => day.date < plan.today ? [] : day.free.flatMap(slot => {
    if (!slot.categoryIds.some(id => categories.includes(String(id)))) return [];
    const block = day.blocks.find(item => item.id === slot.blockId && item.start <= slot.start && item.end >= slot.end);
    if (!block) return [];
    return [{ label: `${block.title} · ${dateLabel(day.date, true)}`, detail: timeRange(slot.start, slot.end),
      calendarSlot: { day: day.date, blockId: slot.blockId, start: slot.start, end: slot.end,
        offset: slot.start - (slot.anchorStart ?? block.anchorStart ?? block.start), categoryIds: slot.categoryIds, anchorBasis: block.anchorBasis } }];
  })).slice(0, 60);
}

export function CatchUpSheet({ item, state, plan, close, move }) {
  return <Sheet title="تدارك الوقت" className="agenda-action-sheet" close={close}>
    <CatchUpContent item={item} state={state} plan={plan} move={move} />
  </Sheet>;
}

function BookingList({ parts }) {
  if (!parts?.length) return <p className="muted">لا يوجد حجز.</p>;
  return <div className="agenda-session-list">{parts.slice(0, 4).map(part =>
    <div key={`${part.day}:${part.start}`}><span>{dateLabel(part.day, true)}</span>
      <bdi dir="ltr">{timeRange(part.start, part.end)}</bdi></div>)}
    {parts.length > 4 && <small>و{parts.length - 4} حجوزات أخرى</small>}
  </div>;
}

function CatchUpContent({ item, state, plan, move, back }) {
  if (!item) return <p className="muted" role="status">لم تعد المهمة بحاجة إلى تدارك الوقت.</p>;
  const { task, occurrenceDay, total, done, remaining, placement } = item;
  const issue = catchUpMoveIssue(item, state);
  const slots = issue ? [] : catchUpSlots(item, plan).slice(0, 5);
  const dependents = state.tasks.filter(next => String(next.dependsOn) === String(task.id) && plan.tasks[next.id]?.remaining);
  const reason = placement?.reason === 'dependency' ? 'تنتظر المهمة اكتمال مهمة سابقة.' :
    placement?.due && placement.due < plan.today ? 'تجاوزت المهمة موعدها الملزم.' : '';
  return <div className="agenda-action-select">
    <strong dir="auto">{task.title}</strong>
    <p>{mins(done)} من أصل {mins(total)} مسجّلة · {mins(remaining)} متبقية</p>
    <section className="agenda-action-select" aria-label="الموعد الحالي">
      <strong>الموعد الحالي</strong>
      <BookingList parts={placement?.bookings} />
      {Boolean(placement?.unscheduled ?? remaining) &&
        <p className="error">{mins(placement?.unscheduled ?? remaining)} من المدة المتبقية بلا حجز. {reason}</p>}
    </section>
    {dependents.length > 0 && <section className="agenda-action-select" aria-label="مهام تعتمد عليها">
      <strong>مهام تعتمد عليها</strong>
      {dependents.slice(0, 3).map(next => <div key={next.id}>
        <span dir="auto">{next.title}</span><BookingList parts={plan.tasks[next.id].bookings} />
      </div>)}
    </section>}
    {slots.length ? <section className="agenda-action-select" aria-label="أوقات التدارك">
      <strong>عاين موعدًا آخر</strong>
      {slots.map(slot => <button type="button" className="line-button agenda-catch-up-slot" key={`${slot.day}:${slot.blockId}:${slot.start}`}
        onClick={() => move({ source: { taskId: task.id, occurrenceDay }, target: { calendarSlot: slot }, placement: 'catch-up' })}>
        <CalendarPlus size={17} aria-hidden="true" /><span dir="auto">{slot.title} · {dateLabel(slot.day, true)}</span>
        <bdi dir="ltr">{timeRange(slot.start, slot.end)}</bdi>
      </button>)}
    </section> : <p className="muted" role="status">{issue || 'لا توجد فترة أخرى تتّسع للمدة المتبقية ضمن الموعد المتاح.'}</p>}
    {back && <button type="button" className="button button-quiet" onClick={back}>رجوع</button>}
  </div>;
}

export function AgendaMovePreview({ result, close, commit }) {
  return <Sheet title={result.blocked ? 'معاينة النقل' : result.title} className="agenda-action-sheet" close={close}>
    <div className="agenda-action-select">
      {result.blocked ? <p className="error" role="status">{result.message}</p> : <>
        {result.catchUp && <section className="agenda-action-select" aria-label="المقارنة قبل التدارك وبعده">
          {result.refreshNotice && <p className="muted" role="status">{result.refreshNotice}</p>}
          <strong dir="auto">{result.catchUp.title}</strong>
          <p>{mins(result.catchUp.done)} من أصل {mins(result.catchUp.total)} مسجّلة · {mins(result.catchUp.remaining)} متبقية</p>
          {result.catchUp.due && <p className="muted">الموعد الملزم · {dateLabel(result.catchUp.due, true)}</p>}
          <strong>قبل التدارك</strong><BookingList parts={result.catchUp.before} />
          {result.catchUp.beforeUnplaced > 0 && <small className="muted">{mins(result.catchUp.beforeUnplaced)} بلا حجز</small>}
          <strong>بعد التدارك</strong>
        </section>}
        {result.sequence && <ol className="agenda-milestone-order" aria-label="ترتيب المراحل المقترح">
          {result.sequence.map((name, index) => <li key={index}><bdi>{name}</bdi></li>)}
        </ol>}
        {result.sessions.length > 0 && <div className="agenda-session-list">{result.sessions.slice(0, 4).map(part =>
          <div key={`${part.day}:${part.start}`}><span>{dateLabel(part.day, true)}</span><bdi dir="ltr">{timeRange(part.start, part.end)}</bdi></div>)}</div>}
        {result.sessions.length > 4 && <small>و{result.sessions.length - 4} حجوزات أخرى</small>}
        {result.ripple.length > 0 && <div className="agenda-session-list"><strong>يتغيّر موعد</strong>
          {result.ripple.slice(0, 4).map(item => <div key={item.id}><span dir="auto">{item.title}</span>
            {item.next ? <span>{result.catchUp && <>{dateLabel(item.next.day, true)} · </>}
              <bdi dir="ltr">{result.catchUp ? timeRange(item.next.start, item.next.end) : clockLabel(item.next.start)}</bdi></span> : 'بلا وقت'}</div>)}
          {result.catchUp && result.ripple.length > 4 && <small>و{result.ripple.length - 4} مهام أخرى تتغيّر مواعيدها.</small>}
        </div>}
      </>}
      {result.alternatives?.length > 0 && <div className="agenda-session-list"><strong>أوقات أخرى</strong>
        {result.alternatives.map(part => <div key={`${part.day}:${part.start}`}><span>{dateLabel(part.day, true)} · {mins(part.end - part.start)}</span>
          <bdi dir="ltr">{timeRange(part.start, part.end)}</bdi></div>)}</div>}
      {!result.blocked && <div className="actions"><button type="button" className="button button-primary" onClick={commit}>
        <Check size={17} aria-hidden="true" />اعتمد التغيير</button><button type="button" className="button button-quiet" onClick={close}>إلغاء</button></div>}
    </div>
  </Sheet>;
}
