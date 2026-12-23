import { validRoutineDate, shiftRoutineDate } from './routines.mjs';

// Relationship tree branches (requirement F, audit 39).
export const relationshipBranches = [
  ['spouse', 'الزوجة/الزوج'], ['children', 'الأبناء'], ['parents', 'الوالدان'], ['siblings', 'الإخوة'],
  ['relatives', 'الأقارب'], ['friends', 'الأصدقاء'], ['study', 'الزملاء/الدراسة'], ['meetings', 'معارف الاجتماعات'],
];
// Owner's words: «نضيف فئة الأسرة، فئة العائلة، فئة الأصدقاء. ثم داخل فئة الأسرة كل شخص… وكم وقته هو ومتى».
// These three are the default categories; the user can add more (stored as { kind: 'group' } entries in the same list).
export const relationshipGroups = [['family', 'الأسرة'], ['relatives', 'العائلة'], ['friends', 'الأصدقاء']];
const branchGroup = { spouse: 'family', children: 'family', parents: 'family', siblings: 'relatives', relatives: 'relatives',
  friends: 'friends', study: 'friends', meetings: 'friends' };
const legacyCategoryGroup = { household: 'family', family: 'relatives', friends: 'friends' };
const isGroupEntry = record => record?.kind === 'group';

/** Default categories followed by the ones the user added. */
export function relationshipGroupList(records) {
  const custom = (Array.isArray(records) ? records : []).filter(record => isGroupEntry(record) && typeof record.id === 'string' && clean(record.title, 40))
    .map(record => [record.id, clean(record.title, 40)]);
  return [...relationshipGroups, ...custom];
}

/** The category a person sits in: their own choice, else mapped from older fields so nothing is lost. */
export function relationshipGroupOf(record, records) {
  const ids = new Set(relationshipGroupList(records).map(([id]) => id));
  if (ids.has(record?.group)) return record.group;
  return legacyCategoryGroup[record?.category] ?? (record?.legacyCategory === 'household' ? 'family' : undefined) ??
    branchGroup[record?.branch] ?? '';
}

export function saveRelationshipGroup(records, { id: groupId, title }) {
  const name = clean(title, 40);
  if (!name) return { issue: 'أدخل اسم الفئة.' };
  const list = Array.isArray(records) ? records : [];
  if (relationshipGroupList(list).some(([, label]) => label === name)) return { issue: 'توجد فئة بهذا الاسم.' };
  return { records: [...list, { id: `group-${clean(groupId, 80)}`, kind: 'group', title: name }], id: `group-${clean(groupId, 80)}` };
}

// Kept for older callers; the tree is the source of truth now.
export const relationshipCategories = [['', 'بلا فرع'], ...relationshipBranches];

// Which half of the first night half suits the person: الربع الأول (wife/immediate family) or الربع الثاني (relationships).
export const relationshipPeriods = [['first', 'الربع الأول من الليل'], ['second', 'الربع الثاني من الليل'], ['any', 'أي وقت']];
export const cadenceUnits = [['days', 'يوم'], ['weeks', 'أسبوع']];
export const importanceLevels = [5, 4, 3, 2, 1];

// Older builds stored a cadence string; kept so legacy imports read correctly.
export const contactCadences = [['', 'عند الحاجة'], ['7', 'أسبوعيًا'], ['14', 'كل أسبوعين'], ['30', 'كل ٣٠ يومًا']];

const branchLabels = new Map(relationshipBranches);
const periodLabels = new Map(relationshipPeriods);
const legacyBranch = { family: 'relatives', friends: 'friends' };
const immediateBranches = new Set(['spouse', 'children']);
const dayMs = 86_400_000;
const clean = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const intIn = (value, min, max) => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return Number.isInteger(number) && number >= min && number <= max ? number : undefined;
};
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs);

export const relationshipBranchLabel = branch => branch && branchLabels.get(branch);
export const relationshipPeriodLabel = period => periodLabels.get(period) ?? periodLabels.get('any');
/** @deprecated use relationshipBranchLabel. */
export const relationshipCategoryLabel = relationshipBranchLabel;
export const defaultRelationshipPeriod = branch => immediateBranches.has(branch) ? 'first' : 'second';

