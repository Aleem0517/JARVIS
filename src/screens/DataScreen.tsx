import { useCallback, useEffect, useState } from 'react';
import type { Note, Reminder, Screen, Task } from '../types';
import { KEYS, clearAllData, formatBytes, readJSON, storageStats, writeJSON } from '../lib/storage';
import { loadContacts, saveContacts } from '../lib/contacts';
import { loadMemories, saveMemories } from '../lib/memory';
import { loadConversations, saveConversations } from '../lib/conversations';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import { IconDatabase, IconDownload6, IconShield6, IconTrash6 } from '../components/Stage6Icons';

interface DataScreenProps {
  onNavigate: (screen: Screen) => void;
  onDataCleared: () => void;
}

type Bucket = 'notes' | 'tasks' | 'reminders' | 'contacts' | 'memories' | 'chats';

interface PendingDelete {
  bucket: Bucket;
  id: string;
  label: string;
}

const BUCKET_LABEL: Record<Bucket, string> = {
  notes: 'Notes',
  tasks: 'Tasks',
  reminders: 'Reminders',
  contacts: 'Contacts',
  memories: 'Memories',
  chats: 'Conversations',
};

export default function DataScreen({ onNavigate, onDataCleared }: DataScreenProps) {
  const [refreshToken, setRefreshToken] = useState(0);
  const [notes, setNotes] = useState<Note[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [contacts, setContacts] = useState<ReturnType<typeof loadContacts>>([]);
  const [memories, setMemories] = useState<ReturnType<typeof loadMemories>>([]);
  const [chats, setChats] = useState<ReturnType<typeof loadConversations>>([]);
  const [usage, setUsage] = useState<{ used: number; total: number } | null>(null);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  useEffect(() => {
    setNotes(readJSON<Note[]>(KEYS.notes, []));
    setTasks(readJSON<Task[]>(KEYS.tasks, []));
    setReminders(readJSON<Reminder[]>(KEYS.reminders, []));
    setContacts(loadContacts());
    setMemories(loadMemories());
    setChats(loadConversations());
    const stats = storageStats();
    setUsage({ used: stats.usedBytes ?? 0, total: stats.totalBytes ?? 0 });
  }, [refreshToken]);

  const afterChange = useCallback(
    (message: string) => {
      setStatus(message);
      setRefreshToken((value) => value + 1);
      onDataCleared();
    },
    [onDataCleared],
  );

  const deleteRecord = (target: PendingDelete) => {
    switch (target.bucket) {
      case 'notes':
        writeJSON(KEYS.notes, notes.filter((item) => item.id !== target.id));
        break;
      case 'tasks':
        writeJSON(KEYS.tasks, tasks.filter((item) => item.id !== target.id));
        break;
      case 'reminders':
        writeJSON(KEYS.reminders, reminders.filter((item) => item.id !== target.id));
        break;
      case 'contacts':
        saveContacts(contacts.filter((item) => item.id !== target.id));
        break;
      case 'memories':
        saveMemories(memories.filter((item) => item.id !== target.id));
        break;
      case 'chats':
        saveConversations(chats.filter((item) => item.id !== target.id));
        break;
    }
    setPending(null);
    afterChange(`${target.label} deleted.`);
  };

  const exportAll = () => {
    const payload = {
      app: 'JARVIS',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      notes,
      tasks,
      reminders,
      contacts,
      memories,
      conversations: chats,
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `jarvis-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setStatus('Export prepared. Check your downloads.');
    } catch {
      setStatus('This browser blocked the download. Try copying the data instead.');
    }
  };

  const rows: { bucket: Bucket; items: { id: string; label: string; meta: string }[] }[] = [
    {
      bucket: 'notes',
      items: notes.map((note) => ({
        id: note.id,
        label: note.title || note.text.slice(0, 40) || 'Untitled note',
        meta: new Date(note.updatedAt ?? note.createdAt).toLocaleDateString(),
      })),
    },
    {
      bucket: 'tasks',
      items: tasks.map((task) => ({
        id: task.id,
        label: task.title,
        meta: task.done ? 'Completed' : 'Open',
      })),
    },
    {
      bucket: 'reminders',
      items: reminders.map((reminder) => ({
        id: reminder.id,
        label: reminder.title,
        meta: new Date(reminder.dueAt).toLocaleString(),
      })),
    },
    {
      bucket: 'contacts',
      items: contacts.map((contact) => ({ id: contact.id, label: contact.name, meta: contact.phone })),
    },
    {
      bucket: 'memories',
      items: memories.map((memory) => ({ id: memory.id, label: memory.text, meta: 'Memory' })),
    },
    {
      bucket: 'chats',
      items: chats.map((chat) => ({
        id: chat.id,
        label: chat.title || 'Conversation',
        meta: `${chat.messages?.length ?? 0} messages`,
      })),
    },
  ];

  const totalRecords = rows.reduce((sum, row) => sum + row.items.length, 0);

  return (
    <div className="screen">
      <ScreenHead
        title="Data & privacy"
        subtitle="Everything JARVIS keeps on this device"
        badge={<span className="pill">{totalRecords} records</span>}
      />

      {status && <p className="notice ok">{status}</p>}

      <section className="card">
        <div className="card-head">
          <span className="card-title">
            <IconShield6 /> Your data
          </span>
        </div>
        <p className="hint">
          JARVIS stores notes, tasks, reminders, contacts, memories and conversations in this
          browser only. Nothing is uploaded, and no API keys ever reach the page.
        </p>
        <div className="data-summary">
          {rows.map((row) => (
            <div key={row.bucket} className="data-chip">
              <strong>{row.items.length}</strong>
              <span>{BUCKET_LABEL[row.bucket]}</span>
            </div>
          ))}
        </div>
        {usage && (
          <p className="hint">
            Local storage: {formatBytes(usage.used)} used of about {formatBytes(usage.total)}.
          </p>
        )}
        <div className="btn-row wrap">
          <button type="button" className="btn btn-ghost" onClick={exportAll}>
            <IconDownload6 /> Export JSON
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onNavigate('settings')}>
            Settings
          </button>
        </div>
      </section>

      {rows.map((row) => (
        <section key={row.bucket} className="card">
          <div className="card-head">
            <span className="card-title">{BUCKET_LABEL[row.bucket]}</span>
            <span className="pill">{row.items.length}</span>
          </div>
          {row.items.length === 0 ? (
            <p className="hint">Nothing saved yet.</p>
          ) : (
            <ul className="record-list">
              {row.items.slice(0, 25).map((item) => (
                <li key={item.id} className="record-row">
                  <div>
                    <span className="cap-label">{item.label}</span>
                    <span className="cap-detail">{item.meta}</span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Delete ${item.label}`}
                    onClick={() => setPending({ bucket: row.bucket, id: item.id, label: item.label })}
                  >
                    <IconTrash6 />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {row.items.length > 25 && (
            <p className="hint">Showing 25 of {row.items.length}. Open the page to see the rest.</p>
          )}
        </section>
      ))}

      <section className="card danger-zone">
        <div className="card-head">
          <span className="card-title">
            <IconDatabase /> Clear everything
          </span>
        </div>
        <p className="hint">
          Removes every note, task, reminder, contact, memory and conversation from this browser.
          This cannot be undone — export first if you want a copy.
        </p>
        <button type="button" className="btn btn-danger" onClick={() => setConfirmAll(true)}>
          Clear all application data
        </button>
      </section>

      <ConfirmDialog
        open={Boolean(pending)}
        title="Delete this record?"
        message={`“${pending?.label ?? ''}” will be removed from ${pending ? BUCKET_LABEL[pending.bucket] : 'storage'}.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (pending) deleteRecord(pending);
        }}
        onCancel={() => setPending(null)}
      />

      <ConfirmDialog
        open={confirmAll}
        title="Clear all data?"
        message="Every saved record and conversation will be deleted from this browser. Your theme and preferences stay."
        confirmLabel="Delete everything"
        destructive
        onConfirm={() => {
          clearAllData();
          setConfirmAll(false);
          afterChange('All local data cleared.');
        }}
        onCancel={() => setConfirmAll(false)}
      />
    </div>
  );
}
