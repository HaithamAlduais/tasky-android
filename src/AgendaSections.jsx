import { LockKeyhole } from 'lucide-react';
import { ActionIcon } from './components.jsx';
import { clockLabel, protectedWorshipBlock } from './schedule.mjs';
import { dateLabel } from './state.mjs';
import './agenda-sections.css';

const endLabel = minute => minute === 1440 ? '24:00' : clockLabel(minute);

function periodStatus(block) {
  if (block.protected || protectedWorshipBlock(block)) return 'محمي';
  if (block.fallback) return 'احتياطي';
  if (block.categoryIds?.length) return 'مخصص';
  return 'مرن';
}

export function PeriodWorkspace({ settings, plan, day, edit }) {
  const shown = plan.days.find(entry => entry.date === day);
  function configuredPeriod(block) {
    const configured = settings.overrides?.[block.origin ?? day]?.blocks ?? Object.values(settings.schedules).flat();
    return configured.some(item => String(item.id) === String(block.id));
  }
  const blocks = (shown?.blocks ?? []).filter(block => (block.kind !== 'free' || configuredPeriod(block)) && block.end > block.start);
  return <section className="screen-wide stack" aria-label="الفترات">
    <div className="section-head"><div><h1>الفترات</h1><time className="muted" dateTime={day}>{dateLabel(day)}</time></div></div>
    {!blocks.length && <p className="muted agenda-period-empty">لا توجد فترات مضبوطة لهذا اليوم.</p>}
    <ul className="agenda-period-catalog">
      {blocks.map(block => {
        const editable = !protectedWorshipBlock(block) && configuredPeriod(block);
        const content = <><span><strong dir="auto">{block.title}</strong><small>{periodStatus(block)}</small></span>
          <bdi dir="ltr" className="mono">{clockLabel(block.start)}–{endLabel(block.end)}</bdi>
          {editable ? <ActionIcon action="edit" /> : block.protected && <LockKeyhole size={15} aria-hidden="true" />}</>;
        return <li key={`${block.id}:${block.origin}:${block.start}`}>
          {editable ? <button type="button" className="line-button agenda-period-row" onClick={() => edit(block, day)}>{content}</button> :
            <div className="line-button agenda-period-row">{content}</div>}
        </li>;
      })}
    </ul>
  </section>;
}
