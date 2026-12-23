import { Activity, BookOpen, Check, ChevronLeft, Dumbbell, ListChecks, Moon, WalletCards } from 'lucide-react';
import { engagementWeek } from './engagement.mjs';
import { ActionIcon } from './components.jsx';
import { num } from './state.mjs';

const icons = { task: ListChecks, tasks: ListChecks, quran: BookOpen, training: Dumbbell, habits: Activity, habit: Activity, finance: WalletCards };

export function Engagement({ state, plan, today, open, reviewFinance, rows }) {
  const week = engagementWeek(state, plan, today);
  if (!rows.length && !week.length) return null;
  return <div className="card stack engagement">
    <div className="rows">{rows.map(row => {
      const Icon = row.status === 'rest' ? Moon : icons[row.kind] ?? icons[row.route] ?? Activity;
      const isFinanceReview = row.route === 'finance' && !row.reviewed;
      return <div className="engagement-row" key={row.kind}>
        <span className="engagement-icon">{row.status === 'done' ? <Check size={19} /> : <Icon size={19} />}</span>
        <div className="engagement-copy"><strong>{row.title}</strong>{row.message && <small>{row.message}</small>}
          {Number.isFinite(row.total) && row.total > 0 && <progress value={Math.min(row.done, row.total)} max={row.total}
            aria-label={`تقدّم ${row.title}`} />}</div>
        {row.actionLabel && <button type="button" className="engagement-action" onClick={() => open(row.route, row.route === 'tasks' ? row.target : undefined)}>
          {row.actionLabel}<ChevronLeft size={14} /></button>}
        {isFinanceReview && <button type="button" className="button button-quiet finance-review" onClick={reviewFinance}><ActionIcon action="confirm" />راجعت سجلي اليوم</button>}
      </div>;
    })}</div>
    {week.some(row => row.activeDays > 0) && <details className="engagement-week"><summary>هذا الأسبوع</summary><div className="rows">{week.filter(row => row.activeDays > 0).map(row =>
      <div className="definition" key={row.kind}><span>{row.title}</span><strong>{num(row.activeDays)} {row.activeDays === 1 ? 'يوم' : 'أيام'}</strong></div>)}</div></details>}
  </div>;
}
