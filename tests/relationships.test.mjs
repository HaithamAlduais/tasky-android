import assert from 'node:assert/strict';
import test from 'node:test';
import { cadenceFromInput, cadenceLabel, cadenceToInput, familyPeriodLabels, migrateRelationship, nextRelationshipContact,
  protectedFamilyPeriods, rankRelationships, recordContact, relationshipBranchLabel, relationshipEntries, relationshipFollowUpTask,
  relationshipFollowUpTasks, relationshipOverdueDays, relationshipsForPeriod, relationshipTaskId, relationshipTimePeriod,
  removeRelationship, saveRelationship, syncRelationshipFollowUps } from '../src/relationships.mjs';

const today = '2026-12-09';

test('a person keeps importance, frequency, duration, period, weak points and the next step', () => {
  const saved = saveRelationship(undefined, { id: 'sister', title: '  نورة  ', branch: 'siblings', importance: '4',
    cadenceDays: 14, minutes: '90', period: 'second', weakPoints: '  الرياضيات  ', intention: '  نزهة  ' }, today);
  assert.deepEqual(saved.records, [{ id: 'sister', title: 'نورة', intention: 'نزهة', weakPoints: 'الرياضيات', importance: 4,
    lastContactDay: '', branch: 'siblings', period: 'second', cadenceDays: 14, minutes: 90 }]);
  assert.equal(relationshipBranchLabel('siblings'), 'الإخوة');
  assert.ok(saveRelationship([], { id: 'a', title: 'س', cadenceDays: 0 }, today).issue);
  assert.ok(saveRelationship([], { id: 'a', title: 'س', minutes: 2 }, today).issue);
  assert.ok(saveRelationship([], { id: 'a', title: '' }, today).issue);
  assert.equal(saveRelationship([], { id: 'a', title: 'س', importance: 9 }, today).records[0].importance, 3);
});

test('frequency accepts any number of days or weeks', () => {
  assert.equal(cadenceFromInput('2', 'weeks'), 14);
  assert.equal(cadenceFromInput('10', 'days'), 10);
  assert.equal(cadenceFromInput('', 'days'), undefined);
  assert.equal(cadenceFromInput('0', 'days'), null);
  assert.deepEqual(cadenceToInput(21), { amount: '3', unit: 'weeks' });
  assert.deepEqual(cadenceToInput(10), { amount: '10', unit: 'days' });
  assert.equal(cadenceLabel(14), 'كل أسبوعين');
  assert.equal(cadenceLabel(undefined), 'عند الحاجة');
  assert.doesNotMatch(cadenceLabel(10), /[0-9]/);
});

test('old أسرة/عائلة/أصدقاء data migrates without losing anything', () => {
  const old = [
    { id: 'a', title: 'أهل البيت', category: 'household', cadence: '7', intention: 'عشاء', preferredTime: { day: today, periodId: 'p', start: 1100, minutes: 20 } },
    { id: 'b', title: 'خالي', category: 'family', cadence: '30', lastContactDay: '2026-11-20' },
    { id: 'c', title: 'صديق', category: 'friends' },
    { id: 'd', title: 'بلا فئة' },
  ];
  const [household, uncle, friend, plain] = relationshipEntries(old);
  assert.equal(household.branch, undefined);
  assert.equal(household.legacyCategory, 'household');
  assert.equal(household.cadenceDays, 7);
  assert.deepEqual(household.preferredTime, old[0].preferredTime);
  assert.equal(household.category, 'household');
  assert.equal(uncle.branch, 'relatives');
  assert.equal(uncle.cadenceDays, 30);
  assert.equal(nextRelationshipContact(uncle), '2026-12-20');
  assert.equal(friend.branch, 'friends');
  assert.equal(plain.branch, undefined);
  assert.deepEqual(migrateRelationship(uncle), uncle);
  // Editing keeps legacy fields; choosing a branch clears the unassigned marker.
  const edited = saveRelationship(old, { ...household, title: 'الزوجة' }, today).records[0];
  assert.equal(edited.legacyCategory, 'household');
  assert.deepEqual(edited.preferredTime, old[0].preferredTime);
  const placed = saveRelationship(old, { ...household, branch: 'spouse' }, today).records[0];
  assert.equal(placed.branch, 'spouse');
  assert.equal(placed.legacyCategory, undefined);
});

