import { inkCurrentNotes, inkDeleteNote, inkMatches, inkNewNote, inkRestoreNote, inkSearchTerms, inkTextKey, inkUpdateNote, titleOf } from './ink-notebook.mjs';

const emptyNotebook = Object.freeze({ entries: Object.freeze([]), folders: Object.freeze([]) });
const dayMs = 86_400_000;
const revisionInterval = 30_000;
const revisionCount = 12;
const revisionBudget = 360_000;
const same = (a, b) => Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);
const entityKinds = new Set(['task', 'period', 'goal', 'milestone', 'finance-transaction', 'finance-debt', 'finance-payment', 'finance-account', 'finance-obligation']);

export function notebookData(value) {
  if (!value) return emptyNotebook;
  if (Array.isArray(value.entries) && Array.isArray(value.folders)) return value;
  return { ...value, entries: Array.isArray(value.entries) ? value.entries : emptyNotebook.entries,
    folders: Array.isArray(value.folders) ? value.folders : emptyNotebook.folders };
}

export const newNoteDraft = inkNewNote;
export const noteTitle = titleOf;

function validEntity(kind, id) {
  return entityKinds.has(kind) && typeof id === 'string' && Boolean(id.trim());
}

function matchesEntity(link, kind, id) {
  return link?.kind === kind && link.id === id;
}

export function entityNotes(value, kind, id) {
  if (!validEntity(kind, id)) return [];
  return notebookData(value).entries.filter(note => !note.trashedAt && !note.trashRootId &&
    (kind === 'task' ? Array.isArray(note.taskLinks) && note.taskLinks.includes(id) :
      Array.isArray(note.entityLinks) && note.entityLinks.some(link => matchesEntity(link, kind, id))))
    .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0));
}

export function changeNoteEntity(value, noteId, kind, id, attached = true) {
  if (!validEntity(kind, id)) return notebookData(value);
  if (kind === 'task') return changeNote(value, noteId, { type: attached ? 'link-task' : 'unlink-task', taskId: id });
  return changeNote(value, noteId, { type: attached ? 'link-entity' : 'unlink-entity', entity: { kind, id } });
}

export function folderTrail(folders, id) {
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  const trail = [];
  const visited = new Set();
  while (id != null && !visited.has(id)) {
    visited.add(id);
    const item = byId.get(id);
    if (!item) break;
    trail.unshift(item);
    id = item.parentId;
  }
  return trail;
}

export function activeFolders(value) {
  return notebookData(value).folders.filter(folder => !folder.trashedAt);
}

export function folderChoices(value, movingId) {
  const folders = activeFolders(value);
  return folders.map(folder => ({ folder, path: folderTrail(folders, folder.id) }))
    .filter(({ path }) => !path.some(folder => folder.id === movingId))
    .sort((a, b) => a.path.map(folder => folder.name).join(' / ').localeCompare(b.path.map(folder => folder.name).join(' / '), 'ar'));
}

function validDestination(folders, id) {
  return id != null && folders.some(folder => folder.id === id && !folder.trashedAt) ? id : null;
}

function dateBoundary(value, exclusiveEnd) {
  if (Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value) return undefined;
  const time = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00' : value);
  if (!Number.isFinite(+time)) return undefined;
  if (exclusiveEnd && /^\d{4}-\d{2}-\d{2}$/.test(value)) time.setDate(time.getDate() + 1);
  return +time;
}

