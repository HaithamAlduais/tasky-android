import { linksForTask } from './task-links.mjs';

// The owner's basics of every day: «الأدب والدين والعمل والصحة والعلاقات والأسرة والراحة والمال».
// Learning covers literature (أدب), history and culture as well as one's field.
export const lifeAreas = [
  ['religion', 'دين'],
  ['learning', 'علم'],
  ['work', 'عمل'],
  ['health', 'صحة'],
  ['family', 'أسرة'],
  ['relationships', 'علاقات'],
  ['rest', 'راحة'],
  ['money', 'مال'],
];

export const goalLifeAreas = lifeAreas.filter(([id]) => id === 'work' || id === 'learning');

export const validLifeArea = value => lifeAreas.some(([id]) => id === value);
export const validGoalLifeArea = value => goalLifeAreas.some(([id]) => id === value);

export function taskLifeArea(task, goals = []) {
  if (validLifeArea(task?.lifeArea)) return task.lifeArea;
  const goalIds = new Set(linksForTask(task).map(link => link.goalId));
  const areas = new Set(goals.filter(goal => goalIds.has(String(goal.id)) && validGoalLifeArea(goal.lifeArea))
    .map(goal => goal.lifeArea));
  return areas.size === 1 ? areas.values().next().value : undefined;
}
