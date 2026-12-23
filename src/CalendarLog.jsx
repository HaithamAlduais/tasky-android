import { useState } from 'react';
import { BedDouble, BookOpen, CalendarCheck, Check, Plane, Plus, Repeat, Utensils } from 'lucide-react';
import { Field, Sheet } from './components.jsx';
import { learningFor, morningSession, recordLearning } from './calendar-log.mjs';
import { mealDayStatus, recordDailyMeal } from './daily-health.mjs';
import { anyTimeDone, anyTimeTasksOn } from './any-time.mjs';
import { dailySleepMinutes } from './schedule.mjs';
import { plannedSleep, readingDone, readingTask } from './daily-quotas.mjs';
import { reviewKey, weeklyReviewTask } from './weekly-review.mjs';
import { RelationshipEditor } from './RelationshipsWorkspace.jsx';
import { rankRelationships, recordContact, relationshipEntries } from './relationships.mjs';
import { clockLabel } from './schedule.mjs';
import { dateLabel, num } from './state.mjs';
import { PrayerSession } from './Worship.jsx';
import { worshipDay, worshipMeals } from './worship.mjs';
import { recordWorkoutSession, sessionStatusLabels } from './workout-week.mjs';

// «تسجيل»: every kind of logging happens by tapping its block in the calendar. One small sheet per block.

const timeRange = (start, end) => `${clockLabel(start)}–${end === 1440 ? '24:00' : clockLabel(end)}`;

/** Blocks a tap logs instead of editing: prayers, qiyam, the morning, and «العلاقات والراحة». */
export function loggableBlock(block) {
  return block?.kind === 'prayer' || block?.kind === 'muhasaba' || Boolean(block?.automaticMorning) ||
    block?.nightPhase === 'relationships';
}

function useIssue() {
  const [issue, setIssue] = useState('');
  const attempt = run => { try { run(); setIssue(''); } catch (error) { setIssue(error.message || 'تعذّر الحفظ.'); } };
  return [issue, attempt];
}

function TrainingLog({ profile, block, day, today, update }) {
  const row = morningSession(profile, block, day, profile.settings?.weekStart ?? 6);
  const [minutes, setMinutes] = useState('');
  const [distance, setDistance] = useState('');
  const [issue, attempt] = useIssue();
  if (!row) return <p className="muted">لا توجد حصة تمرين في هذا الأسبوع.</p>;
  const { session } = row;
  const log = value => attempt(() => {
    recordWorkoutSession(profile.routines, { day, today, sessionId: session.id, minutes: value, distanceKm: distance });
    update(current => ({ ...current, routines: recordWorkoutSession(current.routines, { day, today, sessionId: session.id, minutes: value, distanceKm: distance }) }));
    setMinutes('');
  });
  const done = row.status === 'ideal' || row.status === 'minimum';
  return <div className="stack calendar-log-training">
    <p className="calendar-log-status" data-done={done || undefined}>{session.title} · {sessionStatusLabels[row.status]}</p>
    <div className="calendar-log-choices">
      <button type="button" className="button button-primary" onClick={() => log(session.idealMinutes)}>
        <Check size={17} aria-hidden="true" />المثالي · {num(session.idealMinutes)} د</button>
      <button type="button" className="button" onClick={() => log(session.minimumMinutes)}>الحد الأدنى · {num(session.minimumMinutes)} د</button>
    </div>
    <form className="calendar-log-row" onSubmit={event => { event.preventDefault(); log(minutes); }}>
      <Field label="دقائق أخرى"><input type="number" inputMode="numeric" min="1" max="600" value={minutes} onChange={event => setMinutes(event.target.value)} /></Field>
      {session.kind === 'cardio' && <Field label="المسافة (كم)"><input type="number" inputMode="decimal" min="0" step="0.1" value={distance}
        onChange={event => setDistance(event.target.value)} /></Field>}
      <button type="submit" className="button" disabled={!minutes}>سجّل</button>
    </form>
    {issue && <p className="error" role="alert">{issue}</p>}
  </div>;
}