/**
 * Reads one stored person in the current shape without dropping legacy fields.
 * Old أسرة (household) entries can't be split into spouse/children/parents safely, so they keep
 * `legacyCategory` and stay unassigned until the user picks a branch. عائلة → الأقارب, أصدقاء → الأصدقاء.
 */
export function migrateRelationship(record) {
  if (!record || typeof record !== 'object') return record;
  const next = { ...record };
  if (!relationshipBranchLabel(next.branch)) {
    delete next.branch;
    const mapped = legacyBranch[record.category];
    if (mapped) next.branch = mapped;
    else if (record.category === 'household') next.legacyCategory = 'household';
  }
  if (next.cadenceDays === undefined && record.cadence) {
    const days = intIn(record.cadence, 1, 365);
    if (days) next.cadenceDays = days;
  }
  return next;
}

export function relationshipEntries(records) {
  if (!Array.isArray(records)) return [];
  return records.filter(record => !isGroupEntry(record) && typeof record?.id === 'string' && clean(record.title, 60)).map(migrateRelationship);
}

/** Frequency in days from a number and a unit (any number of days or weeks). */
export function cadenceFromInput(amount, unit) {
  if (amount == null || String(amount).trim() === '') return undefined;
  const value = intIn(amount, 1, unit === 'weeks' ? 52 : 365);
  if (!value) return null;
  return unit === 'weeks' ? value * 7 : value;
}

export function cadenceToInput(cadenceDays) {
  if (!Number.isInteger(cadenceDays) || cadenceDays < 1) return { amount: '', unit: 'weeks' };
  return cadenceDays % 7 === 0 ? { amount: String(cadenceDays / 7), unit: 'weeks' } : { amount: String(cadenceDays), unit: 'days' };
}

export function cadenceLabel(cadenceDays) {
  if (!Number.isInteger(cadenceDays) || cadenceDays < 1) return 'عند الحاجة';
  const arabic = value => new Intl.NumberFormat('ar-SA').format(value);
  if (cadenceDays === 1) return 'يوميًا';
  if (cadenceDays === 7) return 'أسبوعيًا';
  if (cadenceDays === 14) return 'كل أسبوعين';
  if (cadenceDays % 7 === 0) return `كل ${arabic(cadenceDays / 7)} أسابيع`;
  if (cadenceDays === 2) return 'كل يومين';
  return `كل ${arabic(cadenceDays)} أيام`;
}

export function relationshipTimePeriod(plan, time) {
  if (!time || !validRoutineDate(time.day) || !Number.isInteger(time.start) || !Number.isInteger(time.minutes) || time.minutes < 1) return undefined;
  return protectedFamilyPeriods(plan, time.day).find(block => String(block.id) === String(time.periodId) &&
    block.start <= time.start && time.start + time.minutes <= block.end);
}

export function saveRelationship(records, draft, today) {
  const groups = (Array.isArray(records) ? records : []).filter(isGroupEntry);
  const items = relationshipEntries(records);
  const id = clean(draft?.id, 100);
  const title = clean(draft?.title, 60);
  if (!id || !title) return { issue: 'أدخل اسمًا أو وصفًا للمتابعة.' };
  if (draft.lastContactDay && (!validRoutineDate(draft.lastContactDay) || draft.lastContactDay > today)) {
    return { issue: 'اختر تاريخ تواصل في اليوم الحالي أو قبله.' };
  }
  const cadenceDays = draft.cadenceDays == null || draft.cadenceDays === '' ? undefined : intIn(draft.cadenceDays, 1, 365);
  if (draft.cadenceDays != null && draft.cadenceDays !== '' && !cadenceDays) return { issue: 'اختر تكرارًا بين يوم و٣٦٥ يومًا.' };
  const minutes = draft.minutes == null || draft.minutes === '' ? undefined : intIn(draft.minutes, 5, 600);
  if (draft.minutes != null && draft.minutes !== '' && !minutes) return { issue: 'اختر مدة بين ٥ و٦٠٠ دقيقة.' };
  const importance = intIn(draft.importance, 1, 5) ?? 3;
  const branch = relationshipBranchLabel(draft.branch) ? draft.branch : undefined;
  const period = periodLabels.has(draft.period) ? draft.period : undefined;
  const group = relationshipGroupList(records).some(([key]) => key === draft.group) ? draft.group : undefined;
  const previous = items.find(item => item.id === id);
  // Fields from the old schema (category, cadence, preferredTime) ride along untouched unless replaced.
  const { legacyCategory, ...kept } = previous ?? {};
  const entry = { ...kept, id, title, intention: clean(draft.intention, 160), weakPoints: clean(draft.weakPoints, 500),
    importance, lastContactDay: draft.lastContactDay || '' };
  for (const [key, value] of Object.entries({ group, branch, period, cadenceDays, minutes })) {
    if (value === undefined) delete entry[key];
    else entry[key] = value;
  }
  if (!branch && legacyCategory && draft.branch === undefined) entry.legacyCategory = legacyCategory;
  if (!entry.weakPoints) delete entry.weakPoints;
  // The old category/cadence strings are now carried by branch/legacyCategory and cadenceDays.
  delete entry.category;
  delete entry.cadence;
  return { records: [...groups, ...(previous ? items.map(item => item.id === id ? entry : item) : [...items, entry])] };
}

