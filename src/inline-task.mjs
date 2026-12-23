import { id, localDay } from './state.mjs';
import { taskPriorities } from './task-backlog.mjs';
import { validImportance } from './task-priority.mjs';
import { categoriesForTask, linksForTask } from './task-links.mjs';

const keyOf = value => String(value ?? '').trim();

function taskContext(state, context) {
  const goalId = keyOf(context.goalId);
  const milestoneId = keyOf(context.milestoneId);
  const goal = state.goals?.find(item => keyOf(item.id) === goalId);
  if (goalId && !goal) return { error: 'الهدف لم يعد متاحًا.' };
  if (milestoneId && !goal?.milestones?.some(item => keyOf(item.id) === milestoneId)) {
    return { error: 'المرحلة لم تعد متاحة لهذا الهدف.' };
  }

  const categories = (state.categories ?? []).map(category => keyOf(category.id)).filter(Boolean);
  const available = new Set(categories);
  const categoryId = keyOf(context.categoryId);
  if (categoryId && !available.has(categoryId)) return { error: 'الفئة لم تعد متاحة.' };
  return { goal, goalId, milestoneId, categoryId, available };
}

function suggestedCategory(tasks, { goal, goalId, milestoneId, categoryId, available }) {
  function recentCategory(matches) {
    const recent = tasks.findLast(task => matches(task) && categoriesForTask(task).some(category => available.has(category)));
    return categoriesForTask(recent).find(category => available.has(category));
  }
  const related = key => task => linksForTask(task).some(link => link.goalId === goalId && (!key || link.milestoneId === key));
  const goalCategory = keyOf(goal?.categoryId);
  return categoryId ||
    (milestoneId && recentCategory(related(milestoneId))) ||
    (goalId && recentCategory(related(''))) ||
    (available.has(goalCategory) && goalCategory) ||
    recentCategory(() => true) ||
    (available.size === 1 ? available.values().next().value : '');
}

export function inlineTaskCategory(state, context = {}) {
  const selected = taskContext(state, context);
  return selected.error ? '' : suggestedCategory(state.tasks ?? [], selected);
}

export function buildInlineTask(state, { title, minutes, categoryId, priority = 4, importance = 3 }, context = {}, { makeId = id, now = Date.now() } = {}) {
  const name = typeof title === 'string' ? title.trim() : '';
  if (!name || name.length > 120) return { error: 'أدخل اسم المهمة في ١٢٠ حرفًا أو أقل.' };
  const duration = Number(keyOf(minutes).replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)));
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
    return { error: 'أدخل مدة المهمة من دقيقة إلى ١٤٤٠ دقيقة.' };
  }
  const priorityKey = keyOf(priority);
  if (!taskPriorities.some(([value]) => value === priorityKey)) return { error: 'اختر أولوية صالحة.' };
  if (importance !== undefined && !validImportance(importance)) return { error: 'اختر رقم أولوية من ١ إلى ٥.' };
  const selected = taskContext(state, context);
  if (selected.error) return selected;
  const { goalId, milestoneId, available } = selected;
  const tasks = state.tasks ?? [];
  const category = categoryId === undefined ? suggestedCategory(tasks, selected) : keyOf(categoryId);
  if (category && !available.has(category)) return { error: 'الفئة لم تعد متاحة.' };

  const taskId = keyOf(makeId());
  if (!taskId || tasks.some(task => keyOf(task.id) === taskId)) {
    return { error: 'تعذّر إنشاء معرّف المهمة. حاول مجددًا.' };
  }
  const task = { id: taskId, title: name, minutes: duration, categoryId: category, goalId, milestoneId, priority: Number(priorityKey),
    doneMinutes: 0, earliest: '', due: '', dependsOn: '', createdAt: Number(now) };
  if (importance !== undefined) task.importance = importance;
  if (task.priority === 0) task.priorityDay = localDay(state.settings, now);
  return { task };
}