test('contacts move the next date and removal drops the person', () => {
  const records = saveRelationship(undefined, { id: 'x', title: 'شخص', cadenceDays: 14 }, today).records;
  assert.equal(nextRelationshipContact(records[0]), null);
  const recorded = recordContact(records, 'x', today);
  assert.equal(nextRelationshipContact(recorded[0]), '2026-12-23');
  assert.strictEqual(recordContact(recorded, 'x', '2026-12-08'), recorded);
  assert.strictEqual(recordContact(recorded, 'missing', today), recorded);
  assert.deepEqual(removeRelationship(recorded, 'x'), []);
  assert.ok(saveRelationship(records, { ...records[0], lastContactDay: '2026-12-10' }, today).issue);
});

test('ranking orders who needs time soonest by importance × days overdue', () => {
  const records = [
    { id: 'mother', title: 'الوالدة', importance: 5, cadenceDays: 7, lastContactDay: '2026-11-30' }, // 2 days late → 5×3
    { id: 'friend', title: 'صديق', importance: 2, cadenceDays: 7, lastContactDay: '2026-11-22' }, // 10 days late → 2×11
    { id: 'colleague', title: 'زميل', importance: 4, cadenceDays: 30, lastContactDay: '2026-12-01' }, // not due
    { id: 'new', title: 'قريب', importance: 3, cadenceDays: 14 }, // never contacted → due today → 3×1
    { id: 'free', title: 'بلا تكرار', importance: 5 },
  ];
  assert.equal(relationshipOverdueDays(records[0], today), 2);
  assert.equal(relationshipOverdueDays(records[2], today), -22);
  assert.equal(relationshipOverdueDays(records[4], today), null);
  assert.deepEqual(rankRelationships(records, today).map(item => [item.record.id, item.score]), [['friend', 22], ['mother', 15], ['new', 3]]);
});

test('each person generates a recurring follow-up task the task model carries', () => {
  const sister = { id: 'sister', title: 'نورة', branch: 'siblings', importance: 4, cadenceDays: 14, minutes: 90,
    intention: 'نزهة', lastContactDay: '2026-12-01' };
  assert.deepEqual(relationshipFollowUpTask(sister, today), {
    id: 'relationship:sister', title: 'نورة: نزهة', minutes: 90, importance: 4, lifeArea: 'relationships',
    earliest: '2026-12-15', due: '2026-12-21', repeat: { from: '2026-12-15', everyDays: 14 }, nightPeriod: 'any',
    relationship: { personId: 'sister', branch: 'siblings', period: 'any', cadenceDays: 14 },
  });
  const wife = relationshipFollowUpTask({ id: 'w', title: 'الزوجة', branch: 'spouse', cadenceDays: 1 }, today);
  assert.equal(wife.nightPeriod, 'any');
  assert.equal(wife.due, today);
  assert.equal(wife.title, 'التواصل مع الزوجة');
  assert.equal(wife.minutes, 30);
  const late = relationshipFollowUpTask({ id: 'l', title: 'خال', cadenceDays: 7, period: 'any', lastContactDay: '2026-11-01' }, today);
  assert.equal(late.repeat.from, '2026-11-08');
  assert.equal(late.earliest, today);
  assert.equal(late.due, today);
  assert.equal(late.nightPeriod, 'any');
  assert.equal(relationshipFollowUpTask({ id: 'n', title: 'بلا تكرار' }, today), null);
  assert.equal(relationshipFollowUpTasks([sister, { id: 'n', title: 'بلا' }], today).length, 1);
});

test('syncing adds, rolls completed follow-ups into contacts, and removes orphans', () => {
  const other = { id: 7, title: 'مهمة عادية' };
  const people = [{ id: 'sister', title: 'نورة', cadenceDays: 14, lastContactDay: '2026-12-01' }];
  const first = syncRelationshipFollowUps([other], people, today);
  assert.equal(first.tasks.length, 2);
  assert.strictEqual(first.tasks[0], other);
  assert.equal(first.tasks[1].id, relationshipTaskId('sister'));
  assert.strictEqual(syncRelationshipFollowUps(first.tasks, people, today).tasks, first.tasks);

  const pinned = first.tasks.map(task => task.id === 'relationship:sister' ? { ...task, calendarSlot: { day: '2026-12-16' } } : task);
  assert.strictEqual(syncRelationshipFollowUps(pinned, people, '2026-12-16').tasks[1].calendarSlot.day, '2026-12-16');

  const done = pinned.map(task => task.relationship ? { ...task, completed: true, completedDay: '2026-12-16' } : task);
  const rolled = syncRelationshipFollowUps(done, people, '2026-12-17');
  assert.equal(rolled.records[0].lastContactDay, '2026-12-16');
  const next = rolled.tasks[1];
  assert.equal(next.completed, undefined);
  assert.equal(next.calendarSlot, undefined);
  assert.equal(next.repeat.from, '2026-12-30');

  const removed = syncRelationshipFollowUps(rolled.tasks, [], today);
  assert.deepEqual(removed.tasks, [other]);
});

