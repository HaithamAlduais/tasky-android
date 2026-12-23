import { shiftDate, weekStartFor, weekday } from './schedule.mjs';
import { validTaskDate } from './task-links.mjs';
import { lifeAreas } from './life-areas.mjs';

const numeral = /[٠-٩۰-۹]/g;
const minutesUnit = 'minutes?|mins?\\.?|hours?|hrs?\\.?|ساعات|ساعة|دقائق|دقيقة|دق';
const durationPattern = `(-?\\d+(?:[.٫]\\d+)?)\\s*(${minutesUnit})(?=$|[\\s.,،؟?])`;
const duration = new RegExp(`(?:^|\\s)${durationPattern}`, 'i');
const createDuration = new RegExp(`\\s+(?:for|لمدة)\\s+${durationPattern}`, 'i');
const untitledDuration = new RegExp(`^(?:(?:for|لمدة)\\s+)?${durationPattern}`, 'i');
const durationReply = new RegExp(`^(?:(?:for|لمدة)\\s+)?${durationPattern}$`, 'i');
const createPrefix = /^(?:please\s+)?(?:(?:add|create|schedule)\s+(?:(?:a|an)\s+)?(?:new\s+)?(?:task\b\s*)?|(?:i need to|i want to)\s+|(?:أضف|اضف|أضِف|ضيف|أنشئ|انشئ|أريد أن|اريد ان|سو|سوي)\s+(?:مهم[ةه](?:\s+|$))?)/i;
const goalPrefix = /^(?:please\s+)?(?:(?:add|create)\s+(?:a\s+)?(?:new\s+)?goal\b\s*|(?:أضف|اضف|أضِف|ضيف|أنشئ|انشئ)\s+(?:هدف(?:ًا|ا)?|الهدف)(?:\s+|$))/i;
const milestonePrefix = /^(?:please\s+)?(?:(?:add|create)\s+(?:a\s+)?milestone\b\s*|(?:أضف|اضف|أضِف|ضيف|أنشئ|انشئ)\s+(?:مرحل[ةه])(?:\s+|$))/i;
const progressPrefix = /^(?:please\s+)?(?:(?:i\s+)?(?:completed|finished|did|logged|worked|recorded)\b\s*|(?:log|record)\b\s*|(?:سج[ّ]?ل(?:\s+أني)?\s*)?(?:أنجزت|انجزت|أكملت|اكملت|اشتغلت|عملت|اشتغلت على)\s*|سج[ّ]?ل\s+)/i;
const completionPrefix = /^(?:please\s+)?(?:(?:i(?:'m|\s+am)\s+)?done with\b\s*|(?:أنهيت|انهيت|خل[ّ]?صت|أتممت|اتممت|خلاص خلصت)\s*)/i;
const interruptionPrefix = /^(?:(?:i (?:was|got) interrupted|something came up)|(?:انقطعت|توقفت|تأخرت|تعطلت|طرأ أمر))\s*[,،.!؛:]?\s*/i;
const reschedulePrefix = /^(?:please\s+)?(?:(?:move|postpone|reschedule|defer)\b\s*|(?:أج[ّ]?ل|اج[ّ]?ل|انقل|أنقل|رح[ّ]?ل|أخ[ّ]?ر|اخ[ّ]?ر)(?:ها|ه)?\s*)/i;
const statusPrefix = /^(?:please\s+)?(?:(?:what(?:['’]s| is) the status of|status of|show|find)\b\s*|(?:ما حالة|ما وضع|وش وضع|ايش وضع|كيف وضع|اعرض|أعرض|أرني)\s+)/i;
const listPattern = /^(?:(?:please\s+)?(?:list|show) (?:my )?tasks|what tasks do i have|what(?:['’]s| is) on my (?:calendar|schedule)|(?:أرني|اعرض|أعرض|ورني|وريني) (?:كل )?(?:مهامي|المهام|جدولي)|ما (?:مهامي|المهام|عندي|لدي)|ماذا لدي|(?:وش|ايش|إيش) (?:عندي|مهامي|جدولي))(?:\s+(.+))?$/i;
const availabilityPrefix = /^(?:هل\s+)?(?:[أا]قدر|يمديني|يمدي|[أا]ستطيع|can i|could i)\s+(.+)$/i;
const whenPrefix = /^(?:متى|امتى|إمتى|[اإ]يمتى|when can i|when could i)\s+(?:(?:[أا]قدر|يمديني|يمدي|ممكن|[أا]ستطيع)\s+)?(.+)$/i;
const relationshipPrefix = /^(?:please\s+)?(?:(زر|زور|[أا]زور|visit)\s+|(?:اتصل|إتصل|كل[ّ]?م|call)\s+(?:ب(?=\S)|على\s+|with\s+)?)(.+)$/i;

function clean(value) {
  return value.trim().replace(/^[,:،؛]+\s*|\s*[.!؟?،؛]+$/g, '').trim();
}

function taskTitle(value) {
  return clean(value).replace(/^(["'“‘«])([\s\S]*?)["'”’»]$/, '$2').trim();
}

export function compare(value) {
  return String(value ?? '').normalize('NFKC').replace(/[ـً-ٰٟ]/g, '').replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const messages = {
  unsupportedMessage: ['Try a task request, such as “Add a task Review slides for 60 minutes”.', 'جرّب طلبًا مثل «أضف مهمة مراجعة الشرائح لمدة ٦٠ دقيقة».'],
  durationRequired: ['How many minutes? For example, “30 minutes”.', 'كم دقيقة تحتاج؟ مثلًا «٣٠ دقيقة» أو «ساعتين».'],
  invalidDuration: ['Use a duration between 1 and 1440 whole minutes.', 'استخدم مدة من دقيقة واحدة إلى ١٤٤٠ دقيقة.'],
  titleRequired: ['Specify a task title.', 'اكتب اسم المهمة.'],
  goalTitleRequired: ['Specify the goal title.', 'اكتب اسم الهدف.'],
  goalRequired: ['Which goal is this milestone for? For example, “Add milestone Draft to goal Novel”.', 'لأي هدف هذه المرحلة؟ مثلًا «أضف مرحلة المسودة لهدف الرواية».'],
  goalNotFound: ['I could not find that goal.', 'لم أجد هذا الهدف.'],
  invalidDate: ['Use today, tomorrow, a weekday, or an exact date such as 2026-12-15.', 'استخدم اليوم أو بكرة أو بعد بكرة أو يومًا مثل «الأحد» أو تاريخًا مثل ٢٠٢٦-١٢-١٥.'],
  invalidImportance: ['Use a priority number from 1 to 5.', 'استخدم رقم أولوية من ١ إلى ٥.'],
  unsupportedDetail: ['I could not read a detail in that request. Try the task name and duration, with an explicit deadline or priority if needed.', 'لم أتمكن من قراءة إحدى التفاصيل. اكتب اسم المهمة ومدتها، وحدّد الموعد النهائي أو الأولوية صراحةً عند الحاجة.'],
  taskRequired: ['Which task do you mean?', 'أي مهمة تقصد؟'],
  ambiguousTask: ['Several tasks match. Choose the one you mean.', 'تطابق الطلب مع أكثر من مهمة. اختر المهمة المقصودة.'],
  taskNotFound: ['I could not find that task in the current list.', 'لم أجد هذه المهمة في القائمة الحالية.'],
  personRequired: ['Who do you want to visit or call?', 'من تريد أن تزور أو تكلّم؟'],
  timeRequired: ['What time? For example, “tonight at 9”.', 'في أي ساعة؟ مثلًا «الليلة الساعة ٩».'],
};

// ---------- Arabic number words and durations ----------

const numberWords = [
  ['واحد[ةه]?', 1], ['اثنين|اثنتين|اثنان', 2], ['ثلاث[ةه]?', 3], ['[أا]ربع[ةه]?', 4], ['خمس[ةه]?', 5], ['ست[ةه]?', 6],
  ['سبع[ةه]?', 7], ['ثمان(?:ي[ةه]?)?', 8], ['تسع[ةه]?', 9], ['عشر[ةه]?', 10], ['عشرين', 20], ['ثلاثين', 30],
  ['[أا]ربعين', 40], ['خمسين', 50], ['ستين', 60], ['تسعين', 90],
];
const hourWord = '(?:ساعات|ساع[ةه])';
const minuteWord = '(?:دقائق|دقيق[ةه]|دقايق)';
const before = '(?<![\\p{L}\\d])';
const after = '(?![\\p{L}])';
const fraction = { نص: 30, نصف: 30, ربع: 15, ثلث: 20 };

/** Rewrites spoken Arabic durations (ساعتين، ساعة ونص، ربع ساعة، دقيقتين …) into "N دقيقة". Exported for tests. */
export function normalizeDurations(text) {
  let value = text;
  for (const [word, amount] of numberWords) {
    value = value.replace(new RegExp(`${before}(?:${word})\\s+(${hourWord}|${minuteWord})${after}`, 'gu'), `${amount} $1`);
  }
  const minutes = amount => `${amount} دقيقة`;
  const rules = [
    [new RegExp(`${before}(\\d+)\\s*${hourWord}\\s+و\\s*(\\d+)\\s*${minuteWord}${after}`, 'gu'), (_, h, m) => minutes(h * 60 + Number(m))],
    [new RegExp(`${before}(\\d+)\\s*${hourWord}\\s+و\\s*(نصف|نص|ربع|ثلث)${after}`, 'gu'), (_, h, f) => minutes(h * 60 + fraction[f])],
    [new RegExp(`${before}(\\d+)\\s*${hourWord}\\s+[إا]لا\\s+(ربع|ثلث)${after}`, 'gu'), (_, h, f) => minutes(h * 60 - fraction[f])],
    [new RegExp(`${before}ساعت(?:ين|ان)\\s+و\\s*(نصف|نص|ربع|ثلث)${after}`, 'gu'), (_, f) => minutes(120 + fraction[f])],
    [new RegExp(`${before}ساعت(?:ين|ان)${after}`, 'gu'), () => minutes(120)],
    [new RegExp(`${before}ساع[ةه]\\s+و\\s*(نصف|نص|ربع|ثلث)${after}`, 'gu'), (_, f) => minutes(60 + fraction[f])],
    [new RegExp(`${before}ساع[ةه]\\s+[إا]لا\\s+(ربع|ثلث)${after}`, 'gu'), (_, f) => minutes(60 - fraction[f])],
    [new RegExp(`${before}ساع[ةه]\\s+و\\s*(\\d+)\\s*${minuteWord}${after}`, 'gu'), (_, m) => minutes(60 + Number(m))],
    [new RegExp(`${before}(نصف|نص|ربع|ثلث)\\s+ساع[ةه]${after}`, 'gu'), (_, f) => minutes(fraction[f])],
    [new RegExp(`${before}دقيقت(?:ين|ان)${after}`, 'gu'), () => minutes(2)],
    // A bare ساعة after "لمدة" or at a duration position is one hour; "الساعة ٩" is a clock time and has letters before it.
    [new RegExp(`(?<!\\d\\s*)${before}ساع[ةه]${after}(?!\\s*\\d)`, 'gu'), () => minutes(60)],
  ];
  for (const [pattern, replace] of rules) value = value.replace(pattern, replace);
  return value;
}

function durationMinutes(match) {
  const amount = Number(match[1].replace('٫', '.'));
  const minutes = amount * (/^(?:h|ساعة|ساعات)/i.test(match[2]) ? 60 : 1);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : null;
}

// ---------- Dates (planner-local calendar, week starts on Saturday by default) ----------

const weekdayNames = [
  ['(?:ال)?[أا]حد|sunday', 0], ['(?:ال)?[إا]ثنين|monday', 1], ['(?:ال)?ثلاثاء?|tuesday', 2], ['(?:ال)?[أا]ربعاء?|wednesday', 3],
  ['(?:ال)?خميس|thursday', 4], ['(?:ال)?جمع[ةه]|friday', 5], ['(?:ال)?سبت|saturday', 6],
];
const tanween = '[\\u064b-\\u065f]*';
const dateWords = [
  ['after-tomorrow', `بعد\\s+(?:بكر[ةه]|غد${tanween}ا?|الغد)|day after tomorrow`],
  ['today', 'today|tonight|اليوم|الليل[ةه]|هالليل[ةه]'],
  ['tomorrow', `tomorrow|(?:ل)?(?:غد${tanween}ا?|الغد|بكر[ةه])|لغد|للغد`],
  ['next-week', '(?:ال)?[أا]سبوع\\s+(?:ال)?(?:جاي|قادم|مقبل|اللي بعده)|next week'],
  ['week-end', 'نهاي[ةه]\\s+(?:ال)?[أا]سبوع|[آا]خر\\s+(?:ال)?[أا]سبوع|end of (?:the )?week'],
  ...weekdayNames.map(([word, day]) => [`weekday:${day}`, `(?:يوم\\s+)?(?:${word})`]),
  ['iso', '\\d{4}-\\d{2}-\\d{2}'],
];
const dateExpression = dateWords.map(([, pattern]) => `(?:${pattern})`).join('|');
const leadingDate = new RegExp(`^(?:${dateExpression})(?=$|[\\s,.،؟?!])`, 'iu');
const anyDate = new RegExp(`(?:^|\\s)ل?(${dateExpression})(?=$|[\\s,.،؟?!])`, 'iu');

/**
 * Resolves one date phrase to a planner-local day.
 * mode "on": weekdays include today. "move": a weekday or "next week" points forward from tomorrow.
 * mode "due": "next week" means the last day of next week.
 */
export function resolveDate(phrase, today, { mode = 'on', weekStart = 6 } = {}) {
  const value = clean(String(phrase ?? '')).replace(/^(?:to|until|on|[اإ]لى|حتى)\s+/i, '');
  if (validTaskDate(value)) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) || !validTaskDate(today)) return null;
  const kind = dateWords.find(([, pattern]) => new RegExp(`^(?:${pattern})$`, 'iu').test(value))?.[0];
  if (!kind) return null;
  const startOfWeek = weekStartFor(today, weekStart);
  if (kind === 'today') return today;
  if (kind === 'tomorrow') return shiftDate(today, 1);
  if (kind === 'after-tomorrow') return shiftDate(today, 2);
  if (kind === 'next-week') return mode === 'due' ? shiftDate(startOfWeek, 13) : shiftDate(startOfWeek, 7);
  if (kind === 'week-end') return shiftDate(startOfWeek, 6);
  if (kind.startsWith('weekday:')) {
    const target = Number(kind.slice(8));
    let ahead = (target - weekday(today) + 7) % 7;
    if (ahead === 0 && mode === 'move') ahead = 7;
    return shiftDate(today, ahead);
  }
  return null;
}

// ---------- Priority ----------

const priorityValues = new Map([
  ['important and urgent', 1], ['important', 2], ['high', 2], ['urgent', 3], ['normal', 4],
  ['هام وعاجل', 1], ['مهم وعاجل', 1], ['هام', 2], ['مهم', 2], ['مرتفعة', 2], ['عاجل', 3], ['عادي', 4], ['عادية', 4],
]);
const priorityDetail = /^(?:with\s+)?(?:priority\s+(important and urgent|important|high|urgent|normal)|(?:(important and urgent|important|high|urgent|normal)\s+priority))\b|^(?:ب[أا]ولوية|[أا]ولوية)\s+(هام وعاجل|مهم وعاجل|هام|مهم|مرتفعة|عاجل|عادية|عادي)(?=$|[\s,.،])/i;
const importanceDetail = /^(?:(?:with\s+)?priority\s+|(?:ب[أا]ولوي[ةه]|[أا]ولوي[ةه])\s*)(\d+)(?=$|[\s,.،])/i;
const urgentDetail = /^(?:عاجل[ةه]?|ضروري|الحين|now)(?=$|[\s,.،])/i;
const continuousDetail = /^(?:in one session|as a continuous task|without splitting)\b|^(?:في جلسة واحدة|كمهمة متصلة|دون تقسيم|بدون تقسيم|بجلسة وحدة)(?=$|[\s,.،])/i;
const areaDetail = /^(?:in(?:\s+area(?:\s+of)?)?|في مجال|مجال)\s+([^\s,.،]+)(?=$|[\s,.،])/i;
const areaNames = new Map(lifeAreas.flatMap(([id, name]) => [[id, id], [name, id], [`ال${name}`, id]]));
const dueWords = /^(?:due(?:\s+(?:by|on))?|deadline(?:\s+(?:is|on))?|by|before|(?:موعدها النهائي|موعدها|بحلول|قبل|[إا]لى|حتى|خلال))\s+/i;
const onWords = /^(?:on|في)\s+/i;

function dateDetail(extras, today, weekStart) {
  const due = dueWords.exec(extras);
  const prefix = due?.[0] ?? onWords.exec(extras)?.[0] ?? '';
  const rest = extras.slice(prefix.length);
  const match = leadingDate.exec(rest);
  if (!match) return due ? { error: 'invalidDate' } : null;
  const word = clean(due?.[0] ?? '');
  const isBefore = /^(?:قبل|before)$/i.test(word);
  const nextWeek = /[أا]سبوع|week/i.test(match[0]);
  const field = due || nextWeek ? 'due' : 'fixedDay';
  const date = resolveDate(match[0], today, { mode: field === 'due' ? 'due' : 'on', weekStart });
  if (!date) return { error: 'invalidDate' };
  const value = isBefore && !nextWeek ? shiftDate(date, -1) : date;
  if (value < today) return { error: 'invalidDate' };
  return { field, value, length: prefix.length + match[0].length };
}

// ---------- Goals and people ----------

const genericGoalWords = /^(?:رواي[ةه]|مشروع|كتاب|هدف|برنامج|دور[ةه]|بحث|ال)\s*/;

function containsPhrase(haystack, needle) {
  return Boolean(needle) && ` ${haystack} `.includes(` ${needle} `);
}

function phraseScore(title, name) {
  const key = compare(name);
  if (key.length < 2) return 0;
  if (containsPhrase(title, key)) return key.length + 100;
  const stripped = key.replace(genericGoalWords, '').trim();
  if (stripped.length >= 3 && stripped !== key && (containsPhrase(title, stripped) || containsPhrase(title, `ل${stripped}`) ||
      containsPhrase(title, `ال${stripped}`))) return stripped.length;
  const bare = stripped.replace(/^ال/, '');
  if (bare.length >= 3 && title.split(' ').some(word => word.replace(/^(?:لل|ال|ل)/, '') === bare)) return bare.length;
  return 0;
}

/** Finds the goal (and milestone) whose name, project or track appears in a task title. Ties give no link. */
export function matchGoal(title, goals = []) {
  const key = compare(title);
  const scored = (Array.isArray(goals) ? goals : []).filter(goal => goal && goal.id != null && goal.goalPhase !== 'complete')
    .map(goal => ({ goal, score: Math.max(...[goal.title, goal.track, goal.project, goal.projectTitle]
      .filter(name => typeof name === 'string').map(name => phraseScore(key, name)), 0) }))
    .filter(item => item.score > 0).sort((first, second) => second.score - first.score);
  if (!scored.length || scored[1]?.score === scored[0].score) return null;
  const { goal } = scored[0];
  const stages = (goal.milestones ?? []).filter(stage => stage?.id != null && !stage.completed)
    .map(stage => ({ stage, score: phraseScore(key, stage.title) })).filter(item => item.score > 0)
    .sort((first, second) => second.score - first.score);
  const stage = stages.length && stages[1]?.score !== stages[0].score ? stages[0].stage : null;
  return { goalId: goal.id, goalTitle: goal.title, ...(stage && { milestoneId: stage.id, milestoneTitle: stage.title }) };
}

const kinship = [
  ['parents', /^(?:[أا]مي|[أا]مّي|الوالد[ةه]|والدتي|يم[ّ]?ه|[أا]مه)$/, 'أمي'],
  ['parents', /^(?:[أا]بوي|[أا]بي|الوالد|والدي|[أا]بوي)$/, 'أبي'],
  ['siblings', /^(?:[أا]خوي|[أا]خي)$/, 'أخي'],
  ['siblings', /^(?:[أا]ختي)$/, 'أختي'],
  ['spouse', /^(?:زوجتي|زوجي|[أا]هلي|المدام)$/, 'زوجتي'],
  ['relatives', /^(?:جدي|جدتي|خالي|خالتي|عمي|عمتي|جد[ّ]?ي|جد[ّ]?تي)$/, null],
  ['friends', /^(?:الشباب|ال[أا]صحاب|[أا]صحابي|ربعي|صديقي)$/, null],
];

/** Finds a person from the relationship list by name, or by a kinship word such as «أمي» when one person fits. */
export function matchPerson(text, records = []) {
  const name = clean(text).split(/\s+(?=(?:الليل|اليوم|بكر|بعد|يوم|لمدة|\d))/)[0];
  const key = compare(name);
  if (!key) return null;
  const people = (Array.isArray(records) ? records : []).filter(record => record && typeof record.id === 'string' && typeof record.title === 'string');
  const exact = people.filter(record => compare(record.title) === key);
  if (exact.length === 1) return { personId: exact[0].id, title: exact[0].title, label: name };
  const kin = kinship.find(([, pattern]) => pattern.test(name));
  if (kin) {
    const word = compare(name);
    const titled = people.filter(record => compare(record.title).includes(word) || (kin[2] && compare(record.title).includes(compare(kin[2]))));
    const pool = titled.length ? titled : people.filter(record => record.branch === kin[0]);
    if (pool.length === 1) return { personId: pool[0].id, title: pool[0].title, label: name, branch: kin[0] };
    return { label: name, display: kin[2] ?? name, branch: kin[0] };
  }
  const partial = people.filter(record => compare(record.title).split(' ').includes(key));
  if (partial.length === 1) return { personId: partial[0].id, title: partial[0].title, label: name };
  return { label: name };
}

// ---------- Clock times for availability ----------

const morningWords = /(?:الصبح|صباح[اًا]?|الفجر|الضحى|(?<![\p{L}])ص(?![\p{L}])|\bam\b)/iu;
const eveningWords = /(?:مساء[ًا]?|المساء|الليل|الليل[ةه]|بالليل|العصر|المغرب|العشاء|(?<![\p{L}])م(?![\p{L}])|\bpm\b|tonight)/iu;

export function clockFromText(text) {
  const match = /(?:(?:ال)?ساع[ةه]\s*|at\s+)(\d{1,2})(?::(\d{2}))?(?:\s*(?:و\s*)?(نصف|نص|ربع))?(?=$|[\s,.،؟?!])/iu.exec(text) ??
    /(?:^|\s)(\d{1,2}):(\d{2})(?=$|[\s,.،؟?!])/u.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : match[3] ? fraction[match[3]] : 0;
  if (hour > 23 || minute > 59) return null;
  let meridiem = hour > 12 || hour === 0 ? 'explicit' : null;
  if (!meridiem) {
    if (morningWords.test(text) && !/الليل/.test(text)) meridiem = hour === 12 ? 'noon' : 'am';
    else if (eveningWords.test(text) || hour <= 11) meridiem = 'pm';
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }
  return { start: hour * 60 + minute, assumed: meridiem === 'pm' && !eveningWords.test(text) ? 'pm' : undefined, length: match[0].length };
}

// ---------- Intents ----------

function newTask(body, context, clarify) {
  const { today, weekStart } = context;
  if (!body || untitledDuration.test(body)) return clarify('titleRequired');
  const quotedEnd = /^["'“‘«].*?["'”’»](?=\s|$)/.exec(body)?.[0].length ?? 0;
  const timing = body.slice(quotedEnd);
  const time = createDuration.exec(timing) ?? duration.exec(timing);
  if (!time) return clarify('durationRequired', { pending: { type: 'create', args: { title: taskTitle(body) } } });
  const title = taskTitle(body.slice(0, quotedEnd + time.index));
  if (!title) return clarify('titleRequired');
  const minutes = durationMinutes(time);
  if (!minutes) return clarify('invalidDuration');
  const args = { title, minutes };
  let extras = clean(timing.slice(time.index + time[0].length));
  while (extras) {
    const preference = priorityDetail.exec(extras);
    const importance = importanceDetail.exec(extras);
    const urgent = urgentDetail.exec(extras);
    const continuous = continuousDetail.exec(extras);
    const area = areaDetail.exec(extras);
    const date = dateDetail(extras, today, weekStart);
    if (importance && args.importance == null) {
      const value = Number(importance[1]);
      if (!Number.isInteger(value) || value < 1 || value > 5) return clarify('invalidImportance');
      args.importance = value;
      extras = clean(extras.slice(importance[0].length));
    } else if (preference && args.priority == null) {
      args.priority = priorityValues.get(compare(preference[1] ?? preference[2] ?? preference[3]));
      extras = clean(extras.slice(preference[0].length));
    } else if (urgent && args.priority == null) {
      args.priority = 0;
      extras = clean(extras.slice(urgent[0].length));
    } else if (continuous && !args.contiguous) {
      args.contiguous = true;
      extras = clean(extras.slice(continuous[0].length));
    } else if (date && !date.error && !args[date.field]) {
      args[date.field] = date.value;
      extras = clean(extras.slice(date.length));
    } else if (date?.error) {
      return clarify(date.error);
    } else if (area && !args.lifeArea && areaNames.has(compare(area[1]))) {
      args.lifeArea = areaNames.get(compare(area[1]));
      extras = clean(extras.slice(area[0].length));
    } else return clarify('unsupportedDetail');
  }
  if (args.fixedDay && args.due && args.fixedDay > args.due) return clarify('invalidDate');
  const link = matchGoal(title, context.goals);
  return link ? { type: 'create', args, link } : { type: 'create', args };
}

function newGoal(body, context, clarify) {
  let rest = clean(body);
  const args = {};
  const at = /\s+(?:قبل|بحلول|حتى|[إا]لى|خلال|by|before|due)\s+(.+)$/iu.exec(rest);
  if (at) {
    const date = resolveDate(at[1], context.today, { mode: 'due', weekStart: context.weekStart });
    if (!date) return clarify('invalidDate');
    args.due = /^\s+(?:قبل|before)/iu.test(at[0]) && !/[أا]سبوع|week/i.test(at[1]) ? shiftDate(date, -1) : date;
    rest = rest.slice(0, at.index);
  }
  const area = /\s+(?:في مجال|مجال|in area)\s+(\S+)$/iu.exec(rest);
  if (area && ['work', 'learning'].includes(areaNames.get(compare(area[1])))) {
    args.lifeArea = areaNames.get(compare(area[1]));
    rest = rest.slice(0, area.index);
  }
  const title = taskTitle(rest);
  if (!title) return clarify('goalTitleRequired');
  return { type: 'create-goal', args: { title, ...args } };
}

function newMilestone(body, context, clarify) {
  const split = /^(.+?)\s+(?:(?:ل|في|[إا]لى)\s*(?:ال)?هدف|to goal|for goal)\s+(.+)$/iu.exec(clean(body));
  if (!split) return clarify('goalRequired');
  const goal = matchGoal(split[2], context.goals) ??
    (context.goals ?? []).filter(item => compare(item.title) === compare(split[2])).map(item => ({ goalId: item.id, goalTitle: item.title }))[0];
  if (!goal) return clarify('goalNotFound');
  const title = taskTitle(split[1]);
  if (!title) return clarify('titleRequired');
  return { type: 'create-milestone', args: { goalId: goal.goalId, title }, link: { goalTitle: goal.goalTitle } };
}

function relationshipTask(match, context, clarify) {
  const visit = Boolean(match[1]);
  let rest = clean(match[2]);
  if (!rest) return clarify('personRequired');
  const args = {};
  const time = duration.exec(rest);
  if (time) {
    const minutes = durationMinutes(time);
    if (!minutes) return clarify('invalidDuration');
    args.minutes = minutes;
    rest = clean(rest.slice(0, time.index) + rest.slice(time.index + time[0].length));
  }
  const date = anyDate.exec(rest);
  if (date) {
    const day = resolveDate(date[1], context.today, { mode: 'on', weekStart: context.weekStart });
    if (!day) return clarify('invalidDate');
    args.fixedDay = day;
    rest = clean(rest.slice(0, date.index));
  }
  const person = matchPerson(rest, context.relationships);
  if (!person) return clarify('personRequired');
  const name = person.title ?? person.display ?? person.label;
  return {
    type: 'create',
    args: { title: visit ? `زيارة ${name}` : `الاتصال ب${name}`, minutes: args.minutes ?? (visit ? 60 : 15), lifeArea: 'relationships',
      ...(args.fixedDay && { fixedDay: args.fixedDay }), ...(person.personId && { relatedPersonId: person.personId }) },
    relationship: { ...person, visit, assumedMinutes: !args.minutes },
  };
}

function availabilityIntent(body, context, clarify, asked) {
  const text = clean(body);
  const time = duration.exec(text);
  const minutes = time ? durationMinutes(time) : null;
  if (time && !minutes) return clarify('invalidDuration');
  const date = anyDate.exec(text);
  const day = date ? resolveDate(date[1], context.today, { mode: 'on', weekStart: context.weekStart }) : context.today;
  if (!day) return clarify('invalidDate');
  const activity = text.slice(0, 80);
  const clock = asked === 'when' ? null : clockFromText(text);
  if (!clock) return { type: 'when', args: { day, ...(date && { dayGiven: true }), minutes: minutes ?? 60, assumedMinutes: !minutes, activity } };
  return { type: 'availability', args: { day, start: clock.start, minutes: minutes ?? 120, assumedMinutes: !minutes,
    ...(clock.assumed && { assumedMeridiem: clock.assumed }), activity } };
}

function allCandidates(tasks) {
  const seen = new Set();
  const candidates = [];
  for (const item of Array.isArray(tasks) ? tasks : []) {
    const { id, taskId = id, title, occurrenceDay } = item ?? {};
    if (taskId == null || typeof title !== 'string' || !title.trim()) continue;
    const key = JSON.stringify([String(taskId), occurrenceDay]);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ taskId, title, ...(occurrenceDay && { occurrenceDay }) });
  }
  return candidates;
}

function chosenIntent(rawTitle, type, args, context, clarify) {
  const candidates = allCandidates(context.tasks);
  const pending = { type, args };
  const value = clean(rawTitle);
  const name = taskTitle(value);
  const key = compare(name);
  const reference = !key || value === name && ['it', 'this', 'this task', 'that task', 'the task', 'هذه', 'هذه المهمة', 'المهمة', 'ذلك', 'ها', 'هذي', 'هذا'].includes(key);
  let matches;
  if (reference) {
    if (context.selectedTaskId == null) return clarify('taskRequired', { candidates, pending });
    matches = candidates.filter(task => String(task.taskId) === String(context.selectedTaskId) &&
      (!context.selectedOccurrenceDay || context.selectedOccurrenceDay === task.occurrenceDay));
  } else {
    const spelling = value => value.trim().normalize('NFKC').toLowerCase();
    matches = candidates.filter(task => spelling(task.title) === spelling(name));
    if (!matches.length) matches = candidates.filter(task => compare(task.title) === key);
    if (!matches.length) matches = candidates.filter(task => compare(task.title).includes(key));
  }
  if (!matches.length) return clarify('taskNotFound', { candidates, pending });
  if (matches.length !== 1) return clarify('ambiguousTask', { candidates: matches, pending });
  const { taskId, occurrenceDay } = matches[0];
  return { type, args: { ...args, taskId, ...(occurrenceDay && { occurrenceDay }) } };
}

function progressIntent(body, context, clarify, complete = false) {
  const time = duration.exec(body);
  if (!time) {
    if (!complete) return clarify('durationRequired');
    const title = clean(body).replace(/^(?:(?:(?:the\s+)?task)\s+|مهم[ةه]\s+)/i, '');
    return chosenIntent(title, 'progress', { complete: true }, context, clarify);
  }
  const minutes = durationMinutes(time);
  if (!minutes) return clarify('invalidDuration');
  const before = clean(body.slice(0, time.index)).replace(/(?:^|\s+)(?:for|in|لمدة|في|خلال)$/i, '').trim();
  const after = clean(body.slice(time.index + time[0].length));
  if (before && after) return clarify('unsupportedDetail');
  const title = (before || after).replace(/^(?:(?:on|of|for|in|from)\s+|(?:من|في|على)\s+)/i, '')
    .replace(/^(?:(?:(?:the\s+)?task)\s+|مهم[ةه]\s+)/i, '');
  return chosenIntent(title, 'progress', { minutes, ...(complete && { complete: true }) }, context, clarify);
}

function disruptionIntent(text, context, clarify) {
  // «للأحد» is ل + الأحد with the alef dropped; read it as «إلى الأحد» only when the rest is a date.
  const joined = /^(.*?)(?:^|\s+)لل(\S.*)$/u.exec(text);
  const body = joined && leadingDate.exec(`ال${joined[2]}`)?.[0] === `ال${joined[2]}` ?
    `${joined[1]}${joined[1] ? ' ' : ''}إلى ال${joined[2]}` : text;
  const terms = new RegExp(`^(.*?)(?:(?:^|\\s+)(?:to|until|on|[اإ]لى|حتى)\\s+|\\s+ل(?=\\S)|\\s+|^ل?)(${dateExpression})$`, 'iu').exec(body);
  const iso = /^(.*)(?:\s+(?:to|until|on|[اإ]لى|حتى)\s+)(\d{4}-\d{2}-\d{2})$/i.exec(body);
  const found = terms ?? iso;
  const date = found ? resolveDate(found[2], context.today, { mode: 'move', weekStart: context.weekStart }) : null;
  if (!date) return clarify('invalidDate');
  const title = (found[1] ?? '').replace(/^(?:(?:(?:the\s+)?task)\s+|مهم[ةه]\s+)/i, '');
  return chosenIntent(title, 'disrupt', { day: date }, context, clarify);
}

export function interpretTaskMessage(text, { today, tasks = [], goals = [], relationships = [], weekStart = 6,
  selectedTaskId, selectedOccurrenceDay, draft } = {}) {
  const arabic = typeof text === 'string' && /\p{Script=Arabic}/u.test(text);
  const clarify = (reason, extra) => ({ type: 'clarify', reason, message: messages[reason][Number(arabic)], ...extra });
  if (typeof text !== 'string' || text.length > 700) return clarify('unsupportedMessage');
  const digits = clean(text.replace(numeral, char => String(char.charCodeAt(0) & 15)).replace(/[‎‏⁦-⁩]/g, ''));
  const normal = normalizeDurations(digits);
  if (draft?.type === 'create' && typeof draft.args?.title === 'string' && draft.args.title.trim()) {
    const reply = durationReply.exec(normal) ?? /^(-?\d+(?:[.٫]\d+)?)$/.exec(normal)?.concat('minutes');
    if (reply) {
      const minutes = durationMinutes(reply);
      return minutes ? { type: 'create', args: { title: draft.args.title, minutes } } : clarify('invalidDuration', { pending: draft });
    }
  }
  const context = { today, tasks, goals, relationships, weekStart, selectedTaskId, selectedOccurrenceDay };
  const list = listPattern.exec(normal);
  if (list) {
    if (!list[1]) return { type: 'list', args: {} };
    const area = areaDetail.exec(list[1]);
    if (area && area[0].length === list[1].length) {
      const lifeArea = areaNames.get(compare(area[1]));
      return lifeArea ? { type: 'list', args: { lifeArea } } : clarify('unsupportedDetail');
    }
    const day = resolveDate(list[1].replace(/^(?:يوم|في)\s+(?=\S)/, match => /يوم/.test(match) ? 'يوم ' : ''), today, { weekStart });
    return day ? { type: 'list', args: { day } } : clarify('invalidDate');
  }
  const when = whenPrefix.exec(normal);
  if (when) return availabilityIntent(when[1], context, clarify, 'when');
  const can = availabilityPrefix.exec(normal);
  if (can) return availabilityIntent(can[1], context, clarify, 'can');
  if (goalPrefix.test(normal)) return newGoal(clean(normal.replace(goalPrefix, '')), context, clarify);
  if (milestonePrefix.test(normal)) return newMilestone(clean(normal.replace(milestonePrefix, '')), context, clarify);
  if (createPrefix.test(normal)) return newTask(clean(normal.replace(createPrefix, '')), context, clarify);
  const person = relationshipPrefix.exec(normal);
  if (person) return relationshipTask(person, context, clarify);
  if (completionPrefix.test(normal)) return progressIntent(clean(normal.replace(completionPrefix, '')), context, clarify, true);
  if (progressPrefix.test(normal)) return progressIntent(clean(normal.replace(progressPrefix, '')), context, clarify);
  const shortened = clean(normal.replace(interruptionPrefix, ''));
  if (reschedulePrefix.test(shortened)) return disruptionIntent(clean(shortened.replace(reschedulePrefix, '')), context, clarify);
  if (shortened !== normal) return clarify('invalidDate');
  if (statusPrefix.test(normal)) return chosenIntent(clean(normal.replace(statusPrefix, '')).replace(/^(?:task|مهم[ةه])\s+/i, ''), 'query', {}, context, clarify);
  return clarify('unsupportedMessage');
}