export function recordContact(records, id, day) {
  const items = relationshipEntries(records);
  const current = items.find(item => item.id === id);
  if (!current || !validRoutineDate(day) || (current.lastContactDay && current.lastContactDay >= day)) return records;
  return records.map(item => item?.id === id && !isGroupEntry(item) ? { ...migrateRelationship(item), lastContactDay: day, ...(item.nextDay?{nextDay:''}:{}) } : item);
}

export function removeRelationship(records, id) {
  return (Array.isArray(records) ? records : []).filter(item => item?.id !== id);
}

const cadenceOf = record => intIn(record?.cadenceDays, 1, 365) ?? intIn(record?.cadence, 1, 365);

export function nextRelationshipContact(record) {
  if(validRoutineDate(record?.nextDay)) return record.nextDay;
  const cadence = cadenceOf(record);
  if (!validRoutineDate(record?.lastContactDay) || !cadence) return null;
  return shiftRoutineDate(record.lastContactDay, cadence);
}

/** Days past the next contact date (0 = due today, negative = not yet due); never-contacted people are due today. */
export function relationshipOverdueDays(record, today) {
  if (!cadenceOf(record)) return null;
  const next = nextRelationshipContact(record);
  return next ? daysBetween(next, today) : 0;
}

/**
 * People who need time soonest, ranked by importance × (days overdue + 1).
 * The +1 keeps a person due today above zero so importance still orders them.
 */
export function rankRelationships(records, today) {
  return relationshipEntries(records).flatMap(record => {
    const overdue = relationshipOverdueDays(record, today);
    if (overdue == null || overdue < 0) return [];
    const importance = intIn(record.importance, 1, 5) ?? 3;
    return [{ record, overdue, importance, score: importance * (overdue + 1) }];
  }).sort((first, second) => second.score - first.score || second.importance - first.importance ||
    first.record.title.localeCompare(second.record.title, 'ar'));
}

export const relationshipTaskId = personId => `relationship:${personId}`;

/**
 * The follow-up task one person generates, in the shape the task model already carries.
 * `repeat.everyDays` holds the cadence; `repeat.days` is left out on purpose so today's scheduler books the
 * current occurrence once inside earliest..due instead of expanding a weekly series.
 */
export function relationshipFollowUpTask(record, today, anchor) {
  const cadence = cadenceOf(record);
  if (!cadence || !validRoutineDate(today)) return null;
  // The occurrence anchor stays fixed while it is overdue so pins and progress survive a new day.
  const from = nextRelationshipContact(record) ?? (validRoutineDate(anchor) ? anchor : today);
  const earliest = from < today ? today : from;
  const window = Math.max(0, Math.min(cadence - 1, 6));
  const due = shiftRoutineDate(from, window) < earliest ? earliest : shiftRoutineDate(from, window);
  const branch = relationshipBranchLabel(record.branch) ? record.branch : undefined;
  // The first half of the night is one «العلاقات والراحة» period, so every follow-up is booked there.
  const period = 'any';
  const step = clean(record.intention, 160);
  return {
    id: relationshipTaskId(record.id),
    title: step ? `${record.title}: ${step}` : `التواصل مع ${record.title}`,
    minutes: intIn(record.minutes, 5, 600) ?? 30,
    importance: intIn(record.importance, 1, 5) ?? 3,
    lifeArea: 'relationships',
    earliest,
    due,
    repeat: { from, everyDays: cadence },
    nightPeriod: period,
    relationship: { personId: record.id, ...(branch && { branch }), period, cadenceDays: cadence },
  };
}

