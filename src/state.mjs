import { defaultSettings, scheduleToday } from './schedule.mjs';

const KEY = 'baytna-life-v1';
export const modules = [
  ['quran', 'القرآن'], ['training', 'النادي'], ['habits', 'العادات'], ['finance', 'المالية'], ['worship', 'العبادات'],
];

export function freshState() {
  return { version: 1, onboarded: false, modules: [], reminders: false,
    settings: { ...defaultSettings, flexibleTime: true, location: null, schedules: { work: [], rest: [] }, overrides: {} },
    categories: [], tasks: [], goals: [], routines: {}, finance: {} };
}

export function prepareNightSchedule(settings) {
  const night = (anchor, name) => anchor?.night === name && !anchor.offset;
  return { ...settings, schedules: Object.fromEntries(Object.entries(settings.schedules ?? {}).map(([type, blocks]) => [type, blocks.map(block => {
    if (block.kind !== 'family' || block.skipIfEmpty != null) return block;
    if (block.id === 'android-first-quarter' && block.start?.prayer === 'isha' && block.start.offset === 45 && night(block.end, 'quarter')) {
      return { ...block, skipIfEmpty: true };
    }
    if (block.id === 'android-second-quarter' && night(block.start, 'quarter') && night(block.end, 'half') && block.startFloor === undefined) {
      return { ...block, skipIfEmpty: true, startFloor: { prayer: 'isha', offset: 45 } };
    }
    return block;
  })])) };
}

export function loadState({ requireSaved = false } = {}) {
  try {
    const raw = globalThis.TaskyTestProfile ? globalThis.TaskyTestProfile.read() :
      globalThis.BaytnaAndroid?.readProfile?.() || localStorage.getItem(KEY);
    const saved = raw && JSON.parse(raw);
    if (saved?.version !== 1 || !Array.isArray(saved.tasks) || !Array.isArray(saved.categories) || !saved.settings) {
      if (requireSaved) throw Error('تعذّرت قراءة الأجندة الحالية قبل الاستعادة.');
      return freshState();
    }
    const base = freshState();
    return { ...base, ...saved, settings: prepareNightSchedule({ ...base.settings, ...saved.settings }) };
  } catch {
    if (requireSaved) throw Error('تعذّرت قراءة الأجندة الحالية قبل الاستعادة.');
    return freshState();
  }
}

export function persist(state) {
  const data = JSON.stringify(state);
  if (globalThis.TaskyTestProfile) {
    if (!globalThis.TaskyTestProfile.write(data)) throw Error('Could not save the isolated Tasky test profile.');
    return;
  }
  const bridge = globalThis.BaytnaAndroid;
  if (bridge?.writeProfile) {
    if (!bridge.writeProfile(data)) throw Error('Could not save the Android profile.');
    return;
  }
  localStorage.setItem(KEY, data);
}

export function id() {
  return crypto.randomUUID();
}

export const localDay = scheduleToday;

export const names = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const prayerNames = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };
export const blockNames = { sleep: 'النوم', family: 'الأسرة', prayer: 'الصلاة', meal: 'الوجبات', commute: 'التنقّل',
  work: 'العمل', study: 'الدراسة', other: 'التزام', free: 'فترة للمهام', quran: 'الورد', training: 'النادي', habit: 'عادة',
  muhasaba: 'محاسبة القيام' };

const shortDay = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const dateLabel = (day, compact = false) => (compact ? shortDay : longDay).format(new Date(`${day}T12:00:00Z`));
export const num = value => new Intl.NumberFormat('ar-SA').format(value);
export const mins = value => {
  const total = Math.max(0, Math.round(value || 0));
  return total >= 60 ? [ `${num(Math.floor(total / 60))} س`, total % 60 ? `${num(total % 60)} د` : '' ].filter(Boolean).join(' ') : `${num(total)} د`;
};

export const cities = [
  ['riyadh', 'الرياض', 24.7136, 46.6753, 'Asia/Riyadh', 'UmmAlQura'],
  ['makkah', 'مكة', 21.3891, 39.8579, 'Asia/Riyadh', 'UmmAlQura'],
  ['madinah', 'المدينة', 24.5247, 39.5692, 'Asia/Riyadh', 'UmmAlQura'],
  ['jeddah', 'جدة', 21.5433, 39.1728, 'Asia/Riyadh', 'UmmAlQura'],
  ['dammam', 'الدمام', 26.4207, 50.0888, 'Asia/Riyadh', 'UmmAlQura'],
  ['cairo', 'القاهرة', 30.0444, 31.2357, 'Africa/Cairo', 'Egyptian'],
  ['dubai', 'دبي', 25.2048, 55.2708, 'Asia/Dubai', 'Dubai'],
  ['kuwait', 'الكويت', 29.3759, 47.9774, 'Asia/Kuwait', 'Kuwait'],
  ['amman', 'عمّان', 31.9539, 35.9106, 'Asia/Amman', 'MuslimWorldLeague'],
  ['london', 'لندن', 51.5072, -0.1276, 'Europe/London', 'MuslimWorldLeague'],
  ['new-york', 'نيويورك', 40.7128, -74.0060, 'America/New_York', 'NorthAmerica'],
];

export function cityLocation(key) {
  const entry = cities.find(city => city[0] === key);
  if (!entry) return null;
  const [, title, latitude, longitude, timeZone, method] = entry;
  return { key, title, latitude, longitude, timeZone, method };
}

export const palette = [ '#6251cf', '#167860', '#936028', '#af4272', '#3b679f', '#657582' ];
