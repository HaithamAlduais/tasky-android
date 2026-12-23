import { validTaskDate } from './task-links.mjs';

export const goalTypes = { practical: 'عملي', learning: 'علمي', distribution: 'انتشاري' };
export const goalPhases = { active: 'نشط', backlog: 'مؤجل', complete: 'مكتمل' };

const boundedText = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const organizationLabel = value => boundedText(value, 100).replace(/\s+/g, ' ');
const projectFilter = (domain, track) => `project:${JSON.stringify([domain, track])}`;

export const isDomainGoalType = type => type === 'learning' || type === 'distribution';

export function goalDetails(goal = {}) {
  return {
    workDomain: organizationLabel(goal.workDomain),
    track: organizationLabel(goal.track),
    goalType: Object.hasOwn(goalTypes, goal.goalType) ? goal.goalType : '',
    goalPhase: Object.hasOwn(goalPhases, goal.goalPhase) ? goal.goalPhase : 'active',
    successCriteria: boundedText(goal.successCriteria, 500),
    minimumOutcome: boundedText(goal.minimumOutcome, 500),
  };
}

export function goalScope(goal) {
  const { workDomain, track, goalType } = goalDetails(goal);
  const shared = Boolean(workDomain) && isDomainGoalType(goalType);
  return { workDomain, track: shared ? '' : track, shared };
}

export function goalMetadataForSave(details, original) {
  const metadata = goalDetails(details);
  if (!isDomainGoalType(metadata.goalType)) return { metadata };
  const previous = goalDetails(original);
  const legacy = original?.id != null && previous.goalType === metadata.goalType && !previous.workDomain;
  if (!metadata.workDomain && !legacy) return { issue: 'اختر مجال العمل لهذا الهدف.' };
  return { metadata: { ...metadata, track: original?.id == null ? undefined : original.track } };
}

export function milestoneDetails(stage = {}) {
  return {
    completionEvidence: boundedText(stage.completionEvidence, 500),
    primaryDate: validTaskDate(stage.primaryDate) ? stage.primaryDate : '',
    fallbackDate: validTaskDate(stage.fallbackDate) ? stage.fallbackDate : '',
  };
}

export function milestonePlanDateProblem({ primaryDate, fallbackDate }, due) {
  for (const [date, label] of [[primaryDate, 'الأساسي'], [fallbackDate, 'الاحتياطي']]) {
    if (!date) continue;
    if (!validTaskDate(date)) return `اختر تاريخًا صالحًا للموعد ${label}.`;
    if (validTaskDate(due) && date > due) return `الموعد ${label} بعد موعد التسليم الملزم.`;
  }
  return '';
}

export function goalDomainFilters(goals) {
  const domains = new Set(goals.map(goal => organizationLabel(goal.workDomain)).filter(Boolean));
  return Array.from(domains, domain => ({ value: `domain:${domain}`, label: domain, detail: 'مجال العمل' }));
}

export function goalTrackFilters(goals) {
  const projects = new Map();
  for (const goal of goals) {
    const { workDomain, track } = goalScope(goal);
    if (!track) continue;
    const value = workDomain ? projectFilter(workDomain, track) : `track:${track}`;
    if (!projects.has(value)) projects.set(value, { value, label: workDomain ? `${track} · ${workDomain}` : track });
  }
  return [...projects.values()];
}

export function filterGoals(goals, filter) {
  if (!filter) return goals;
  const separator = filter.indexOf(':');
  const dimension = filter.slice(0, separator);
  const value = filter.slice(separator + 1);
  let project;
  if (dimension === 'project') {
    try { project = JSON.parse(value); } catch { return []; }
    if (!Array.isArray(project) || project.length !== 2 || project.some(item => typeof item !== 'string' || !item)) return [];
  }
  return goals.filter(goal => {
    const { workDomain, track, shared } = goalScope(goal);
    switch (dimension) {
      case 'domain': return workDomain === value;
      case 'project': return workDomain === project[0] && (shared || track === project[1]);
      case 'track': return !workDomain && track === value;
      case 'phase': return goalDetails(goal).goalPhase === value;
      default: return true;
    }
  });
}
