import { prepareProfile } from '../src/profile.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

export const taskyTestTime = '2026-12-09T09:30:00+03:00';

export function makeTaskyLocalFixture(now = new Date(taskyTestTime)) {
  const base = freshState();
  const periods = [
    { id: 'fixture-family', title: 'وقت عائلي تجريبي', kind: 'family', start: '09:00', end: '10:00', categoryIds: [] },
    { id: 'fixture-study', title: 'تعلّم تجريبي', kind: 'work', start: '10:00', end: '11:30', categoryIds: ['study'] },
  ];
  const tasks = [
    { id: 'fixture-task', title: 'إعداد المسودة التجريبية', categoryId: 'study', minutes: 60, priority: 3, doneMinutes: 0 },
    { id: 'fixture-dependent', title: 'مراجعة المسودة التجريبية', categoryId: 'study', minutes: 30, priority: 3, doneMinutes: 0, dependsOn: 'fixture-task' },
  ];
  return prepareProfile({
    ...base,
    tasks,
    categories: [{ id: 'study', title: 'التعلّم', split: true, minPart: 5, days: [0, 1, 2, 3, 4, 5, 6] }],
    settings: { ...base.settings, location: cityLocation('riyadh'), schedules: { work: periods, rest: periods } },
  }, now);
}
