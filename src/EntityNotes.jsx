import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, FileText, Link2, Plus, Unlink2 } from 'lucide-react';
import { Field, IconButton, Sheet } from './components.jsx';
import { NoteEditor } from './NoteEditor.jsx';
import { changeNoteEntity, entityNotes, newNoteDraft, notebookData, notebookRows, noteExcerpt, noteTitle, saveNote } from './notebook.mjs';
import { id as newId, num } from './state.mjs';
import './entity-notes.css';

const EntityNotesContext = createContext(null);

export function EntityNotesProvider({ state, update, children }) {
  const [target, setTarget] = useState(null);
  const context = useMemo(() => ({ state: notebookData(state), open: setTarget }), [state]);
  return <EntityNotesContext.Provider value={context}>
    {children}
    {target && <EntityNotesDialog state={context.state} target={target} update={update} close={() => setTarget(null)} />}
  </EntityNotesContext.Provider>;
}

export function EntityNotes({ kind, id, title }) {
  const context = useContext(EntityNotesContext);
  if (!context || !id) return null;
  const notes = entityNotes(context.state, kind, id);
  const count = notes.length;
  const target = { kind, id, title };
  return <div className="entity-notes">
    <button type="button" className="entity-notes-open" aria-haspopup="dialog" aria-label={`الملاحظات المرتبطة${count ? `، ${num(count)}` : ''}`}
      onClick={() => context.open(target)}>
      <FileText size={17} aria-hidden="true" />
      <span>الملاحظات{count > 0 && <small className="entity-notes-count"> {num(count)}</small>}</span>
      {count > 0 && <bdi className="entity-notes-latest">{noteTitle(notes[0])}</bdi>}
      <ChevronLeft className="entity-notes-chevron" size={16} aria-hidden="true" />
    </button>
    <IconButton className="icon-button entity-notes-add" title="إضافة ملاحظة مرتبطة" aria-haspopup="dialog"
      onClick={() => context.open({ ...target, create: true })}><Plus size={18} aria-hidden="true" /></IconButton>
  </div>;
}

function EntityNotesDialog({ state, target, update, close }) {
  const [editing, setEditing] = useState(() => target.create ? { note: newNoteDraft(newId()), attach: true } : null);
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const root = useRef(null);
  const { kind, id, title } = target;
  const notes = entityNotes(state, kind, id);
  const candidates = choosing ? notebookRows(state, { search: query, scope: 'all', archived: 'all' }).entries
    .filter(note => !notes.includes(note)).slice(0, 50) : [];
  const add = () => setEditing({ note: newNoteDraft(newId()), attach: true });
  const closeEditor = () => target.create ? close() : setEditing(null);
  const edit = note => setEditing({ note });

  useLayoutEffect(() => {
    function onBack(event) {
      const dialogs = root.current?.querySelectorAll('dialog[open]');
      const top = dialogs?.[dialogs.length - 1];
      if (!top) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      top.dispatchEvent(new Event('cancel', { cancelable: true }));
    }
    window.addEventListener('baytna-back', onBack, true);
    return () => window.removeEventListener('baytna-back', onBack, true);
  }, []);

  function attach(note, enabled) {
    if (update(current => changeNoteEntity(current, note.id, kind, id, enabled)) === false) {
      setError('تعذّر حفظ الربط.');
      return;
    }
    setError('');
    setChoosing(false);
  }

  return <div ref={root}>
    {!target.create && <Sheet key={choosing ? 'attach' : 'list'} title={choosing ? 'ربط ملاحظة' : 'الملاحظات المرتبطة'} close={choosing ? () => {
      setChoosing(false);
      setError('');
    } : close} className="entity-notes-sheet">
      <div className="entity-notes-body">
        {choosing ? <>
          <Field label="ابحث عن ملاحظة"><input type="search" autoFocus dir="auto" value={query} onChange={event => setQuery(event.target.value)} /></Field>
          <ul className="entity-notes-items">{candidates.map(note => <li key={note.id}>
            <NoteItem note={note} icon={Link2} action={() => attach(note, true)} />
          </li>)}</ul>
          {candidates.length === 0 && <p className="muted">لا توجد ملاحظات مطابقة.</p>}
        </> : <>
          <div className="entity-notes-actions">
            <button className="button button-primary" type="button" onClick={add}><Plus size={17} aria-hidden="true" />ملاحظة جديدة</button>
            <button className="button button-quiet" type="button" onClick={() => { setQuery(''); setChoosing(true); }}>
              <Link2 size={17} aria-hidden="true" />ربط ملاحظة
            </button>
          </div>
          <ul className="entity-notes-items">{notes.map(note => <li key={note.id}>
            <NoteItem note={note} icon={FileText} action={() => edit(note)} />
            <IconButton className="icon-button entity-notes-unlink" title={`فك ربط ${noteTitle(note)}`} onClick={() => attach(note, false)}>
              <Unlink2 size={17} aria-hidden="true" />
            </IconButton>
          </li>)}</ul>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </Sheet>}
    {editing && <Sheet title={editing.note.createdAt == null ? 'ملاحظة جديدة' : 'الملاحظة'} close={closeEditor} className="entity-note-editor">
      <NoteEditor key={editing.note.id} note={editing.note} folder={title || 'الملاحظات المرتبطة'} close={closeEditor}
        notes={state.entries} embedded onOpenLink={noteId => {
          const note = state.entries.find(item => item.id === noteId && !item.trashedAt && !item.trashRootId);
          if (note) edit(note);
        }} save={draft => update(current => {
          const next = saveNote(current, draft);
          return editing.attach ? changeNoteEntity(next, draft.id, kind, id) : next;
        })} />
    </Sheet>}
  </div>;
}

function NoteItem({ note, icon: Icon, action }) {
  const title = noteTitle(note);
  const text = noteExcerpt(note, '', 100).text;
  return <button type="button" className="entity-note-item" onClick={action}>
    <Icon size={16} aria-hidden="true" />
    <span><strong dir="auto">{title}</strong>{text && text !== title && <small dir="auto">{text}</small>}</span>
  </button>;
}
