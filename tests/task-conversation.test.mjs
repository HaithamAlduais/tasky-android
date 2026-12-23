import assert from 'node:assert/strict';
import test from 'node:test';
import { interpretTaskMessage } from '../src/task-conversation.mjs';

const today = '2026-12-31';
const tasks = [
  { id: 'slides-1', title: 'Review slides' },
  { id: 'slides-2', title: 'Present slides' },
  { id: 'lecture', title: 'مراجعة الشّرائح' },
  { id: 'practice', title: 'Practice', occurrenceDay: today },
  { id: 'practice', title: 'Practice', occurrenceDay: '2027-01-01' },
];
const read = (text, context) => interpretTaskMessage(text, { today, tasks, ...context });

test('recognizes explicit life areas for creation and list requests', () => {
  assert.deepEqual(read('أضف مهمة مراجعة الشرائح لمدة ٦٠ دقيقة في مجال العلم'), {
    type: 'create', args: { title: 'مراجعة الشرائح', minutes: 60, lifeArea: 'learning' },
  });
  assert.deepEqual(read('List my tasks in area work'), { type: 'list', args: { lifeArea: 'work' } });
  assert.equal(read('أضف مهمة مراجعة الشرائح لمدة ٦٠ دقيقة في مجال ثامن').type, 'clarify');
});

test('creates a real action intent from English and Arabic with digit localization', () => {
  assert.deepEqual(read('Add a task review slides for 60 minutes'), {
    type: 'create', args: { title: 'review slides', minutes: 60 },
  });
  assert.deepEqual(read('أضف مهمة مراجعة الشرائح لمدة ٦٠ دقيقة'), {
    type: 'create', args: { title: 'مراجعة الشرائح', minutes: 60 },
  });
  assert.deepEqual(read('أضف مهمة «القراءة» لمدة ۰٫۵ ساعة'), {
    type: 'create', args: { title: 'القراءة', minutes: 30 },
  });
  assert.deepEqual(read('Add a task “Read for 20 minutes” for 30 minutes'), {
    type: 'create', args: { title: 'Read for 20 minutes', minutes: 30 },
  });
});

test('extracts explicit due dates, priority and continuity without inventing calendar data', () => {
  assert.deepEqual(read('I need to plan the lesson for 60 min in one session with high priority due tomorrow.'), {
    type: 'create', args: { title: 'plan the lesson', minutes: 60, contiguous: true, priority: 2, due: '2027-01-01' },
  });
  assert.deepEqual(read('أضف مهمة مراجعة الشرائح لمدة ٦٠ دقيقة بأولوية هام وعاجل في جلسة واحدة، موعدها النهائي غدًا'), {
    type: 'create', args: { title: 'مراجعة الشرائح', minutes: 60, priority: 1, contiguous: true, due: '2027-01-01' },
  });
});

test('asks for missing or unsupported details instead of returning a mutation', () => {
  const cases = [
    ['Add a task for 30 minutes', 'titleRequired'], ['Create a task for 1.5 hours', 'titleRequired'],
    ['أضف مهمة لمدة ٦٠ دقيقة', 'titleRequired'],
    ['I finished Review slides', 'durationRequired'],
    ['Add a task Review slides for 0 minutes', 'invalidDuration'], ['Add a task Review slides for 1.2 minutes', 'invalidDuration'],
    ['Add a task Review slides for 20 minutes every Tuesday', 'unsupportedDetail'],
    ['Add a task Review slides for 20 minutes due next Tuesday', 'invalidDate'],
    ['Move Review slides to 2026-02-30', 'invalidDate'], ['I was interrupted', 'invalidDate'],
    ['Delete my task', 'unsupportedMessage'],
  ];
  for (const [request, reason] of cases) {
    const parsed = read(request);
    assert.equal(parsed.type, 'clarify', request);
    assert.equal(parsed.reason, reason, request);
    assert.ok(parsed.message);
    assert.ok(!parsed.pending);
  }
});

