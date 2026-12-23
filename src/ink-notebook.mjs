/*! Adapted from Ink by Vanish-Coder, MIT. See /licenses/ink.txt. */
// https://github.com/Vanish-Coder/Ink/blob/f0fce3a0706d08bbfe946f2eb4d371fd40199c60/index.html
// The list, sort, create, update, delete and restore routines use Baytna's plain
// text records and leave persistence to its WebView profile.

export const inkTextKey = text => String(text).normalize('NFKC').toLowerCase().replace(/[\u0640\p{M}]/gu, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي')
  .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit < '۰' ? 0x0660 : 0x06F0)));

export function inkSearchTerms(query, exact = false) {
  const text = inkTextKey(query).trim().replace(/\s+/g, ' ');
  if (!text) return [];
  if (exact) return [text.replace(/^["“«]|["”»]$/g, '')].filter(Boolean);
  return [...text.matchAll(/["“«]([^"”»]+)["”»]|[^\s"“”«»]+/g)].map(match => (match[1] ?? match[0]).trim()).filter(Boolean);
}

export function inkMatches(fields, terms) {
  const text = fields.map(field => inkTextKey(field ?? '').replace(/\s+/g, ' '));
  return terms.every(term => text.some(field => field.includes(term)));
}

// Adapted from currentNotes and sortNotes.
export function inkCurrentNotes(entries, { terms, trash, sort, inScope, folderNames, includes }) {
  const notes = entries.filter(note => trash ? note.trashedAt && !note.trashRootId : !note.trashedAt);
  if (trash) return notes.sort((first, second) => second.trashedAt - first.trashedAt);

  const selected = notes.filter(note => includes(note) && inScope(note.folderId) &&
    (!terms.length || inkMatches([note.title, note.body, ...folderNames(note.folderId)], terms)));
  return selected.sort((first, second) =>
    Number(Boolean(second.pinned)) - Number(Boolean(first.pinned)) ||
    (sort === 'title' ? titleOf(first).localeCompare(titleOf(second), 'ar') : 0) ||
    (sort === 'created' ? (second.createdAt ?? 0) - (first.createdAt ?? 0) : 0) ||
    (second.updatedAt ?? 0) - (first.updatedAt ?? 0));
}

export function titleOf(note) {
  return note?.title?.trim() || note?.body?.trim().split('\n', 1)[0].slice(0, 80) || 'ملاحظة بلا عنوان';
}

// New drafts are kept in the editor until the user enters meaningful text.
export function inkNewNote(id, folderId = null) {
  return { id, title: '', body: '', folderId };
}

export function inkUpdateNote(previous, draft, folderFor, now) {
  if (previous?.trashedAt) return previous;

  const title = draft.title.trim();
  const body = draft.body;
  if (!previous && !title && !body.trim()) return undefined;

  return { ...previous, id: draft.id, title, body,
    folderId: folderFor(previous ? previous.folderId : draft.folderId),
    createdAt: previous?.createdAt ?? now, updatedAt: now };
}

// Folder-owned trash remains under Baytna's recursive folder operations.
export function inkDeleteNote(entries, id, now, permanent = false) {
  const note = entries.find(item => item.id === id);
  if (!note || note.trashRootId || Boolean(note.trashedAt) !== permanent) return entries;
  if (permanent) return entries.filter(item => item.id !== id);
  return entries.map(item => item.id === id ? { ...item, trashedAt: now } : item);
}

export function inkRestoreNote(entries, id, folderFor, target) {
  const note = entries.find(item => item.id === id);
  if (!note?.trashedAt || note.trashRootId) return entries;
  const { trashedAt, trashRootId, ...restored } = note;
  restored.folderId = folderFor(target === undefined ? restored.folderId : target);
  return entries.map(item => item.id === id ? restored : item);
}
