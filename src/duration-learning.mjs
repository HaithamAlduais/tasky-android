// Learns how long work really takes compared with the estimate. Pure functions over a small state record:
// { version: 1, categories: { [categoryId]: { ratio, samples } }, patterns: { [word]: { ratio, samples } } }
// A "pattern" is the first meaningful word of a task title (كتابة، مراجعة، تحضير …), so similar work shares a ratio.

const minimumSamples = 2;
const memory = 8; // older samples fade: a new sample always weighs at least 1/9.
const stopWords = new Set(['مهمة', 'مهمه', 'task', 'the', 'and', 'for', 'من', 'الى', 'الي', 'في', 'على', 'عن', 'مع']);
const bounded = (value, low, high) => Math.min(high, Math.max(low, value));

function normal(value) {
  return String(value ?? '').normalize('NFKC').replace(/[ـً-ٰٟ]/g, '').replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي').replace(/ة(?=\s|$)/g, 'ه').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function titlePattern(title) {
  return normal(title).split(' ').find(word => word.length > 2 && !stopWords.has(word) && !/^\d+$/.test(word)) ?? '';
}

export function emptyDurationLearning() {
  return { version: 1, categories: {}, patterns: {} };
}

function readable(learning) {
  const value = learning && typeof learning === 'object' ? learning : {};
  const table = entries => Object.fromEntries(Object.entries(entries && typeof entries === 'object' ? entries : {})
    .filter(([key, row]) => key && !['__proto__', 'constructor', 'prototype'].includes(key) &&
      Number.isFinite(row?.ratio) && row.ratio > 0 && Number.isInteger(row?.samples) && row.samples > 0));
  return { version: 1, categories: table(value.categories), patterns: table(value.patterns) };
}

function blend(row, ratio) {
  const weight = Math.min(row?.samples ?? 0, memory);
  const next = row ? (row.ratio * weight + ratio) / (weight + 1) : ratio;
  return { ratio: Math.round(next * 1000) / 1000, samples: (row?.samples ?? 0) + 1 };
}

/**
 * Records one finished piece of work. `estimate` is the planned minutes, `actual` the minutes the person reported.
 * Returns a new learning record; the input is never changed. Invalid samples return the same object.
 */
export function learnDuration(learning, { title, categoryId, estimate, actual }) {
  if (!Number.isFinite(estimate) || estimate < 1 || !Number.isFinite(actual) || actual < 1) return learning;
  const ratio = bounded(actual / estimate, 0.25, 4);
  const current = readable(learning);
  const pattern = titlePattern(title);
  const category = categoryId == null || categoryId === '' ? '' : String(categoryId);
  return {
    version: 1,
    categories: category ? { ...current.categories, [category]: blend(current.categories[category], ratio) } : current.categories,
    patterns: pattern ? { ...current.patterns, [pattern]: blend(current.patterns[pattern], ratio) } : current.patterns,
  };
}

/**
 * Suggests an adjusted estimate from what was learned. The title pattern wins over the category because it is more
 * specific. Returns null when there is not enough evidence or the difference is under 10%.
 */
export function adjustEstimate(learning, { title, categoryId, minutes }) {
  if (!Number.isInteger(minutes) || minutes < 1) return null;
  const current = readable(learning);
  const pattern = titlePattern(title);
  const category = categoryId == null ? '' : String(categoryId);
  const candidates = [
    pattern && current.patterns[pattern] && { basis: 'pattern', key: pattern, ...current.patterns[pattern] },
    category && current.categories[category] && { basis: 'category', key: category, ...current.categories[category] },
  ].filter(row => row && row.samples >= minimumSamples);
  const chosen = candidates[0];
  if (!chosen || Math.abs(chosen.ratio - 1) < 0.1) return null;
  const raw = minutes * chosen.ratio;
  const adjusted = bounded(raw >= 15 ? Math.round(raw / 5) * 5 : Math.round(raw), 1, 1440);
  if (adjusted === minutes) return null;
  return { minutes: adjusted, original: minutes, ratio: chosen.ratio, basis: chosen.basis, key: chosen.key, samples: chosen.samples };
}

export function describeAdjustment(adjustment, arabic = true) {
  if (!adjustment) return '';
  const percent = Math.round(Math.abs(adjustment.ratio - 1) * 100);
  const longer = adjustment.ratio > 1;
  if (!arabic) {
    return `Estimate adjusted from ${adjustment.original} to ${adjustment.minutes} min: similar ${adjustment.basis === 'pattern' ?
      `“${adjustment.key}” tasks` : 'tasks in this category'} took ${percent}% ${longer ? 'longer' : 'less'} (${adjustment.samples} reports).`;
  }
  return `عدّلت التقدير من ${adjustment.original} إلى ${adjustment.minutes} دقيقة: المهام المشابهة ${adjustment.basis === 'pattern' ?
    `(«${adjustment.key}»)` : 'في هذه الفئة'} استغرقت ${longer ? 'أطول' : 'أقل'} بنحو ${percent}٪ (${adjustment.samples} تقارير).`;
}
