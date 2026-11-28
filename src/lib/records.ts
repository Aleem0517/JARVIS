/**
 * JARVIS RECORD LAYER (Stage 4)
 * =============================
 * One place that loads, upgrades and saves the three productivity collections.
 *
 * Stage 1 stored minimal records (`Note{id,text,createdAt}`,
 * `Task{id,title,done,createdAt}`, `Reminder{id,title,datetime,createdAt}`).
 * Stage 4 adds titles, categories, pins, priorities, due dates and completion
 * data. `normalize*` upgrades a stored record in place, so existing user data is
 * preserved instead of being discarded or reset.
 */
import { useEffect, useState } from 'react';
import type { Note, Priority, Reminder, Task } from '../types';
import { DEFAULT_NOTE_CATEGORY } from '../types';
import { KEYS, readJSON, uid, writeJSON } from './storage';

type Raw = Record<string, unknown>;

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asPriority = (value: unknown): Priority =>
  value === 'high' || value === 'low' ? value : 'medium';

const isDateKey = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** First meaningful line of a note, used when a Stage 1 note has no title. */
export function deriveNoteTitle(text: string): string {
  const line =
    text
      .split('\n')
      .map((part) => part.trim())
      .find(Boolean) ?? '';
  if (!line) return 'Untitled note';
  return line.length > 64 ? `${line.slice(0, 63).trimEnd()}…` : line;
}

export function normalizeNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Raw;
  const text = asString(item.text);
  const storedTitle = asString(item.title).trim();
  if (!text && !storedTitle) return null;
  const createdAt = asNumber(item.createdAt, Date.now());
  return {
    id: asString(item.id) || uid(),
    title: storedTitle || deriveNoteTitle(text),
    text,
    category: asString(item.category).trim() || DEFAULT_NOTE_CATEGORY,
    pinned: Boolean(item.pinned),
    createdAt,
    updatedAt: asNumber(item.updatedAt, createdAt),
  };
}

export function normalizeTask(raw: unknown): Task | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Raw;
  const title = asString(item.title).trim();
  if (!title) return null;
  const done = Boolean(item.done);
  const createdAt = asNumber(item.createdAt, Date.now());
  const due = asString(item.dueDate);
  return {
    id: asString(item.id) || uid(),
    title,
    description: asString(item.description),
    dueDate: isDateKey(due) ? due : '',
    priority: asPriority(item.priority),
    done,
    createdAt,
    completedAt: done ? asNumber(item.completedAt, createdAt) : null,
  };
}

export function normalizeReminder(raw: unknown): Reminder | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Raw;
  const title = asString(item.title).trim();
  const datetime = asString(item.datetime);
  if (!title || !datetime) return null;
  const completed = Boolean(item.completed);
  return {
    id: asString(item.id) || uid(),
    title,
    description: asString(item.description),
    datetime,
    completed,
    completedAt: completed ? asNumber(item.completedAt, Date.now()) : null,
    createdAt: asNumber(item.createdAt, Date.now()),
  };
}

function migrateList<T>(raw: unknown, normalize: (item: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  for (const item of raw) {
    const next = normalize(item);
    if (next) out.push(next);
  }
  return out;
}

export const loadNotes = (): Note[] => migrateList(readJSON<unknown>(KEYS.notes, []), normalizeNote);
export const loadTasks = (): Task[] => migrateList(readJSON<unknown>(KEYS.tasks, []), normalizeTask);
export const loadReminders = (): Reminder[] =>
  migrateList(readJSON<unknown>(KEYS.reminders, []), normalizeReminder);

export const saveNotes = (list: Note[]): void => writeJSON(KEYS.notes, list);
export const saveTasks = (list: Task[]): void => writeJSON(KEYS.tasks, list);
export const saveReminders = (list: Reminder[]): void => writeJSON(KEYS.reminders, list);

/**
 * Collection hook: reads once (upgrading stored records), then mirrors every
 * change back to localStorage. Components never touch localStorage directly.
 */
function useCollection<T>(
  key: string,
  normalize: (item: unknown) => T | null,
): [T[], (updater: (previous: T[]) => T[]) => void] {
  const [items, setItems] = useState<T[]>(() => {
    const upgraded = migrateList(readJSON<unknown>(key, []), normalize);
    writeJSON(key, upgraded);
    return upgraded;
  });

  useEffect(() => {
    writeJSON(key, items);
  }, [key, items]);

  return [items, (updater) => setItems((previous) => updater(previous))];
}

export const useNotes = () => useCollection<Note>(KEYS.notes, normalizeNote);
export const useTasks = () => useCollection<Task>(KEYS.tasks, normalizeTask);
export const useReminders = () => useCollection<Reminder>(KEYS.reminders, normalizeReminder);

/* ------------------------------------------------------------------ dates */

const pad = (value: number) => value.toString().padStart(2, '0');

/** Local calendar day as `YYYY-MM-DD` (never UTC, so "today" matches the phone). */
export function dayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isOverdue(task: Task, now: Date = new Date()): boolean {
  return !task.done && Boolean(task.dueDate) && task.dueDate < dayKey(now);
}

export function isDueToday(task: Task, now: Date = new Date()): boolean {
  return !task.done && task.dueDate === dayKey(now);
}

export function formatDueLabel(task: Task, now: Date = new Date()): string {
  if (!task.dueDate) return 'No due date';
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 86400000));
  const yesterday = dayKey(new Date(now.getTime() - 86400000));
  if (task.dueDate === today) return 'Due today';
  if (task.dueDate === tomorrow) return 'Due tomorrow';
  if (task.dueDate === yesterday) return 'Due yesterday';
  const parsed = new Date(`${task.dueDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'Due date invalid';
  return `Due ${new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
  }).format(parsed)}`;
}

export type TaskSort = 'created' | 'due' | 'priority' | 'title';
export type TaskFilter = 'all' | 'open' | 'done' | 'today' | 'overdue' | 'high';

export function filterTasks(list: Task[], filter: TaskFilter, query = ''): Task[] {
  const needle = query.trim().toLowerCase();
  return list.filter((task) => {
    if (needle) {
      const haystack = `${task.title} ${task.description}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    switch (filter) {
      case 'open':
        return !task.done;
      case 'done':
        return task.done;
      case 'today':
        return isDueToday(task);
      case 'overdue':
        return isOverdue(task);
      case 'high':
        return task.priority === 'high' && !task.done;
      default:
        return true;
    }
  });
}