test('a duration-only clarification preserves the title the user already provided', () => {
  const first = read('أضف مهمة مراجعة الشرائح');
  assert.equal(first.type, 'clarify');
  assert.equal(first.reason, 'durationRequired');
  assert.deepEqual(read('٣٠ دقيقة', { draft: first.pending }), {
    type: 'create', args: { title: 'مراجعة الشرائح', minutes: 30 },
  });
  assert.deepEqual(read('45', { draft: first.pending }), {
    type: 'create', args: { title: 'مراجعة الشرائح', minutes: 45 },
  });
  const retry = read('0', { draft: first.pending });
  assert.equal(retry.reason, 'invalidDuration');
  assert.deepEqual(retry.pending, first.pending);
  assert.equal(read('Show my tasks', { draft: first.pending }).type, 'list');
});

test('resolves progress only through an exact match, a unique title, or an explicit active reference', () => {
  assert.deepEqual(read('I completed 20 minutes on Review slides'), {
    type: 'progress', args: { minutes: 20, taskId: 'slides-1' },
  });
  assert.deepEqual(read('I worked on Present for 20 minutes'), {
    type: 'progress', args: { minutes: 20, taskId: 'slides-2' },
  });
  assert.deepEqual(read('أنجزت ٢٠ دقيقة من مهمة مراجعة الشرائح'), {
    type: 'progress', args: { minutes: 20, taskId: 'lecture' },
  });
  assert.deepEqual(read('I completed 20 minutes', { selectedTaskId: 'practice', selectedOccurrenceDay: today }), {
    type: 'progress', args: { minutes: 20, taskId: 'practice', occurrenceDay: today },
  });
});

test('requires a current, explicit selection for ambiguous names, occurrences and stale references', () => {
  const multiple = read('I completed 20 minutes on slides', { selectedTaskId: 'slides-1' });
  assert.equal(multiple.type, 'clarify');
  assert.equal(multiple.reason, 'ambiguousTask');
  assert.deepEqual(multiple.candidates.map(task => task.taskId), ['slides-1', 'slides-2']);
  assert.deepEqual(multiple.pending, { type: 'progress', args: { minutes: 20 } });
  const repeat = read('I completed 20 minutes on Practice');
  assert.equal(repeat.reason, 'ambiguousTask');
  assert.deepEqual(repeat.candidates.map(task => task.occurrenceDay), [today, '2027-01-01']);
  assert.equal(read('I completed 20 minutes', { tasks: tasks.slice(0, 1) }).reason, 'taskRequired');
  assert.equal(read('I completed 20 minutes', { selectedTaskId: 'previous' }).reason, 'taskNotFound');
});

test('moves a commitment to the requested planner-local day, including interruption follow-up', () => {
  assert.deepEqual(read('Move Review slides to tomorrow'), {
    type: 'disrupt', args: { day: '2027-01-01', taskId: 'slides-1' },
  });
  assert.deepEqual(read('I was interrupted, move it to tomorrow', { selectedTaskId: 'slides-2' }), {
    type: 'disrupt', args: { day: '2027-01-01', taskId: 'slides-2' },
  });
  assert.deepEqual(read('انقطعت، أجّلها إلى غدًا', { selectedTaskId: 'lecture' }), {
    type: 'disrupt', args: { day: '2027-01-01', taskId: 'lecture' },
  });
  assert.deepEqual(read('أجّلها لبكرة', { selectedTaskId: 'lecture' }), {
    type: 'disrupt', args: { day: '2027-01-01', taskId: 'lecture' },
  });
  assert.equal(read('Move Review slides to tomorrow', { today: undefined }).type, 'clarify');
});

