/**
 * Shared domain types for JARVIS Phone Edition.
 *
 * Stage 1 screens and records are unchanged; Stage 2 adds memories,
 * conversations and the AI connection status shape. Stage 4 extends the
 * productivity records (notes, tasks, reminders) without removing a single
 * Stage 1–3 field — older stored records are upgraded by src/lib/records.ts.
 */

export type Screen =
  | 'home'
  | 'assistant'
  | 'notes'
  | 'tasks'
  | 'reminders'
  | 'settings'
  | 'memory'
  | 'history'
  | 'voice';

export type Priority = 'low' | 'medium' | 'high';

export const PRIORITIES: Priority[] = ['low', 'medium', 'high'];

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const PRIORITY_RANK: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/** Default category used when a note is saved without one. */
export const DEFAULT_NOTE_CATEGORY = 'General';

export interface Note {
  id: string;
  /** Stage 1 notes have no title; the first line of `text` is used instead. */
  title: string;
  text: string;
  /** Free-form category label, e.g. "Work", "Ideas". */
  category: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  /** `YYYY-MM-DD` from `<input type="date">`, or '' when no due date is set. */
  dueDate: string;
  priority: Priority;
  done: boolean;
  createdAt: number;
  completedAt: number | null;
}

export interface Reminder {
  id: string;
  title: string;
  description: string;
  /** Local datetime string from `<input type="datetime-local">`, e.g. 2026-05-12T18:30 */
  datetime: string;
  /** Stage 4: reminders can be ticked off without being deleted. */
  completed: boolean;
  completedAt: number | null;
  createdAt: number;
}

/** Where a reply came from, so the UI never passes demo output off as real AI. */
export type ReplySource = 'demo' | 'provider' | 'command';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  /** Absent on messages saved by Stage 1; treated as 'demo' when rendering. */
  source?: ReplySource;
  /** True when the engine could not produce an answer (network/provider failure). */
  failed?: boolean;
}

/** A fact the user explicitly asked JARVIS to remember. */
export interface Memory {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  /** 'user' typed it in the Memory screen, 'command' came from a chat instruction. */
  source: 'user' | 'command';
}

/** A saved chat session. */
export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export type AiMode = 'demo' | 'provider';

/** Reported by the backend; contains no secrets. */
export interface AiStatus {
  connected: boolean;
  mode: AiMode;
  provider: string;
  model: string;
  message: string;
}

export type ThemeId = 'dark' | 'navy' | 'cyan';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  description: string;
  swatch: [string, string];
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'dark',
    label: 'Dark Core',
    description: 'Deep black with electric blue and cyan.',
    swatch: ['#3b82ff', '#22e6ff'],
  },
  {
    id: 'navy',
    label: 'Deep Navy',
    description: 'Softer navy backdrop, brighter blue glow.',
    swatch: ['#4d8dff', '#7a6bff'],
  },
  {
    id: 'cyan',
    label: 'Cyan Pulse',
    description: 'Near-black with a stronger cyan signature.',
    swatch: ['#00e5ff', '#25ffd0'],
  },
];

export const APP_NAME = 'JARVIS';
export const APP_VERSION = '4.0';
export const APP_STAGE = 'Stage 4';
