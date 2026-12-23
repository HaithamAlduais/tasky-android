/*! Editor adapted from Ink Notebook. See /licenses/ink.txt. */
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft, ArrowRight, Bold, CheckSquare, ChevronLeft, ChevronRight, ClipboardList,
  Eraser, Focus, Heading1, Highlighter, Italic, Link2, List, ListOrdered, ListTodo, MoreHorizontal, Pencil, Redo2,
  Search, TextCursorInput, Underline, Undo2,
} from 'lucide-react';
import { ActionIcon, Field, IconButton, Sheet } from './components.jsx';
import { inkTextKey, titleOf } from './ink-notebook.mjs';
import './note-editor.css';

const draftKey = 'baytna-notebook-draft:';
const emptyFormat = { version: 1, paragraphs: [], marks: [] };
const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
const noSelection = { start: 0, end: 0, scrollTop: 0 };
const markKinds = new Set(['bold', 'italic', 'underline', 'highlight', 'link']);

export const noteLabel = titleOf;

function getFormat(value) {
  return value?.version === 1
    ? { ...emptyFormat, paragraphs: Array.isArray(value.paragraphs) ? value.paragraphs : [], marks: Array.isArray(value.marks) ? value.marks : [],
      ...(value.lineSpacing === 'wide' && { lineSpacing: 'wide' }) }
    : emptyFormat;
}

function fingerprint(note) {
  if (!note) return null;
  const source = JSON.stringify([String(note.title ?? '').trim(), note.body, getFormat(note.format)]);
  let left = 2166136261;
  let right = 2246822507;
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index);
    left = Math.imul(left ^ code, 16777619);
    right = Math.imul(right ^ code, 3266489917);
  }
  return [source.length, left, right].join(':');
}

function payload(note) {
  return { id: note.id, title: note.title, body: note.body, folderId: note.folderId, format: getFormat(note.format), cursor: note.cursor };
}

function storeDraft(note, base) {
  const value = JSON.stringify({ draft: payload(note), base, stagedAt: Date.now() });
  try {
    if (globalThis.BaytnaAndroid?.writeNotebookDraft?.(note.id, value)) {
      try { localStorage.removeItem(draftKey + note.id); } catch { /* Native draft is already committed. */ }
      return true;
    }
  } catch { /* Fall back to storage available in this WebView. */ }
  try { localStorage.setItem(draftKey + note.id, value); return true; } catch { return false; }
}

export function clearNoteDraft(id) {
  try { globalThis.BaytnaAndroid?.clearNotebookDraft?.(id); } catch { /* Clean up the browser copy independently. */ }
  try { localStorage.removeItem(draftKey + id); } catch { /* Storage can be unavailable. */ }
}

function storedDrafts(onlyId) {
  const records = new Map();
  function adopt(value) {
    const item = value?.draft;
    if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.body !== 'string' ||
        !Number.isFinite(value.stagedAt) || !(value.base == null || typeof value.base === 'string') ||
        (onlyId && item.id !== onlyId)) return;
    const previous = records.get(item.id);
    if (!previous || previous.stagedAt <= value.stagedAt) records.set(item.id, value);
  }
  try {
    const value = JSON.parse(globalThis.BaytnaAndroid?.readNotebookDrafts?.() || '[]');
    if (Array.isArray(value)) for (const record of value) adopt(record);
  } catch { /* Local backup may still be available. */ }
  try {
    const keys = onlyId ? [draftKey + onlyId] : Object.keys(localStorage).filter(key => key.startsWith(draftKey));
    for (const key of keys) {
      try {
        const value = JSON.parse(localStorage.getItem(key));
        if (value?.draft?.id === key.slice(draftKey.length)) adopt(value);
      } catch { /* One malformed record should not hide the others. */ }
    }
  } catch { /* Stored notes remain available. */ }
  return [...records.values()].sort((a, b) => b.stagedAt - a.stagedAt);
}

export function readNoteDrafts(entries = []) {
  const notes = new Map(entries.map(note => [note.id, note]));
  return storedDrafts().flatMap(record => {
    const saved = notes.get(record.draft.id);
    const signature = fingerprint(saved);
    if (signature === fingerprint(record.draft)) {
      clearNoteDraft(record.draft.id);
      return [];
    }
    return [{ draft: record.draft, conflict: Boolean(saved?.trashedAt || record.base !== signature) }];
  });
}

function cursorAt(node, surface) {
  return { start: node.selectionStart, end: node.selectionEnd, scrollTop: surface?.scrollTop ?? 0 };
}

function scrollSurface(node) {
  const sheetBody = node?.closest('.sheet-body');
  if (sheetBody) return sheetBody;
  const pane = node?.closest('#baytna-content');
  return pane && /auto|scroll/.test(getComputedStyle(pane).overflowY) ? pane : document.scrollingElement;
}

function selectionFor(text, cursor) {
  const start = Math.min(text.length, Math.max(0, Number(cursor?.start) || 0));
  return { start, end: Math.min(text.length, Math.max(start, Number(cursor?.end) || start)), scrollTop: Number(cursor?.scrollTop) || 0 };
}

function paragraphStarts(body) {
  let offset = 0;
  return body.split('\n').map(text => {
    const start = offset;
    offset += text.length + 1;
    return { text, start, end: offset - 1 };
  });
}

function selectedLines(body, cursor) {
  const start = body.slice(0, cursor.start).lastIndexOf('\n') + 1;
  const last = cursor.end > cursor.start && body[cursor.end - 1] === '\n' ? cursor.end - 1 : cursor.end;
  const boundary = body.indexOf('\n', last);
  return { start, end: boundary < 0 ? body.length : boundary };
}

