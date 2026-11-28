/**
 * JARVIS COMMAND UNDERSTANDING (Stage 2)
 * ======================================
 * Recognises a small, predictable set of natural-language instructions before
 * they reach the AI engine, so phrases like "show my notes" and "remember that
 * …" always behave the same way — with or without a provider connected.
 *
 * Anything unrecognised returns `null` and is handled as ordinary conversation.
 */
import type { Memory } from '../types';

export type CommandKind =
  | 'remember'
  | 'recall'
  | 'notes'
  | 'tasks'
  | 'reminders'
  | 'new-chat'
  | 'clear-chat'
  | 'forget-all';

export interface ParsedCommand {
  kind: CommandKind;
  /** Captured fact for `remember`. */
  payload?: string;
}

/** Trailing punctuation and politeness that would otherwise confuse the match. */
function normalise(raw: string): string {
  return raw
    .trim()
    .replace(/^jarvis[,\s]+/i, '')
    .replace(/[.!?]+$/g, '')
    .trim();
}

const RECALL =
  /^(what do you (remember|know)|what have you (remembered|noted)|what's in (your )?memory|recall (my|what)|show (me )?(my )?memor(y|ies)|list (my )?memor(y|ies))/i;

const REMEMBER =
  /^(?:please\s+)?(?:remember|note down|note that|keep in mind|don'?t forget)\b[:\s]*(?:that\s+)?(.+)$/i;

const FORGET_ALL =
  /\b(forget (everything|all( of)? (my )?memor(y|ies))|delete all memor(y|ies)|clear (my )?memor(y|ies))\b/i;

const NEW_CHAT =
  /\b(start|begin|open|create)\b[^.]*\b(new|fresh|another)\b[^.]*\b(chat|conversation)\b/i;

const CLEAR_CHAT =
  /\b(clear|reset|wipe|delete)\b[^.]*\b(this|the|current)?\s*(chat|conversation)\b/i;

const SHOW_NOTES = /^(show|open|display|view|list|see|read)\b[^.]*\bnotes?\b/i;
const SHOW_TASKS = /^(show|open|display|view|list|see)\b[^.]*\b(tasks?|to-?dos?)\b/i;
const SHOW_REMINDERS = /^(show|open|display|view|list|see)\b[^.]*\b(reminders?)\b/i;

/** Returns the recognised command, or null for ordinary conversation. */
export function parseCommand(raw: string): ParsedCommand | null {
  const text = normalise(raw);
  if (!text) return null;

  if (RECALL.test(text)) return { kind: 'recall' };
  if (FORGET_ALL.test(text)) return { kind: 'forget-all' };
  if (CLEAR_CHAT.test(text)) return { kind: 'clear-chat' };
  if (NEW_CHAT.test(text)) return { kind: 'new-chat' };
  if (SHOW_NOTES.test(text)) return { kind: 'notes' };
  if (SHOW_TASKS.test(text)) return { kind: 'tasks' };
  if (SHOW_REMINDERS.test(text)) return { kind: 'reminders' };

  const remember = REMEMBER.exec(text);
  if (remember) {
    const payload = remember[1].trim().replace(/^["']|["']$/g, '').trim();
    if (payload.length >= 3) return { kind: 'remember', payload };
  }

  return null;
}

/** Human-readable list of what JARVIS remembers. */
export function formatRecall(memories: Memory[]): string {
  if (memories.length === 0) {
    return 'I have no saved memories yet. Tell me something like "remember that my favourite colour is blue" and I will keep it on this device.';
  }
  const lines = memories.map((memory, index) => `${index + 1}. ${memory.text}`);
  return [
    `I remember ${memories.length === 1 ? 'one fact' : `${memories.length} facts`} you asked me to keep:`,
    ...lines,
    '',
    'You can edit or remove any of these in the Memory section.',
  ].join('\n');
}