export function notebookRows(value, {
  folderId = null, search = '', trash = false, sort = 'updated', scope, exact = false,
  pinned = false, archived, recent = false, since, until, now = Date.now(),
} = {}) {
  const { entries, folders } = notebookData(value);
  const terms = inkSearchTerms(search, exact);
  const active = folders.filter(folder => !folder.trashedAt);
  const activeIds = new Set(active.map(folder => folder.id));
  const folderFor = id => activeIds.has(id) ? id : null;
  const paths = new Map();
  function pathFor(id) {
    if (!paths.has(id)) paths.set(id, folderTrail(active, id));
    return paths.get(id);
  }
  const folderNames = id => pathFor(id).map(folder => folder.name);
  const filtering = terms.length || pinned || archived === true || recent || since || until;
  const everywhere = scope === 'all' || scope !== 'folder' && filtering;
  const inScope = id => everywhere || folderFor(id) === folderId ||
    Boolean(scope === 'folder' && filtering && (folderId == null || pathFor(id).some(folder => folder.id === folderId)));
  const after = Math.max(dateBoundary(since, false) ?? -Infinity, recent ? now - (Number.isFinite(recent) ? recent : 7) * dayMs : -Infinity);
  const before = dateBoundary(until, true) ?? Infinity;
  const includes = note => (!pinned || note.pinned) &&
    (archived === true ? note.archivedAt != null : archived === 'all' || archived !== false && terms.length > 0 || note.archivedAt == null) &&
    (note.updatedAt ?? 0) >= after && (note.updatedAt ?? 0) < before;
  const matchingNotes = inkCurrentNotes(entries, { terms, trash, sort, inScope, folderNames, includes });
  const matchingFolders = folders.filter(folder => trash ? folder.trashedAt && folder.trashRootId === folder.id :
    !folder.trashedAt && (terms.length ? inScope(folder.parentId) && inkMatches([folder.name], terms) :
      !pinned && archived !== true && !recent && !since && !until && folderFor(folder.parentId) === folderId));
  return {
    entries: matchingNotes,
    folders: matchingFolders.sort((a, b) => trash ? b.trashedAt - a.trashedAt : a.name.localeCompare(b.name, 'ar')),
  };
}

export function noteExcerpt(note, query, max = 160, { exact = false } = {}) {
  const source = note.body ?? '';
  const terms = inkSearchTerms(query, exact);
  const plain = inkTextKey(source).replace(/\s+/g, ' ');
  const term = terms.filter(part => plain.includes(part)).sort((a, b) => b.length - a.length)[0];
  if (!term) return { text: source.trim().slice(0, max), start: -1, end: -1 };

  // Every normalized position is mapped back to its original UTF-16 offset.
  // Search normalization must reveal matches without changing saved Arabic text.
  const startIndex = plain.indexOf(term);
  const endIndex = startIndex + term.length;
  let offset = 0;
  let position = 0;
  let start = 0;
  let end = 0;
  let spacing = false;
  for (const char of source) {
    const key = /\s/u.test(char) ? spacing ? '' : ' ' : inkTextKey(char);
    if (position <= startIndex && startIndex < position + key.length) start = offset;
    if (position < endIndex && endIndex <= position + key.length) end = offset + char.length;
    position += key.length;
    offset += char.length;
    if (key) spacing = /\s/u.test(char);
    if (position >= endIndex) break;
  }
  while (/\p{M}/u.test(source.charAt(end))) end += 1;
  if (end <= start) return { text: source.trim().slice(0, max), start: -1, end: -1 };
  const left = Math.max(0, start - Math.floor(max / 3));
  const right = Math.min(source.length, Math.max(end, left + max));
  const prefix = left ? '…' : '';
  const suffix = right < source.length ? '…' : '';
  return { text: prefix + source.slice(left, right) + suffix, start: prefix.length + start - left, end: prefix.length + end - left };
}

function updateEntries(state, entries) {
  return entries === state.entries ? state : { ...state, entries };
}

function replaceNote(entries, note, previous) {
  return previous ? entries.map(item => item === previous ? note : item) : [note, ...entries];
}

function editorCursor(value, length) {
  if (!value || !Number.isFinite(value.start)) return undefined;
  const start = Math.min(length, Math.max(0, Math.floor(value.start)));
  const end = Math.min(length, Math.max(start, Math.floor(Number.isFinite(value.end) ? value.end : start)));
  const scrollTop = Number.isFinite(value.scrollTop) ? Math.max(0, value.scrollTop) : 0;
  return { start, end, scrollTop };
}

function noteFormat(note) {
  const format = note?.format;
  if (format == null || typeof format !== 'object') return undefined;
  if (format.version === 1 && !format.paragraphs?.length && !format.marks?.length &&
    Object.keys(format).every(key => ['version', 'paragraphs', 'marks'].includes(key))) return undefined;
  return format;
}