function changeFormat(format, before, after, from, to, added) {
  if (before === after || !format.paragraphs.length && !format.marks.length) return format;
  const delta = added - (to - from);
  const map = (index, affinity) => {
    if (index < from || index === from && affinity === 'start') return index;
    if (index >= to) return index + delta;
    return affinity === 'start' ? from : from + added;
  };
  const paragraphs = new Map();
  const insertedBreak = after.lastIndexOf('\n', from + added - 1);
  for (const paragraph of format.paragraphs) {
    const offset = from === to && paragraph.offset === from && insertedBreak >= from
      ? insertedBreak + 1 : map(paragraph.offset, 'start');
    const line = after.slice(0, offset).lastIndexOf('\n') + 1;
    if (!paragraphs.has(line)) paragraphs.set(line, { ...paragraph, offset: line });
  }
  const marks = format.marks.map(mark => ({ ...mark, start: map(mark.start, 'start'), end: map(mark.end, 'end') }))
    .filter(mark => mark.start < mark.end);
  return { ...format, paragraphs: [...paragraphs.values()], marks };
}

// Ink formatting commands work on text ranges. Adjacent ranges stay one mark
// when a formatting choice remains active while the user types.
function setRangeMark(marks, kind, range, enabled, target) {
  const remaining = marks.flatMap(mark => {
    if (mark.kind !== kind || mark.end <= range.start || mark.start >= range.end) return [mark];
    const parts = [];
    if (mark.start < range.start) parts.push({ ...mark, end: range.start });
    if (mark.end > range.end) parts.push({ ...mark, start: range.end });
    return parts;
  });
  if (!enabled) return remaining;
  const joined = { start: range.start, end: range.end, kind, ...(target && { target }) };
  return [...remaining.filter(mark => {
    if (mark.kind !== kind || mark.target !== target || (mark.end !== joined.start && mark.start !== joined.end)) return true;
    joined.start = Math.min(mark.start, joined.start);
    joined.end = Math.max(mark.end, joined.end);
    return false;
  }), joined];
}

function diffBody(before, after) {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) from += 1;
  let tail = 0;
  while (tail < before.length - from && tail < after.length - from && before[before.length - tail - 1] === after[after.length - tail - 1]) tail += 1;
  return [from, before.length - tail, after.length - tail - from];
}

function matchRanges(body, query) {
  const needle = inkTextKey(query.trim());
  if (!needle) return [];
  const chars = [];
  const locations = [];
  let offset = 0;
  for (const char of body) {
    const folded = inkTextKey(char);
    chars.push(folded);
    for (let index = 0; index < folded.length; index += 1) locations.push({ start: offset, end: offset + char.length });
    offset += char.length;
  }
  const source = chars.join('');
  const ranges = [];
  for (let index = source.indexOf(needle); index >= 0; index = source.indexOf(needle, index + needle.length)) {
    ranges.push({ start: locations[index].start, end: locations[index + needle.length - 1].end });
  }
  return ranges;
}

function excerpt(text, row, marks, matches, activeMatch, key, openLink, paint = false) {
  const local = marks.filter(mark => markKinds.has(mark.kind) && mark.start < row.end && mark.end > row.start);
  const results = matches.filter(mark => mark.start < row.end && mark.end > row.start);
  const ends = new Set([row.start, row.end]);
  for (const item of [...local, ...results]) {
    ends.add(Math.max(row.start, item.start));
    ends.add(Math.min(row.end, item.end));
  }
  const boundaries = [...ends].sort((a, b) => a - b);
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1];
    const styling = local.filter(mark => mark.start <= start && mark.end >= end);
    const value = text.slice(start, end);
    if (paint) return <span key={start} data-note-mark={styling.map(mark => mark.kind).join(' ') || undefined}>{value}</span>;
    const found = results.find(match => match.start <= start && match.end >= end);
    const link = styling.find(mark => mark.kind === 'link' && mark.target && openLink);
    const highlight = styling.some(mark => mark.kind === 'highlight');
    let content = value;
    if (styling.some(mark => mark.kind === 'bold')) content = <strong>{content}</strong>;
    if (styling.some(mark => mark.kind === 'italic')) content = <em>{content}</em>;
    if (styling.some(mark => mark.kind === 'underline')) content = <u>{content}</u>;
    const cluster = highlight || found
      ? <mark className={found === activeMatch && found ? 'note-current-match' : undefined}>{content}</mark>
      : content;
    return link
      ? <button type="button" className="note-inline-link" key={start} onClick={event => { event.stopPropagation(); openLink(link.target); }}>{cluster}</button>
      : <span key={start} id={found === activeMatch && found && start === found.start ? key : undefined}>{cluster}</span>;
  });
}

function NotePaint({ body, rows, format }) {
  const headings = new Set(format.paragraphs.filter(row => row.kind === 'heading').map(row => row.offset));
  return <div className="note-editor-ink" aria-hidden="true" dir="rtl">
    {rows.map((row, index) => <Fragment key={row.start}>
      {index > 0 && '\n'}
      <span data-note-mark={headings.has(row.start) ? 'heading' : undefined}>
        {excerpt(body, row, format.marks, [], undefined, undefined, undefined, true)}
      </span>
    </Fragment>)}
    {body.endsWith('\n') && '\u200b'}
  </div>;
}

function checklistMarker(line) {
  return /^([\t ]*)(☐|☑|\[ \]|\[[xX]\])([\t ]+)/.exec(line);
}