function LearningLog({ profile, day, today, update }) {
  const saved = learningFor(profile, day);
  const [minutes, setMinutes] = useState(saved?.minutes ? String(saved.minutes) : '');
  const [issue, attempt] = useIssue();
  const save = (done, value = minutes) => attempt(() => {
    recordLearning(profile, day, today, { done, minutes: value });
    update(current => recordLearning(current, day, today, { done, minutes: value }));
  });
  return <div className="stack">
    <button type="button" className={`button${saved ? ' worship-marked' : ' button-primary'}`} aria-pressed={Boolean(saved)} onClick={() => save(!saved)}>
      <Check size={17} aria-hidden="true" />{saved ? 'أتممت' : 'أتممت طلب العلم'}</button>
    {saved && <form className="calendar-log-row" onSubmit={event => { event.preventDefault(); save(true); }}>
      <Field label="كم دقيقة"><input type="number" inputMode="numeric" min="1" max="600" value={minutes} onChange={event => setMinutes(event.target.value)} /></Field>
      <button type="submit" className="button">حفظ</button>
    </form>}
    {issue && <p className="error" role="alert">{issue}</p>}
  </div>;
}

function RelationshipsLog({ profile, day, saveRelationships, addPerson }) {
  const records = profile.relationships;
  const due = new Map(rankRelationships(records, day).map(entry => [entry.record.id, entry]));
  const people = relationshipEntries(records).filter(record => due.has(record.id) || record.lastContactDay === day)
    .sort((first, second) => (due.get(second.id)?.score ?? -1) - (due.get(first.id)?.score ?? -1));
  const [issue, setIssue] = useState('');
  return <div className="stack">
    {people.length ? <ul className="calendar-log-list" aria-label="من تتواصل معهم">{people.map(person => {
      const contacted = person.lastContactDay === day;
      const overdue = due.get(person.id)?.overdue ?? 0;
      return <li key={person.id}>
        <span><strong dir="auto">{person.title}</strong>{!contacted && overdue > 0 && <small>متأخر {num(overdue)} يوم</small>}</span>
        <button type="button" className={`button${contacted ? ' worship-marked' : ''}`} aria-pressed={contacted} disabled={contacted}
          aria-label={contacted ? `تواصلت مع ${person.title}` : `تواصلت مع ${person.title}؟`}
          onClick={() => setIssue(saveRelationships(current => recordContact(current, person.id, day)))}>
          <Check size={16} aria-hidden="true" />تواصلت</button>
      </li>;
    })}</ul> : <p className="muted">لا أحد ينتظر تواصلك اليوم.</p>}
    <button type="button" className="button button-quiet" onClick={addPerson}><Plus size={17} aria-hidden="true" />أضف شخصًا</button>
    {issue && <p className="error" role="alert">{issue}</p>}
  </div>;
}

/** The sheet a tapped block opens. `update` saves the profile; prayers write to the day's worship record. */
export function CalendarLogSheet({ entry, profile, today, update, saveRelationships, close, openReflection, reflectionDone }) {
  const { block, date } = entry;
  const day = block.origin ?? date;
  const [adding, setAdding] = useState(false);
  if (adding) return <RelationshipEditor today={today} records={profile.relationships} save={saveRelationships} close={() => setAdding(false)} />;
  const future = day > today;
  const prayer = block.kind === 'muhasaba' ? 'qiyam' : block.prayer;
  const updateWorship = fn => update(current => ({ ...current, routines: { ...current.routines, worship: fn(current.routines?.worship) } }));
  let body;
  if (future) body = <p className="muted">يُسجَّل هذا في وقته.</p>;
  else if (prayer) body = <PrayerSession state={profile.routines?.worship} day={day} prayer={prayer} update={updateWorship} inline
    openReflection={prayer === 'qiyam' ? openReflection : undefined} reflectionDone={reflectionDone} />;
  else if (block.kind === 'training') body = <TrainingLog profile={profile} block={block} day={day} today={today} update={update} />;
  else if (block.automaticMorning) body = <LearningLog profile={profile} day={day} today={today} update={update} />;
  else if (block.nightPhase === 'relationships') body = <RelationshipsLog profile={profile} day={day} saveRelationships={saveRelationships}
    addPerson={() => setAdding(true)} />;
  return <Sheet title={block.title} close={close} className="calendar-log-sheet">
    <div className="stack">
      <p className="tasky-event-time"><span>{dateLabel(day, true)}</span><bdi dir="ltr">{timeRange(block.start, block.end)}</bdi></p>
      {body}
    </div>
  </Sheet>;
}