const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

export function sortTasks(list: Task[], sort: TaskSort): Task[] {
  const copy = [...list];
  switch (sort) {
    case 'due':
      return copy.sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (!a.dueDate && !b.dueDate) return b.createdAt - a.createdAt;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });
    case 'priority':
      return copy.sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        const rank = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
        return rank !== 0 ? rank : b.createdAt - a.createdAt;
      });
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    default:
      return copy.sort((a, b) => b.createdAt - a.createdAt);
  }
}

export interface TaskStats {
  total: number;
  done: number;
  pending: number;
  overdue: number;
  dueToday: number;
  highPriority: number;
  doneToday: number;
  percent: number;
}

export function taskStats(list: Task[], now: Date = new Date()): TaskStats {
  const total = list.length;
  const done = list.filter((task) => task.done).length;
  const pending = total - done;
  const overdue = list.filter((task) => isOverdue(task, now)).length;
  const dueToday = list.filter((task) => isDueToday(task, now)).length;
  const highPriority = list.filter((task) => !task.done && task.priority === 'high').length;
  const today = dayKey(now);
  const doneToday = list.filter(
    (task) => task.done && task.completedAt !== null && dayKey(new Date(task.completedAt)) === today,
  ).length;
  const todayScope = doneToday + pending;
  return {
    total,
    done,
    pending,
    overdue,
    dueToday,
    highPriority,
    doneToday,
    percent: todayScope === 0 ? 0 : Math.round((doneToday / todayScope) * 100),
  };
}

/** Reminders that are still ahead of us (and not ticked off). */
export function upcomingReminders(list: Reminder[], now: Date = new Date()): Reminder[] {
  return list
    .filter((reminder) => !reminder.completed && new Date(reminder.datetime).getTime() >= now.getTime())
    .sort((a, b) => a.datetime.localeCompare(b.datetime));
}

/** Reminders whose time has passed, plus any ticked off by the user. */
export function pastReminders(list: Reminder[], now: Date = new Date()): Reminder[] {
  return list
    .filter((reminder) => reminder.completed || new Date(reminder.datetime).getTime() < now.getTime())
    .sort((a, b) => b.datetime.localeCompare(a.datetime));
}

export type NoteSort = 'newest' | 'oldest' | 'title';

export function sortNotes(list: Note[], sort: NoteSort): Note[] {
  const pinnedFirst = (a: Note, b: Note) => Number(b.pinned) - Number(a.pinned);
  const copy = [...list];
  switch (sort) {
    case 'oldest':
      return copy.sort((a, b) => pinnedFirst(a, b) || a.createdAt - b.createdAt);
    case 'title':
      return copy.sort(
        (a, b) => pinnedFirst(a, b) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
      );
    default:
      return copy.sort((a, b) => pinnedFirst(a, b) || b.updatedAt - a.updatedAt);
  }
}

export function noteCategories(list: Note[]): string[] {
  const set = new Set<string>();
  for (const note of list) set.add(note.category || DEFAULT_NOTE_CATEGORY);
  return [...set].sort((a, b) => a.localeCompare(b));
}
