// The Umm al-Qura calendar, for repeats and seasons that follow the moon.
let formatter = null;
try {
  const candidate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'numeric', year: 'numeric', calendar: 'islamic-umalqura', timeZone: 'UTC' });
  if (candidate.resolvedOptions().calendar === 'islamic-umalqura') formatter = candidate;
} catch { formatter = null; }

export function hijriParts(day) {
  const date = new Date(`${day}T12:00:00Z`);
  if (!formatter || !Number.isFinite(date.getTime())) return null;
  const parts = {};
  for (const { type, value } of formatter.formatToParts(date)) if (['day', 'month', 'year'].includes(type)) parts[type] = Number(value);
  return parts.day && parts.month ? parts : null;
}

export const isRamadan = day => hijriParts(day)?.month === 9;

// A repeat that follows the moon: days of every month, or days of one month.
export const hijriPresets = Object.freeze([
  { value: 'white-days', label: 'الأيام البيض: ١٣–١٥ من كل شهر', rule: { days: [13, 14, 15] } },
  { value: 'dhul-hijjah', label: 'العشر من ذي الحجة: ١–٩', rule: { month: 12, days: [1, 2, 3, 4, 5, 6, 7, 8, 9] } },
  { value: 'arafah', label: 'يوم عرفة: ٩ ذي الحجة', rule: { month: 12, days: [9] } },
  { value: 'ashura', label: 'تاسوعاء وعاشوراء: ٩–١٠ محرم', rule: { month: 1, days: [9, 10] } },
  { value: 'ramadan', label: 'كل أيام رمضان', rule: { month: 9 } },
]);

export function matchesHijri(rule, day) {
  if (!rule) return true;
  const parts = hijriParts(day);
  if (!parts) return false;
  return (!rule.month || parts.month === rule.month) && (!Array.isArray(rule.days) || !rule.days.length || rule.days.includes(parts.day));
}

export const hijriPresetFor = rule => hijriPresets.find(preset => JSON.stringify(preset.rule) === JSON.stringify(rule))?.value ?? '';