export function MealsSheet({ profile, day, today, update, close }) {
  const status = mealDayStatus(profile, day);
  const meals = worshipDay(profile.routines?.worship, day).meals ?? {};
  const [issue, attempt] = useIssue();
  const log = (slot, eaten) => attempt(() => {
    recordDailyMeal(profile, day, today, slot, { eaten });
    update(current => recordDailyMeal(current, day, today, slot, { ...worshipDay(current.routines?.worship, day).meals?.[slot], eaten }));
  });
  return <Sheet title="الوجبات" close={close} className="calendar-log-sheet">
    <div className="stack">
      <ul className="calendar-log-list" aria-label="وجبات اليوم">{status.required.map(slot => {
        const saved = meals[slot];
        return <li key={slot}>
          <span><strong>{worshipMeals[slot]}</strong>{saved && <small>{saved.eaten ? 'أكلت' : 'لم آكل'}</small>}</span>
          <span className="calendar-log-pair">
            <button type="button" className={`button${saved?.eaten ? ' worship-marked' : ''}`} aria-pressed={Boolean(saved?.eaten)}
              aria-label={`أكلت ${worshipMeals[slot]}`} onClick={() => log(slot, true)}><Check size={16} aria-hidden="true" />أكلت</button>
            <button type="button" className={`button button-quiet${saved && !saved.eaten ? ' worship-marked' : ''}`} aria-pressed={Boolean(saved && !saved.eaten)}
              aria-label={`لم آكل ${worshipMeals[slot]}`} onClick={() => log(slot, false)}>لم آكل</button>
          </span>
        </li>;
      })}</ul>
      {issue && <p className="error" role="alert">{issue}</p>}
    </div>
  </Sheet>;
}

/**
 * The day's own row, above the hours: the meals chip, and the repeating tasks done «خلال اليوم» with no time of their own.
 */
export function DayLogStrip({ profile, day, today, plan, openMeals, toggleAnyTime, toggle, openReview }) {
  const status = mealDayStatus(profile, day);
  const sleep = plannedSleep(plan, day);
  const reading = readingTask(profile.tasks);
  const readingToday = reading && plan?.days?.find(entry => entry.date === day)?.bookings?.some(part => part.taskId === reading.id);
  const read = reading && readingDone(reading, day);
  const travel = profile.settings?.overrides?.[day]?.travel ? profile.settings.overrides[day] : null;
  const key = reviewKey(profile, day);
  const review = key && weeklyReviewTask(profile.tasks) && { done: Boolean(profile.weeklyReviews?.[key]) };
  const hours = minutes => minutes % 60 ? `${num(Math.floor(minutes / 60))} س ${num(minutes % 60)} د` : `${num(minutes / 60)} س`;
  const untimed = anyTimeTasksOn(profile.tasks, day).map(item => ({ item, completed: anyTimeDone(item, day) }));
  const past = day <= today;
  return <div className="calendar-log-strip flex flex-wrap gap-x-4" role="group" aria-label="حصص اليوم">
    {travel && <span className="calendar-log-chip" data-done><Plane size={15} aria-hidden="true" /><span>{travel.location?.title ? `سفر إلى ${travel.location.title}` : 'سفر'}</span></span>}
    {review && <button type="button" className="calendar-log-chip" data-done={review.done || undefined} onClick={() => openReview(day)}>
      {review.done ? <Check size={15} aria-hidden="true" /> : <CalendarCheck size={15} aria-hidden="true" />}<span>المراجعة الأسبوعية</span>
    </button>}
    {sleep > 0 && <span className="calendar-log-chip" data-done={sleep >= dailySleepMinutes || undefined}>
      <BedDouble size={15} aria-hidden="true" /><span>النوم {hours(sleep)}</span>
    </span>}
    {reading && (readingToday || read) && <button type="button" className="calendar-log-chip" data-done={read || undefined} aria-pressed={Boolean(read)}
      disabled={!past} onClick={() => toggle(reading, day)}>
      {read ? <Check size={15} aria-hidden="true" /> : <BookOpen size={15} aria-hidden="true" />}<span>القراءة {num(reading.pages ?? 0)} صفحات</span>
    </button>}
    {past && <button type="button" className="calendar-log-chip" data-done={status.closed || undefined} onClick={openMeals}
      aria-label={`الوجبات: ${num(status.logged.length)} من ${num(status.required.length)}`}>
      <Utensils size={15} aria-hidden="true" /><span>الوجبات {num(status.logged.length)} من {num(status.required.length)}</span>
    </button>}
    {past && untimed.map(({ item, completed }) => <button type="button" className="calendar-log-chip" key={item.id} data-done={completed || undefined}
      aria-pressed={completed} onClick={() => toggleAnyTime(item, day)}>
      {completed ? <Check size={15} aria-hidden="true" /> : <Repeat size={15} aria-hidden="true" />}<span dir="auto">{item.title}</span>
    </button>)}
  </div>;
}
