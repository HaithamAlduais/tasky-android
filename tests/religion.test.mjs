import assert from 'node:assert/strict';
import test from 'node:test';
import { planningProfile, prepareProfile } from '../src/profile.mjs';
import { qiyamFixedMinutes, religionDomainId, religionProjectIds, withReligionType } from '../src/religion.mjs';
import { buildPlan, iqamahMinutes } from '../src/schedule.mjs';
import { cityLocation, freshState } from '../src/state.mjs';

const now = new Date('2026-11-21T01:00:00+03:00');
const today = '2026-11-21';
const withCity = (state = freshState()) => ({ ...state, settings: { ...state.settings, location: cityLocation('riyadh') } });

test('the religion type is added once with the Quran and Sunnah categories only, and survives a rename', () => {
  const state = prepareProfile(withCity(), now);
  assert.deepEqual(state.workDomains, [{ id: religionDomainId, title: 'الدين' }]);
  assert.deepEqual(state.workProjects.map(item => [item.title, item.domainId]), [['القرآن', religionDomainId], ['السنة', religionDomainId]]);
  const renamed = { ...state, workProjects: state.workProjects.filter(item => item.id !== religionProjectIds.sunnah) };
  assert.equal(withReligionType(renamed), renamed);
  const owned = withReligionType({ workDomains: [{ id: 'd1', title: 'الدين' }], workProjects: [{ id: 'p1', title: 'القرآن', domainId: 'd1' }] });
  assert.deepEqual(owned.workDomains, [{ id: 'd1', title: 'الدين' }]);
  assert.deepEqual(owned.workProjects.map(item => item.title), ['القرآن', 'السنة']);
});

function religiousTasksPlan(count, minutes = 10, earliest) {
  const base = prepareProfile(withCity(), now);
  const goal = { id: 'hifz', title: 'حفظ جزء عمّ', projectId: religionProjectIds.quran, milestones: [{ id: 'm', title: 'النبأ' }] };
  const tasks = Array.from({ length: count }, (_, index) => ({ id: `t${index}`, title: `مراجعة ${index}`, minutes, doneMinutes: 0,
    goalId: 'hifz', milestoneId: 'm', created: '2026-11-20T00:00:00.000Z', ...(earliest && { earliest }) }));
  const state = { ...base, goals: [goal], tasks: [...tasks, { id: 'w', title: 'عمل عام', minutes: 30, created: '2026-11-20T00:00:00.000Z' }] };
  return buildPlan(planningProfile(state, today), { from: today, days: 3, now });
}

test('religious tasks fill the time between the adhan and the iqama, also on rest days', () => {
  const plan = religiousTasksPlan(12);
  const [day] = plan.days;
  assert.equal(day.recovery, true);
  const inPrayer = day.bookings.filter(entry => entry.blockId?.startsWith('prayer:'));
  assert.ok(inPrayer.length >= 3, JSON.stringify(day.bookings.map(entry => [entry.taskId, entry.blockId])));
  for (const booking of inPrayer) {
    const prayer = booking.blockId.slice('prayer:'.length);
    const sunnah = { fajr: 5, dhuhr: 10 }[prayer] ?? 0;
    assert.ok(booking.taskId.startsWith('t'));
    assert.ok(booking.start >= day.prayers[prayer] + 3 && booking.end <= day.prayers[prayer] + iqamahMinutes[prayer] - sunnah,
      `${prayer} ${booking.start}-${booking.end}`);
  }
  assert.ok(!plan.days.flatMap(entry => entry.bookings).some(entry => entry.taskId === 'w' && entry.blockId?.startsWith('prayer:')));
});

test('qiyam keeps its last minutes for Shaf, Witr and the muhasaba', () => {
  const plan = religiousTasksPlan(12);
  for (const day of plan.days) {
    const qiyam = day.blocks.find(block => block.nightPhase === 'qiyam');
    for (const booking of day.bookings.filter(entry => entry.blockId === qiyam.id)) {
      assert.ok(booking.taskId.startsWith('t'));
      assert.ok(booking.end <= qiyam.end - qiyamFixedMinutes);
    }
  }
  assert.ok(plan.days.some(day => day.bookings.some(entry => entry.blockId === day.blocks.find(block => block.nightPhase === 'qiyam').id)));
});

test('the morning after Fajr rotates training, adab and religious study', () => {
  const plan = religiousTasksPlan(14, 10, '2026-11-23');
  assert.deepEqual(plan.days.map(day => day.blocks.find(block => block.automaticMorning)?.title), ['تمرين: جسم كامل', 'أدب', 'علم شرعي']);
  const study = plan.days[2].bookings.filter(entry => entry.blockId === 'automatic-morning-study');
  assert.ok(study.length && study.every(entry => entry.taskId.startsWith('t')));
});