test('supports listing and querying current tasks and does not confuse a title with a pronoun', () => {
  assert.deepEqual(read('Show my tasks'), { type: 'list', args: {} });
  assert.deepEqual(read('What’s on my calendar tomorrow?'), { type: 'list', args: { day: '2027-01-01' } });
  assert.deepEqual(read('ما حالة مراجعة الشرائح؟'), { type: 'query', args: { taskId: 'lecture' } });
  assert.deepEqual(read('What is the status of “It”?', {
    selectedTaskId: 'slides-1', tasks: [...tasks, { id: 'book', title: 'It' }],
  }), { type: 'query', args: { taskId: 'book' } });
  assert.deepEqual(read('What is the status of “Learn C++”?', {
    tasks: [{ id: 'cpp', title: 'Learn C++' }, { id: 'csharp', title: 'Learn C#' }],
  }), { type: 'query', args: { taskId: 'cpp' } });
});

// ---- Arabic durations, priority, dates, goals, people and availability (2026-12-09 is a Wednesday in Riyadh) ----
const wednesday = '2026-12-09';
const goals = [
  { id: 'plot', title: 'رواية المؤامرة', milestones: [{ id: 'ch3', title: 'الفصل الثالث' }] },
  { id: 'code', title: 'تعلم البرمجة', milestones: [] },
];
const people = [{ id: 'mom', title: 'أمي', branch: 'parents' }, { id: 'ali', title: 'علي', branch: 'friends' }];
const life = (text, extra) => interpretTaskMessage(text, { today: wednesday, tasks: [{ id: 'chapter', title: 'كتابة الفصل الثالث' }], goals,
  relationships: people, ...extra });

test('reads Arabic dual, fraction and number-word durations and Arabic-Indic digits', () => {
  const minutesOf = phrase => life(`أضف مهمة قراءة ${phrase}`).args?.minutes;
  assert.equal(minutesOf('ساعتين'), 120);
  assert.equal(minutesOf('ساعة ونص'), 90);
  assert.equal(minutesOf('ساعة وربع'), 75);
  assert.equal(minutesOf('ربع ساعة'), 15);
  assert.equal(minutesOf('نص ساعة'), 30);
  assert.equal(minutesOf('نصف ساعة'), 30);
  assert.equal(minutesOf('دقيقتين'), 2);
  assert.equal(minutesOf('لمدة ساعة'), 60);
  assert.equal(minutesOf('ثلاث ساعات'), 180);
  assert.equal(minutesOf('عشر دقائق'), 10);
  assert.equal(minutesOf('٢ ساعة و٣٠ دقيقة'), 150);
  assert.equal(minutesOf('٤٥ دقيقة'), 45);
  assert.equal(minutesOf('۴۵ دقیقة'.replace('ی', 'ي')), 45);
});

test('reads «أولوية 4» in either digit set as importance 1–5 and «عاجل» as the today flag', () => {
  assert.equal(life('أضف مهمة قراءة ساعة أولوية 4').args.importance, 4);
  assert.equal(life('أضف مهمة قراءة ساعة أولوية ٤').args.importance, 4);
  assert.equal(life('أضف مهمة قراءة ساعة بأولوية ١').args.importance, 1);
  assert.equal(life('أضف مهمة قراءة ساعة أولوية ٧').reason, 'invalidImportance');
  assert.deepEqual(life('أضف مهمة دفع الفاتورة ربع ساعة عاجل').args, { title: 'دفع الفاتورة', minutes: 15, priority: 0 });
  assert.equal(life('أضف مهمة دفع الفاتورة ربع ساعة بأولوية هام').args.priority, 2);
});

