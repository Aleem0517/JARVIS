/**
 * JARVIS SMART NOTIFICATIONS (Stage 5)
 * ====================================
 * Real browser notifications through the Notifications API and a small service
 * worker that handles taps. There is no push server, so JARVIS can only notify
 * while the app is open in a tab (or installed and running). The UI states that
 * limitation instead of promising reliable background alerts.
 *
 * Duplicate protection: every delivered item is recorded in a local ledger keyed
 * by record id + due time, so a reminder or deadline notifies once.
 */
import { useCallback } from 'react';
import type {
  NotificationPermissionState,
  NotificationPreferences,
  NotificationSweepResult,
} from '../types';
import { loadReminders, loadTasks } from './records';
import { KEYS, readJSON, usePersistentState, writeJSON } from './storage';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: false,
  reminders: true,
  tasks: true,
  leadMinutes: 10,
};

export const LEAD_RANGE = { min: 0, max: 120, step: 5 } as const;

export function normalizeNotificationPreferences(
  input: Partial<NotificationPreferences> | null | undefined,
): NotificationPreferences {
  const base = DEFAULT_NOTIFICATION_PREFERENCES;
  if (!input || typeof input !== 'object') return { ...base };
  const lead = Number(input.leadMinutes);
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : base.enabled,
    reminders: typeof input.reminders === 'boolean' ? input.reminders : base.reminders,
    tasks: typeof input.tasks === 'boolean' ? input.tasks : base.tasks,
    leadMinutes: Number.isFinite(lead)
      ? Math.min(LEAD_RANGE.max, Math.max(LEAD_RANGE.min, Math.round(lead)))
      : base.leadMinutes,
  };
}

export function loadNotificationPreferences(): NotificationPreferences {
  return normalizeNotificationPreferences(
    readJSON<Partial<NotificationPreferences>>(KEYS.notifications, {}),
  );
}

export function useNotificationPreferences() {
  const [stored, setStored] = usePersistentState<NotificationPreferences>(
    KEYS.notifications,
    DEFAULT_NOTIFICATION_PREFERENCES,
  );
  const prefs = normalizeNotificationPreferences(stored);
  const update = useCallback(
    (patch: Partial<NotificationPreferences>) => {
      setStored((previous) =>
        normalizeNotificationPreferences({
          ...normalizeNotificationPreferences(previous),
          ...patch,
        }),
      );
    },
    [setStored],
  );
  return { prefs, update };
}

/* ------------------------------------------------------------- permission */

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): NotificationPermissionState {
  if (!notificationsSupported()) return 'unsupported';
  const permission = Notification.permission;
  if (permission === 'granted' || permission === 'denied') return permission;
  return 'default';
}

export function permissionLabel(state: NotificationPermissionState): string {
  switch (state) {
    case 'granted':
      return 'Permission granted';
    case 'denied':
      return 'Permission blocked';
    case 'default':
      return 'Permission not requested';
    default:
      return 'Not supported here';
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (!notificationsSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' || result === 'denied' ? result : 'default';
  } catch {
    return notificationPermission();
  }
}

/* --------------------------------------------------------- service worker */

let workerPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/** Registers `/sw.js` once; returns null when service workers are unavailable. */
export function registerNotificationWorker(): Promise<ServiceWorkerRegistration | null> {
  if (workerPromise) return workerPromise;
  workerPromise = (async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    try {
      return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    } catch {
      return null;
    }
  })();
  return workerPromise;
}

/* ---------------------------------------------------------------- ledger */

type Ledger = Record<string, number>;

function loadLedger(): Ledger {
  const raw = readJSON<Ledger>(KEYS.notificationLog, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const clean: Ledger = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'number' && value > cutoff) clean[key] = value;
  }
  return clean;
}

function saveLedger(ledger: Ledger): void {
  writeJSON(KEYS.notificationLog, ledger);
}

/* --------------------------------------------------------------- delivery */

interface Outgoing {
  key: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

async function deliver(item: Outgoing): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  const options: NotificationOptions = {
    body: item.body,
    tag: item.tag,
    data: { url: item.url },
    icon: '/jarvis-icon.svg',
    badge: '/jarvis-icon.svg',
  };

