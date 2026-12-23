import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive, ArrowRight, Check, Clipboard, Copy, FileText, Folder, FolderInput, FolderPlus,
  History, LayoutGrid, Link, List, ListChecks, MoreHorizontal, Pencil, Pin, PinOff, Search, Share2, SlidersHorizontal, Trash2,
  Undo2, X,
} from 'lucide-react';
import { ActionIcon, Field, HeaderAdd, IconButton, Sheet } from './components.jsx';
import {
  activeFolders, changeNote, changeNotes, deleteNoteTemplate, deleteNotebookItem, folderChoices, folderTrail,
  makeNotebookUndo, newNoteDraft, notebookData, notebookFolderNotes, notebookRows, noteExcerpt, noteFromTemplate, restoreNotebookItem,
  restoreRevisionAsCopy, saveFolder, saveNote, saveNotebookPreferences, saveNoteTemplate, trashFolder, undoNotebookChange,
} from './notebook.mjs';
import { clearNoteDraft, NoteEditor, noteLabel, readNoteDrafts } from './NoteEditor.jsx';
import { id, num } from './state.mjs';
import './notebook.css';

const locationLabel = path => path.length ? path.map(item => item.name).join(' / ') : 'الملاحظات';
const dateLabel = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { day: 'numeric', month: 'short', year: 'numeric' });
const revisionLabel = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' });
const placeKey = 'baytna-notebook-place';
const iconClass = 'icon-button notebook-icon';
const emptyFilters = { scope: 'all', subset: 'all', period: 'all', since: '', until: '', exact: false };
const calendarKey = value => [value.getFullYear(), value.getMonth() + 1, value.getDate()].map(part => String(part).padStart(2, '0')).join('-');

function searchDates({ period, since, until }, weekStart) {
  if (period === 'custom') return { since, until };
  if (period !== 'today' && period !== 'week') return {};
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() - weekStart + 7) % 7));
  return { since: calendarKey(period === 'today' ? now : first), until: calendarKey(now) };
}

function savedPlace() {
  try { return JSON.parse(sessionStorage.getItem(placeKey)) ?? {}; } catch { return {}; }
}

function safeFileName(value) {
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\.{2,}/g, ' ').trim().slice(0, 72).replace(/^[ .]+|[ .]+$/g, '') || 'ملاحظة';
}

function folderFiles(state, folder) {
  const paths = new Set();
  const root = folderTrail(state.folders, folder.id).length - 1;
  return notebookFolderNotes(state, folder.id).entries.map(note => {
    const prefix = folderTrail(state.folders, note.folderId).slice(root).map(item => safeFileName(item.name)).join('/');
    const base = `${prefix}/${safeFileName(noteLabel(note))}`;
    let path = `${base}.txt`;
    for (let index = 2; paths.has(path); index += 1) path = `${base} (${index}).txt`;
    paths.add(path);
    return { path, text: note.body };
  });
}

function Highlight({ excerpt }) {
  const { text, start, end } = excerpt;
  if (!Number.isInteger(start) || start < 0 || end <= start) return text;
  return <>{text.slice(0, start)}<mark>{text.slice(start, end)}</mark>{text.slice(end)}</>;
}

function FolderSelect({ options, value, update, recent = [] }) {
  const recentOptions = recent.map(folderId => options.find(({ folder }) => folder.id === folderId)).filter(Boolean);
  const otherOptions = options.filter(option => !recentOptions.includes(option));
  const renderOption = ({ folder, path }) => <option key={folder.id} value={folder.id}>{locationLabel(path)}</option>;
  return <Field label="المجلد"><select value={value ?? ''} onChange={event => update(event.target.value || null)}>
    <option value="">الملاحظات</option>
    {!!recentOptions.length && <optgroup label="مجلدات حديثة">{recentOptions.map(renderOption)}</optgroup>}
    {otherOptions.map(renderOption)}
  </select></Field>;
}

