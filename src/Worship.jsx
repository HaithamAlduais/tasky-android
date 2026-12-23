import { ChevronLeft } from 'lucide-react';
import { Sheet } from './components.jsx';
import { Checkbox } from '@/components/ui/checkbox';
import { prayerSessionPhases, recordWorshipPhase, validWorshipDate, worshipPhaseDone, worshipPrayers } from './worship.mjs';
import './worship.css';

const labels = Object.fromEntries([...worshipPrayers, ['qiyam', 'قيام الليل']]);

// A prayer holds its tasks only. What is said in it is the owner's own, so no text is written here.
function PrayerSessionChecklist({ prayer, title, phases, day, state, update, reflectionDone, openReflection }) {
  return <ul className="flex flex-col divide-y divide-border" aria-label={`مهام ${title}`}>
    {phases.map(phase => {
      if (phase.id === 'muhasaba' && openReflection) return <li key={phase.id}>
        <button type="button" className="flex w-full items-center gap-3 py-3 text-start" onClick={openReflection}>
          <span className="flex-1 font-medium">{phase.label}</span>
          {reflectionDone && <span className="text-sm text-muted-foreground">حُفظت</span>}
          <ChevronLeft className="size-4 text-muted-foreground" aria-hidden="true" />
        </button>
      </li>;
      const done = worshipPhaseDone(state, day, prayer, phase.id);
      return <li key={phase.id}>
        <label className="flex w-full items-center gap-3 py-3">
          <Checkbox checked={done} disabled={!update} className="size-5 rounded-full"
            onCheckedChange={checked => update(current => recordWorshipPhase(current, day, prayer, phase.id, Boolean(checked)))} />
          <span className={done ? 'flex-1 text-muted-foreground line-through' : 'flex-1'}>{phase.label}</span>
        </label>
      </li>;
    })}
  </ul>;
}

export function PrayerSession({ state, day, prayer, update, close, inline = false, reflectionDone, openReflection }) {
  const phases = prayerSessionPhases(prayer);
  if (!phases.length || !validWorshipDate(day)) return null;
  const title = prayer === 'qiyam' ? labels.qiyam : `صلاة ${labels[prayer]}`;
  const checklist = <PrayerSessionChecklist key={`${day}:${prayer}`} {...{ state, day, prayer, update, title, phases, reflectionDone, openReflection }} />;
  return inline ? checklist : <Sheet title={title} close={close}>{checklist}</Sheet>;
}
