import { useState } from 'react';
import type { Conversation, Screen } from '../types';
import {
  conversationPreview,
  countUserMessages,
  loadConversations,
  removeConversation,
  renameConversation,
  saveConversations,
  sortConversations,
} from '../lib/conversations';
import { KEYS, readJSON, writeJSON } from '../lib/storage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ScreenHead } from '../components/ScreenHead';
import {
  IconChat,
  IconCheck,
  IconChevronLeft,
  IconPlus,
  IconTrash,
} from '../components/Icons';
import { formatShortStamp } from '../lib/time';

interface HistoryScreenProps {
  onNavigate: (screen: Screen) => void;
}

/** Stage 2: locally saved conversations — reopen, rename or delete. */
export default function HistoryScreen({ onNavigate }: HistoryScreenProps) {
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    sortConversations(loadConversations()),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);
  const [notice, setNotice] = useState('');

  function openConversation(id: string) {
    writeJSON(KEYS.activeConversation, id);
    onNavigate('assistant');
  }

  function startNewChat() {
    writeJSON(KEYS.activeConversation, null);
    onNavigate('assistant');
  }

  function startRename(conversation: Conversation) {
    setEditingId(conversation.id);
    setTitleDraft(conversation.title);
    setNotice('');
  }

  function saveRename(conversation: Conversation) {
    const next = renameConversation(conversations, conversation.id, titleDraft);
    saveConversations(next);
    setConversations(sortConversations(next));
    setEditingId(null);
    setTitleDraft('');
    setNotice('Conversation renamed.');
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    const next = removeConversation(conversations, pendingDelete.id);
    saveConversations(next);
    setConversations(sortConversations(next));
    const active = readJSON<string | null>(KEYS.activeConversation, null);
    if (active && active === pendingDelete.id) {
      writeJSON(KEYS.activeConversation, null);
    }
    setPendingDelete(null);
    setNotice('Conversation deleted.');
  }

  return (
    <section className="screen" aria-label="Chat history">
      <div className="screen-back">
        <button
          type="button"
          className="icon-btn"
          aria-label="Back to assistant"
          onClick={() => onNavigate('assistant')}
        >
          <IconChevronLeft width={18} height={18} />
        </button>
      </div>

      <ScreenHead
        title="Chat History"
        subtitle="Saved on this device"
        badge={<span className="count-badge">{conversations.length}</span>}
      />

      <button type="button" className="btn btn-primary btn-block" onClick={startNewChat}>
        <IconPlus width={18} height={18} />
        Start new conversation
      </button>

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      {conversations.length === 0 ? (
        <div className="empty">
          No saved conversations yet. Chats are kept automatically after your
          first exchange.
        </div>
      ) : (
        <ul className="history-list">
          {conversations.map((conversation) => (
            <li key={conversation.id} className="history-card">
              {editingId === conversation.id ? (
                <div className="memory-edit">
                  <input
                    className="input"
                    type="text"
                    value={titleDraft}
                    maxLength={60}
                    aria-label="Conversation title"
                    onChange={(event) => setTitleDraft(event.target.value)}
                  />
                  <div className="memory-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => saveRename(conversation)}
                    >
                      <IconCheck width={15} height={15} />
                      Save name
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="history-main"
                    onClick={() => openConversation(conversation.id)}
                    aria-label={`Open conversation: ${conversation.title}`}
                  >
                    <span className="history-title">{conversation.title}</span>
                    <span className="history-preview">
                      {conversationPreview(conversation)}
                    </span>
                    <span className="history-meta">
                      <IconChat width={13} height={13} />
                      {countUserMessages(conversation)} messages ·{' '}
                      {formatShortStamp(conversation.updatedAt)}
                    </span>
                  </button>
                  <div className="history-actions">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => startRename(conversation)}
                      aria-label={`Rename conversation: ${conversation.title}`}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="link-btn link-btn--danger"
                      onClick={() => setPendingDelete(conversation)}
                      aria-label={`Delete conversation: ${conversation.title}`}
                    >
                      <IconTrash width={14} height={14} />
                      Delete
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this conversation?"
        message={
          pendingDelete
            ? `“${pendingDelete.title}” and its ${countUserMessages(pendingDelete)} messages will be removed from this device.`
            : ''
        }
        confirmLabel="Delete conversation"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
