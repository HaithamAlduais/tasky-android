import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changeNote, changeNoteEntity, changeNotes, deleteNotebookItem, deleteNoteTemplate, entityNotes, folderChoices, makeNotebookUndo,
  newNoteDraft, noteExcerpt, noteFromTemplate, notebookFolderNotes, notebookRows, restoreNotebookItem,
  restoreRevisionAsCopy, saveFolder, saveNote, saveNotebookPreferences, saveNoteTemplate,
  trashFolder, undoNotebookChange,
} from '../src/notebook.mjs';

const nextFolder = (state, id, name, parentId = null) => saveFolder(state, { id, parentId, name });
const nextNote = (state, id, title, body = '', folderId = null, at = 100) => saveNote(state, { id, title, body, folderId }, at);

test('contextual notes reuse task links and preserve links across edits and reloads', () => {
  const initial = nextNote(undefined, 'first', 'ملاحظات التخطيط', 'النص الأصلي');
  const legacy = changeNote(initial, 'first', { type: 'link-task', taskId: 'shared-id' });
  assert.deepEqual(entityNotes(legacy, 'task', 'shared-id').map(note => note.id), ['first']);
  const kinds = ['period', 'goal', 'milestone', 'finance-transaction', 'finance-debt', 'finance-payment', 'finance-account', 'finance-obligation'];
  const linked = kinds.reduce((state, kind) => changeNoteEntity(state, 'first', kind, 'shared-id'), legacy);
  assert.equal(changeNoteEntity(linked, 'first', 'period', 'shared-id'), linked);
  const saved = nextNote(linked, 'first', 'ملاحظات التخطيط', 'النص المعدّل', null, 300);
  const reloaded = JSON.parse(JSON.stringify(saved));
  for (const kind of ['task', ...kinds]) assert.equal(entityNotes(reloaded, kind, 'shared-id')[0].body, 'النص المعدّل');
  const detached = changeNoteEntity(reloaded, 'first', 'period', 'shared-id', false);
  assert.deepEqual(entityNotes(detached, 'period', 'shared-id'), []);
  assert.equal(entityNotes(detached, 'task', 'shared-id').length, 1);
  assert.equal(entityNotes(detached, 'goal', 'shared-id').length, 1);
  assert.equal(notebookRows(detached).entries.length, 1);
});

test('linked notes disappear from record details while trashed and return on restore', () => {
  const starting = nextNote(undefined, 'first', 'ملاحظة');
  const linked = changeNoteEntity(starting, 'first', 'finance-payment', 'payment');
  const archived = changeNote(linked, 'first', { type: 'archive' });
  assert.equal(entityNotes(archived, 'finance-payment', 'payment').length, 1);
  const trashed = changeNote(archived, 'first', { type: 'trash' });
  assert.deepEqual(entityNotes(trashed, 'finance-payment', 'payment'), []);
  const restored = restoreNotebookItem(trashed, 'note', 'first');
  assert.equal(entityNotes(restored, 'finance-payment', 'payment').length, 1);
});

test('the editor saves immediately usable notes, preserving newlines, original creation time and placement', () => {
  assert.deepEqual(nextNote(undefined, 'blank', '', ' \n'), { entries: [], folders: [] });
  const folder = nextFolder(undefined, 'a', 'العائلة');
  const original = nextNote(folder, 'first', '  فكرة جديدة ', 'يوم السبت\nالموعد', 'a', 100);
  const edited = nextNote(original, 'first', 'فكرة', 'يوم السبت\nتم التأكيد', null, 200);
  assert.deepEqual(edited.entries[0], { id: 'first', title: 'فكرة', body: 'يوم السبت\nتم التأكيد', folderId: 'a', createdAt: 100, updatedAt: 200 });
});