function NoteReader({ draft, format, activate, link, toggle, rows, matches, activeMatch, matchId }) {
  const meta = new Map(format.paragraphs.map(row => [row.offset, row]));
  return <div className="note-reader" dir="rtl" role="region" tabIndex={0} aria-label="نص الملاحظة، اضغط للتحرير"
    onClick={activate} onKeyDown={event => {
      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); activate(); }
    }}>
    {rows.map(row => {
      const style = meta.get(row.start);
      const dir = style?.dir === 'ltr' ? 'ltr' : 'rtl';
      const checklist = checklistMarker(row.text);
      const Group = style?.kind === 'heading' ? 'h2' : 'p';
      const shown = checklist ? { start: row.start + checklist[0].length, end: row.end } : row;
      const checked = Boolean(checklist && !['☐', '[ ]'].includes(checklist[2]));
      const line = excerpt(draft.body, shown, format.marks, matches, activeMatch, matchId, link);
      return <Group className={checklist ? 'note-reader-task' : undefined} dir={dir} key={row.start} data-note-offset={row.start}>
        {checklist && <button type="button" className="note-checkbox" role="checkbox" aria-checked={checked}
          aria-label={row.text.slice(checklist[0].length).trim().slice(0, 100) || 'عنصر تحقق'} onClick={event => {
            event.stopPropagation();
            const prefix = checklist[2];
            const next = prefix.startsWith('[') ? checked ? '[ ]' : '[x]' : checked ? '☐' : '☑';
            toggle(row.start + checklist[1].length, prefix.length, next);
          }}>{checked ? '✓' : ''}</button>}
        {line.length ? <span>{line}</span> : <br />}
      </Group>;
    })}
  </div>;
}

// Ink f0fce3a0706d08bbfe946f2eb4d371fd40199c60, index.html editor(), bind()
// and openSlash()/runSlash(). The contextual commands write plaintext and
// range metadata through Baytna's local profile.
const selectionTools = [
  ['bold', 'خط عريض', Bold], ['italic', 'خط مائل', Italic], ['underline', 'تسطير', Underline], ['highlight', 'تظليل النص', Highlighter],
  ['formatBlock', 'اجعل الفقرة عنوانًا', Heading1], ['insertUnorderedList', 'قائمة نقطية', List],
  ['insertOrderedList', 'قائمة مرقّمة', ListOrdered], ['task', 'قائمة تحقق', CheckSquare],
];

function readInitial(note) {
  const pending = storedDrafts(note.id)[0];
  const current = fingerprint(note);
  if (!pending || pending.base !== (note.createdAt == null && !note.title && !note.body ? null : current) ||
      current === fingerprint(pending.draft) || note.trashedAt) return note;
  return { ...note, ...pending.draft };
}

