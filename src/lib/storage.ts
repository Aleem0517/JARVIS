/**
 * Local persistence layer for JARVIS Phone Edition.
 *
 * Everything — including Stage 2 memories and conversations — stays on the
 * device with localStorage. Screens never touch localStorage directly, so a
 * future synced backend only requires changing the helpers here.
 */
import { useEffect, useState } from 'react';

const PREFIX = 'jarvis.v1.';

export const KEYS = {
  notes: `${PREFIX}notes`,
  tasks: `${PREFIX}tasks`,
  reminders: `${PREFIX}reminders`,
  chat: `${PREFIX}chat`,
  theme: `${PREFIX}theme`,
  // Stage 2
  memory: `${PREFIX}memory`,
  conversations: `${PREFIX}conversations`,
  activeConversation: `${PREFIX}active-conversation`,
  // Stage 3
  voice: `${PREFIX}voice`,
  // Stage 5
  contacts: `${PREFIX}contacts`,
  notifications: `${PREFIX}notifications`,
  notificationLog: `${PREFIX}notification-log`,
  callLog: `${PREFIX}call-log`,
  pendingCall: `${PREFIX}pending-call`,
  // Stage 6
  preferences: `${PREFIX}preferences`,
  automations: `${PREFIX}automations`,
  automationRuns: `${PREFIX}automation-runs`,
} as const;

export const ALL_KEYS: string[] = Object.values(KEYS);

export function isStorageAvailable(): boolean {
  try {
    const probe = `${PREFIX}probe`;
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJSON<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be full or blocked (private mode); the UI keeps working in memory.
  }
}

/** State hook that mirrors its value into localStorage on every change. */
export function usePersistentState<T>(key: string, initial: T | (() => T)) {
  const [state, setState] = useState<T>(() => {
    const fallback =
      typeof initial === 'function' ? (initial as () => T)() : initial;
    return readJSON<T>(key, fallback);
  });

  useEffect(() => {
    writeJSON(key, state);
  }, [key, state]);

  return [state, setState] as const;
}

export function uid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through to the manual id below
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Bytes and key count currently used by JARVIS on this device. */
export function storageStats(): { bytes: number; keys: number } {
  let bytes = 0;
  let keys = 0;
  for (const key of ALL_KEYS) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) {
        keys += 1;
        bytes += raw.length * 2; // approximate UTF-16 size
      }
    } catch {
      // ignore blocked storage
    }
  }
  return { bytes, keys };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Removes every JARVIS key. Returns true when storage was reachable. */
export function clearAllData(): boolean {
  let ok = true;
  for (const key of ALL_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      ok = false;
    }
  }
  return ok;
}
