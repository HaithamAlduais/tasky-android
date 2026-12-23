// A reduced («مخفّف») day: the scheduler books each task's minimum share instead of its ideal amount (No Zero).
export function setReducedDay(state, date, reduced) {
  const overrides = { ...(state.settings?.overrides ?? {}) };
  const current = { ...(overrides[date] ?? {}) };
  if (reduced) current.reduced = true;
  else delete current.reduced;
  if (Object.keys(current).length) overrides[date] = current;
  else delete overrides[date];
  return { ...state, settings: { ...state.settings, overrides } };
}

export const isReducedDay = (state, date) => state.settings?.overrides?.[date]?.reduced === true;
