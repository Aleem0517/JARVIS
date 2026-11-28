/**
 * Shared domain types for JARVIS Phone Edition.
 *
 * Stage 1 screens and records are unchanged; Stage 2 adds memories,
 * conversations and the AI connection status shape.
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

export interface Note {
  id: string;
  text: string;
  createdAt: number;
}

export interface Task {
  id: string;
  title: string;
  done: boolean;
  createdAt: number;
}

export interface Reminder {
  id: string;
  title: string;
  /** Local datetime string from `<input type="datetime-local">`, e.g. 2026-05-12T18:30 */
  datetime: string;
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
export const APP_VERSION = '3.0';
export const APP_STAGE = 'Stage 3';
