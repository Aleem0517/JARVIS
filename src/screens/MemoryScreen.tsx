import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Memory, Screen } from '../types';
import {
  addMemory,
  deleteMemory,
  loadMemories,
  screenMemoryText,
  updateMemory,
} from '../lib/memory';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import {
  IconChevronLeft,
  IconCheck,
  IconPlus,
  IconShield,
  IconTrash,
} from '../components/Icons';
import { formatShortStamp } from '../lib/time';

interface MemoryScreenProps {
  onNavigate: (screen: Screen) => void;
}

const stamp = (value: number) => formatShortStamp(value);

/** Stage 2: facts JARVIS keeps on this device, editable and deletable. */
export default function MemoryScreen({ onNavigate }: MemoryScreenProps) {
  const [memories, setMemories] = useState<Memory[]>(() => loadMemories());
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Memory | null>(null);

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = addMemory(draft, 'user');
    if (!result.ok) {
      setError(result.reason);
      setNotice('');
      return;
    }
    setMemories(result.list);
    setDraft('');
    setError('');
    setNotice('Memory saved on this device.');
  }

  function startEdit(memory: Memory) {
    setEditingId(memory.id);
    setEditDraft(memory.text);
    setError('');
    setNotice('');
  }

  function handleSaveEdit(memory: Memory) {
    const result = updateMemory(memory.id, editDraft);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setMemories(result.list);
    setEditingId(null);
    setEditDraft('');
    setError('');
    setNotice('Memory updated.');
  }

  function handleDelete() {
    if (!pendingDelete) return;
    setMemories(deleteMemory(pendingDelete.id));
    setPendingDelete(null);
    setNotice('Memory deleted.');
  }

  const draftCheck = draft.trim() ? screenMemoryText(draft) : { ok: true as const };

  return (
    <section className="screen" aria-label="Memory">
      <div className="screen-back">
        <button
          type="button"
          className="icon-btn"
          aria-label="Back to settings"
          onClick={() => onNavigate('settings')}
        >
          <IconChevronLeft width={18} height={18} />
        </button>
      </div>

      <ScreenHead
        title="Memory"
        subtitle="Facts you asked JARVIS to keep"
        badge={<span className="count-badge">{memories.length}</span>}
      />

      <p className="screen-note">
        <IconShield width={14} height={14} />
        Stored only on this device. Passwords, API keys and payment details are
        refused automatically.
      </p>

      <form className="memory-form" onSubmit={handleAdd}>
        <label className="field">
          <span className="field-label">New memory</span>
          <input
            id="memory-input"
            className="input"
            type="text"
            value={draft}
            maxLength={300}
            placeholder="My favourite colour is blue"
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError('');
            }}
          />
        </label>
        <button
          type="submit"
          className="btn btn-primary btn-block"
          disabled={draft.trim().length < 3 || !draftCheck.ok}
        >
          <IconPlus width={18} height={18} />
          Remember this
        </button>
      </form>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {!error && notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      {memories.length === 0 ? (
        <div className="empty">
          No memories saved yet. Add one above, or tell JARVIS
          <br />
          “remember that my favourite colour is blue”.
        </div>
      ) : (
        <ul className="memory-list">
          {memories.map((memory) => (
            <li key={memory.id} className="memory-card">
              {editingId === memory.id ? (
                <div className="memory-edit">
                  <input
                    className="input"
                    type="text"
                    value={editDraft}
                    maxLength={300}
                    aria-label="Edit memory"
                    onChange={(event) => setEditDraft(event.target.value)}
                  />
                  <div className="memory-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleSaveEdit(memory)}
                    >
                      <IconCheck width={15} height={15} />
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setEditingId(null);
                        setEditDraft('');
                        setError('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="memory-text">{memory.text}</p>
                  <div className="memory-foot">
                    <span className="memory-meta">
                      {memory.source === 'command' ? 'From chat' : 'Added here'} ·{' '}
                      {stamp(memory.updatedAt)}
                    </span>
                    <div className="memory-actions">
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => startEdit(memory)}
                        aria-label={`Edit memory: ${memory.text.slice(0, 40)}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="link-btn link-btn--danger"
                        onClick={() => setPendingDelete(memory)}
                        aria-label={`Delete memory: ${memory.text.slice(0, 40)}`}
                      >
                        <IconTrash width={14} height={14} />
                        Delete
                      </button>
                    </div>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this memory?"
        message={
          pendingDelete
            ? `JARVIS will forget “${pendingDelete.text}” on this device.`
            : ''
        }
        confirmLabel="Delete memory"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