test('search finds Arabic without accents, matches body and folders globally, and skips deleted contents', () => {
  const folders = nextFolder(undefined, 'a', 'الأفكار');
  const nested = nextFolder(folders, 'b', 'العمل', 'a');
  const initial = nextNote(nested, 'first', 'مُلاحظات', 'خُطَّة المَشروع', 'b');
  const hidden = changeNote(nextNote(initial, 'second', 'خطة أخرى'), 'second', { type: 'trash' }, 222);
  assert.deepEqual(notebookRows(hidden, { search: 'خطة المشروع' }).entries.map(note => note.id), ['first']);
  assert.deepEqual(notebookRows(hidden, { search: 'الافكار' }).entries.map(note => note.id), ['first']);
  assert.deepEqual(notebookRows(hidden, { search: 'الافكار' }).folders.map(folder => folder.id), ['a']);
});

test('a folder can be nested and moved without cycles or duplicate sibling names', () => {
  const main = nextFolder(undefined, 'a', 'أفكار');
  const nested = nextFolder(main, 'b', 'العمل', 'a');
  const peer = nextFolder(nested, 'c', 'شخصي');
  assert.deepEqual(folderChoices(peer, 'a').map(({ folder }) => folder.id), ['c']);
  assert.throws(() => nextFolder(peer, 'a', 'أفكار', 'b'), /خارج/);
  assert.throws(() => nextFolder(peer, 'd', 'افكار'), /بهذا الاسم/);
  const moved = nextFolder(peer, 'a', 'أفكار', 'c');
  assert.deepEqual(notebookRows(moved, { folderId: 'c' }).folders.map(folder => folder.id), ['a']);
});

test('pinning, alphabetical sort, and moving a note do not change its existing text', () => {
  const state = nextFolder(undefined, 'a', 'عمل');
  const original = nextNote(nextNote(state, 'first', 'ألف', 'محتوى ١'), 'second', 'باء', 'محتوى ٢', null, 150);
  const pinned = changeNote(original, 'second', { type: 'pin' });
  assert.deepEqual(notebookRows(pinned, { sort: 'title' }).entries.map(note => note.id), ['second', 'first']);
  const moved = changeNote(pinned, 'second', { type: 'move', folderId: 'a' });
  assert.deepEqual(notebookRows(moved).entries.map(note => note.id), ['first']);
  assert.equal(notebookRows(moved, { folderId: 'a' }).entries[0].body, 'محتوى ٢');
});

test('folder trash and restore keep the hierarchy, while older individually deleted notes stay deleted', () => {
  const folders = nextFolder(nextFolder(undefined, 'a', 'المشروع'), 'b', 'أفكار', 'a');
  const original = nextNote(nextNote(folders, 'first', 'نص', 'يُحفظ', 'b'), 'old', 'نص قديم', '', 'b');
  const priorTrash = changeNote(original, 'old', { type: 'trash' }, 200);
  const removed = trashFolder(priorTrash, 'a', 300);
  assert.deepEqual(notebookRows(removed), { entries: [], folders: [] });
  assert.deepEqual(notebookRows(removed, { trash: true }).folders.map(folder => folder.id), ['a']);
  assert.deepEqual(notebookRows(removed, { trash: true }).entries.map(note => note.id), ['old']);
  const withReplacement = nextFolder(removed, 'c', 'المشروع');
  const restored = restoreNotebookItem(withReplacement, 'folder', 'a');
  assert.equal(restored.folders.find(folder => folder.id === 'a').name, 'المشروع (2)');
  assert.equal(restored.folders.find(folder => folder.id === 'b').parentId, 'a');
  assert.deepEqual(notebookRows(restored, { folderId: 'b' }).entries.map(note => note.id), ['first']);
  const permanent = deleteNotebookItem(removed, 'folder', 'a');
  assert.deepEqual(permanent.folders, []);
  assert.deepEqual(permanent.entries.map(note => note.id), ['old']);
  assert.equal(restoreNotebookItem(permanent, 'note', 'old').entries[0].folderId, null);
});

test('permanent removal only deletes previously trashed notes', () => {
  const first = nextNote(undefined, 'first', 'عنوان', 'نص');
  assert.equal(deleteNotebookItem(first, 'note', 'first').entries.length, 1);
  const trash = changeNote(first, 'first', { type: 'trash' }, 330);
  assert.equal(deleteNotebookItem(trash, 'note', 'first').entries.length, 0);
});

