import { useState } from 'react';
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from 'cn';
import { dateLabel, num } from './state.mjs';
import { weekday } from './schedule.mjs';
import { weekSummary } from './weekly-review.mjs';

const dayNames = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
// The week drawn as one sky, from the night through dawn and day to dusk.
const daySky = ['bg-sky-night', 'bg-sky-dawn', 'bg-sky-day', 'bg-sky-day', 'bg-sky-afternoon', 'bg-sky-dusk', 'bg-sky-night'];
const typeEdge = ['border-sky-dawn', 'border-sky-day', 'border-sky-afternoon', 'border-sky-dusk', 'border-sky-night'];
const questions = [
  ['good', 'ما الذي أحسنت فيه؟', 'احمد الله عليه، وثبّته في الأسبوع القادم.'],
  ['bad', 'ما الذي قصّرت فيه؟', 'سمّه بلا تبرير، ثم اسأل: ما الذي منعني؟'],
  ['next', 'ما خطوتك القادمة؟', 'خطوة واحدة واضحة تُحجز في الأسبوع القادم.'],
];

const hours = minutes => {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h && m ? `${num(h)} س ${num(m)} د` : h ? `${num(h)} س` : `${num(m)} د`;
};

function WeekSky({ summary }) {
  const top = Math.max(60, ...summary.days.map(day => day.minutes));
  return <div className="flex h-28 items-end gap-1.5" aria-label="ساعات الأسبوع يومًا بيوم">
    {summary.days.map(({ day, minutes }, index) => <div key={day} className="flex flex-1 flex-col items-center gap-1.5">
      <div className="flex h-20 w-full items-end overflow-hidden rounded-sm bg-muted">
        <div className={cn('w-full rounded-sm transition-[height] duration-700', daySky[index])} style={{ height: `${Math.max(minutes ? 8 : 0, (minutes / top) * 100)}%` }} />
      </div>
      <span className="text-[11px] text-muted-foreground">{dayNames[weekday(day)]}</span>
    </div>)}
  </div>;
}

function TypePage({ type, index, total, notes, change }) {
  const share = total ? Math.round((type.minutes / total) * 100) : 0;
  return <section className={cn('flex flex-col gap-5 border-s-4 ps-4', typeEdge[index % typeEdge.length])}>
    <div className="flex flex-col gap-1">
      <h2 className="text-3xl font-semibold tracking-tight">{type.title}</h2>
      <p className="text-muted-foreground">{type.minutes ? `${hours(type.minutes)} هذا الأسبوع، ${num(share)}٪ من وقتك.` : 'لم يُسجَّل له وقت هذا الأسبوع.'}</p>
    </div>
    {type.tasks.length > 0 && <ol className="flex flex-col divide-y divide-border text-sm">
      {type.tasks.slice(0, 5).map(task => <li key={task.id} className="flex items-baseline justify-between gap-3 py-2">
        <bdi className="truncate">{task.title}</bdi><span className="shrink-0 tabular-nums text-muted-foreground">{hours(task.minutes)}</span>
      </li>)}
    </ol>}
    {questions.map(([key, question, hint]) => <label key={key} className="flex flex-col gap-1.5">
      <span className="font-medium">{question}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
      <Textarea rows={2} maxLength={600} dir="auto" value={notes?.[key] ?? ''} onChange={event => change(key, event.target.value)} />
    </label>)}
  </section>;
}

export function WeeklyReview({ state, reviewDay, close, save }) {
  const summary = weekSummary(state, reviewDay);
  const saved = state.weeklyReviews?.[reviewDay];
  const [notes, setNotes] = useState(() => saved?.types ?? {});
  const [page, setPage] = useState(0);
  const pages = summary.types.length;
  const type = summary.types[page - 1];
  const change = (key, value) => setNotes(current => ({ ...current, [type.id]: { ...current[type.id], [key]: value } }));
  return <div className="fixed inset-0 z-40 mx-auto flex max-w-2xl flex-col bg-background" role="dialog" aria-modal="true" aria-label="المراجعة الأسبوعية">
    <header className="flex items-center gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
      <Button variant="ghost" size="icon-lg" onClick={close} aria-label="رجوع"><ArrowRightIcon /></Button>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-lg font-semibold">المراجعة الأسبوعية</span>
        <span className="truncate text-xs text-muted-foreground">{dateLabel(summary.from, true)} إلى {dateLabel(summary.to, true)}</span>
      </div>
      <span className="text-sm tabular-nums text-muted-foreground">{num(page + 1)} من {num(pages + 1)}</span>
    </header>
    <div className="h-1 bg-muted"><div className="h-full bg-now transition-[width] duration-500" style={{ width: `${((page + 1) / (pages + 1)) * 100}%` }} /></div>
    <main className="flex flex-1 flex-col gap-8 overflow-y-auto px-5 py-6">
      {page === 0 ? <>
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">عملت هذا الأسبوع</span>
          <span className="text-5xl font-semibold tracking-tight tabular-nums">{hours(summary.total)}</span>
        </div>
        <WeekSky summary={summary} />
        <ul className="flex flex-col divide-y divide-border">
          {summary.types.map((item, index) => <li key={item.id}>
            <button type="button" className="flex w-full items-center gap-3 py-3 text-start" onClick={() => setPage(index + 1)}>
              <span className={cn('h-6 border-s-4', typeEdge[index % typeEdge.length])} aria-hidden="true" />
              <span className="flex-1 font-medium">{item.title}</span>
              <span className="tabular-nums text-muted-foreground">{hours(item.minutes)}</span>
              {notes[item.id]?.good || notes[item.id]?.bad || notes[item.id]?.next ? <CheckIcon className="size-4 text-primary" aria-label="كُتبت" /> : null}
            </button>
          </li>)}
        </ul>
        <p className="text-sm text-muted-foreground">انظر في كل نوع على حدة: ما أحسنت، وما قصّرت، وما خطوتك القادمة.</p>
      </> : <TypePage type={type} index={page - 1} total={summary.total} notes={notes[type.id]} change={change} />}
    </main>
    <footer className="flex gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {page > 0 && <Button variant="outline" size="lg" onClick={() => setPage(page - 1)}><ArrowRightIcon data-icon="inline-start" />السابق</Button>}
      {page < pages ? <Button size="lg" className="flex-1" onClick={() => setPage(page + 1)}>{page === 0 ? 'ابدأ المراجعة' : 'التالي'}<ArrowLeftIcon data-icon="inline-end" /></Button> :
        <Button size="lg" className="flex-1" onClick={() => save({ types: notes })}><CheckIcon data-icon="inline-start" />{saved ? 'حفظ المراجعة' : 'أتممت المراجعة'}</Button>}
    </footer>
  </div>;
}
