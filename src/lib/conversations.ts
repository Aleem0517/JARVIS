/**
 * JARVIS CHAT HISTORY (Stage 2)
 * =============================
 * Conversations are stored locally, one array under a single key, so a device
 * keeps its own history with no account or server. The UI treats these helpers
 * as the only entry point, which keeps persistence swappable later.
 */
import type { ChatMessage, Conversation } from '../types';
import { KEYS, readJSON, uid, writeJSON } from './storage';

const MAX_CONVERSATIONS = 40;
const MAX_MESSAGES = 200;
const TITLE_LENGTH = 46;

const UNTITLED = 'New conversation';

export function loadConversations(): Conversation[] {
  const stored = readJSON<Conversation[]>(KEYS.conversations, []);
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((item): item is Conversation => Boolean(item) && Array.isArray(item.messages))
    .map((item) => ({
      id: item.id ?? uid(),
      title: typeof item.title === 'string' && item.title.trim() ? item.title : UNTITLED,
      createdAt: item.createdAt ?? Date.now(),
      updatedAt: item.updatedAt ?? item.createdAt ?? Date.now(),
      messages: item.messages,
    }));
}

export function saveConversations(list: Conversation[]): void {
  writeJSON(KEYS.conversations, sortConversations(list).slice(0, MAX_CONVERSATIONS));
}

export function createConversation(title = UNTITLED): Conversation {
  const now = Date.now();
  return { id: uid(), title, createdAt: now, updatedAt: now, messages: [] };
}

/** First user line, trimmed — the same rule used for history titles. */
export function deriveTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((message) => message.role === 'user');
  if (!firstUser) return UNTITLED;
  const flat = firstUser.text.replace(/\s+/g, ' ').trim();
  if (flat.length <= TITLE_LENGTH) return flat;
  return `${flat.slice(0, TITLE_LENGTH - 1).trimEnd()}…`;
}

export function trimMessages(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length <= MAX_MESSAGES) return messages;
  return messages.slice(messages.length - MAX_MESSAGES);
}

export function getConversation(
  list: Conversation[],
  id: string,
): Conversation | undefined {
  return list.find((item) => item.id === id);
}

/** Inserts or replaces a conversation, newest first, capped in size. */
export function upsertConversation(
  list: Conversation[],
  conversation: Conversation,
): Conversation[] {
  const prepared: Conversation = {
    ...conversation,
    title: deriveTitle(conversation.messages) || conversation.title,
    updatedAt: Date.now(),
    messages: trimMessages(conversation.messages),
  };
  const without = list.filter((item) => item.id !== conversation.id);
  return sortConversations([prepared, ...without]).slice(0, MAX_CONVERSATIONS);
}

export function renameConversation(
  list: Conversation[],
  id: string,
  title: string,
): Conversation[] {
  const clean = title.trim().slice(0, 60);
  if (!clean) return list;
  return list.map((item) =>
    item.id === id ? { ...item, title: clean, updatedAt: Date.now() } : item,
  );
}

export function removeConversation(
  list: Conversation[],
  id: string,
): Conversation[] {
  return list.filter((item) => item.id !== id);
}

export function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** One-line preview of the latest exchange, for the history list. */
export function conversationPreview(conversation: Conversation): string {
  const last = [...conversation.messages].reverse().find((message) => message.text);
  if (!last) return 'Empty conversation';
  const who = last.role === 'user' ? 'You' : 'JARVIS';
  const flat = last.text.replace(/\s+/g, ' ').trim();
  return `${who}: ${flat.length > 64 ? `${flat.slice(0, 63)}…` : flat}`;
}

export function countUserMessages(conversation: Conversation): number {
  return conversation.messages.filter((message) => message.role === 'user').length;
}