export function relationshipFollowUpTasks(records, today) {
  return relationshipEntries(records).map(record => relationshipFollowUpTask(record, today)).filter(Boolean);
}

const progressFields = ['completed', 'completedDay', 'doneMinutes', 'calendarSlot', 'approvedSlot', 'urgentSlot',
  'occurrenceProgress', 'skippedOccurrences', 'fixedDay'];

/**
 * Keeps the generated follow-up tasks in step with the people list. Pure.
 * - A completed follow-up counts as a contact on its completed day, then rolls to the next occurrence.
 * - People without a cadence, or removed, lose their generated task.
 * - Tasks that aren't relationship follow-ups are returned untouched and in place.
 * Returns the same arrays when nothing changed.
 */
export function syncRelationshipFollowUps(tasks, records, today) {
  const list = Array.isArray(tasks) ? tasks : [];
  let people = records;
  for (const task of list) {
    const personId = task?.relationship?.personId;
    if (!personId || !task.completed && !task.completedDay) continue;
    const day = validRoutineDate(task.completedDay) && task.completedDay <= today ? task.completedDay : today;
    people = recordContact(people, personId, day);
  }
  const anchors = new Map(list.filter(task => task?.relationship?.personId && !task.completed && !task.completedDay)
    .map(task => [task.relationship.personId, task.repeat?.from]));
  const wanted = new Map(relationshipEntries(people)
    .map(record => relationshipFollowUpTask(record, today, anchors.get(record.id))).filter(Boolean).map(task => [task.id, task]));
  let changed = false;
  const kept = [];
  for (const task of list) {
    if (!task?.relationship?.personId) { kept.push(task); continue; }
    const generated = wanted.get(task.id);
    if (!generated) { changed = true; continue; }
    wanted.delete(task.id);
    const rolled = task.completed || task.completedDay || task.repeat?.from !== generated.repeat.from;
    const base = { ...task };
    if (rolled) for (const field of progressFields) delete base[field];
    const next = { ...base, ...generated, repeat: { ...task.repeat, ...generated.repeat } };
    if (JSON.stringify(next) !== JSON.stringify(task)) { changed = true; kept.push(next); } else kept.push(task);
  }
  if (wanted.size) changed = true;
  return { tasks: changed ? [...kept, ...wanted.values()] : tasks, records: people };
}

export function protectedFamilyPeriods(plan, today) {
  const blocks = plan?.days?.find(day => day.date === today)?.blocks ?? [];
  // The «العلاقات والراحة» half of the night counts even when it carries follow-up categories.
  return blocks.filter(block => block.kind === 'family' && block.protected && !block.fallback &&
    (block.nightPhase === 'relationships' || !block.categoryIds?.length));
}

/** Distinct names for the night periods (audit 41: two periods showed the same title). */
export function familyPeriodLabels(periods) {
  const counts = new Map();
  for (const period of periods) counts.set(period.title, (counts.get(period.title) ?? 0) + 1);
  return periods.map((period, index) => {
    if (periodLabels.has(period.nightPeriod)) return periodLabels.get(period.nightPeriod);
    if (period.title && counts.get(period.title) === 1) return period.title;
    if (periods.length === 2) return relationshipPeriods[index][1];
    return period.title ? `${period.title} ${new Intl.NumberFormat('ar-SA').format(index + 1)}` : 'وقت العلاقات';
  });
}

/** People whose suitable period matches a night quarter ('any' fits both). */
export function relationshipsForPeriod(records, period) {
  return relationshipEntries(records).filter(record => {
    const own = periodLabels.has(record.period) ? record.period : defaultRelationshipPeriod(record.branch);
    return own === 'any' || own === period;
  });
}
