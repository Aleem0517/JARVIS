import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Note } from '../types';
import { DEFAULT_NOTE_CATEGORY } from '../types';
import { uid } from '../lib/storage';
import {
  deriveNoteTitle,
  noteCategories,
  sortNotes,
  useNotes,
} from '../lib/records';
import type { NoteSort } from '../lib/records';
import { rewriteNote, searchNotes, summariseNote } from '../lib/noteAi';
import { ScreenHead } from '../components/ScreenHead';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { IconCheck, IconPlus, IconSpark, IconTrash } from '../components/Icons';

const MAX_TITLE = 80;
const MAX_NOTE = 2000;

const SORTS: { id: NoteSort; label: string }[] = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'title', label: 'A–Z' },
];

interface SummaryPanel {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
}

export default function NotesScreen() {
  const [notes, setNotes] = useNotes();

  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [category, setCategory] = useState(DEFAULT_NOTE_CATEGORY);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sort, setSort] = useState<NoteSort>('newest');

  const [pendingDelete, setPendingDelete] = useState<Note | null>(null);
  const [pendingRewrite, setPendingRewrite] = useState<{ id: string; text: string } | null>(
    null,
  );
  const [panel, setPanel] = useState<SummaryPanel | null>(null);
  const [status, setStatus] = useState('');

  const categories = useMemo(() => noteCategories(notes), [notes]);

  const visibleNotes = useMemo(() => {
    let list = notes;
    if (categoryFilter !== 'all') {
      list = list.filter(
        (note) => (note.category || DEFAULT_NOTE_CATEGORY) === categoryFilter,
      );
    }
    if (query.trim()) list = searchNotes(list, query);
    return sortNotes(list, sort);
  }, [notes, categoryFilter, query, sort]);

  function resetForm() {
    setTitle('');
    setText('');
    setCategory(DEFAULT_NOTE_CATEGORY);
    setEditingId(null);
  }

  function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = text.trim();
    if (!body) {
      setStatus('Write something before saving the note.');
      return;
    }

    const cleanCategory = category.trim() || DEFAULT_NOTE_CATEGORY;
    const cleanTitle = title.trim() || deriveNoteTitle(body);
    const stamp = Date.now();

    if (editingId) {
      setNotes((previous) =>
        previous.map((note) =>
          note.id === editingId
            ? { ...note, title: cleanTitle, text: body, category: cleanCategory, updatedAt: stamp }
            : note,
        ),
      );
      setStatus('Note updated.');
    } else {
      setNotes((previous) => [
        {
          id: uid(),
          title: cleanTitle,
          text: body,
          category: cleanCategory,
          pinned: false,
          createdAt: stamp,
          updatedAt: stamp,
        },
        ...previous,
      ]);
      setStatus('Note saved on this device.');
    }
    resetForm();
  }

  function beginEdit(note: Note) {
    setEditingId(note.id);
    setTitle(note.title);
    setText(note.text);
    setCategory(note.category || DEFAULT_NOTE_CATEGORY);
    setPanel(null);
    setStatus(`Editing “${note.title}”.`);
  }

  function togglePin(note: Note) {
    setNotes((previous) =>
      previous.map((item) =>
        item.id === note.id ? { ...item, pinned: !item.pinned, updatedAt: Date.now() } : item,
      ),
    );
    setStatus(note.pinned ? 'Note unpinned.' : 'Note pinned to the top.');
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    const label = pendingDelete.title;
    setNotes((previous) => previous.filter((note) => note.id !== pendingDelete.id));
    if (panel?.id === pendingDelete.id) setPanel(null);
    if (editingId === pendingDelete.id) resetForm();
    setPendingDelete(null);
    setStatus(`Deleted “${label}”.`);
  }

  function showSummary(note: Note) {
    const summary = summariseNote(note);
    setPanel({
      id: note.id,
      title: note.title,
      summary: summary.summary,
      bullets: summary.bullets,
    });
    setStatus('Summary generated on this device.');
  }

  function requestRewrite(note: Note) {
    const next = rewriteNote(note);
    if (next.trim() === note.text.trim()) {
      setStatus('That note is already clearly written — no rewrite needed.');
      return;
    }
    setPendingRewrite({ id: note.id, text: next });
  }

  function confirmRewrite() {
    if (!pendingRewrite) return;
    setNotes((previous) =>
      previous.map((note) =>
        note.id === pendingRewrite.id
          ? {
              ...note,
              text: pendingRewrite.text,
              title: note.title || deriveNoteTitle(pendingRewrite.text),
              updatedAt: Date.now(),
            }
          : note,
      ),
    );
    setPendingRewrite(null);
    setStatus('Note rewritten on this device.');
  }

  return (
    <section className="screen" aria-label="Notes">
      <ScreenHead
        title="Notes"
        subtitle="Local capture · stored on this device"
        badge={
          <span className="count-badge">
            {notes.length} {notes.length === 1 ? 'note' : 'notes'}
          </span>
        }
      />

      <form className="form-stack" onSubmit={saveNote}>
        <div className="field">
          <label className="field-label" htmlFor="note-title">
            Title
          </label>
          <input
            id="note-title"
            className="input"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Optional — JARVIS uses the first line"
            maxLength={MAX_TITLE}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="note-draft">
            {editingId ? 'Edit note' : 'New note'}
          </label>
          <textarea
            id="note-draft"
            className="textarea"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Capture a thought, a briefing or a code snippet…"
            maxLength={MAX_NOTE}
            rows={4}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="note-category">
            Category
          </label>
          <input
            id="note-category"
            className="input"
            type="text"
            list="note-category-options"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder={DEFAULT_NOTE_CATEGORY}
            maxLength={32}
          />
          <datalist id="note-category-options">
            {categories.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </div>

        <div className="form-actions">
          <span className="char-count">
            {text.length}/{MAX_NOTE}
          </span>
          <div className="form-actions-right">
            {editingId && (
              <button type="button" className="btn btn-ghost" onClick={resetForm}>
                Cancel
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={!text.trim()}>
              <IconPlus width={18} height={18} />
              {editingId ? 'Save changes' : 'Add Note'}
            </button>
          </div>
        </div>
      </form>

      <div className="field">
        <label className="field-label" htmlFor="note-search">
          Search notes
        </label>
        <input
          id="note-search"
          className="input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search titles, text and categories…"
        />
      </div>

      {categories.length > 0 && (
        <div className="chip-row" role="group" aria-label="Filter notes by category">
          <button
            type="button"
            className="chip"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
          >
            All
          </button>
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              className="chip"
              aria-pressed={categoryFilter === item}
              onClick={() => setCategoryFilter(item)}
            >
              {item}
            </button>
          ))}
        </div>
      )}

      <div className="tool-row" role="group" aria-label="Sort notes">
        <span className="tool-label">Sort</span>
        {SORTS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="chip"
            aria-pressed={sort === option.id}
            onClick={() => setSort(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {panel && (
        <div className="summary-panel" role="region" aria-label="Note summary">
          <div className="summary-head">
            <span className="summary-title">
              <IconSpark width={15} height={15} />
              Summary · {panel.title}
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => setPanel(null)}
            >
              Close
            </button>
          </div>
          <p className="summary-text">{panel.summary}</p>
          {panel.bullets.length > 0 && (
            <ul className="summary-list">
              {panel.bullets.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <p className="summary-note">Generated on this device, not by a cloud model.</p>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      {notes.length === 0 ? (
        <div className="empty">
          No notes yet. Your first note will appear here and stay on this device.
        </div>
      ) : visibleNotes.length === 0 ? (
        <div className="empty">No notes match this search or category.</div>
      ) : (
        <div className="card-list">
          {visibleNotes.map((note) => (
            <article className={`item-card note-card${note.pinned ? ' note-card--pinned' : ''}`} key={note.id}>
              <div className="note-head">
                <h2 className="note-title">{note.title}</h2>
                {note.pinned && <span className="pill pill--pin">Pinned</span>}
              </div>
              <p className="note-text">{note.text}</p>
              <div className="note-meta">
                <span className="pill">{note.category || DEFAULT_NOTE_CATEGORY}</span>
                <span className="item-time">
                  Created {new Date(note.createdAt).toLocaleDateString()}
                  {note.updatedAt !== note.createdAt
                    ? ` · Edited ${new Date(note.updatedAt).toLocaleDateString()}`
                    : ''}
                </span>
              </div>
              <div className="note-actions">
                <button
                  type="button"
                  className="tool-btn"
                  aria-pressed={note.pinned}
                  aria-label={`${note.pinned ? 'Unpin' : 'Pin'} note: ${note.title}`}
                  onClick={() => togglePin(note)}
                >
                  <IconCheck width={14} height={14} />
                  {note.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-label={`Summarise note: ${note.title}`}
                  onClick={() => showSummary(note)}
                >
                  <IconSpark width={14} height={14} />
                  Summarise
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-label={`Rewrite note: ${note.title}`}
                  onClick={() => requestRewrite(note)}
                >
                  Rewrite
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  aria-label={`Edit note: ${note.title}`}
                  onClick={() => beginEdit(note)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  aria-label={`Delete note: ${note.title}`}
                  onClick={() => setPendingDelete(note)}
                >
                  <IconTrash width={17} height={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this note?"
        message={`“${pendingDelete?.title ?? ''}” will be removed from this device. This cannot be undone.`}
        confirmLabel="Delete note"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={pendingRewrite !== null}
        title="Replace this note?"
        message="The rewritten text will replace the current note content. Your original wording will not be kept."
        confirmLabel="Replace text"
        onConfirm={confirmRewrite}
        onCancel={() => setPendingRewrite(null)}
      />
    </section>
  );
}