function addRevision(note, now) {
  const history = Array.isArray(note.revisions) ? note.revisions : [];
  const last = history.at(-1);
  const base = last?.recordedAt ?? last?.at ?? note.createdAt ?? note.updatedAt ?? now;
  if (now - base < revisionInterval || last && same([last.title, last.body, noteFormat(last)], [note.title, note.body, noteFormat(note)])) return history;
  const revision = { id: 'r-' + now, at: note.updatedAt ?? base, recordedAt: now, title: note.title, body: note.body };
  if (noteFormat(note) !== undefined) revision.format = note.format;
  return [...history.slice(1 - revisionCount), revision];
}

function limitRevisions(entries) {
  const costs = entries.flatMap(note => (note.revisions ?? []).map(revision => ({
    note, revision, cost: revision.body.length + revision.title.length + (revision.format ? JSON.stringify(revision.format).length : 0),
  }))).sort((a, b) => (b.revision.recordedAt ?? b.revision.at) - (a.revision.recordedAt ?? a.revision.at));
  let used = 0;
  const discarded = new Set();
  for (const item of costs) {
    if (used + item.cost > revisionBudget) discarded.add(item.revision);
    else used += item.cost;
  }
  if (!discarded.size) return entries;
  return entries.map(note => {
    if (!note.revisions?.some(revision => discarded.has(revision))) return note;
    const revisions = note.revisions.filter(revision => !discarded.has(revision));
    return { ...note, revisions };
  });
}

export function saveNote(value, draft, now = Date.now()) {
  const state = notebookData(value);
  const previous = state.entries.find(note => note.id === draft.id);
  const note = inkUpdateNote(previous, draft, id => validDestination(state.folders, id), now);
  if (!note || note === previous) return state;
  if (Object.hasOwn(draft, 'format')) {
    const format = noteFormat(draft);
    if (format === undefined) delete note.format;
    else note.format = format;
  }
  if (Object.hasOwn(draft, 'cursor')) {
    const cursor = editorCursor(draft.cursor, note.body.length);
    if (cursor) note.cursor = cursor;
    else delete note.cursor;
  }
  const changedText = !previous || previous.title !== note.title || previous.body !== note.body || !same(noteFormat(previous), noteFormat(note));
  const changedCursor = !same(previous?.cursor, note.cursor);
  if (!changedText && !changedCursor) return state;
  if (!changedText) note.updatedAt = previous.updatedAt;
  let revisionAdded = false;
  if (previous && changedText) {
    const revisions = addRevision(previous, now);
    revisionAdded = !!revisions.length && revisions !== previous.revisions;
    if (revisionAdded) note.revisions = revisions;
  }
  const entries = replaceNote(state.entries, note, previous);
  return updateEntries(state, revisionAdded ? limitRevisions(entries) : entries);
}

function rememberDestination(state, id) {
  const folderId = validDestination(state.folders, id);
  if (!folderId) return state;
  const recentFolders = [folderId, ...(state.recentFolders ?? []).filter(item => item !== folderId)].slice(0, 5);
  return same(state.recentFolders, recentFolders) ? state : { ...state, recentFolders };
}

function copyNote(state, note, copyId, folderId, now) {
  if (typeof copyId !== 'string' || !copyId || state.entries.some(item => item.id === copyId)) return state;
  const copy = {
    id: copyId, title: note.title ?? '', body: note.body ?? '',
    folderId: validDestination(state.folders, folderId), createdAt: now, updatedAt: now,
  };
  if (noteFormat(note) !== undefined) copy.format = note.format;
  if (note.noteLinks?.length) copy.noteLinks = note.noteLinks.slice();
  if (note.taskLinks?.length) copy.taskLinks = note.taskLinks.slice();
  if (note.entityLinks?.length) copy.entityLinks = note.entityLinks.slice();
  return { ...state, entries: [copy, ...state.entries] };
}