export function NoteEditor({ note, folder, close, save, onActions, onHistory, onConvertTask, onOpenLink, notes = [],
  backRef, onFocusMode, onKeyboard, resumeDraft = false, embedded = false }) {
  const [draft, setDraft] = useState(() => readInitial(note));
  const [editing, setEditing] = useState(() => resumeDraft || !note.createdAt || draft !== note);
  const [status, setStatus] = useState(draft === note ? 'saved' : 'pending');
  const [focus, setFocus] = useState(false);
  const [mode, setMode] = useState(null);
  const [find, setFind] = useState(false);
  const [query, setQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [selection, setSelection] = useState(() => selectionFor(draft.body, draft.cursor));
  const [formatNotice, setFormatNotice] = useState('');
  const [composing, setComposing] = useState(false);
  const [linkQuery, setLinkQuery] = useState('');
  const [paragraphText, setParagraphText] = useState('');
  const latest = useRef(draft);
  const written = useRef(note);
  const base = useRef(note.createdAt != null ? fingerprint(note) : null);
  const timer = useRef(null);
  const body = useRef(null);
  const ink = useRef(null);
  const section = useRef(null);
  const findField = useRef(null);
  const sheetSelection = useRef(null);
  const typingMarks = useRef(null);
  const caret = useRef(selectionFor(draft.body, draft.cursor));
  const initialized = useRef(false);
  const wantFocus = useRef(!resumeDraft && (!note.createdAt || draft !== note));
  const keyboardOpen = useRef(false);
  const history = useRef({ past: [], future: [], key: '', at: 0 });
  const callbacks = useRef({ save, onFocusMode, onKeyboard });
  callbacks.current = { save, onFocusMode, onKeyboard };
  const matchId = useId();
  const format = getFormat(draft.format);
  const styled = !composing && Boolean(format.marks.length || format.paragraphs.some(row => row.kind === 'heading'));
  const rows = useMemo(() => paragraphStarts(draft.body), [draft.body]);
  const matches = useMemo(() => find ? matchRanges(draft.body, query) : [], [draft.body, find, query]);
  const activeMatch = matches[Math.min(matchIndex, Math.max(0, matches.length - 1))];

  function write(report = true, remember = true) {
    clearTimeout(timer.current);
    if (remember) storeCursor();
    if (written.current === latest.current) return true;
    let saved = false;
    try { saved = callbacks.current.save(payload(latest.current)) !== false; } catch { /* The staged draft survives. */ }
    if (saved) {
      written.current = latest.current;
      base.current = fingerprint(latest.current);
      clearNoteDraft(latest.current.id);
    }
    if (report) setStatus(saved ? 'saved' : 'error');
    return saved;
  }

  function storeCursor() {
    if (!initialized.current) return;
    const surface = section.current && scrollSurface(section.current);
    const position = body.current
      ? cursorAt(body.current, surface)
      : { ...caret.current, scrollTop: surface?.scrollTop ?? caret.current.scrollTop };
    caret.current = position;
    if (position.start === latest.current.cursor?.start && position.end === latest.current.cursor?.end &&
        position.scrollTop === latest.current.cursor?.scrollTop) return;
    if (!latest.current.createdAt && !latest.current.title.trim() && !latest.current.body.trim()) return;
    latest.current = { ...latest.current, cursor: position };
  }

  useEffect(() => {
    const flush = () => write(false);
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    if (latest.current !== written.current) timer.current = setTimeout(() => write(), 0);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
      flush();
      callbacks.current.onFocusMode?.(false);
      callbacks.current.onKeyboard?.(false);
    };
  }, []);

  useEffect(() => {
    const surface = scrollSurface(section.current);
    const target = surface === document.scrollingElement ? window : surface;
    const remember = () => { caret.current.scrollTop = surface?.scrollTop ?? 0; };
    target?.addEventListener('scroll', remember, { passive: true });
    return () => target?.removeEventListener('scroll', remember);
  }, []);

  useLayoutEffect(() => {
    if (editing && body.current) {
      const cursor = selectionFor(latest.current.body, caret.current);
      body.current.setSelectionRange(cursor.start, cursor.end);
      if (wantFocus.current) body.current.focus({ preventScroll: true });
    }
    if (!initialized.current) {
      const cursor = caret.current;
      const surface = scrollSurface(section.current);
      if (surface) surface.scrollTop = cursor.scrollTop;
      initialized.current = true;
    }
    wantFocus.current = false;
  }, [editing]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let fullHeight = viewport.height;
    const update = () => {
      const typing = section.current?.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
      if (!typing) fullHeight = viewport.height;
      else fullHeight = Math.max(fullHeight, viewport.height);
      const next = Boolean(typing && fullHeight - viewport.height > 100 && viewport.scale < 1.1);
      if (keyboardOpen.current === next) return;
      keyboardOpen.current = next;
      callbacks.current.onKeyboard?.(next);
    };
    viewport.addEventListener('resize', update);
    section.current?.addEventListener('focusin', update);
    section.current?.addEventListener('focusout', update);
    const node = section.current;
    return () => {
      viewport.removeEventListener('resize', update);
      node?.removeEventListener('focusin', update);
      node?.removeEventListener('focusout', update);
    };
  }, []);

  function revise(fields, key = '', schedule = true) {
    const before = latest.current;
    const past = history.current.past;
    const now = Date.now();
    if (key !== history.current.key || !key || now - history.current.at > 750 || !past.length) past.push(payload(before));
    if (past.length > 30) past.shift();
    history.current.future = [];
    history.current.key = key;
    history.current.at = now;
    replace(fields, schedule);
  }

  function replace(fields, schedule = true) {
    const next = { ...latest.current, ...fields };
    const staged = storeDraft(next, base.current);
    latest.current = next;
    setDraft(next);
    setStatus('pending');
    clearTimeout(timer.current);
    if (!staged || !schedule) write(true, false);
    else timer.current = setTimeout(() => write(), 275);
  }

  function changeText(next, cursor, key = '') {
    const before = latest.current.body;
    const [from, to, added] = diffBody(before, next);
    let nextFormat = changeFormat(getFormat(latest.current.format), before, next, from, to, added);
    const intent = typingMarks.current;
    if (intent && from <= intent.offset && to >= intent.offset) {
      let marks = nextFormat.marks;
      if (added) {
        const range = { start: from, end: from + added };
        for (const [kind, enabled] of Object.entries(intent.marks)) marks = setRangeMark(marks, kind, range, enabled);
      }
      nextFormat = { ...nextFormat, marks };
      typingMarks.current = { ...intent, offset: cursor.end };
    }
    revise({ body: next, format: nextFormat, cursor }, key);
  }

  function resumeAt(cursor, fromReading = false) {
    caret.current = selectionFor(latest.current.body, cursor);
    setSelection(caret.current);
    if (fromReading && !editing) {
      wantFocus.current = true;
      setEditing(true);
      return;
    }
    requestAnimationFrame(() => {
      if (!body.current) return;
      body.current.focus({ preventScroll: true });
      body.current.setSelectionRange(caret.current.start, caret.current.end);
    });
  }

  function replaceText(from, to, text, nextCaret = from + text.length, refocus = true) {
    const previous = latest.current;
    const next = previous.body.slice(0, from) + text + previous.body.slice(to);
    const cursor = { start: nextCaret, end: nextCaret, scrollTop: scrollSurface(section.current)?.scrollTop ?? 0 };
    const style = changeFormat(getFormat(previous.format), previous.body, next, from, to, text.length);
    revise({ body: next, format: style, cursor });
    if (refocus) resumeAt(cursor);
  }

  function undo(direction) {
    const stack = history.current;
    const from = direction < 0 ? stack.past : stack.future;
    const to = direction < 0 ? stack.future : stack.past;
    const previous = from.pop();
    if (!previous) return;
    to.push(payload(latest.current));
    stack.key = '';
    typingMarks.current = null;
    replace(previous);
    resumeAt(previous.cursor ?? noSelection);
  }

  function continueList(event) {
    const node = body.current;
    if (!node || node.selectionStart !== node.selectionEnd || event.isComposing || event.nativeEvent?.isComposing) return;
    const { start, end } = selectedLines(node.value, cursorAt(node, scrollSurface(section.current)));
    if (end !== node.selectionEnd) return;
    const line = node.value.slice(start, end);
    const kind = /^([\t ]*)([•*-]|[0-9٠-٩]+[.)]|☐|☑|\[ \]|\[[xX]\])([\t ]+)(.*)$/.exec(line);
    if (!kind) return;
    event.preventDefault();
    if (!kind[4].trim()) { replaceText(start, end, ''); return; }
    let next = kind[2];
    if (/^[0-9٠-٩]/.test(next)) {
      const first = next.slice(0, -1);
      const incremented = String(Number(inkTextKey(first)) + 1);
      next = (/[٠-٩]/.test(first) ? incremented.replace(/\d/g, value => arabicDigits[Number(value)]) : incremented) + next.at(-1);
    } else if (next === '☑') next = '☐';
    else if (next.toLowerCase() === '[x]') next = '[ ]';
    replaceText(end, end, '\n' + kind[1] + next + kind[3]);
  }

  useEffect(() => {
    const node = body.current;
    const input = event => {
      if (event.cancelable && ['insertLineBreak', 'insertParagraph'].includes(event.inputType)) continueList(event);
    };
    node?.addEventListener('beforeinput', input);
    const selection = () => {
      if (!node || document.activeElement !== node) return;
      caret.current = cursorAt(node, scrollSurface(section.current));
      const { start, end } = caret.current;
      if (typingMarks.current && node.value === latest.current.body && (typingMarks.current.offset !== start || start !== end)) typingMarks.current = null;
      setSelection(previous => previous.start === start && previous.end === end ? previous : caret.current);
    };
    node?.addEventListener('select', selection);
    document.addEventListener('selectionchange', selection);
    return () => {
      node?.removeEventListener('beforeinput', input);
      node?.removeEventListener('select', selection);
      document.removeEventListener('selectionchange', selection);
    };
  }, [editing]);

  function currentSelection() {
    return body.current ? cursorAt(body.current, scrollSurface(section.current)) : caret.current;
  }

  function openFormatting() {
    sheetSelection.current = currentSelection();
    setMode('format');
  }

  function markActive(kind, range = selection) {
    const intent = typingMarks.current;
    if (range.start === range.end && intent?.offset === range.start && Object.hasOwn(intent.marks, kind)) return intent.marks[kind];
    return getFormat(latest.current.format).marks.some(mark => mark.kind === kind &&
      mark.start <= range.start && mark.end >= range.end && (range.start !== range.end || mark.start < range.start));
  }

  function setMark(kind, target, range = sheetSelection.current ?? currentSelection()) {
    if (range.start === range.end) {
      if (kind === 'link') return;
      const existing = typingMarks.current?.offset === range.start ? typingMarks.current.marks : {};
      typingMarks.current = { offset: range.start, marks: { ...existing, [kind]: !markActive(kind, range) } };
      setMode(null);
      resumeAt(range);
      return;
    }
    typingMarks.current = null;
    const current = getFormat(latest.current.format);
    const marks = setRangeMark(current.marks, kind, range, Boolean(target) || !markActive(kind, range), target);
    revise({ format: { ...current, marks }, cursor: range });
    setMode(null);
    resumeAt(range);
  }

  function setParagraphKind() {
    const range = sheetSelection.current || caret.current;
    const selectedLinesRange = selectedLines(latest.current.body, range);
    const starts = paragraphStarts(latest.current.body).filter(row => row.start >= selectedLinesRange.start && row.start <= selectedLinesRange.end);
    const current = getFormat(latest.current.format);
    const styles = new Map(current.paragraphs.map(row => [row.offset, row]));
    const allHeadings = starts.every(row => styles.get(row.start)?.kind === 'heading');
    for (const row of starts) styles.set(row.start, { ...styles.get(row.start), offset: row.start, kind: allHeadings ? undefined : 'heading' });
    revise({ format: { ...current, paragraphs: [...styles.values()].filter(row => row.kind || row.dir) }, cursor: range });
    setMode(null);
    resumeAt(range);
  }

  function setList(kind) {
    const range = sheetSelection.current || caret.current;
    const { start, end } = selectedLines(latest.current.body, range);
    const rows = latest.current.body.slice(start, end).split('\n');
    const marker = kind === 'insertUnorderedList' ? '• ' : kind === 'task' ? '☐ ' : null;
    const prefix = /^(\s*)(?:[•*-]|[0-9٠-٩]+[.)]|☐|☑|\[ \]|\[[xX]\])(?:[\t ]+|$)/;
    const replacement = (row, index) => {
      const indent = /^[\t ]*/.exec(row)[0];
      if (kind === 'task' && checklistMarker(row)) return row;
      return indent + (marker ?? String(index + 1).replace(/\d/g, digit => arabicDigits[Number(digit)]) + '. ') +
        row.replace(prefix, '$1').slice(indent.length);
    };
    let offset = start;
    let nextBody = latest.current.body;
    let nextFormat = getFormat(latest.current.format);
    for (const [index, row] of rows.entries()) {
      const nextRow = replacement(row, index);
      if (row !== nextRow) {
        const next = nextBody.slice(0, offset) + nextRow + nextBody.slice(offset + row.length);
        const [from, to, added] = diffBody(row, nextRow);
        nextFormat = changeFormat(nextFormat, nextBody, next, offset + from, offset + to, added);
        nextBody = next;
      }
      offset += nextRow.length + 1;
    }
    const cursor = { ...range, start: offset - 1, end: offset - 1 };
    typingMarks.current = null;
    setMode(null);
    revise({ body: nextBody, format: nextFormat, cursor });
    resumeAt(cursor);
  }

  function resetFormatting() {
    const range = sheetSelection.current ?? currentSelection();
    const previous = latest.current;
    const format = getFormat(previous.format);
    let reset;
    if (range.start === range.end) reset = { ...emptyFormat, marks: format.marks.filter(mark => mark.kind === 'link') };
    else {
      const lines = selectedLines(previous.body, range);
      let marks = format.marks;
      for (const kind of markKinds) if (kind !== 'link') marks = setRangeMark(marks, kind, range, false);
      reset = { ...format, marks, paragraphs: format.paragraphs.filter(item => item.offset < lines.start || item.offset > lines.end) };
    }
    typingMarks.current = null;
    setMode(null);
    revise({ format: reset, cursor: range });
    setFormatNotice('أُزيل التنسيق');
    resumeAt(range);
  }

  function toggleLineSpacing() {
    const range = sheetSelection.current ?? currentSelection();
    const current = getFormat(latest.current.format);
    const next = { ...current };
    if (current.lineSpacing === 'wide') delete next.lineSpacing;
    else next.lineSpacing = 'wide';
    revise({ format: next, cursor: range });
    setMode(null);
    resumeAt(range);
  }

  function showParagraph() {
    const range = sheetSelection.current ?? caret.current;
    const start = latest.current.body.slice(0, range.start).lastIndexOf('\n') + 1;
    const next = latest.current.body.indexOf('\n', start);
    const end = next < 0 ? latest.current.body.length : next;
    setParagraphText(latest.current.body.slice(start, end));
    setMode({ type: 'paragraph', start, end, dir: getFormat(latest.current.format).paragraphs.find(row => row.offset === start)?.dir ?? 'rtl' });
  }

  function saveParagraph(event) {
    event.preventDefault();
    const { start, end, dir } = mode;
    const text = paragraphText.replace(/[\r\n]+/g, ' ');
    const previous = latest.current;
    const next = previous.body.slice(0, start) + text + previous.body.slice(end);
    const current = changeFormat(getFormat(previous.format), previous.body, next, start, end, text.length);
    const rows = new Map(current.paragraphs.map(row => [row.offset, row]));
    rows.set(start, { ...rows.get(start), offset: start, dir: dir === 'ltr' ? 'ltr' : undefined });
    const cursor = { ...caret.current, start: start + text.length, end: start + text.length };
    revise({ body: next, format: { ...current, paragraphs: [...rows.values()].filter(row => row.dir || row.kind) }, cursor });
    setMode(null);
    if (editing) resumeAt(cursor);
  }

  function startRead() {
    storeCursor();
    body.current?.blur();
    typingMarks.current = null;
    setEditing(false);
  }

  function openFind() {
    startRead();
    setMode(null);
    setFind(true);
    requestAnimationFrame(() => findField.current?.focus());
  }

  function jumpTo(offset) {
    requestAnimationFrame(() => {
      const target = [...(section.current?.querySelectorAll('[data-note-offset]') ?? [])]
        .findLast(element => Number(element.dataset.noteOffset) <= offset);
      target?.scrollIntoView({ block: 'center' });
    });
  }

  useEffect(() => {
    if (find && matches.length) jumpTo(matches[0].start);
  }, [query, find]);

  function moveMatch(step) {
    if (!matches.length) return;
    const target = (Math.min(matchIndex, matches.length - 1) + step + matches.length) % matches.length;
    setMatchIndex(target);
    jumpTo(matches[target].start);
  }

  function toggleFocus() {
    const next = !focus;
    setFocus(next);
    callbacks.current.onFocusMode?.(next);
  }

  function leave() {
    if (!write()) return false;
    close();
    return true;
  }

  const back = () => {
    if (mode) { setMode(null); return true; }
    if (keyboardOpen.current) { document.activeElement?.blur(); return true; }
    if (find) { setFind(false); return true; }
    if (focus) { toggleFocus(); return true; }
    leave();
    return true;
  };
  useLayoutEffect(() => {
    if (!backRef) return;
    backRef.current = back;
    return () => { if (backRef.current === back) backRef.current = null; };
  });

  const headings = rows.filter(row => row.text.trim() &&
    (format.paragraphs.some(meta => meta.offset === row.start && meta.kind === 'heading') || /^#{1,3}\s/.test(row.text)));
  const tools = [
    ['ابحث في هذه الملاحظة', Search, openFind],
    ...(headings.length ? [['عناوين الملاحظة', List, () => setMode('outline')]] : []),
    ...(editing ? [
      ['اتجاه الفقرة', AlignLeft, () => { sheetSelection.current = caret.current; showParagraph(); }],
      ...(history.current.past.length ? [['تراجع عن الكتابة', Undo2, () => undo(-1)]] : []),
      ...(history.current.future.length ? [['أعد الكتابة', Redo2, () => undo(1)]] : []),
      ['عرض الملاحظة', ClipboardList, startRead],
    ] : [['تحرير الملاحظة', Pencil, () => resumeAt(caret.current, true)]]),
    ...(!embedded ? [[focus ? 'إنهاء التركيز' : 'وضع التركيز', Focus, toggleFocus]] : []),
    ...(!onActions && onHistory ? [['سجل التعديلات', ClipboardList, () => onHistory(latest.current)]] : []),
  ];

  function startActions() {
    if (onActions) {
      if (write()) onActions(latest.current, tools);
    } else setMode('actions');
  }

  const preserveSelection = event => { if (document.activeElement === body.current) event.preventDefault(); };
  const hasSheetSelection = sheetSelection.current?.start < sheetSelection.current?.end;

  return <section ref={section} className="note-workspace screen-wide" aria-label="تحرير الملاحظة" dir="rtl" data-focus-mode={focus || undefined}
    data-line-spacing={format.lineSpacing} data-editing={editing || undefined}
    onKeyDown={event => {
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') { event.preventDefault(); write(); }
      if (key === 'f') { event.preventDefault(); openFind(); }
      if (editing && event.target !== findField.current && (key === 'z' || key === 'y')) {
        event.preventDefault(); undo(key === 'y' || event.shiftKey ? 1 : -1);
      }
      if (editing && body.current === event.target && ['b', 'i', 'u'].includes(key)) {
        event.preventDefault();
        setMark({ b: 'bold', i: 'italic', u: 'underline' }[key], undefined, currentSelection());
      }
    }}>
    <header className="note-editor-chrome">
      <div className="note-workspace-toolbar">
        {!embedded && <IconButton className="icon-button note-workspace-icon" title="العودة إلى الملاحظات" onClick={leave}><ArrowRight size={19} aria-hidden="true" /></IconButton>}
        <span className="note-workspace-folder" dir="auto">{folder ?? 'الملاحظات'}</span>
        <span className="note-workspace-save" data-save={status} role="status">
          {status === 'pending' && 'جارٍ الحفظ'}
          {status === 'error' && 'تعذّر الحفظ'}
        </span>
        {!editing && <button type="button" className="note-edit-trigger" onClick={() => resumeAt(caret.current, true)}>
          <Pencil size={16} aria-hidden="true" /><span>تعديل</span>
        </button>}
        <IconButton className="icon-button note-workspace-icon" title="خيارات الملاحظة" aria-haspopup="dialog"
          onPointerDown={() => { if (body.current) caret.current = cursorAt(body.current, scrollSurface(section.current)); }}
          onClick={startActions}><MoreHorizontal size={20} aria-hidden="true" /></IconButton>
      </div>
      {editing && <div className="note-format-bar" role="toolbar" aria-label="أدوات تنسيق الملاحظة">
        <button type="button" className="note-format-tool note-format-label" aria-haspopup="dialog" onClick={openFormatting}>
          <TextCursorInput size={17} aria-hidden="true" /><span>تنسيق</span>
        </button>
        <button type="button" className="note-format-tool" aria-label="خط عريض" title="خط عريض" aria-pressed={markActive('bold')}
          onPointerDown={preserveSelection} onClick={() => setMark('bold', undefined, currentSelection())}>
          <Bold size={18} aria-hidden="true" />
        </button>
        <button type="button" className="note-format-tool" aria-label="تسطير" title="تسطير" aria-pressed={markActive('underline')}
          onPointerDown={preserveSelection} onClick={() => setMark('underline', undefined, currentSelection())}>
          <Underline size={18} aria-hidden="true" />
        </button>
      </div>}
      {find && <div className="note-find" role="search" aria-label="البحث في الملاحظة">
        <input ref={findField} type="search" dir="rtl" aria-label="ابحث داخل الملاحظة" placeholder="ابحث داخل الملاحظة"
          value={query} onChange={event => { setQuery(event.target.value); setMatchIndex(0); }} onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); moveMatch(event.shiftKey ? -1 : 1); }
            if (event.key === 'Escape') { event.stopPropagation(); setFind(false); }
          }} />
        <span className="note-find-count" aria-live="polite">{query.trim() && (matches.length ? `${Math.min(matchIndex + 1, matches.length)} / ${matches.length}` : 'لا نتائج')}</span>
        <IconButton title="النتيجة السابقة" disabled={!matches.length} onClick={() => moveMatch(-1)}><ChevronRight size={16} aria-hidden="true" /></IconButton>
        <IconButton title="النتيجة التالية" disabled={!matches.length} onClick={() => moveMatch(1)}><ChevronLeft size={16} aria-hidden="true" /></IconButton>
        <IconButton title="إغلاق البحث" onClick={() => setFind(false)}><ActionIcon action="close" /></IconButton>
      </div>}
    </header>
    {editing && <span className="note-format-notice" role="status" aria-live="polite">{formatNotice}</span>}
    <div className="note-workspace-paper">
      {editing
        ? <><input className="note-workspace-title" aria-label="عنوان الملاحظة" dir="rtl" placeholder="العنوان (اختياري)"
          value={draft.title} onChange={event => revise({ title: event.target.value }, 'title')} onBlur={() => write()} />
        <div className="note-editor-canvas" data-styled={styled || undefined} ref={ink}>
          {styled && <NotePaint body={draft.body} rows={rows} format={format} />}
          <textarea ref={body} className="note-workspace-body" aria-label="نص الملاحظة" dir="rtl" placeholder="اكتب هنا…" rows={10}
            value={draft.body} onBlur={() => { setComposing(false); write(); }} onKeyDown={event => { if (event.key === 'Enter') continueList(event); }}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
            onScroll={event => {
              const paint = ink.current?.firstElementChild;
              if (paint?.classList.contains('note-editor-ink')) paint.scrollTop = event.currentTarget.scrollTop;
            }}
            onChange={event => {
              const position = cursorAt(event.currentTarget, scrollSurface(section.current));
              caret.current = position;
              setSelection(position);
              setFormatNotice('');
              changeText(event.target.value, position, 'body');
            }} />
        </div></>
        : <>{draft.title && <button className="note-display-title" type="button" onClick={() => resumeAt(caret.current, true)}>{draft.title}</button>}
          <NoteReader draft={draft} format={format} activate={() => resumeAt(caret.current, true)} link={onOpenLink && (target => { if (write()) onOpenLink(target); })}
            toggle={(start, length, value) => replaceText(start, start + length, value, start + value.length, false)}
            rows={rows} matches={matches} activeMatch={activeMatch} matchId={matchId} /></>}
    </div>
    {status === 'error' && <button type="button" className="button fit" onClick={() => write()}>أعد محاولة الحفظ</button>}
    {mode === 'actions' && <Sheet title="خيارات الملاحظة" close={() => setMode(null)}><div className="note-tool-list">
      {tools.map(([label, Icon, run]) => <button type="button" className="line-button" key={label} onClick={() => { setMode(null); run(); }}>
        <Icon size={18} aria-hidden="true" />{label}</button>)}
    </div></Sheet>}
    {mode === 'format' && <Sheet title="تنسيق النص" close={() => setMode(null)}>
      <div className="note-tool-list note-format-options">
        {selectionTools.map(([key, label, Icon]) => <button type="button" className="line-button" key={key}
          aria-pressed={markKinds.has(key) ? markActive(key, sheetSelection.current) : undefined}
          onClick={() => key === 'formatBlock' ? setParagraphKind() : markKinds.has(key) ? setMark(key) : setList(key)}>
          <Icon size={18} aria-hidden="true" /><span>{label}</span></button>)}
        <button type="button" className="line-button" onClick={showParagraph}><AlignLeft size={18} aria-hidden="true" /><span>اتجاه الفقرة</span></button>
        <button type="button" className="line-button" aria-label="تباعد الأسطر" aria-pressed={format.lineSpacing === 'wide'} onClick={toggleLineSpacing}>
          <List size={18} aria-hidden="true" /><span>تباعد الأسطر</span><small>{format.lineSpacing === 'wide' ? 'واسع' : 'عادي'}</small></button>
        {Boolean(history.current.past.length) && <button type="button" className="line-button" onClick={() => { setMode(null); undo(-1); }}>
          <Undo2 size={18} aria-hidden="true" /><span>تراجع</span></button>}
        {Boolean(history.current.future.length) && <button type="button" className="line-button" onClick={() => { setMode(null); undo(1); }}>
          <Redo2 size={18} aria-hidden="true" /><span>إعادة</span></button>}
        {Boolean(format.marks.some(mark => mark.kind !== 'link') || format.paragraphs.length || format.lineSpacing) &&
          <button type="button" className="line-button" onClick={resetFormatting}><Eraser size={18} aria-hidden="true" /><span>إزالة التنسيق</span></button>}
        {hasSheetSelection && notes.some(item => item.id !== note.id && !item.trashedAt) && <button type="button" className="line-button"
          onClick={() => { setLinkQuery(''); setMode('link'); }}><Link2 size={18} aria-hidden="true" /><span>اربط بملاحظة</span></button>}
        {hasSheetSelection && onConvertTask && <button type="button" className="line-button" onClick={() => {
          const range = sheetSelection.current;
          const text = range && latest.current.body.slice(range.start, range.end).trim();
          if (text && write()) { setMode(null); onConvertTask(text, latest.current.id); }
        }}><ListTodo size={18} aria-hidden="true" /><span>حوّل إلى مهمة</span></button>}
      </div>
    </Sheet>}
    {mode === 'link' && <Sheet title="اربط بملاحظة" close={() => setMode(null)}><div className="note-tool-list">
      <input type="search" aria-label="ابحث عن ملاحظة للرابط" placeholder="ابحث عن ملاحظة" dir="rtl" value={linkQuery}
        onChange={event => setLinkQuery(event.target.value)} autoFocus />
      {notes.filter(item => item.id !== note.id && !item.trashedAt && inkTextKey(noteLabel(item)).includes(inkTextKey(linkQuery.trim())))
        .slice(0, 60).map(item => <button type="button" className="line-button" key={item.id} onClick={() => setMark('link', item.id)}>
          <Link2 size={18} aria-hidden="true" /><span dir="auto">{noteLabel(item)}</span></button>)}
    </div></Sheet>}
    {mode === 'outline' && <Sheet title="عناوين الملاحظة" close={() => setMode(null)}><div className="note-tool-list">
      {headings.map(row => <button type="button" className="line-button" key={row.start} onClick={() => {
        startRead();
        setMode(null);
        jumpTo(row.start);
      }}><List size={17} aria-hidden="true" /><span dir="rtl">{row.text.replace(/^#{1,3}\s+/, '')}</span></button>)}
    </div></Sheet>}
    {mode?.type === 'paragraph' && <Sheet title="اتجاه الفقرة" className="note-paragraph-sheet" close={() => setMode(null)} onSubmit={saveParagraph}
      footer={<button className="button button-primary" type="submit"><ActionIcon action="save" />حفظ الفقرة</button>}>
      <div className="stack">
        <Field label="الاتجاه"><select value={mode.dir} onChange={event => setMode({ ...mode, dir: event.target.value })}>
          <option value="rtl">من اليمين إلى اليسار</option><option value="ltr">من اليسار إلى اليمين</option>
        </select></Field>
        <Field label="نص الفقرة"><textarea dir={mode.dir} value={paragraphText} onChange={event => setParagraphText(event.target.value)} rows={4} /></Field>
      </div>
    </Sheet>}
  </section>;
}

export default NoteEditor;
