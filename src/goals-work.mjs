// Work hierarchy: domain → (reach/learning goals, projects → practical goals) → milestones → tasks.
// Domains and projects are first-class records on the profile (`workDomains`, `workProjects`).
// Older goals only carried free text (`workDomain`, `track`); those are turned into records with stable ids,
// so reading never loses data and saving persists exactly what was read.
import { isDomainGoalType } from './goal-structure.mjs';
import { linksForTask, validTaskDate } from './task-links.mjs';

const clean = (value, limit = 100) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : '';
const key = value => String(value ?? '').trim();
const sameTitle = (first, second) => clean(first).toLocaleLowerCase('ar') === clean(second).toLocaleLowerCase('ar');

export const legacyDomainId = title => `domain:${clean(title)}`;
export const legacyProjectId = (domainTitle, title) => `project:${JSON.stringify([clean(domainTitle), clean(title)])}`;

function storedRecords(state) {
  const domains = (Array.isArray(state?.workDomains) ? state.workDomains : [])
    .filter(item => key(item?.id) && clean(item.title)).map(item => ({ ...item, id: key(item.id), title: clean(item.title) }));
  const domainIds = new Set(domains.map(item => item.id));
  const projects = (Array.isArray(state?.workProjects) ? state.workProjects : [])
    .filter(item => key(item?.id) && clean(item.title)).map(item => ({ ...item, id: key(item.id), title: clean(item.title),
      domainId: domainIds.has(key(item.domainId)) ? key(item.domainId) : '' }));
  return { domains, projects };
}

function resolver(domains, projects) {
  function domainFor(title) {
    const name = clean(title);
    if (!name) return '';
    let domain = domains.find(item => sameTitle(item.title, name));
    if (!domain) {
      domain = { id: legacyDomainId(name), title: name };
      domains.push(domain);
    }
    return domain.id;
  }
  function projectFor(domainTitle, title) {
    const name = clean(title);
    if (!name) return '';
    const domainId = domainFor(domainTitle);
    let project = projects.find(item => sameTitle(item.title, name) && item.domainId === domainId);
    if (!project) {
      project = { id: legacyProjectId(domainTitle, name), title: name, domainId };
      projects.push(project);
    }
    return project.id;
  }
  return { domainFor, projectFor };
}

// Where a goal sits: a domain (reach/learning, or legacy goals with only a domain) or a project (practical).
function placeGoal(goal, domains, projects, { domainFor, projectFor }) {
  const projectId = key(goal.projectId);
  if (projectId && projects.some(item => item.id === projectId)) return { projectId, domainId: '' };
  const domainId = key(goal.domainId);
  if (domainId && domains.some(item => item.id === domainId)) return { domainId, projectId: '' };
  const domainText = clean(goal.workDomain);
  const trackText = clean(goal.track);
  if (domainText && (isDomainGoalType(goal.goalType) || !trackText)) return { domainId: domainFor(domainText), projectId: '' };
  if (trackText) return { projectId: projectFor(domainText, trackText), domainId: '' };
  return { domainId: '', projectId: '' };
}

/** Pure, deterministic read of the hierarchy. Never mutates `state`. */
export function workStructure(state) {
  const { domains, projects } = storedRecords(state);
  const resolve = resolver(domains, projects);
  const goals = (state?.goals ?? []).map(goal => {
    const place = placeGoal(goal, domains, projects, resolve);
    return place.domainId === key(goal.domainId) && place.projectId === key(goal.projectId) ? goal : { ...goal, ...place };
  });
  return { domains, projects, goals };
}

/** Persists derived records and goal ids. Keeps the legacy text fields so nothing is lost. Same reference when nothing changes. */
export function migrateWorkStructure(state) {
  const { domains, projects, goals } = workStructure(state);
  const unchangedGoals = goals.every((goal, index) => goal === state.goals?.[index]);
  const same = (stored, next) => Array.isArray(stored) && stored.length === next.length &&
    next.every((item, index) => key(stored[index]?.id) === item.id && stored[index]?.title === item.title &&
      key(stored[index]?.domainId) === key(item.domainId));
  if (unchangedGoals && same(state.workDomains, domains) && same(state.workProjects, projects)) return state;
  return { ...state, workDomains: domains, workProjects: projects, goals: unchangedGoals ? state.goals : goals };
}

export function goalWorkPlace(structure, goal) {
  const placed = structure.goals.find(item => key(item.id) === key(goal?.id)) ?? goal ?? {};
  const project = structure.projects.find(item => item.id === key(placed.projectId));
  const domain = structure.domains.find(item => item.id === key(project ? project.domainId : placed.domainId));
  return { domain, project };
}

/** Domain/project inferred from a task's first goal link. */
export function taskWorkPlace(structure, task) {
  const link = linksForTask(task)[0];
  const goal = link && structure.goals.find(item => key(item.id) === link.goalId);
  return goal ? { goal, ...goalWorkPlace(structure, goal) } : {};
}

function titleProblem(list, title, label, ignoreId, scope = () => true) {
  const name = clean(title);
  if (!name) return `أدخل اسم ${label}.`;
  if (list.some(item => item.id !== ignoreId && scope(item) && sameTitle(item.title, name))) return `يوجد ${label} بهذا الاسم.`;
  return '';
}