test('Ink opens and edits legacy notebook records in place without dropping their data', () => {
  const legacy = {
    entries: [{ id: 'old', title: 'مُذكّرات', body: 'رسالة <script> كنص\nسطر ثانٍ', folderId: 'keep', createdAt: 100, updatedAt: 200, pinned: true }],
    folders: [{ id: 'keep', name: 'الشَّخصي', parentId: null }],
  };
  const [old] = notebookRows(legacy, { search: 'مذكرات شخصي' }).entries;
  assert.deepEqual(old, legacy.entries[0]);
  assert.equal(saveNote(legacy, old, 300), legacy);
  const cursorOnly = saveNote(legacy, { ...old, format: { version: 1, paragraphs: [], marks: [] },
    cursor: { start: 1, end: 3, scrollTop: 20 } }, 90_000);
  assert.deepEqual(cursorOnly.entries[0], { ...old, cursor: { start: 1, end: 3, scrollTop: 20 } });
  const changed = saveNote(legacy, { ...old, title: 'يوميات' }, 300);
  assert.deepEqual(changed.entries[0], { ...old, title: 'يوميات', updatedAt: 300 });
  assert.deepEqual(restoreNotebookItem(changeNote(changed, 'old', { type: 'trash' }, 400), 'note', 'old'), changed);
  assert.deepEqual(newNoteDraft('next', 'keep'), { id: 'next', title: '', body: '', folderId: 'keep' });
});

test('folder and date search reach descendants and match exact Arabic phrases and digits', () => {
  const folders = nextFolder(nextFolder(nextFolder(undefined, 'a', 'عمل'), 'b', 'مشاريع', 'a'), 'c', 'خارج');
  const a = nextNote(folders, 'inside', 'خطة', 'قبل البدء\nخُطَّةُ ١٢۳\nملاحظات', 'b', 200);
  const b = nextNote(a, 'outside', 'خطة', 'خطة 123', 'c', 800);
  const state = nextNote(b, 'separated', 'خطة جديدة', 'خطة أخرى 123', 'a', 300);
  assert.deepEqual(notebookRows(state, { folderId: 'a' }).entries.map(note => note.id), ['separated']);
  assert.deepEqual(notebookRows(state, { folderId: 'a', search: '"خطة 123"', scope: 'folder' }).entries.map(note => note.id), ['inside']);
  assert.deepEqual(notebookRows(state, { search: 'خطة 123', exact: true, since: 200, until: 301 }).entries.map(note => note.id), ['inside']);
  assert.deepEqual(notebookRows(state, { search: 'خطة ١٢٣', exact: true, scope: 'all' }).entries.map(note => note.id), ['outside', 'inside']);
  const snippet = noteExcerpt(state.entries.find(note => note.id === 'inside'), '"خطة 123"', 18);
  assert.equal(snippet.text.slice(snippet.start, snippet.end), 'خُطَّةُ ١٢۳');
});

test('archive keeps note content searchable and the pinned and recently edited filters combine', () => {
  const now = 10 * 86_400_000;
  let state = nextNote(undefined, 'a', 'محضر', 'نص قديم', null, 100);
  state = nextNote(state, 'b', 'اجتماع', 'نص جديد', null, now - 1000);
  state = changeNotes(state, ['a', 'b'], { type: 'pin', pinned: true });
  state = changeNote(state, 'a', { type: 'archive', archived: true }, now);
  assert.deepEqual(notebookRows(state).entries.map(note => note.id), ['b']);
  assert.deepEqual(notebookRows(state, { archived: true }).entries.map(note => note.id), ['a']);
  assert.deepEqual(notebookRows(state, { search: 'نص', pinned: true }).entries.map(note => note.id), ['b', 'a']);
  assert.deepEqual(notebookRows(state, { pinned: true, recent: true, now }).entries.map(note => note.id), ['b']);
  assert.deepEqual(notebookRows(changeNote(state, 'a', { type: 'archive', archived: false })).entries.map(note => note.id), ['b', 'a']);
});