  const registration = await registerNotificationWorker();
  if (registration) {
    try {
      await registration.showNotification(item.title, options);
      return true;
    } catch {
      // fall through to the page-level Notification constructor
    }
  }

  try {
    const notification = new Notification(item.title, options);
    notification.onclick = () => {
      window.focus();
      window.location.assign(item.url);
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ sweep */

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatMoment(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function formatDueDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(parsed);
}

/**
 * Delivers every reminder/deadline that is due for a notification right now.
 * Safe to call often: the ledger prevents repeats.
 */
export async function runNotificationSweep(
  prefs: NotificationPreferences,
): Promise<NotificationSweepResult> {
  if (!notificationsSupported()) {
    return { delivered: 0, pending: 0, reason: 'This browser does not support notifications.' };
  }
  if (!prefs.enabled) {
    return { delivered: 0, pending: 0, reason: 'Notifications are switched off.' };
  }
  const permission = notificationPermission();
  if (permission !== 'granted') {
    return {
      delivered: 0,
      pending: 0,
      reason:
        permission === 'denied'
          ? 'Notification permission is blocked in the browser.'
          : 'Notification permission has not been granted yet.',
    };
  }

  const now = Date.now();
  const ledger = loadLedger();
  const outgoing: Outgoing[] = [];

  if (prefs.reminders) {
    for (const reminder of loadReminders()) {
      if (reminder.completed) continue;
      const due = new Date(reminder.datetime).getTime();
      if (Number.isNaN(due)) continue;
      const key = `reminder:${reminder.id}:${reminder.datetime}`;
      if (ledger[key]) continue;
      if (now < due - prefs.leadMinutes * 60_000) continue;
      // A reminder older than half a day is stale; do not ping about it.
      if (now > due + 12 * 60 * 60_000) continue;
      outgoing.push({
        key,
        title: `Reminder: ${reminder.title}`,
        body: `${formatMoment(reminder.datetime)}${
          reminder.description ? ` · ${reminder.description}` : ''
        } · Tap to open JARVIS.`,
        url: `/?open=reminders&id=${encodeURIComponent(reminder.id)}`,
        tag: `jarvis-reminder-${reminder.id}`,
      });
    }
  }

  if (prefs.tasks) {
    const todayKey = localDateKey(new Date(now));
    for (const task of loadTasks()) {
      if (task.done || !task.dueDate) continue;
      const key = `task:${task.id}:${task.dueDate}`;
      if (ledger[key]) continue;
      const overdue = task.dueDate < todayKey;
      if (!overdue && task.dueDate !== todayKey) continue;
      outgoing.push({
        key,
        title: overdue ? `Overdue task: ${task.title}` : `Due today: ${task.title}`,
        body: `${overdue ? 'Was due' : 'Due'} ${formatDueDate(task.dueDate)} · ${
          task.priority
        } priority · Tap to open JARVIS.`,
        url: `/?open=tasks&id=${encodeURIComponent(task.id)}`,
        tag: `jarvis-task-${task.id}`,
      });
    }
  }

  let delivered = 0;
  for (const item of outgoing) {
    const ok = await deliver(item);
    if (ok) {
      ledger[item.key] = now;
      delivered += 1;
    }
  }
  if (delivered > 0) saveLedger(ledger);

  return {
    delivered,
    pending: outgoing.length - delivered,
    reason:
      outgoing.length === 0
        ? 'Nothing is due for a notification right now.'
        : delivered === 0
          ? 'The browser refused to display the notification.'
          : undefined,
  };
}

/** Sends one real notification so the user can verify the permission works. */
export async function sendTestNotification(): Promise<{ ok: boolean; message: string }> {
  if (!notificationsSupported()) {
    return { ok: false, message: 'This browser does not support notifications.' };
  }
  if (notificationPermission() !== 'granted') {
    return { ok: false, message: 'Notification permission has not been granted.' };
  }
  const ok = await deliver({
    key: 'test',
    title: 'JARVIS notifications online',
    body: 'This is a real browser notification from JARVIS. Tapping it opens the app.',
    url: '/?open=settings',
    tag: 'jarvis-test',
  });
  return ok
    ? { ok: true, message: 'Test notification sent through the browser.' }
    : { ok: false, message: 'The browser refused to display the notification.' };
}
