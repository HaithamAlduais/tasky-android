// «الدين» is a type like any other, with two categories only: «القرآن» and «السنة».
// Its tasks are booked automatically into the religious windows: adhan → iqama of each prayer,
// the free part of qiyam, and the «علم شرعي» morning.
export const religionDomainId = 'domain:religion';
export const religionProjectIds = Object.freeze({ quran: 'project:religion:quran', sunnah: 'project:religion:sunnah' });
export const religionCategoryId = '__religion';
// Shaf', Witr and the muhasaba close the night; the app never books into them.
export const qiyamFixedMinutes = 40;
// The sunnah before the prayer is prayed just before the iqama.
const sunnahBeforeMinutes = { fajr: 5, dhuhr: 10 };
const afterAdhan = 3; // repeating the adhan

export function withReligionType(state) {
  if (state.religionInitialized) return state;
  const domains = Array.isArray(state.workDomains) ? state.workDomains : [];
  const projects = Array.isArray(state.workProjects) ? state.workProjects : [];
  const existing = domains.find(item => item.id === religionDomainId || String(item.title ?? '').trim() === 'الدين');
  const domainId = existing?.id ?? religionDomainId;
  const has = (title, id) => projects.some(item => item.id === id || item.domainId === domainId && String(item.title ?? '').trim() === title);
  return { ...state, religionInitialized: true,
    workDomains: existing ? domains : [...domains, { id: religionDomainId, title: 'الدين' }],
    workProjects: [...projects,
      ...(has('القرآن', religionProjectIds.quran) ? [] : [{ id: religionProjectIds.quran, title: 'القرآن', domainId }]),
      ...(has('السنة', religionProjectIds.sunnah) ? [] : [{ id: religionProjectIds.sunnah, title: 'السنة', domainId }])] };
}

// Goals under «الدين» (on the type itself or on one of its categories).
export function religiousGoalIds(state) {
  const domains = new Set((state.workDomains ?? []).filter(item => item.id === religionDomainId || String(item.title ?? '').trim() === 'الدين').map(item => String(item.id)));
  if (!domains.size) return new Set();
  const projects = new Set((state.workProjects ?? []).filter(item => domains.has(String(item.domainId))).map(item => String(item.id)));
  return new Set((state.goals ?? []).filter(goal => domains.has(String(goal.domainId ?? '')) || projects.has(String(goal.projectId ?? '')))
    .map(goal => String(goal.id)));
}

// Open windows for religious tasks inside a built day.
export function religionWindows(blocks, date) {
  const windows = [];
  const add = (block, start, end, title) => {
    if (end - start >= 5) windows.push({ day: date, start, end, blockId: String(block.id), title, kind: 'religion',
      categoryIds: [religionCategoryId], fallback: false, general: false, anchorStart: start, anchorBasis: 'clock' });
  };
  for (const block of blocks) {
    if (block.kind === 'prayer' && block.prayer && block.origin === date && Number.isFinite(block.quranUntil)) {
      add(block, block.start + afterAdhan, Math.min(block.end, block.quranUntil - (sunnahBeforeMinutes[block.prayer] ?? 0)), 'بين الأذان والإقامة');
    } else if (block.kind === 'muhasaba' && block.nightPhase === 'qiyam') {
      // The piece that ends at Fajr keeps its last minutes for Shaf', Witr and the muhasaba.
      const end = block.end >= 24 * 60 ? block.end : block.end - qiyamFixedMinutes;
      add(block, block.start, end, 'القيام');
    }
  }
  return windows;
}
