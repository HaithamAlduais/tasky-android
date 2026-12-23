// There are no habits: a habit is a repeating task, and the app books it like any other.
// Old habits move once into repeating tasks; their logs stay under routines.retiredHabits.
// Training and adab were periods the app itself made; the Fajr → sunrise rotation holds them now.
const appMade = new Set(['personal-training', 'android-adab']);
const appMadeNames = new Set(['التمرين', 'تمرين', 'النادي', 'نادي', 'أدب']);
const taskHabitFields = ['habit', 'habitLogs', 'habitHistory', 'habitPlanSince'];
const allDays = [0, 1, 2, 3, 4, 5, 6];

function routineTask(item, today) {
  const plan = item.plans?.at(-1) ?? {};
  const minutes = Number.isInteger(plan.minutes) && plan.minutes > 0 ? plan.minutes :
    plan.unit === 'minutes' && Number(plan.target) > 0 ? Math.min(600, Math.round(plan.target)) : 0;
  const days = Array.isArray(plan.days) && plan.days.length ? [...plan.days] : allDays;
  return { id: `habit-task-${item.id}`, title: item.name, notes: item.notes ?? '', created: `${today}T00:00:00.000Z`,
    repeat: { from: today, days },
    // Untimed things (greeting people, a count through the day) are done «خلال اليوم» and never booked.
    ...(minutes ? { minutes, doneMinutes: 0 } : { minutes: 0, anyTime: true }) };
}

export function retireHabits(state, today) {
  if (state.habitsRetired) return state;
  const habits = state.routines?.habits;
  const items = (habits?.items ?? []).filter(item => !item.endedOn && !appMade.has(item.id) && !appMadeNames.has(String(item.name ?? '').trim()));
  const tasks = (state.tasks ?? []).map(task => {
    if (!task.habit) return task;
    const next = { ...task };
    const minutes = task.habit.unit === 'minutes' && Number(task.habit.target) > 0 ? Math.round(task.habit.target) : Number(task.minutes) || 0;
    for (const field of taskHabitFields) delete next[field];
    return { ...next, repeat: task.repeat ?? { from: today, days: allDays }, ...(minutes ? { minutes } : { minutes: 0, anyTime: true }) };
  });
  const added = items.map(item => routineTask(item, today)).filter(task => !tasks.some(existing => existing.id === task.id));
  const unchangedTasks = !added.length && tasks.every((task, index) => task === state.tasks?.[index]);
  let routines = state.routines;
  if (habits) { routines = { ...routines, retiredHabits: habits }; delete routines.habits; }
  return { ...state, habitsRetired: true, tasks: unchangedTasks ? state.tasks : [...tasks, ...added], routines,
    modules: (state.modules ?? []).filter(key => key !== 'habits') };
}