export function saveDomain(state, { id, title }, makeId) {
  const migrated = migrateWorkStructure(state);
  const domains = migrated.workDomains;
  const existing = id ? domains.find(item => item.id === key(id)) : undefined;
  if (id && !existing) return { error: 'النوع لم يعد متاحًا.' };
  const error = titleProblem(domains, title, 'النوع', existing?.id);
  if (error) return { error };
  const domain = { ...existing, id: existing?.id ?? key(makeId()), title: clean(title) };
  return { domain, state: { ...migrated, workDomains: existing ? domains.map(item => item === existing ? domain : item) : [...domains, domain] } };
}

export function saveProject(state, { id, title, domainId }, makeId) {
  const migrated = migrateWorkStructure(state);
  const projects = migrated.workProjects;
  const existing = id ? projects.find(item => item.id === key(id)) : undefined;
  if (id && !existing) return { error: 'الفئة لم تعد متاحة.' };
  const parent = key(domainId);
  if (parent && !migrated.workDomains.some(item => item.id === parent)) return { error: 'النوع لم يعد متاحًا.' };
  const error = titleProblem(projects, title, 'الفئة', existing?.id, item => item.domainId === parent);
  if (error) return { error };
  const project = { ...existing, id: existing?.id ?? key(makeId()), title: clean(title), domainId: parent };
  return { project, state: { ...migrated, workProjects: existing ? projects.map(item => item === existing ? project : item) : [...projects, project] } };
}

export function removeDomain(state, domainId) {
  const migrated = migrateWorkStructure(state);
  const id = key(domainId);
  if (migrated.workProjects.some(item => item.domainId === id)) return { error: 'انقل فئات النوع أو احذفها أولًا.' };
  if (migrated.goals.some(goal => key(goal.domainId) === id)) return { error: 'انقل أهداف النوع أو احذفها أولًا.' };
  return { state: { ...migrated, workDomains: migrated.workDomains.filter(item => item.id !== id) } };
}

export function removeProject(state, projectId) {
  const migrated = migrateWorkStructure(state);
  const id = key(projectId);
  if (migrated.goals.some(goal => key(goal.projectId) === id)) return { error: 'انقل أهداف الفئة أو احذفها أولًا.' };
  return { state: { ...migrated, workProjects: migrated.workProjects.filter(item => item.id !== id) } };
}

/**
 * Applies the goal form's placement. `choice` is { goalType, domainId, projectId, newDomain, newProject, due }.
 * Returns { goal } or { error }. New names are written as the legacy text fields; workStructure turns them into records.
 */
export function placeGoalForSave(structure, goal, choice) {
  if (!validTaskDate(choice.due)) return { error: 'اختر آخر موعد للهدف.' };
  const practical = !isDomainGoalType(choice.goalType);
  const next = { ...goal, goalType: choice.goalType || 'practical', due: choice.due };
  delete next.domainId;
  delete next.projectId;
  if (practical) {
    const project = structure.projects.find(item => item.id === key(choice.projectId));
    if (project) {
      const domain = structure.domains.find(item => item.id === project.domainId);
      return { goal: { ...next, projectId: project.id, track: project.title, workDomain: domain?.title } };
    }
    const name = clean(choice.newProject);
    if (!name) return { error: 'اختر فئة الهدف العملي.' };
    const domain = structure.domains.find(item => item.id === key(choice.domainId));
    const domainName = domain?.title ?? clean(choice.newDomain);
    return { goal: { ...next, track: name, workDomain: domainName || undefined } };
  }
  const domain = structure.domains.find(item => item.id === key(choice.domainId));
  if (domain) return { goal: { ...next, domainId: domain.id, workDomain: domain.title, track: undefined } };
  const name = clean(choice.newDomain);
  if (!name) return { error: 'اختر نوع الهدف.' };
  return { goal: { ...next, workDomain: name, track: undefined } };
}

/** Tree for the Tasks view. Goals keep the given order. */
export function workTree(structure, orderedGoals = structure.goals) {
  const placed = new Map(structure.goals.map(goal => [key(goal.id), goal]));
  const goals = orderedGoals.map(goal => placed.get(key(goal.id)) ?? goal);
  const byProject = new Map(structure.projects.map(project => [project.id, { ...project, goals: [] }]));
  const byDomain = new Map(structure.domains.map(domain => [domain.id, { ...domain, goals: [], projects: [] }]));
  const loose = [];
  for (const goal of goals) {
    const project = byProject.get(key(goal.projectId));
    const domain = byDomain.get(key(goal.domainId));
    if (project) project.goals.push(goal);
    else if (domain) domain.goals.push(goal);
    else loose.push(goal);
  }
  const looseProjects = [];
  for (const project of byProject.values()) {
    const domain = byDomain.get(project.domainId);
    if (domain) domain.projects.push(project);
    else looseProjects.push(project);
  }
  return { domains: [...byDomain.values()], looseProjects, looseGoals: loose };
}

// Tags: short labels on tasks.
export function parseTags(input) {
  const parts = Array.isArray(input) ? input : String(input ?? '').split(/[,،\n]/);
  const tags = [];
  for (const part of parts) {
    const tag = clean(String(part ?? '').replace(/^#+/, ''), 30);
    if (tag && !tags.some(item => sameTitle(item, tag))) tags.push(tag);
    if (tags.length === 12) break;
  }
  return tags;
}

export const taskTags = task => parseTags(task?.tags ?? []);
