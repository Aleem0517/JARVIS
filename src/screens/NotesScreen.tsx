import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Note } from '../types';
import { KEYS, uid, usePersistentState } from '../lib/storage';
import { formatShortStamp } from '../lib/time';
import { ScreenHead } from '../components/ScreenHead';
import { IconPlus, IconTrash } from '../components/Icons';

const MAX_NOTE_LENGTH = 500;

export default function NotesScreen() {
  const [notes, setNotes] = usePersistentState<Note[]>(KEYS.notes, []);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('');

  function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;

    setNotes((previous) => [
      { id: uid(), text, createdAt: Date.now() },
      ...previous,
    ]);
    setDraft('');
    setStatus('Note saved on this device.');
  }

  function deleteNote(id: string) {
    setNotes((previous) => previous.filter((note) => note.id !== id));
    setStatus('Note deleted.');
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

      <form className="form-stack" onSubmit={addNote}>
        <div className="field">
          <label className="field-label" htmlFor="note-draft">
            New note
          </label>
          <textarea
            id="note-draft"
            className="textarea"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Capture a thought, a briefing or a code snippet…"
            maxLength={MAX_NOTE_LENGTH}
            rows={4}
          />
        </div>
        <div className="form-actions">
          <span className="char-count">
            {draft.length}/{MAX_NOTE_LENGTH}
          </span>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!draft.trim()}
          >
            <IconPlus width={18} height={18} />
            Add Note
          </button>
        </div>
      </form>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      {notes.length === 0 ? (
        <div className="empty">
          No notes yet. Your first note will appear here and stay on this
          device.
        </div>
      ) : (
        <div className="card-list">
          {notes.map((note) => (
            <article className="item-card" key={note.id}>
              <p className="note-text">{note.text}</p>
              <div className="item-foot">
                <span className="item-time">{formatShortStamp(note.createdAt)}</span>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  aria-label={`Delete note: ${note.text.slice(0, 40)}`}
                  onClick={() => deleteNote(note.id)}
                >
                  <IconTrash width={17} height={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