function changeActiveNote(note, action, destination, now) {
  if (note.trashedAt) return note;
  if (action.type === 'move') return note.folderId === destination ? note : { ...note, folderId: destination };
  if (action.type === 'pin') {
    const pinned = typeof action.pinned === 'boolean' ? action.pinned : !note.pinned;
    return Boolean(note.pinned) === pinned ? note : { ...note, pinned };
  }
  if (action.type === 'archive') {
    if (action.archived ?? note.archivedAt == null) return note.archivedAt != null ? note : { ...note, archivedAt: now };
    if (note.archivedAt == null) return note;
    const { archivedAt, ...visible } = note;
    return visible;
  }
  if (action.type === 'link-entity' || action.type === 'unlink-entity') {
    const { kind, id } = action.entity ?? {};
    if (kind === 'task' || !validEntity(kind, id)) return note;
    const links = Array.isArray(note.entityLinks) ? note.entityLinks : [];
    const matches = link => matchesEntity(link, kind, id);
    const linked = links.some(matches);
    if (action.type === 'unlink-entity') return linked ? { ...note, entityLinks: links.filter(link => !matches(link)) } : note;
    return linked ? note : { ...note, entityLinks: [...links, { kind, id }] };
  }
  if (['link-note', 'unlink-note', 'link-task', 'unlink-task'].includes(action.type)) {
    const task = action.type.endsWith('-task');
    const relation = task ? 'taskLinks' : 'noteLinks';
    const target = task ? action.taskId : action.noteId;
    if (!target || target === note.id && !task) return note;
    const links = note[relation] ?? [];
    if (action.type.startsWith('unlink-')) {
      return links.includes(target) ? { ...note, [relation]: links.filter(item => item !== target) } : note;
    }
    return links.includes(target) ? note : { ...note, [relation]: [...links, target] };
  }
  return note;
}

export function changeNotes(value, ids, action, now = Date.now()) {
  const state = notebookData(value);
  const selected = new Set(ids);
  if (!selected.size) return state;
  if (action.type === 'trash') {
    if (selected.size === 1) return updateEntries(state, inkDeleteNote(state.entries, [...selected][0], now));
    let changed = false;
    const entries = state.entries.map(note => {
      if (!selected.has(note.id) || note.trashedAt || note.trashRootId) return note;
      changed = true;
      return { ...note, trashedAt: now };
    });
    return changed ? { ...state, entries } : state;
  }
  const destination = action.type === 'move' ? validDestination(state.folders, action.folderId) : null;
  let changed = false;
  const entries = state.entries.map(note => {
    if (!selected.has(note.id)) return note;
    const next = changeActiveNote(note, action, destination, now);
    changed ||= next !== note;
    return next;
  });
  if (!changed) return state;
  const next = { ...state, entries };
  return action.type === 'move' ? rememberDestination(next, destination) : next;
}

export function changeNote(value, id, action, now = Date.now()) {
  const state = notebookData(value);
  if (action.type === 'duplicate') {
    const note = state.entries.find(item => item.id === id && !item.trashedAt);
    return note ? copyNote(state, note, action.id, action.folderId === undefined ? note.folderId : action.folderId, now) : state;
  }
  if (action.type === 'link-note' && !state.entries.some(note => note.id === action.noteId && !note.trashedAt)) return state;
  return changeNotes(state, [id], action, now);
}

function duplicateName(folders, id, parentId, name) {
  const key = inkTextKey(name);
  return folders.some(folder => !folder.trashedAt && folder.id !== id && folder.parentId === parentId && inkTextKey(folder.name) === key);
}

export function saveFolder(value, draft) {
  const state = notebookData(value);
  const { id } = draft;
  const name = draft.name.trim();
  if (!name) throw Error('اكتب اسم المجلد.');
  const previous = state.folders.find(folder => folder.id === id);
  if (previous?.trashedAt) throw Error('استعد المجلد من المحذوفات أولًا.');
  const parentId = validDestination(state.folders, draft.parentId);
  if (folderTrail(state.folders, parentId).some(folder => folder.id === id)) throw Error('اختر مجلدًا خارج هذا المجلد.');
  if (duplicateName(state.folders, id, parentId, name)) throw Error('يوجد مجلد بهذا الاسم في المكان المختار.');
  if (previous?.name === name && previous.parentId === parentId) return state;
  const folder = { ...previous, id, name, parentId };
  return { ...state, folders: previous ? state.folders.map(item => item.id === id ? folder : item) : [...state.folders, folder] };
}

