export const worshipPrayers = Object.freeze([
  ['fajr', 'الفجر'], ['dhuhr', 'الظهر'], ['asr', 'العصر'], ['maghrib', 'المغرب'], ['isha', 'العشاء'],
]);

// Confirmed sunnah prayers before and after the five prayers (اثنتا عشرة ركعة).
export const worshipRawatib = Object.freeze({
  fajr: Object.freeze({ before: 2 }),
  dhuhr: Object.freeze({ before: 4, after: 2 }),
  maghrib: Object.freeze({ after: 2 }),
  isha: Object.freeze({ after: 2 }),
});
// No adhkar or dua texts: what is said in prayer is the owner's own. Kept empty so old records still load.
export const worshipAdhkar = Object.freeze({});
const noRemembrance = Object.freeze([]);
export function worshipItemsForScope() { return noRemembrance; }