test('resolves Riyadh-calendar dates: before Thursday, on Sunday, next week, after tomorrow', () => {
  assert.equal(life('أضف مهمة تقرير ساعة قبل الخميس').args.due, '2026-12-09');
  assert.equal(life('أضف مهمة تقرير ساعة قبل الأحد').args.due, '2026-12-12');
  assert.equal(life('أضف مهمة تقرير ساعة يوم الأحد').args.fixedDay, '2026-12-13');
  assert.equal(life('أضف مهمة تقرير ساعة الأربعاء').args.fixedDay, wednesday);
  assert.equal(life('أضف مهمة تقرير ساعة بعد بكرة').args.fixedDay, '2026-12-11');
  // The week starts on Saturday: next week is 12-12 … 12-18, so a deadline "next week" is its Friday.
  assert.equal(life('أضف مهمة تقرير ساعة الأسبوع الجاي').args.due, '2026-12-18');
  assert.equal(life('أضف مهمة تقرير ساعة بحلول نهاية الأسبوع').args.due, '2026-12-11');
  assert.equal(life('أضف مهمة تقرير ساعة الأسبوع الجاي', { weekStart: 0 }).args.due, '2026-12-19');
  assert.equal(life('أضف مهمة تقرير ساعة قبل الثلاثاء الماضي').type, 'clarify');
});

test('links a new task to the goal and milestone named in its title', () => {
  assert.deepEqual(life('أضف مهمة كتابة الفصل الثالث لرواية المؤامرة ساعتين أولوية 4 قبل الخميس'), {
    type: 'create',
    args: { title: 'كتابة الفصل الثالث لرواية المؤامرة', minutes: 120, importance: 4, due: '2026-12-09' },
    link: { goalId: 'plot', goalTitle: 'رواية المؤامرة', milestoneId: 'ch3', milestoneTitle: 'الفصل الثالث' },
  });
  assert.equal(life('أضف مهمة مراجعة المؤامرة نص ساعة').link.goalId, 'plot');
  assert.equal(life('أضف مهمة تمرين ساعة').link, undefined);
  const tie = [{ id: 'a', title: 'المؤامرة' }, { id: 'b', title: 'مؤامرة' }];
  assert.equal(life('أضف مهمة كتابة المؤامرة ساعة', { goals: [{ id: 'a', title: 'المؤامرة' }, { id: 'c', title: 'المؤامرة' }] }).link, undefined);
  assert.equal(life('أضف مهمة كتابة المؤامرة ساعة', { goals: tie }).link.goalId, 'a');
});

test('«أضف هدف» creates a goal and «أضف مرحلة … لهدف …» a milestone, never a task', () => {
  assert.deepEqual(life('أضف هدف إنهاء الرواية بحلول 2027-03-01'), { type: 'create-goal', args: { title: 'إنهاء الرواية', due: '2027-03-01' } });
  assert.deepEqual(life('أضف هدف تعلم الطبخ'), { type: 'create-goal', args: { title: 'تعلم الطبخ' } });
  assert.equal(life('أضف هدف الرياضة قبل الأسبوع الجاي').args.due, '2026-12-18');
  assert.equal(life('أضف هدف').reason, 'goalTitleRequired');
  assert.deepEqual(life('أضف مرحلة المسودة الأولى لهدف رواية المؤامرة'), {
    type: 'create-milestone', args: { goalId: 'plot', title: 'المسودة الأولى' }, link: { goalTitle: 'رواية المؤامرة' },
  });
  assert.equal(life('أضف مرحلة المسودة').reason, 'goalRequired');
  assert.equal(life('أضف مرحلة المسودة لهدف الفضاء').reason, 'goalNotFound');
});

test('«زر أمي» and «اتصل بأخوي» create relationship tasks linked to the person when one fits', () => {
  assert.deepEqual(life('زر أمي بكرة'), {
    type: 'create', args: { title: 'زيارة أمي', minutes: 60, lifeArea: 'relationships', fixedDay: '2026-12-10', relatedPersonId: 'mom' },
    relationship: { personId: 'mom', title: 'أمي', label: 'أمي', visit: true, assumedMinutes: true },
  });
  const call = life('اتصل بأخوي');
  assert.deepEqual(call.args, { title: 'الاتصال بأخي', minutes: 15, lifeArea: 'relationships' });
  assert.equal(call.relationship.personId, undefined);
  const brother = life('اتصل بأخوي ربع ساعة', { relationships: [{ id: 'sami', title: 'سامي', branch: 'siblings' }] });
  assert.deepEqual(brother.args, { title: 'الاتصال بسامي', minutes: 15, lifeArea: 'relationships', relatedPersonId: 'sami' });
  assert.equal(life('كلم علي').args.relatedPersonId, 'ali');
  assert.equal(life('زرعت الورد').type, 'clarify');
});