export function trashFolder(value, id, now = Date.now()) {
  const state = notebookData(value);
  const folders = activeFolders(state);
  if (!folders.some(folder => folder.id === id)) return state;
  const affected = new Set(folders.filter(folder => folderTrail(folders, folder.id).some(ancestor => ancestor.id === id)).map(folder => folder.id));
  const mark = { trashedAt: now, trashRootId: id };
  return { ...state,
    folders: state.folders.map(folder => affected.has(folder.id) ? { ...folder, ...mark } : folder),
    entries: state.entries.map(note => !note.trashedAt && affected.has(note.folderId) ? { ...note, ...mark } : note),
  };
}

function withoutTrash(item) {
  const { trashedAt, trashRootId, ...active } = item;
  return active;
}

export function restoreNotebookItem(value, type, id, { folderId } = {}) {
  const state = notebookData(value);
  if (type === 'note') {
    const entries = inkRestoreNote(state.entries, id, target => validDestination(state.folders, target), folderId);
    const next = updateEntries(state, entries);
    return next !== state && folderId !== undefined ? rememberDestination(next, folderId) : next;
  }

  const root = state.folders.find(folder => folder.id === id && folder.trashRootId === id);
  if (!root) return state;
  const parentId = validDestination(state.folders, folderId === undefined ? root.parentId : folderId);
  if (folderTrail(state.folders, parentId).some(folder => folder.id === id)) throw Error('اختر مجلدًا آخر.');
  let name = root.name;
  for (let suffix = 2; duplicateName(state.folders, id, parentId, name); suffix += 1) name = `${root.name} (${suffix})`;
  const next = { ...state,
    folders: state.folders.map(folder => folder.id === id ? { ...withoutTrash(folder), parentId, name } :
      folder.trashRootId === id ? withoutTrash(folder) : folder),
    entries: state.entries.map(note => note.trashRootId === id ? withoutTrash(note) : note),
  };
  return folderId === undefined ? next : rememberDestination(next, parentId);
}

export function deleteNotebookItem(value, type, id) {
  const state = notebookData(value);
  if (type === 'note') return updateEntries(state, inkDeleteNote(state.entries, id, undefined, true));
  if (!state.folders.some(folder => folder.id === id && folder.trashRootId === id)) return state;
  return {
    ...state,
    folders: state.folders.filter(folder => folder.trashRootId !== id),
    entries: state.entries.filter(note => note.trashRootId !== id),
  };
}

export function saveNotebookPreferences(value, patch) {
  const state = notebookData(value);
  const preferences = { ...state.preferences, ...patch };
  return same(state.preferences, preferences) ? state : { ...state, preferences };
}

export function saveNoteTemplate(value, { id, name, note }) {
  const state = notebookData(value);
  const title = name?.trim();
  if (!title) throw Error('اكتب اسم القالب.');
  const templates = state.templates ?? [];
  if (templates.some(item => item.id !== id && inkTextKey(item.name) === inkTextKey(title))) throw Error('يوجد قالب بهذا الاسم.');
  const template = { id, name: title, title: note.title ?? '', body: note.body ?? '' };
  if (noteFormat(note) !== undefined) template.format = note.format;
  const previous = templates.find(item => item.id === id);
  return same(previous, template) ? state : { ...state, templates: replaceNote(templates, template, previous) };
}

export function deleteNoteTemplate(value, id) {
  const state = notebookData(value);
  if (!state.templates?.some(item => item.id === id)) return state;
  return { ...state, templates: state.templates.filter(item => item.id !== id) };
}

export function noteFromTemplate(template, id, folderId = null) {
  const draft = { ...inkNewNote(id, folderId), title: template.title ?? '', body: template.body ?? '' };
  if (noteFormat(template) !== undefined) draft.format = template.format;
  return draft;
}

