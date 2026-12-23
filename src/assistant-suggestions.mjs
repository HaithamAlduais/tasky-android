// Proactive suggestions from the real plan. Read-only: each suggestion may carry a ready change for the same task
// operations the app uses, but nothing is applied here.
import { adjustEstimate } from './duration-learning.mjs';
import { rankRelationships } from './relationships.mjs';
import { taskDeadlineRisks, weekday } from './schedule.mjs';
import { linksForTask } from './task-links.mjs';
import { availabilityPlan } from './task-availability.mjs';

const open = task => !task.completed && !task.completedDay && (task.doneMinutes ?? 0) < task.minutes;

export function lifeSuggestions(profile, { now = new Date(), limit = 8 } = {}) {
  const current = new Date(now);
  const { today, plan } = availabilityPlan(profile, current, undefined);
  const tasks = profile.tasks ?? [];
  const items = [];

  for (const risk of taskDeadlineRisks(tasks, plan).slice(0, 3)) {
    items.push({ kind: 'deadline-risk', taskId: risk.task.id, title: `«${risk.task.title}» قد لا تكتمل قبل ${risk.due}`,
      reason: `ينقصها ${risk.shortfall} دقيقة في الخطة الحالية.`, action: 'قصّر التقدير أو أجّل مهمة أقل أهمية أو مدّد الموعد.' });
  }

  const contacted = new Set(tasks.filter(open).flatMap(task => [task.relationship?.personId, task.relatedPersonId]).filter(Boolean).map(String));
  for (const { record, overdue } of rankRelationships(profile.relationships ?? [], today)) {
    if (contacted.has(String(record.id)) || items.filter(item => item.kind === 'relationship').length >= 2) continue;
    items.push({ kind: 'relationship', personId: record.id, title: `تواصل مع ${record.title}`,
      reason: overdue > 0 ? `مضى موعد التواصل بـ${overdue} يوم.` : 'موعد التواصل اليوم.',
      change: { type: 'create', input: { title: `التواصل مع ${record.title}`, minutes: Number.isInteger(record.minutes) ? record.minutes : 30,
        lifeArea: 'relationships', relatedPersonId: record.id } } });
  }

  const day = weekday(today);
  for (const task of tasks.filter(item => item.habit && !item.completed && item.repeat?.days?.includes(day))) {
    if ((task.habitLogs ?? []).some(log => log.day === today) || task.skippedOccurrences?.includes(today)) continue;
    items.push({ kind: 'habit', taskId: task.id, title: `سجّل عادة «${task.title}» لليوم`, reason: 'لم تُسجّل بعد.' });
  }

  for (const task of tasks.filter(item => open(item) && !item.doneMinutes && !item.habit && !item.repeat?.days?.length)) {
    const adjustment = adjustEstimate(profile.durationLearning, task);
    if (!adjustment) continue;
    items.push({ kind: 'estimate', taskId: task.id, title: `عدّل تقدير «${task.title}» إلى ${adjustment.minutes} دقيقة`,
      reason: `المهام المشابهة استغرقت ${Math.round(adjustment.ratio * 100)}٪ من تقديرها (${adjustment.samples} تقارير).`,
      change: { type: 'edit', taskId: task.id, patch: { minutes: adjustment.minutes } } });
  }

  const linked = new Set(tasks.filter(open).flatMap(task => linksForTask(task).map(link => String(link.goalId))));
  for (const goal of (profile.goals ?? []).filter(item => item.goalPhase !== 'complete' && item.goalPhase !== 'backlog')) {
    if (linked.has(String(goal.id))) continue;
    items.push({ kind: 'goal-without-task', goalId: goal.id, title: `الهدف «${goal.title}» بلا مهمة مفتوحة`,
      reason: 'لن يتقدّم الهدف دون خطوة محجوزة.', action: 'أضف مهمة صغيرة تابعة له.' });
  }
  return { today, suggestions: items.slice(0, limit) };
}