test('cursor is preserved independently of content and revisions can be restored as a copy', () => {
  const format = { version: 1, paragraphs: [{ offset: 0, dir: 'rtl', kind: 'check', checked: true }] };
  const draft = { ...newNoteDraft('first'), title: 'عنوان', body: 'نص\nEnglish', format };
  const initial = saveNote(undefined, draft, 100);
  const cursor = saveNote(initial, { ...initial.entries[0], cursor: { start: 3, end: 100, scrollTop: 24 } }, 1000);
  assert.deepEqual(cursor.entries[0].cursor, { start: 3, end: draft.body.length, scrollTop: 24 });
  assert.equal(cursor.entries[0].updatedAt, 100);
  assert.equal(cursor.entries[0].revisions, undefined);
  const edited = saveNote(cursor, { ...cursor.entries[0], body: 'تغيير' }, 31_100);
  const revision = edited.entries[0].revisions[0];
  assert.equal(revision.body, 'نص\nEnglish');
  assert.deepEqual(revision.format, format);
  const quietPeriod = saveNote(edited, { ...edited.entries[0], title: 'عنوان جديد' }, 32_100);
  assert.equal(quietPeriod.entries[0].revisions.length, 1);
  const copied = restoreRevisionAsCopy(quietPeriod, 'first', revision.id, 'copy', undefined, 34_100);
  assert.equal(copied.entries[0].id, 'copy');
  assert.equal(copied.entries[0].body, 'نص\nEnglish');
  assert.equal(copied.entries[1].body, 'تغيير');
  assert.equal(copied.entries[0].cursor, undefined);
});

test('history has a storage budget without trimming the saved note', () => {
  const body = 'م'.repeat(380_000);
  const initial = nextNote(nextNote(undefined, 'one', 'أولًا', 'نصّ لا يتغيّر'), 'large', 'مسودة كبيرة', body);
  const updated = saveNote(initial, { ...initial.entries[0], title: 'عنوان مختلف' }, 31_000);
  assert.equal(updated.entries[0].body, body);
  assert.equal(updated.entries[0].revisions.length, 0);
  assert.equal(updated.entries[1], initial.entries[1]);
});

test('italic, underline and line spacing survive local serialization, history, duplicates and templates', () => {
  const body = 'خط مائل وأيضًا تحته خط';
  const format = {
    version: 1,
    marks: [
      { start: 0, end: 7, kind: 'italic' },
      { start: 15, end: body.length, kind: 'underline' },
    ],
    lineSpacing: 'wide',
  };
  const saved = saveNote(undefined, { ...newNoteDraft('formatted'), body, format }, 100);
  const reloaded = JSON.parse(JSON.stringify(saved));
  assert.deepEqual(reloaded.entries[0].format, format);

  const restyled = saveNote(reloaded, { ...reloaded.entries[0], format: { version: 1, lineSpacing: 'wide' } }, 30_200);
  const source = restyled.entries[0];
  assert.equal(source.body, body);
  assert.deepEqual(source.format, { version: 1, lineSpacing: 'wide' });
  assert.equal(source.updatedAt, 30_200);
  assert.deepEqual(source.revisions[0].format, format);

  const restored = restoreRevisionAsCopy(restyled, source.id, source.revisions[0].id, 'restored', undefined, 31_000);
  const duplicated = changeNote(restored, 'restored', { type: 'duplicate', id: 'duplicated' }, 31_100);
  assert.equal(duplicated.entries[0].body, body);
  assert.deepEqual(duplicated.entries[0].format, format);
  const withTemplate = saveNoteTemplate(duplicated, { id: 'formatted-template', name: 'قالب', note: duplicated.entries[0] });
  const templated = noteFromTemplate(withTemplate.templates[0], 'templated');
  assert.equal(templated.body, body);
  assert.deepEqual(templated.format, format);
});

