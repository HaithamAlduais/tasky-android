import { useState } from 'react';
import { Sheet } from './components.jsx';
import { loggableBlock } from './CalendarLog.jsx';
import { clockLabel, protectedWorshipBlock, shiftDate, weekStartFor } from './schedule.mjs';
import { dateLabel } from './state.mjs';
import { WeekTimeGrid } from './WeekCalendar.jsx';
import { DayAgenda, WeekAgenda } from './DayAgenda.jsx';
import { CalendarClockIcon, ListIcon } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

const layoutKey = 'tasky-day-layout';
const readLayout = () => { try { return localStorage.getItem(layoutKey) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } };

const timeRange = (start, end) => `${clockLabel(start)}–${end === 1440 ? '24:00' : clockLabel(end)}`;

export function TaskyCalendar({ selected, view, changeView, today, now, state, plan, addTask, openTask, openRoutine,
  editPeriod, agendaDrag, onCalendarMove, activePrayer, prayerTasks, logBlock, toggle }) {
  const [prayerBlock, setPrayerBlock] = useState(null);
  // The day reads as a list; the time grid (with drag to move) stays one tap away.
  const [layout, setLayout] = useState(readLayout);
  const chooseLayout = value => { setLayout(value); try { localStorage.setItem(layoutKey, value); } catch { /* this session only */ } };
  const list = layout === 'list';
  const start = weekStartFor(selected, state.settings.weekStart);
  const days = view === 'week' ? Array.from({ length: 7 }, (_, index) => shiftDate(start, index)) : [selected];
  const taskById = new Map(state.tasks.map(task => [task.id, task]));
  const location = state.settings.overrides[selected]?.location ?? state.settings.location;

  function editablePeriod(block, date) {
    const override = state.settings.overrides[block.origin ?? date];
    const configured = override?.blocks ?? Object.values(state.settings.schedules).flat();
    return !protectedWorshipBlock(block) && configured.some(period => String(period.id) === String(block.id));
  }

  // No menus: a period opens what it holds. Prayers, the morning and «العلاقات والراحة» open «تسجيل»; an editable period opens its editor;
  // otherwise free time inside it opens a new task there. Adding anything else happens from the header +.
  function openPeriodActions(block, date, slots) {
    if (block.kind === 'habit') {
      const legacy = (state.routines.habits?.items ?? []).find(habit => block.id.startsWith(`habit-${habit.id}-`));
      if (legacy) openRoutine('habits', `legacy-habit-${legacy.id}~${date}`);
      return;
    }
    if (logBlock && loggableBlock(block) && !(activePrayer && prayerTasks && (block.kind === 'muhasaba' ? 'qiyam' : block.prayer) === activePrayer.prayer &&
      activePrayer.day === (block.origin ?? date))) { logBlock(block, date); return; }
    const prayer = block.kind === 'muhasaba' ? 'qiyam' : block.prayer;
    if (prayerTasks && activePrayer && prayer && activePrayer.day === (block.origin ?? date) && activePrayer.prayer === prayer) {
      setPrayerBlock({ block, date });
      return;
    }
    if (protectedWorshipBlock(block)) return;
    if (editablePeriod(block, date)) { editPeriod(block, date); return; }
    if (slots?.[0]) addTask({ ...slots[0], pinCalendarSlot: true });
  }

  const block = prayerBlock?.block;
  // List or time grid: two quiet icons, beside the day's totals.
  const switcher = <ToggleGroup value={[layout]} onValueChange={value => value[0] && chooseLayout(value[0])} size="sm" aria-label="شكل العرض">
    <ToggleGroupItem value="list" aria-label="قائمة"><ListIcon /></ToggleGroupItem>
    <ToggleGroupItem value="grid" aria-label="شبكة الوقت"><CalendarClockIcon /></ToggleGroupItem>
  </ToggleGroup>;
  return <section className="tasky-calendar" aria-label={view === 'week' ? 'تقويم الأسبوع' : 'تقويم اليوم'}>
    {!list && <div className="mb-3 flex justify-end">{switcher}</div>}
    {list && view === 'week' ? <WeekAgenda tools={switcher} days={days} today={today} plan={plan} state={state} select={date => changeView('day', date)} /> :
    list ? <DayAgenda tools={switcher} date={selected} today={today} now={now} plan={plan} state={state} taskById={taskById}
      openBooking={booking => openTask(taskById.get(booking.taskId), booking)} toggle={toggle} addTask={addTask}
      openPeriodActions={openPeriodActions} loggable={logBlock ? loggableBlock : undefined} select={date => changeView('day', date)} /> :
    <WeekTimeGrid days={days} plan={plan} selected={selected} today={today} now={now} timeZone={location?.timeZone}
      select={date => changeView('day', date)} openPeriod={(date, period) => openRoutine(period.kind, period.id, period.origin ?? date)}
      openBooking={booking => openTask(taskById.get(booking.taskId), booking)} categories={state.categories} addTask={addTask}
      openCalendarRange={chosen => addTask(chosen.taskDefaults)}
      showBooking={booking => taskById.has(booking.taskId)} editablePeriod={editablePeriod} openPeriodActions={openPeriodActions}
      taskById={taskById} agendaDrag={agendaDrag} onCalendarMove={onCalendarMove} omitSingleDayHeader
      loggable={logBlock ? loggableBlock : undefined} />}
    {block && <Sheet title={block.title} close={() => setPrayerBlock(null)}>
      <div className="stack">
        <p className="tasky-event-time"><span>{dateLabel(prayerBlock.date, true)}</span><bdi dir="ltr">{timeRange(block.start, block.end)}</bdi></p>
        {prayerTasks}
      </div>
    </Sheet>}
  </section>;
}