export function restoreRevisionAsCopy(value, noteId, revisionId, copyId, folderId, now = Date.now()) {
  const state = notebookData(value);
  const original = state.entries.find(note => note.id === noteId);
  const revision = original?.revisions?.find(item => item.id === revisionId);
  return revision ? copyNote(state, revision, copyId, folderId === undefined ? original.folderId : folderId, now) : state;
}

export function notebookFolderNotes(value, id) {
  const state = notebookData(value);
  const folders = activeFolders(state).filter(folder => id == null || folderTrail(state.folders, folder.id).some(item => item.id === id));
  const allowed = new Set(folders.map(folder => folder.id));
  return {
    folders,
    entries: state.entries.filter(note => !note.trashedAt && (id == null || allowed.has(note.folderId))),
  };
}

function notebookRowChanges(before, after) {
  const old = new Map(before.map((item, index) => [item.id, { item, index }]));
  const next = new Map(after.map(item => [item.id, item]));
  return [...new Set([...old.keys(), ...next.keys()])].flatMap(id => {
    const previous = old.get(id);
    const following = next.get(id);
    if (!previous || !following) return [{ id, previous, following }];
    const fields = [...new Set([...Object.keys(previous.item), ...Object.keys(following)])]
      .filter(key => !same(previous.item[key], following[key]) || Object.hasOwn(previous.item, key) !== Object.hasOwn(following, key));
    return fields.length ? [{ id, previous, following, fields }] : [];
  });
}

export function makeNotebookUndo(before, after) {
  const old = notebookData(before);
  const next = notebookData(after);
  const entries = notebookRowChanges(old.entries, next.entries);
  const folders = notebookRowChanges(old.folders, next.folders);
  const templates = notebookRowChanges(old.templates ?? [], next.templates ?? []);
  return entries.length || folders.length || templates.length ? { entries, folders, templates } : null;
}

function undoRows(items, changes) {
  if (!changes.length) return items;
  const restored = items.slice();
  for (const change of changes) {
    const index = restored.findIndex(item => item.id === change.id);
    const saved = restored[index];
    const { previous, following, fields } = change;
    if (!fields) {
      if (!same(saved, following)) throw Error('تغيّر العنصر منذ آخر تعديل.');
      if (previous) restored.splice(Math.min(previous.index, restored.length), 0, previous.item);
      else restored.splice(index, 1);
      continue;
    }
    if (!saved || fields.some(field => !same(saved[field], following[field]))) throw Error('تغيّر العنصر منذ آخر تعديل.');
    const patched = { ...saved };
    for (const field of fields) {
      if (Object.hasOwn(previous.item, field)) patched[field] = previous.item[field];
      else delete patched[field];
    }
    restored[index] = patched;
  }
  return restored;
}

export function undoNotebookChange(value, undo) {
  const state = notebookData(value);
  if (!undo) return state;
  const folders = undoRows(state.folders, undo.folders);
  const entries = undoRows(state.entries, undo.entries);
  const templates = undo.templates?.length ? undoRows(state.templates ?? [], undo.templates) : state.templates;
  for (const { id } of undo.folders) {
    const folder = folders.find(item => item.id === id);
    if (!folder || folder.trashedAt) continue;
    const parent = validDestination(folders, folder.parentId);
    if (parent !== folder.parentId || folderTrail(folders, parent).some(item => item.id === id) ||
      duplicateName(folders, id, parent, folder.name)) throw Error('تغيّر المجلد الأصلي منذ آخر تعديل.');
  }
  for (const change of undo.entries) {
    const note = entries.find(item => item.id === change.id);
    if ((!change.fields || change.fields.includes('folderId') || change.fields.includes('trashedAt')) &&
      note && !note.trashedAt && note.folderId != null && !validDestination(folders, note.folderId)) {
      throw Error('المجلد الأصلي غير متاح.');
    }
  }
  if (templates && new Set(templates.map(template => inkTextKey(template.name))).size !== templates.length) {
    throw Error('يوجد قالب بهذا الاسم.');
  }
  if (entries === state.entries && folders === state.folders && templates === state.templates) return state;
  return { ...state, entries, folders, ...(templates === state.templates ? {} : { templates }) };
}
