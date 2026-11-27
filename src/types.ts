/** Shared Stage 1 domain types for JARVIS Phone Edition. */

export type Screen =
  | 'home'
  | 'assistant'
  | 'notes'
  | 'tasks'
  | 'reminders'
  | 'settings';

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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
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
export const APP_VERSION = '1.0';
export const APP_STAGE = 'Stage 1';