test('bulk move and undo preserve independent edits and restore prior folder names and paths', () => {
  const folders = nextFolder(nextFolder(undefined, 'a', 'أفكار'), 'b', 'عمل');
  const state = nextNote(nextNote(folders, 'one', 'فكرة', '', 'a'), 'two', 'مهمة', '', 'a');
  const moved = changeNotes(state, ['one', 'two'], { type: 'move', folderId: 'b' });
  assert.deepEqual(moved.recentFolders, ['b']);
  const edited = saveNote(moved, { ...moved.entries[0], body: 'تعديل مستقل' }, 400);
  const restored = undoNotebookChange(edited, makeNotebookUndo(state, moved));
  assert.deepEqual(restored.entries.map(note => note.folderId), ['a', 'a']);
  assert.equal(restored.entries[0].body, 'تعديل مستقل');
  const renamed = saveFolder(state, { ...state.folders[0], name: 'مرحلة جديدة' });
  const originalName = undoNotebookChange(renamed, makeNotebookUndo(state, renamed));
  assert.equal(originalName.folders[0].name, 'أفكار');
  const nameTaken = nextFolder(renamed, 'c', 'أفكار');
  assert.throws(() => undoNotebookChange(nameTaken, makeNotebookUndo(state, renamed)), /تغيّر/);
  assert.throws(() => undoNotebookChange(state, makeNotebookUndo(state, moved)), /تغيّر/);
});

test('duplicate, templates and note links reuse stable IDs and do not overwrite the source note', () => {
  const folders = nextFolder(nextFolder(undefined, 'a', 'أساس'), 'b', 'تحت', 'a');
  let state = nextNote(nextNote(folders, 'first', 'سجل', 'لقاء\nالبند الأول', 'b'), 'second', 'مشروع');
  state = changeNote(state, 'first', { type: 'link-note', noteId: 'second' });
  state = changeNote(state, 'first', { type: 'link-task', taskId: 'task-one' });
  state = saveNote(state, { ...state.entries.find(note => note.id === 'second'), title: 'اسم جديد' }, 200);
  state = changeNote(state, 'first', { type: 'duplicate', id: 'third' }, 300);
  const [copied] = state.entries;
  assert.equal(copied.body, 'لقاء\nالبند الأول');
  assert.deepEqual(copied.noteLinks, ['second']);
  assert.deepEqual(copied.taskLinks, ['task-one']);
  const saved = saveNoteTemplate(state, { id: 'meeting', name: 'لقاء', note: copied });
  assert.deepEqual(noteFromTemplate(saved.templates[0], 'next', 'a'), { id: 'next', title: 'سجل', body: copied.body, folderId: 'a' });
  assert.deepEqual(notebookFolderNotes(saved, 'a').entries.map(note => note.id), ['third', 'first']);
  const renamed = saveNotebookPreferences(saved, { sort: 'created', view: 'list' });
  assert.deepEqual(saveNotebookPreferences(renamed, { view: 'grid' }).preferences, { sort: 'created', view: 'grid' });
  const deleted = deleteNoteTemplate(renamed, 'meeting');
  assert.deepEqual(deleted.templates, []);
  assert.deepEqual(undoNotebookChange(deleted, makeNotebookUndo(renamed, deleted)).templates, renamed.templates);
  const replacement = saveNoteTemplate(deleted, { id: 'other', name: 'لقاء', note: copied });
  assert.throws(() => undoNotebookChange(replacement, makeNotebookUndo(renamed, deleted)), /قالب/);
});

test('notes restored into an alternate folder keep their values and remember the chosen destination', () => {
  const state = nextNote(nextFolder(nextFolder(undefined, 'a', 'عمل'), 'b', 'أفكار'), 'old', 'مسودة', 'المحتوى', 'a');
  const deleted = changeNote(state, 'old', { type: 'trash' }, 1000);
  const restored = restoreNotebookItem(deleted, 'note', 'old', { folderId: 'b' });
  assert.equal(restored.entries[0].folderId, 'b');
  assert.equal(restored.entries[0].body, 'المحتوى');
  assert.deepEqual(restored.recentFolders, ['b']);
  const deletedFolder = trashFolder(state, 'a', 1000);
  const restoredFolder = restoreNotebookItem(deletedFolder, 'folder', 'a', { folderId: 'b' });
  assert.equal(restoredFolder.folders.find(folder => folder.id === 'a').parentId, 'b');
  assert.equal(restoredFolder.entries[0].folderId, 'a');
  assert.deepEqual(restoredFolder.recentFolders, ['b']);
});
