export function setProgress(task, minutes) {
  const doneMinutes = Math.min(task.minutes, Math.max(0, Math.round(minutes)));
  return { ...task, doneMinutes, completed: doneMinutes === task.minutes };
}

export function confirmProgress(previous, task, today, categoryId = task.categoryId) {
  const delta = task.urgentSlot?.allDay ? 0 : (task.doneMinutes ?? 0) - (previous?.doneMinutes ?? (previous?.completed ? previous.minutes : 0));
  const entries = [...(previous?.progressLog ?? [])];
  if (delta > 0) {
    const recent = entries.at(-1);
    if (recent?.day === today && (recent.categoryId ?? previous?.categoryId) === categoryId) entries[entries.length - 1] = { day: today, minutes: recent.minutes + delta, categoryId };
    else entries.push({ day: today, minutes: delta, categoryId });
  } else if (delta < 0) {
    let correction = -delta;
    for (let index = entries.length - 1; index >= 0 && correction > 0; index--) {
      const row = entries[index];
      const removed = Math.min(correction, row.minutes);
      correction -= removed;
      if (removed === row.minutes) entries.splice(index, 1);
      else entries[index] = { ...row, minutes: row.minutes - removed };
    }
  }
  const completedDay = task.completed ? (previous?.completed ? previous.completedDay : today) : undefined;
  return { ...task, progressLog: entries, progressDay: entries.at(-1)?.day, completedDay };
}

export function applyOccurrenceProgress(previous, task, day, minutes, today, recordProgress, categoryId = task.categoryId) {
  if (!day || !Number.isFinite(minutes)) return task;
  const old = previous?.occurrenceProgress?.[day];
  const estimate = task.occurrenceProgress?.[day]?.estimateMinutes ?? task.minutes;
  const doneMinutes = Math.min(estimate, Math.max(0, Math.round(minutes)));
  const wasDone = !!old?.completedDay;
  const next = recordProgress(old && { ...old, completed: wasDone, categoryId: previous.categoryId }, {
    doneMinutes, completed: doneMinutes >= estimate, categoryId: task.categoryId,
  }, today, categoryId);
  return { ...task, occurrenceProgress: { ...task.occurrenceProgress, [day]: {
    ...task.occurrenceProgress?.[day], doneMinutes, progressLog: next.progressLog, completedDay: next.completedDay,
  } } };
}

export function instanceLogs(task) {
  const entries = Object.values(task.occurrenceProgress ?? {});
  return { minutes: [...(task.progressLog ?? []), ...entries.flatMap(entry => entry.progressLog ?? [])],
    completions: [task.completed && task.completedDay, ...entries.map(entry => entry.completedDay)].filter(Boolean) };
}