test('an overdue never-contacted follow-up keeps its anchor across days', () => {
  const people = [{ id: 'p', title: 'قريب', cadenceDays: 7 }];
  const first = syncRelationshipFollowUps([], people, today).tasks;
  const later = syncRelationshipFollowUps(first, people, '2026-12-11').tasks;
  assert.equal(later[0].repeat.from, today);
  assert.equal(later[0].earliest, '2026-12-11');
});

test('night periods get distinct names and people filter by suitable period', () => {
  const same = [{ title: 'العلاقات والراحة' }, { title: 'العلاقات والراحة' }];
  assert.deepEqual(familyPeriodLabels(same), ['الربع الأول من الليل', 'الربع الثاني من الليل']);
  assert.deepEqual(familyPeriodLabels([{ title: 'وقت الزوجة' }, { title: 'العلاقات' }]), ['وقت الزوجة', 'العلاقات']);
  assert.deepEqual(familyPeriodLabels([{ title: 'س', nightPeriod: 'second' }]), ['الربع الثاني من الليل']);
  const records = [{ id: 'w', title: 'زوجة', branch: 'spouse' }, { id: 'f', title: 'صديق', branch: 'friends' },
    { id: 'a', title: 'أي', branch: 'friends', period: 'any' }];
  assert.deepEqual(relationshipsForPeriod(records, 'first').map(item => item.id), ['w', 'a']);
  assert.deepEqual(relationshipsForPeriod(records, 'second').map(item => item.id), ['f', 'a']);
});

test('relationship time reads standalone protected family blocks from the real day projection', () => {
  const family = { id: 'reserve', kind: 'family', protected: true, start: 990, end: 1040 };
  const plan = { days: [{ date: today, blocks: [family, { ...family, id: 'fallback', fallback: true },
    { ...family, id: 'taskable', categoryIds: ['work'] }, { ...family, id: 'unprotected', protected: false }] }] };
  assert.deepEqual(protectedFamilyPeriods(plan, today), [family]);
  assert.deepEqual(protectedFamilyPeriods(null, today), []);
  assert.strictEqual(relationshipTimePeriod(plan, { day: today, periodId: 'reserve', start: 1000, minutes: 20 }), family);
  assert.equal(relationshipTimePeriod(plan, { day: today, periodId: 'reserve', start: 1030, minutes: 20 }), undefined);
});

test('clearing frequency or branch on an old record sticks after saving', () => {
  const old = [{ id: 'b', title: 'خالي', category: 'family', cadence: '30' }];
  const cleared = saveRelationship(old, { ...relationshipEntries(old)[0], branch: '', cadenceDays: undefined }, today).records;
  const [entry] = relationshipEntries(cleared);
  assert.equal(entry.branch, undefined);
  assert.equal(entry.cadenceDays, undefined);
  assert.equal(relationshipFollowUpTask(entry, today), null);
});

test('people sit in the owner categories (الأسرة، العائلة، الأصدقاء) and older fields map without loss', async () => {
  const { relationshipGroupList, relationshipGroupOf, saveRelationshipGroup, saveRelationship: save, relationshipEntries: entries } = await import('../src/relationships.mjs');
  assert.deepEqual(relationshipGroupList([]).map(([, label]) => label), ['الأسرة', 'العائلة', 'الأصدقاء']);
  assert.equal(relationshipGroupOf({ category: 'household' }, []), 'family');
  assert.equal(relationshipGroupOf({ category: 'family' }, []), 'relatives');
  assert.equal(relationshipGroupOf({ branch: 'spouse' }, []), 'family');
  assert.equal(relationshipGroupOf({ branch: 'siblings' }, []), 'relatives');
  assert.equal(relationshipGroupOf({ branch: 'meetings' }, []), 'friends');
  const withGroup = saveRelationshipGroup([], { id: 'g1', title: ' زملاء العمل ' });
  assert.equal(withGroup.id, 'group-g1');
  assert.deepEqual(relationshipGroupList(withGroup.records).map(([, label]) => label), ['الأسرة', 'العائلة', 'الأصدقاء', 'زملاء العمل']);
  assert.equal(saveRelationshipGroup(withGroup.records, { id: 'g2', title: 'الأسرة' }).issue, 'توجد فئة بهذا الاسم.');
  const saved = save(withGroup.records, { id: 'p1', title: 'سالم', group: 'group-g1', minutes: '45', cadenceDays: 14 }, '2026-12-09');
  assert.equal(entries(saved.records).length, 1);
  assert.equal(entries(saved.records)[0].group, 'group-g1');
  assert.ok(saved.records.some(item => item.kind === 'group'));
});
