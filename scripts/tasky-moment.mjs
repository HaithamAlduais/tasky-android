#!/usr/bin/env node
// Prints one Arabic prompt for Hermes when a new moment of the day begins in Tasky's real plan
// (the qiyam sixth, after Fajr, or a work block), then stays silent until the next moment.
// Used by a Hermes cron job in --no-agent mode delivering to Bot Chat: empty stdout = nothing sent.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { planningProfile, prepareProfile } from '../src/profile.mjs';
import { buildPlan, timestampForMinute } from '../src/schedule.mjs';
import { cityLocation, freshState, localDay } from '../src/state.mjs';

const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const store = option('--store') ?? 'http://127.0.0.1:8790';
const tokenFile = option('--store-token-file');
const stateDir = option('--state-dir') ?? join(process.env.LOCALAPPDATA ?? '.', 'Tasky');
const nowArg = option('--now');
const now = nowArg ? new Date(nowArg) : new Date();
const freshnessMinutes = 45;

export const momentPrompts = {
  qiyam: 'وقت القيام والمحاسبة بدأ. من Tasky (tasky_get_agenda وtasky_suggestions): ماذا أُنجز أمس، وما المتبقي الذي انتقل إلى اليوم، ومن حان وقت التواصل معه؟ اكتب لي رسالة قصيرة تساعدني على المحاسبة. لا تغيّر شيئًا دون موافقتي.',
  'after-fajr': 'انتهت صلاة الفجر. اقرأ جدول اليوم من Tasky (tasky_get_agenda وtasky_suggestions) وأرسل لي خطة اليوم باختصار: نشاط الصباح، أول مهمة في فترة العمل، المواعيد المحمية، وما هو في خطر. لا تغيّر شيئًا دون موافقتي.',
  work: 'بدأت فترة عمل الآن. من Tasky: ما المهمة التالية، وكم دقيقة، وما المهدد بالتأخير اليوم؟ اقترح عليّ البدء بها في سطرين، ونبّهني إذا كان الأفضل يومًا مخفّفًا. لا تغيّر شيئًا دون موافقتي.',
};

async function readAgenda() {
  if (!tokenFile || !existsSync(tokenFile)) return null;
  const token = readFileSync(tokenFile, 'utf8').trim();
  try {
    const response = await fetch(`${store}/v1/agenda`, { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) return null;
    const body = await response.json();
    return body?.document?.tasks ? body.document : body?.agenda?.tasks ? body.agenda : body?.document ?? null;
  } catch {
    return null;
  }
}

// Moments of a plan day, each with its local start minute.
export function dayMoments(day) {
  const moments = [];
  const qiyam = day.blocks.find(block => block.nightPhase === 'qiyam' || block.kind === 'muhasaba');
  if (qiyam) moments.push({ key: 'qiyam', start: qiyam.start });
  const prayer = name => day.blocks.find(block => block.prayer === name);
  const fajr = prayer('fajr');
  if (fajr) moments.push({ key: 'after-fajr', start: fajr.end });
  const morning = day.blocks.find(block => block.automaticMorning);
  const workStart = morning?.end ?? (Number.isFinite(day.prayers?.sunrise) ? day.prayers.sunrise + 15 : undefined);
  if (Number.isFinite(workStart)) moments.push({ key: 'work-morning', start: workStart });
  for (const name of ['dhuhr', 'asr']) if (prayer(name)) moments.push({ key: `work-${name}`, start: prayer(name).end });
  return moments.sort((a, b) => a.start - b.start);
}

export function currentMoment(day, at, minutesFresh = freshnessMinutes) {
  const due = dayMoments(day).map(moment => ({ ...moment, at: timestampForMinute(day.date, moment.start, day.timeZone) }))
    .filter(moment => moment.at != null && moment.at <= at.getTime() && at.getTime() - moment.at < minutesFresh * 60_000);
  return due.at(-1) ?? null;
}

async function main() {
  const stored = await readAgenda();
  const base = stored ?? { ...freshState(), settings: { ...freshState().settings, location: cityLocation('riyadh') } };
  const state = prepareProfile(base.settings?.location ? base : { ...base, settings: { ...base.settings, location: cityLocation('riyadh') } }, now);
  const today = localDay(state.settings, now);
  const plan = buildPlan(planningProfile(state, today), { now, from: today, days: 1 });
  const moment = currentMoment(plan.days[0], now);
  if (!moment) return;
  const id = `${today}:${moment.key}`;
  mkdirSync(stateDir, { recursive: true });
  const file = join(stateDir, 'hermes-moment.json');
  const last = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).last : '';
  if (last === id) return;
  writeFileSync(file, JSON.stringify({ last: id, at: now.toISOString() }));
  const prompt = momentPrompts[moment.key.startsWith('work') ? 'work' : moment.key];
  process.stdout.write(`[Tasky · ${id}]${stored ? '' : ' (لم تتزامن الأجندة بعد؛ استخدم المواقيت الافتراضية)'}\n${prompt}\n`);
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('tasky-moment.mjs')) {
  main().catch(error => { process.stderr.write(`tasky-moment: ${error.message}\n`); process.exitCode = 1; });
}