test('progress and completion with real minutes, and postponing to a weekday', () => {
  assert.deepEqual(life('أنجزت ٢٠ دقيقة من كتابة الفصل الثالث'), { type: 'progress', args: { minutes: 20, taskId: 'chapter' } });
  assert.deepEqual(life('أنجزت ربع ساعة من كتابة الفصل الثالث'), { type: 'progress', args: { minutes: 15, taskId: 'chapter' } });
  assert.deepEqual(life('خلصت كتابة الفصل الثالث في ساعة ونص'), { type: 'progress', args: { minutes: 90, complete: true, taskId: 'chapter' } });
  assert.deepEqual(life('أنهيت كتابة الفصل الثالث'), { type: 'progress', args: { complete: true, taskId: 'chapter' } });
  assert.deepEqual(life('أجّل كتابة الفصل الثالث إلى الأحد'), { type: 'disrupt', args: { day: '2026-12-13', taskId: 'chapter' } });
  // Postponing to today's weekday means next week's.
  assert.deepEqual(life('أجّل كتابة الفصل الثالث للأربعاء'), { type: 'disrupt', args: { day: '2026-12-16', taskId: 'chapter' } });
  assert.deepEqual(life('أجلها للأسبوع الجاي', { selectedTaskId: 'chapter' }), { type: 'disrupt', args: { day: '2026-12-12', taskId: 'chapter' } });
  assert.deepEqual(life('أجلها بعد بكرة', { selectedTaskId: 'chapter' }), { type: 'disrupt', args: { day: '2026-12-11', taskId: 'chapter' } });
});

test('status and list in Arabic, including weekdays', () => {
  assert.deepEqual(life('وش وضع كتابة الفصل الثالث؟'), { type: 'query', args: { taskId: 'chapter' } });
  assert.deepEqual(life('وش عندي بكرة؟'), { type: 'list', args: { day: '2026-12-10' } });
  assert.deepEqual(life('ما عندي يوم الأحد'), { type: 'list', args: { day: '2026-12-13' } });
  assert.deepEqual(life('اعرض مهامي'), { type: 'list', args: {} });
});

test('«هل أقدر …؟» becomes an availability check and «متى أقدر …؟» a search for open time', () => {
  assert.deepEqual(life('هل أقدر أطلع مع الأصحاب الليلة الساعة ٩؟').args,
    { day: wednesday, start: 21 * 60, minutes: 120, assumedMinutes: true, activity: 'أطلع مع الأصحاب الليلة الساعة 9' });
  const morning = life('هل أقدر أطلع بكرة الساعة ١٠ الصبح لمدة ساعة ونص؟');
  assert.equal(morning.type, 'availability');
  assert.deepEqual([morning.args.day, morning.args.start, morning.args.minutes], ['2026-12-10', 600, 90]);
  const assumed = life('هل أقدر أطلع بكرة الساعة ٩ ونص؟');
  assert.deepEqual([assumed.args.start, assumed.args.assumedMeridiem], [21 * 60 + 30, 'pm']);
  assert.equal(life('هل أقدر أطلع الساعة ٢١:١٥؟').args.start, 21 * 60 + 15);
  assert.deepEqual(life('متى أقدر أروح النادي ساعة؟'), { type: 'when',
    args: { day: wednesday, minutes: 60, assumedMinutes: false, activity: 'أروح النادي 60 دقيقة' } });
  const noTime = life('هل أقدر أطلع بكرة؟');
  assert.deepEqual([noTime.type, noTime.args.day, noTime.args.dayGiven], ['when', '2026-12-10', true]);
});