function NotebookForm({ mode, state, item, type, parentId, items, close, commit }) {
  const [name, setName] = useState(mode === 'rename' ? item.name : '');
  const initial = mode === 'move' || mode === 'duplicate' ? type === 'folder' ? item.parentId : item?.folderId ?? parentId : parentId;
  const [destination, setDestination] = useState(initial);
  const [error, setError] = useState('');
  const [newId] = useState(id);
  const choosing = ['move', 'restore', 'duplicate'].includes(mode);
  const title = {
    rename: 'إعادة تسمية المجلد', move: 'نقل إلى مجلد', create: 'مجلد جديد', restore: 'استعادة إلى مجلد',
    duplicate: 'إنشاء نسخة في مجلد', template: 'حفظ قالب',
  }[mode];
  const options = choosing ? folderChoices(state, type === 'folder' && mode === 'move' ? item.id : undefined) : [];
  const currentPath = locationLabel(folderTrail(state.folders, type === 'folder' ? item?.parentId : item?.folderId ?? parentId));
  const button = { move: 'نقل', restore: 'استعادة', duplicate: 'إنشاء نسخة' }[mode] ?? 'حفظ';
  function submit(event) {
    event.preventDefault();
    let operation;
    if (mode === 'restore') operation = current => restoreNotebookItem(current, type, item.id, { folderId: destination });
    else if (mode === 'duplicate') operation = current => changeNote(current, item.id, { type: 'duplicate', id: newId, folderId: destination });
    else if (mode === 'template') operation = current => saveNoteTemplate(current, { id: newId, name, note: item });
    else if (mode === 'move' && items?.length) operation = current => changeNotes(current, items, { type: 'move', folderId: destination });
    else if (mode === 'move' && type === 'note') operation = current => changeNote(current, item.id, { type: 'move', folderId: destination });
    else operation = current => saveFolder(current, { id: item?.id ?? newId, parentId: destination, name: mode === 'move' ? item.name : name });
    try {
      const message = { move: 'تم النقل.', restore: 'تمت الاستعادة.', template: 'حُفظ القالب.', duplicate: 'أُنشئت نسخة من الملاحظة.' }[mode];
      if (commit(operation, message, ['move', 'rename', 'restore', 'duplicate'].includes(mode)) !== false) close();
      else setError('تعذّر حفظ التغيير.');
    } catch (problem) { setError(problem.message); }
  }
  return <Sheet title={title} close={close} onSubmit={submit}
    footer={<button type="submit" className="button button-primary"><ActionIcon action="save" />{button}</button>}>
    <div className="stack">
      {choosing ? <>
        {mode === 'move' && <p className="muted">المكان الحالي <bdi>{currentPath}</bdi></p>}
        <FolderSelect options={options} value={destination} update={setDestination} recent={state.recentFolders} />
      </> : <Field label={mode === 'template' ? 'اسم القالب' : 'اسم المجلد'}>
        <input required maxLength={90} dir="rtl" autoFocus value={name} onChange={event => setName(event.target.value)} />
      </Field>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Sheet>;
}

function LibraryFilters({ filters, update, folder, close }) {
  const field = (key, value) => update({ ...filters, [key]: value });
  return <Sheet title="خيارات البحث" close={close} footer={<button className="button button-primary" onClick={close}>تم</button>}>
    <div className="stack">
      {folder && <Field label="نطاق البحث"><select value={filters.scope} onChange={event => field('scope', event.target.value)}>
        <option value="all">كل الملاحظات</option><option value="folder">هذا المجلد وما بداخله</option>
      </select></Field>}
      <Field label="اعرض"><select value={filters.subset} onChange={event => field('subset', event.target.value)}>
        <option value="all">الكل</option><option value="pinned">المثبتة</option><option value="recent">المعدّلة مؤخرًا</option>
      </select></Field>
      <Field label="آخر تعديل"><select value={filters.period} onChange={event => field('period', event.target.value)}>
        <option value="all">أي وقت</option><option value="today">اليوم</option><option value="week">هذا الأسبوع</option><option value="custom">نطاق مخصّص</option>
      </select></Field>
      {filters.period === 'custom' && <div className="notebook-date-fields">
        <Field label="آخر تعديل من"><input type="date" max={filters.until || undefined} value={filters.since} onChange={event => field('since', event.target.value)} /></Field>
        <Field label="إلى"><input type="date" min={filters.since || undefined} value={filters.until} onChange={event => field('until', event.target.value)} /></Field>
      </div>}
      <label className="check-row"><input type="checkbox" checked={filters.exact} onChange={event => field('exact', event.target.checked)} /> طابق العبارة كاملة</label>
      <button type="button" className="link-button" onClick={() => update(emptyFilters)}>مسح الفلاتر</button>
    </div>
  </Sheet>;
}

function HistorySheet({ note, close, restore }) {
  const [current, setCurrent] = useState(null);
  const versions = note.revisions ?? [];
  return <Sheet title="سجل التعديلات" close={close}
    footer={current && <button className="button button-primary" onClick={() => restore(current.id)}>استعادة كنسخة</button>}>
    {!versions.length ? <p className="muted">لا توجد نسخ سابقة.</p> : current ? <div className="stack">
      <button className="link-button fit" onClick={() => setCurrent(null)}>النسخ السابقة</button>
      {current.title && <strong dir="rtl">{current.title}</strong>}
      <p className="notebook-history-text" dir="rtl">{current.body}</p>
    </div> : <div className="notebook-menu">{[...versions].reverse().map(version => <button key={version.id} className="line-button" type="button" onClick={() => setCurrent(version)}>
      <History size={17} aria-hidden="true" />{revisionLabel.format(version.at)}
    </button>)}</div>}
  </Sheet>;
}

function LinkTaskSheet({ tasks, linked, close, link }) {
  const [query, setQuery] = useState('');
  const filter = query.trim().toLowerCase();
  const choices = tasks.filter(task => !linked.includes(task.id) && task.title.toLowerCase().includes(filter)).slice(0, 50);
  return <Sheet title="ربط بمهمة" close={close}>
    <Field label="ابحث عن مهمة"><input autoFocus type="search" dir="rtl" value={query} onChange={event => setQuery(event.target.value)} /></Field>
    <div className="notebook-menu">{choices.map(task => <button key={task.id} className="line-button" type="button" onClick={() => link(task.id)}>
      <Link size={17} aria-hidden="true" /><bdi>{task.title}</bdi>
    </button>)}</div>
    {!choices.length && <p className="muted">لا توجد مهمة مطابقة.</p>}
  </Sheet>;
}

function dateGroup(value, now) {
  if (!Number.isFinite(value)) return 'ملاحظات أقدم';
  const date = new Date(value);
  if (date.toDateString() === now.toDateString()) return 'اليوم';
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  if (date >= start) return 'هذا الأسبوع';
  return 'ملاحظات أقدم';
}

function noteGroups(entries, { contextual, sort, trash }) {
  if (contextual || sort === 'title' || trash) return [['', entries]];
  const now = new Date();
  const groups = new Map();
  for (const note of entries) {
    const group = note.pinned ? 'المثبتة' : entries.length < 6 ? '' : dateGroup(sort === 'created' ? note.createdAt : note.updatedAt, now);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(note);
  }
  return [...groups];
}

export function Notebook({ state: stored, update, quickCapture, selectedNoteId, tasks = [], onTaskDraft, onShare,
  onOpenTask, onNoteFocusChange, onNoteKeyboardChange, onCaptureSaved, weekStart = 6, headerAddSlot, headerToolsSlot }) {
  const state = notebookData(stored);
  const folders = useMemo(() => activeFolders(state), [state]);
  const [initial] = useState(savedPlace);
  const [folderId, setFolderId] = useState(initial.folderId ?? null);
  const [query, setQuery] = useState(initial.query ?? '');
  const [searching, setSearching] = useState(Boolean(initial.searching ?? initial.query));
  const [filters, setFilters] = useState({ ...emptyFilters, ...initial.filters });
  const [collection, setCollection] = useState(initial.collection ?? 'active');
  const [editor, setEditor] = useState(null);
  const [panel, setPanel] = useState(null);
  const [selection, setSelection] = useState(null);
  const [undo, setUndo] = useState(null);
  const [notice, setNotice] = useState('');
  const [conflicts, setConflicts] = useState([]);
  const scroll = useRef(initial.scroll ?? 0);
  const restoreScroll = useRef(true);
  const priorNotes = useRef([]);
  const backRef = useRef(null);
  const captureSeen = useRef(undefined);
  const selectedSeen = useRef(undefined);
  const focusAfterClose = useRef(null);
  const library = useRef(null);
  const pressing = useRef(null);
  const templateOpened = useRef(false);
  const notePress = useRef(null);
  const noteHeld = useRef(null);
  const path = folderTrail(folders, folderId);
  const folder = path.at(-1);
  const inFolder = folder?.id ?? null;
  const trash = collection === 'trash';
  const archived = collection === 'archived';
  const rootView = !trash && !archived && !path.length;
  const filterActive = filters.subset !== 'all' || filters.period !== 'all' || filters.exact || Boolean(folder && filters.scope === 'folder');
  const { view = 'cards', sort = 'updated' } = state.preferences ?? {};
  const items = notebookRows(state, {
    folderId: inFolder, search: query, trash, archived: archived || undefined, sort,
    scope: archived ? 'all' : searching ? folder ? filters.scope : 'all' : undefined,
    pinned: filters.subset === 'pinned', recent: filters.subset === 'recent', exact: filters.exact, ...searchDates(filters, weekStart),
  });
  const listEmpty = !items.entries.length && !items.folders.length;
  const groups = noteGroups(items.entries, { contextual: Boolean(query.trim() || filterActive || archived), sort, trash });
  const note = editor && (state.entries.find(item => item.id === editor.id) ?? editor);
  const search = query.trim();

  function rememberPlace() {
    const content = document.getElementById('baytna-content');
    scroll.current = content?.scrollTop ?? 0;
    try {
      sessionStorage.setItem(placeKey, JSON.stringify({ folderId: inFolder, query, searching, filters, collection, scroll: scroll.current }));
    } catch { /* Keep the session usable. */ }
  }

  function openEditor(item, related = false, trigger = null) {
    if (!editor) {
      rememberPlace();
      focusAfterClose.current = trigger;
    }
    if (related && editor) priorNotes.current.push(editor.id);
    else priorNotes.current = [];
    setPanel(null);
    setEditor(item);
  }

  function closeEditor(returnToPrior = true) {
    let prior;
    const previous = returnToPrior && priorNotes.current.pop();
    if (previous) prior = state.entries.find(item => item.id === previous && !item.trashedAt);
    if (prior) setEditor(prior);
    else {
      priorNotes.current = [];
      restoreScroll.current = true;
      setEditor(null);
    }
  }

  useLayoutEffect(() => {
    if (editor || !restoreScroll.current) return;
    restoreScroll.current = false;
    const content = document.getElementById('baytna-content');
    if (content) content.scrollTop = scroll.current;
    if (focusAfterClose.current) {
      library.current?.querySelector(`[data-note-id="${CSS.escape(focusAfterClose.current)}"]`)?.focus({ preventScroll: true });
      focusAfterClose.current = null;
    }
  }, [editor]);

  useEffect(() => {
    const content = document.getElementById('baytna-content');
    if (editor || !content) return;
    let frame;
    const trackScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(rememberPlace);
    };
    content.addEventListener('scroll', trackScroll, { passive: true });
    rememberPlace();
    return () => { content.removeEventListener('scroll', trackScroll); cancelAnimationFrame(frame); };
  }, [editor, inFolder, query, searching, filters, collection]);

  useEffect(() => {
    const drafts = readNoteDrafts(state.entries);
    const recoverable = drafts.filter(item => !item.conflict);
    setConflicts(drafts.filter(item => item.conflict));
    if (recoverable.length && update(current => recoverable.reduce((next, item) => saveNote(next, item.draft), current)) !== false) {
      recoverable.forEach(item => clearNoteDraft(item.draft.id));
      if (recoverable.length === 1 && quickCapture == null && !selectedNoteId) {
        openEditor({ ...recoverable[0].draft, resumeDraft: true });
        setNotice('استُعيدت المسوّدة.');
      }
    } else if (recoverable.length) setNotice('تعذّر استرجاع المسوّدة. أعد فتح الملاحظات لتجربة الحفظ مرة أخرى.');
  }, []);

  useEffect(() => {
    const captureId = typeof quickCapture === 'object' ? quickCapture?.id : quickCapture;
    if (captureId == null || captureSeen.current === captureId) return;
    captureSeen.current = captureId;
    const body = typeof quickCapture === 'object' ? quickCapture.text ?? '' : '';
    const title = typeof quickCapture === 'object' ? quickCapture.subject ?? '' : '';
    const stableId = body.trim() || title.trim() ? String(captureId) : id();
    const existing = state.entries.find(item => item.id === stableId);
    const draft = existing ?? { ...newNoteDraft(stableId, inFolder), body, title };
    if (existing || (body.trim() || title.trim()) && update(current => saveNote(current, draft)) !== false) onCaptureSaved?.(captureId);
    openEditor(draft);
  }, [quickCapture]);

  useEffect(() => {
    if (!selectedNoteId || selectedSeen.current === selectedNoteId) return;
    selectedSeen.current = selectedNoteId;
    const item = state.entries.find(entry => entry.id === selectedNoteId && !entry.trashedAt);
    if (item) openEditor(item);
    else setNotice('تعذّر العثور على الملاحظة المرتبطة.');
  }, [selectedNoteId]);

  function goto(next, nextCollection = 'active') {
    setFolderId(next);
    setQuery('');
    setSearching(false);
    setFilters(emptyFilters);
    setNotice('');
    setSelection(null);
    setCollection(nextCollection);
    setPanel(null);
    document.getElementById('baytna-content')?.scrollTo({ top: 0 });
  }

  useEffect(() => {
    function back(event) {
      if (panel) setPanel(null);
      else if (editor && !backRef.current?.()) return;
      else if (editor) { /* The editor handled its own state. */ }
      else if (selection) setSelection(null);
      else if (searching) { setQuery(''); setFilters(emptyFilters); setSearching(false); }
      else if (trash || archived) goto(inFolder);
      else if (folder) goto(folder.parentId);
      else return;
      event.preventDefault();
    }
    window.addEventListener('baytna-back', back);
    return () => window.removeEventListener('baytna-back', back);
  }, [panel, editor, selection, searching, trash, archived, folder, inFolder]);

  useEffect(() => {
    if (!undo && !notice) return;
    const timeout = setTimeout(() => {
      setUndo(null);
      setNotice('');
    }, 7000);
    return () => clearTimeout(timeout);
  }, [undo, notice]);

  function stopPress() {
    clearTimeout(pressing.current?.timer);
    pressing.current = null;
  }

  function stopNoteHold() {
    clearTimeout(noteHeld.current?.timer);
    noteHeld.current = null;
  }

  function openTemplates() {
    stopPress();
    templateOpened.current = false;
    setPanel({ kind: 'templates' });
  }

  useEffect(() => () => { stopPress(); stopNoteHold(); }, []);

  function commit(operation, message = '', undoable = false) {
    let change = null;
    const result = update(current => {
      const before = notebookData(current);
      const after = operation(before);
      if (undoable && before !== after) change = makeNotebookUndo(before, after);
      return after;
    });
    if (result !== false) {
      if (change) setUndo(change);
      setNotice(message);
    } else setNotice('تعذّر حفظ التغيير.');
    return result;
  }

  function saveEditor(draft) {
    const saved = update(current => saveNote(current, draft));
    const capture = typeof quickCapture === 'object' ? quickCapture?.id : undefined;
    if (saved !== false && draft.id === String(capture) && (draft.body.trim() || draft.title.trim())) onCaptureSaved?.(capture);
    return saved;
  }

  function prepareTrash(item, type) {
    if (type === 'folder') return setPanel({ kind: 'confirm', item, type });
    if (commit(current => changeNote(current, item.id, { type: 'trash' }), 'نُقلت الملاحظة إلى المحذوفات.', true) !== false) {
      setPanel(null);
      if (editor?.id === item.id) closeEditor(false);
    }
  }

  function quickRestore(item, type) {
    const destination = type === 'folder' ? item.parentId : item.folderId;
    if (destination && !folders.some(value => value.id === destination)) {
      setPanel({ kind: 'form', mode: 'restore', item, type, parentId: inFolder });
      return;
    }
    commit(current => restoreNotebookItem(current, type, item.id), 'تمت الاستعادة.', true);
    setPanel(null);
  }

  function noteTileActions(item) {
    const menu = () => setPanel({ kind: 'item', item, type: 'note' });
    return {
      ...(!selection && {
        onPointerDown: event => {
          if (!event.isPrimary || event.button !== 0) return;
          stopNoteHold();
          notePress.current = { id: event.pointerId, type: event.pointerType,
            x: event.clientX, y: event.clientY, at: performance.now() };
        },
        onPointerMove: event => {
          const press = notePress.current;
          if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 9) notePress.current = null;
        },
        onPointerCancel: () => { notePress.current = null; },
        onPointerLeave: () => { notePress.current = null; },
        onPointerUp: event => {
          const press = notePress.current;
          notePress.current = null;
          if (press?.id !== event.pointerId || performance.now() - press.at < 500) return;
          noteHeld.current = { id: item.id, timer: setTimeout(() => { stopNoteHold(); menu(); }, 120) };
        },
        onContextMenu: event => {
          event.preventDefault();
          if (event.nativeEvent.pointerType === 'touch' || notePress.current?.type === 'touch') return;
          menu();
        },
      }),
      onClick: event => {
        if (event.detail !== 0 && noteHeld.current?.id === item.id) {
          stopNoteHold();
          menu();
          return;
        }
        if (selection) toggleSelected(item.id);
        else if (trash) menu();
        else openEditor(item, false, item.id);
      },
    };
  }

  function itemOptions(item, type) {
    const command = (label, Icon, run) => ({ label, Icon, run });
    if (item.trashedAt) return [
      command('استعادة', Undo2, () => quickRestore(item, type)),
      command('حذف نهائي', Trash2, () => setPanel({ kind: 'confirm', item, type, permanent: true })),
    ];
    const move = command('نقل', FolderInput, () => setPanel({ kind: 'form', mode: 'move', type, item }));
    const options = type === 'folder'
      ? [command('إعادة تسمية', Pencil, () => setPanel({ kind: 'form', mode: 'rename', type, item, parentId: item.parentId }))]
      : [
        move,
        command(item.pinned ? 'إلغاء التثبيت' : 'تثبيت', item.pinned ? PinOff : Pin, () => {
          commit(current => changeNote(current, item.id, { type: 'pin' }));
          setPanel(null);
        }),
        command(item.archivedAt ? 'إلغاء الأرشفة' : 'أرشفة', Archive, () => {
          if (commit(current => changeNote(current, item.id, { type: 'archive' }), item.archivedAt ? 'أُعيدت الملاحظة إلى الدفتر.' : 'أُرشفت الملاحظة.', true) !== false) {
            setPanel(null);
            if (editor?.id === item.id) closeEditor(false);
          }
        }),
        command('إنشاء نسخة', Copy, () => {
          commit(current => changeNote(current, item.id, { type: 'duplicate', id: id() }), 'أُنشئت نسخة من الملاحظة.', true);
          setPanel(null);
        }),
        ...(folders.length ? [command('إنشاء نسخة في مجلد', FolderInput, () => setPanel({ kind: 'form', mode: 'duplicate', type, item }))] : []),
        ...(item.revisions?.length ? [command('سجل التعديلات', History, () => setPanel({ kind: 'history', item }))] : []),
        ...(tasks.length ? [command('ربط بمهمة', Link, () => setPanel({ kind: 'link-task', item }))] : []),
        command('حفظ كقالب', FileText, () => setPanel({ kind: 'form', mode: 'template', type, item })),
      ];
    return [...options,
      ...(type === 'folder' ? [move] : []),
      ...(type === 'note' || notebookFolderNotes(state, item.id).entries.length
        ? [command('مشاركة وتصدير', Share2, () => setPanel({ kind: 'share', item, type }))] : []),
      command('إلى المحذوفات', Trash2, () => prepareTrash(item, type)),
    ];
  }

  async function share(action) {
    const { item, type } = panel;
    const folder = type === 'folder';
    const title = folder ? item.name : noteLabel(item);
    const text = folder ? '' : item.title ? `${item.title}\n\n${item.body}` : item.body;
    const files = folder ? folderFiles(state, item) : undefined;
    const filename = `${safeFileName(title)}.${folder ? 'zip' : 'txt'}`;
    try {
      if (onShare) {
        const result = await onShare({ action, title, text, filename, mime: folder ? 'application/zip' : 'text/plain', files });
        if (result === false) throw Error();
      } else if (action === 'copy') await navigator.clipboard.writeText(text);
      else if (action === 'share' && navigator.share) await navigator.share({ title, text });
      else if (!folder) {
        const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        const link = Object.assign(document.createElement('a'), { href: url, download: filename });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else throw Error();
      setPanel(null);
      if (action === 'copy') setNotice('نُسخ النص.');
    } catch (problem) {
      if (problem.name !== 'AbortError') setPanel(previous => ({ ...previous, error: 'تعذّر إتمام العملية.' }));
    }
  }

  function toggleSelected(noteId) {
    setSelection(previous => previous.includes(noteId) ? previous.filter(value => value !== noteId) : [...previous, noteId]);
  }

  function batch(action) {
    if (commit(current => changeNotes(current, selection, { type: action, archived: true }),
      action === 'trash' ? 'نُقلت الملاحظات إلى المحذوفات.' : 'أُرشفت الملاحظات.', true) !== false) {
      setSelection(null);
      setPanel(null);
    }
  }

  const linkedTasks = note?.taskLinks?.map(taskId => tasks.find(task => task.id === taskId)).filter(Boolean) ?? [];
  const deletion = panel?.kind === 'confirm' && panel.type === 'folder'
    ? panel.permanent
      ? { folders: state.folders.filter(item => item.trashRootId === panel.item.id), entries: state.entries.filter(item => item.trashRootId === panel.item.id) }
      : notebookFolderNotes(state, panel.item.id)
    : null;
  const controlsAvailable = !note && !selection && !trash;
  const canAdd = controlsAvailable && !archived;
  const add = canAdd && <HeaderAdd label="إضافة ملاحظة" data-help="notes-add"
    onPointerDown={event => {
      stopPress();
      templateOpened.current = false;
      if (!state.templates?.length || event.pointerType === 'mouse') return;
      pressing.current = { x: event.clientX, y: event.clientY, at: performance.now() };
    }} onPointerMove={event => {
      const start = pressing.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) stopPress();
    }} onPointerUp={() => {
      const start = pressing.current;
      if (!start || performance.now() - start.at < 525) return stopPress();
      templateOpened.current = true;
      start.timer = setTimeout(openTemplates, 100);
    }} onPointerCancel={stopPress} onPointerLeave={() => { if (!templateOpened.current) stopPress(); }}
    onClick={event => {
      if (templateOpened.current && event.detail !== 0) openTemplates();
      else openEditor(newNoteDraft(id(), inFolder));
    }} onContextMenu={state.templates?.length ? event => {
      event.preventDefault();
      if (!pressing.current && event.nativeEvent.pointerType !== 'touch') openTemplates();
    } : undefined} />;
  const tools = controlsAvailable && <div className="notebook-top-tools" role="group" aria-label="أدوات الدفتر" data-help="notes-tools">
    <IconButton title={searching ? 'إغلاق البحث' : 'بحث'} className={iconClass} aria-pressed={searching} onClick={() => {
      if (searching) { setQuery(''); setFilters(emptyFilters); }
      setSearching(!searching);
    }}>{searching ? <X size={18} aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}</IconButton>
    {!archived && <IconButton title="خيارات الدفتر" className={iconClass} aria-haspopup="dialog" onClick={() => setPanel({ kind: 'library' })}>
      <MoreHorizontal size={20} aria-hidden="true" />
    </IconButton>}
  </div>;
  const inlineAdd = headerAddSlot === undefined && add;
  const inlineTools = headerToolsSlot === undefined && tools;

  return <>
    {headerAddSlot && add && createPortal(add, headerAddSlot)}
    {headerToolsSlot && tools && createPortal(tools, headerToolsSlot)}
    {note ? <div className="notebook-edit-pane">
      <NoteEditor key={note.id} note={note} folder={folders.find(item => item.id === note.folderId)?.name}
        close={closeEditor} save={saveEditor} backRef={backRef} resumeDraft={editor.resumeDraft}
        notes={state.entries.filter(entry => !entry.trashedAt && entry.id !== note.id)}
        onFocusMode={onNoteFocusChange} onKeyboard={onNoteKeyboardChange}
        onActions={(current, tools) => setPanel({ kind: 'item', item: { ...note, ...current }, type: 'note', tools })}
        onHistory={current => setPanel({ kind: 'history', item: current ?? note })}
        onConvertTask={onTaskDraft ? text => onTaskDraft({ title: text.split('\n')[0].trim(), notes: text.trim(), noteId: note.id }) : undefined}
        onOpenLink={noteId => {
          const target = state.entries.find(item => item.id === noteId && !item.trashedAt);
          if (target) openEditor(target, true);
        }} />
      {Boolean(linkedTasks.length) && <details className="notebook-task-links screen-wide">
        <summary>{`مهام مرتبطة · ${num(linkedTasks.length)}`}</summary>
        {linkedTasks.map(task => <button key={task.id} type="button" className="line-button" onClick={() => onOpenTask?.(task.id)}>
          <Link size={16} aria-hidden="true" /><bdi>{task.title}</bdi>
        </button>)}
      </details>}
    </div> : <section className="notebook screen-wide" aria-label="دفتر الملاحظات" ref={library}>
      {rootView && <h1 className="visually-hidden">الملاحظات</h1>}
      {(inlineAdd || inlineTools) && <div className="notebook-inline-tools">{inlineAdd}{inlineTools}</div>}
      {(selection || !rootView) && <header className="notebook-heading">
        {selection ? <div className="notebook-selection" role="group" aria-label="الملاحظات المحددة">
          <IconButton title="إنهاء التحديد" className={iconClass} onClick={() => setSelection(null)}><X size={19} aria-hidden="true" /></IconButton>
          <strong>{num(selection.length)} محددة</strong>
          <IconButton title="نقل المحددة" className={iconClass} disabled={!selection.length} onClick={() =>
            setPanel({ kind: 'form', mode: 'move', type: 'note', items: selection, parentId: inFolder })}><FolderInput size={19} aria-hidden="true" /></IconButton>
          <IconButton title="أرشفة المحددة" className={iconClass} disabled={!selection.length} onClick={() => batch('archive')}><Archive size={19} aria-hidden="true" /></IconButton>
          <IconButton title="حذف المحددة" className={iconClass} disabled={!selection.length} onClick={() => batch('trash')}><Trash2 size={19} aria-hidden="true" /></IconButton>
        </div> : trash || archived ? <div className="notebook-breadcrumbs">
          <IconButton title="العودة إلى الملاحظات" className={iconClass} onClick={() => goto(inFolder)}><ArrowRight size={19} aria-hidden="true" /></IconButton>
          <h1>{trash ? 'المحذوفات' : 'الأرشيف'}</h1>
        </div> : <nav className="notebook-breadcrumbs" aria-label="مسار المجلد">
          <IconButton title="المجلد السابق" className={iconClass} onClick={() => goto(folder.parentId)}><ArrowRight size={19} aria-hidden="true" /></IconButton>
          <h1 dir="auto" aria-current="page" title={folder.name}>{folder.name}</h1>
          {path.length > 1 && <IconButton title="عرض المجلدات السابقة" className={iconClass} aria-haspopup="dialog" onClick={() => setPanel({ kind: 'path' })}>
            <MoreHorizontal size={19} aria-hidden="true" />
          </IconButton>}
        </nav>}
      </header>}
      {!trash && searching && !selection && <div className="notebook-search" role="search" aria-label="بحث الدفتر">
        <Search size={17} aria-hidden="true" />
        <input type="search" autoFocus aria-label="ابحث في الملاحظات" dir="rtl" placeholder="ابحث في الدفتر" value={query}
          onChange={event => setQuery(event.target.value)} />
        {query && <IconButton title="مسح البحث" className={iconClass} onClick={() => setQuery('')}><X size={15} aria-hidden="true" /></IconButton>}
        <IconButton title="خيارات البحث" className={iconClass} aria-pressed={Boolean(filterActive)} onClick={() => setPanel({ kind: 'filter' })}>
          <SlidersHorizontal size={18} aria-hidden="true" />
        </IconButton>
      </div>}
      {!!conflicts.length && <div className="notebook-recovery">
        <button type="button" className="link-button" onClick={() => setPanel({ kind: 'recover' })}>مسوّدات يمكن استعادتها</button>
      </div>}
      {items.folders.length > 0 && !selection && <div className="notebook-list" aria-label="المجلدات">
        {items.folders.map(item => {
          const containing = search && folderTrail(folders, item.parentId);
          const count = state.entries.filter(entry => !entry.archivedAt && !entry.trashedAt && entry.folderId === item.id).length;
          const detail = trash && item.trashedAt ? dateLabel.format(item.trashedAt) :
            containing?.length ? locationLabel(containing) : count ? `${num(count)} ملاحظة` : '';
          const Icon = item.trashedAt ? Trash2 : Folder;
          return <article className="notebook-row notebook-folder" key={item.id}>
            <button type="button" className="notebook-row-open" aria-label={item.name}
              onClick={() => trash ? setPanel({ kind: 'item', item, type: 'folder' }) : goto(item.id)}>
              <span className="notebook-folder-icon"><Icon size={17} aria-hidden="true" /></span>
              <span className="notebook-row-text"><strong dir="auto">{search ? <Highlight excerpt={noteExcerpt({ body: item.name }, search, 90, { exact: filters.exact })} /> : item.name}</strong>
                {detail && <small dir="auto">{detail}</small>}
              </span>
            </button>
            <IconButton title={trash ? `استعادة المجلد ${item.name}` : `خيارات المجلد ${item.name}`} className={iconClass}
              onClick={() => trash ? quickRestore(item, 'folder') : setPanel({ kind: 'item', item, type: 'folder' })}>
              {trash ? <Undo2 size={18} aria-hidden="true" /> : <MoreHorizontal size={18} aria-hidden="true" />}
            </IconButton>
          </article>;
        })}
      </div>}
      {groups.filter(([, entries]) => entries.length).map(([group, entries]) => <section key={group} className="notebook-group" aria-label={group || 'معاينات الملاحظات'}>
        {group && <h2>{group}</h2>}
        <div className={`notebook-grid${view === 'list' ? ' notebook-grid-list' : ''}`}>
          {entries.map(item => {
            const title = noteLabel(item);
            const chosen = selection?.includes(item.id);
            const containing = search && folderTrail(folders, item.folderId);
            const date = trash ? item.trashedAt : item.updatedAt;
            const body = item.body.trim();
            const lineBreak = body.indexOf('\n');
            const preview = search ? noteExcerpt(item, search, 420, { exact: filters.exact }) : {
              text: (item.title ? body : lineBreak < 0 ? '' : body.slice(lineBreak + 1)).slice(0, 420),
            };
            const detail = containing?.length ? locationLabel(containing) : Number.isFinite(date) ? dateLabel.format(date) : '';
            const Icon = selection ? chosen ? Check : FileText : item.pinned ? Pin : null;
            const matchedTitle = search ? noteExcerpt({ body: title }, search, 90, { exact: filters.exact }) : { text: title };
            return <article className="notebook-tile" key={item.id} data-selected={chosen || undefined}>
              <button type="button" className={`notebook-tile-open${selection ? ' notebook-select-open' : ''}`}
                aria-label={item.pinned ? `${title}، مثبّتة` : title} aria-pressed={selection ? chosen : undefined} data-note-id={item.id}
                {...noteTileActions(item)}>
                <span className="notebook-tile-title">{Icon && <Icon size={15} aria-hidden="true" />}<strong dir="rtl"><Highlight excerpt={matchedTitle} /></strong></span>
                {preview.text && <span className="notebook-tile-preview" dir="rtl"><Highlight excerpt={preview} /></span>}
                {detail && <small className="notebook-tile-folder" dir="auto">{detail}</small>}
              </button>
              {!selection && <IconButton title={trash ? `استعادة ملاحظة ${title}` : `خيارات الملاحظة ${title}`} className={iconClass}
                onClick={() => trash ? quickRestore(item, 'note') : setPanel({ kind: 'item', item, type: 'note' })}>
                {trash ? <Undo2 size={18} aria-hidden="true" /> : <MoreHorizontal size={18} aria-hidden="true" />}
              </IconButton>}
            </article>;
          })}
        </div>
      </section>)}
      {listEmpty && <div className="notebook-empty">
        <p className="muted">{trash ? 'المحذوفات فارغة' : search || filterActive ? 'لا نتائج للبحث' : archived ? 'لا توجد ملاحظات مؤرشفة' : 'لا توجد ملاحظات هنا'}</p>
        {Boolean(search || filterActive) && <button className="link-button" type="button" onClick={() => { setQuery(''); setFilters(emptyFilters); }}>مسح البحث</button>}
      </div>}
    </section>}
    {(notice || undo) && <aside className="notebook-notice" aria-label="نتيجة الإجراء">
      <span role="status">{notice}</span>
      {undo && <button type="button" className="link-button" onClick={() => {
        try {
          if (commit(current => undoNotebookChange(current, undo), 'تم التراجع.') !== false) setUndo(null);
        } catch (problem) { setNotice(problem.message); setUndo(null); }
      }}>تراجع</button>}
      <IconButton title="إغلاق الرسالة" className={iconClass} onClick={() => { setNotice(''); setUndo(null); }}><X size={16} aria-hidden="true" /></IconButton>
    </aside>}
    {panel?.kind === 'library' && <Sheet title="خيارات الدفتر" close={() => setPanel(null)}>
      <div className="notebook-menu">
        <button className="line-button" type="button" onClick={() => setPanel({ kind: 'form', mode: 'create', parentId: inFolder })}><FolderPlus size={18} aria-hidden="true" />مجلد جديد</button>
        {path.length > 1 && <button className="line-button" type="button" onClick={() => setPanel({ kind: 'path' })}><Folder size={18} aria-hidden="true" />مسار المجلد</button>}
        {!!(state.templates ?? []).length && <button className="line-button" type="button" onClick={() => setPanel({ kind: 'templates' })}><FileText size={18} aria-hidden="true" />ملاحظة من قالب</button>}
        {!!items.entries.length && <button className="line-button" type="button" onClick={() => { setPanel(null); setSelection([]); }}>
          <ListChecks size={18} aria-hidden="true" />تحديد الملاحظات
        </button>}
        <button className="line-button" type="button" onClick={() => goto(inFolder, 'archived')}><Archive size={18} aria-hidden="true" />الأرشيف</button>
        <button className="line-button" type="button" onClick={() => goto(inFolder, 'trash')}><Trash2 size={18} aria-hidden="true" />المحذوفات</button>
        <button className="line-button" type="button" onClick={() => {
          commit(current => saveNotebookPreferences(current, { view: view === 'list' ? 'cards' : 'list' }));
          setPanel(null);
        }}>{view === 'list' ? <LayoutGrid size={18} aria-hidden="true" /> : <List size={18} aria-hidden="true" />}{view === 'list' ? 'عرض البطاقات' : 'عرض القائمة'}</button>
        <Field label="ترتيب الملاحظات"><select value={sort} onChange={event => commit(current => saveNotebookPreferences(current, { sort: event.target.value }))}>
          <option value="updated">آخر تعديل</option><option value="created">الأحدث إنشاءً</option><option value="title">العنوان</option>
        </select></Field>
      </div>
    </Sheet>}
    {panel?.kind === 'path' && <Sheet title="مسار المجلد" close={() => setPanel(null)}>
      <div className="notebook-menu">
        <button className="line-button" type="button" onClick={() => goto(null)}>الملاحظات</button>
        {path.map(item => <button className="line-button" type="button" key={item.id} onClick={() => goto(item.id)}><bdi>{item.name}</bdi></button>)}
      </div>
    </Sheet>}
    {panel?.kind === 'item' && <Sheet title={panel.type === 'folder' ? panel.item.name : noteLabel(panel.item)} close={() => setPanel(null)}>
      <div className="notebook-menu">{[
        ...(panel.tools ?? []).map(([label, Icon, run]) => ({ label, Icon, run: () => { setPanel(null); run(); } })),
        ...itemOptions(panel.item, panel.type),
      ].map(({ label, Icon, run }) => <button key={label} className="line-button" type="button" onClick={run}>
        <Icon size={18} aria-hidden="true" />{label}
      </button>)}</div>
    </Sheet>}
    {panel?.kind === 'form' && <NotebookForm key={panel.mode} {...panel} state={state}
      commit={commit} close={() => { setPanel(null); if (panel.items) setSelection(null); }} />}
    {panel?.kind === 'filter' && <LibraryFilters filters={filters} update={setFilters} folder={folder} close={() => setPanel(null)} />}
    {panel?.kind === 'history' && <HistorySheet note={panel.item} close={() => setPanel(null)} restore={revisionId => {
      if (commit(current => restoreRevisionAsCopy(current, panel.item.id, revisionId, id()), 'استُعيدت النسخة في الدفتر.') !== false) setPanel(null);
    }} />}
    {panel?.kind === 'link-task' && <LinkTaskSheet tasks={tasks} linked={panel.item.taskLinks ?? []} close={() => setPanel(null)} link={taskId => {
      if (commit(current => changeNote(current, panel.item.id, { type: 'link-task', taskId }), 'رُبطت الملاحظة بالمهمة.') !== false) setPanel(null);
    }} />}
    {panel?.kind === 'share' && <Sheet title="مشاركة وتصدير" close={() => setPanel(null)}>
      <div className="notebook-menu">
        {panel.type === 'note' && <>
          <button className="line-button" type="button" onClick={() => void share('copy')}><Clipboard size={18} aria-hidden="true" />نسخ النص</button>
          <button className="line-button" type="button" onClick={() => void share('share')}><Share2 size={18} aria-hidden="true" />مشاركة النص</button>
        </>}
        <button className="line-button" type="button" onClick={() => void share('export')}><ActionIcon action="install" />{panel.type === 'folder' ? 'حفظ المجلد كملف ZIP' : 'حفظ كملف نصي'}</button>
        {panel.error && <p className="error" role="alert">{panel.error}</p>}
      </div>
    </Sheet>}
    {panel?.kind === 'templates' && <Sheet title="ملاحظة من قالب" close={() => setPanel(null)}>
      <div className="notebook-menu">
        {(state.templates ?? []).map(template => <div className="notebook-template-row" key={template.id}>
          <button className="line-button" type="button" onClick={() => openEditor(noteFromTemplate(template, id(), inFolder))}><bdi>{template.name}</bdi></button>
          <IconButton title={`حذف قالب ${template.name}`} className={iconClass}
            onClick={() => commit(current => deleteNoteTemplate(current, template.id), 'حُذف القالب.', true)}><Trash2 size={16} aria-hidden="true" /></IconButton>
        </div>)}
      </div>
    </Sheet>}
    {panel?.kind === 'recover' && <Sheet title="مسوّدات محفوظة" close={() => setPanel(null)}>
      <div className="notebook-menu">
        {conflicts.map(({ draft }) => <button type="button" className="line-button" key={draft.id} onClick={() => {
          const copy = { ...draft, id: id() };
          if (update(current => saveNote(current, copy)) !== false) {
            clearNoteDraft(draft.id);
            setConflicts(previous => previous.filter(item => item.draft.id !== draft.id));
            openEditor(copy);
          } else setNotice('تعذّر حفظ المسوّدة.');
        }}><Undo2 size={18} aria-hidden="true" /><bdi>{noteLabel(draft)}</bdi><small>استعادة كنسخة</small></button>)}
      </div>
    </Sheet>}
    {panel?.kind === 'confirm' && <Sheet title={panel.permanent ? 'تأكيد الحذف النهائي' : 'نقل المجلد إلى المحذوفات'} close={() => setPanel(null)}
      footer={<button type="button" className="button button-danger" onClick={() => {
        const { type, item, permanent } = panel;
        const operation = permanent ? current => deleteNotebookItem(current, type, item.id) : current => trashFolder(current, item.id);
        if (commit(operation, permanent ? 'تم الحذف.' : 'نُقل المجلد ومحتوياته إلى المحذوفات.', !permanent) !== false) setPanel(null);
      }}><Trash2 size={17} aria-hidden="true" />{panel.permanent ? 'حذف نهائي' : 'نقل إلى المحذوفات'}</button>}>
      <div className="stack">
        <strong dir="auto">{panel.type === 'folder' ? panel.item.name : noteLabel(panel.item)}</strong>
        {deletion && <p className="muted">{num(deletion.entries.length)} ملاحظة
          {deletion.folders.length > 1 && ` · ${num(deletion.folders.length - 1)} مجلد فرعي`}</p>}
      </div>
    </Sheet>}
  </>;
}
