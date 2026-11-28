/**
 * JARVIS MEMORY SYSTEM (Stage 2)
 * ==============================
 * Local, device-only store for facts the user explicitly asks JARVIS to keep.
 *
 * Safety rule: credentials never enter memory. `screenMemoryText()` rejects
 * passwords, PINs, API keys, tokens, card numbers and identity numbers before
 * anything is written, so a careless "remember my password is…" cannot leak
 * into storage, the prompt sent to a provider, or a chat history export.
 *
 * All functions are pure with respect to the DOM except the load/save helpers,
 * which are the only place localStorage is touched.
 */
import type { Memory } from '../types';
import { KEYS, readJSON, uid, writeJSON } from './storage';

const MAX_MEMORIES = 200;
const MAX_LENGTH = 300;

const BLOCKED: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(password|passwd|passcode|pass phrase|pincode|pin code)\b/i,
    reason: 'a password or PIN',
  },
  {
    pattern:
      /\b(api[\s-]?key|secret[\s-]?key|access[\s-]?token|refresh[\s-]?token|auth[\s-]?token|bearer\s+\S+|private[\s-]?key|seed[\s-]?phrase|recovery[\s-]?phrase)\b/i,
    reason: 'an API key, token or recovery phrase',
  },
  {
    pattern: /\bsk-[A-Za-z0-9_-]{8,}|\bghp_[A-Za-z0-9]{8,}|\bxox[bap]-[A-Za-z0-9-]{8,}/,
    reason: 'an API key or access token',
  },
  {
    pattern: /\b(cvv|cvc|card number|credit card|debit card|sort code|iban)\b/i,
    reason: 'payment card details',
  },
  {
    pattern: /\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/,
    reason: 'payment card details',
  },
  {
    pattern: /\b(ssn|social security|passport number|national insurance)\b/i,
    reason: 'identity document numbers',
  },
];

export type MemoryCheck = { ok: true } | { ok: false; reason: string };

/** Refuses credential-like text; returns a plain-language reason when blocked. */
export function screenMemoryText(text: string): MemoryCheck {
  const trimmed = text.trim();
  if (trimmed.length < 3) {
    return { ok: false, reason: 'That is too short to remember. Give me a full sentence.' };
  }
  if (trimmed.length > MAX_LENGTH) {
    return {
      ok: false,
      reason: `Please keep memories under ${MAX_LENGTH} characters so I stay useful.`,
    };
  }
  for (const rule of BLOCKED) {
    if (rule.pattern.test(trimmed)) {
      return {
        ok: false,
        reason: `I will not store ${rule.reason}. Keep credentials out of chat — JARVIS never saves them.`,
      };
    }
  }
  return { ok: true };
}

export function loadMemories(): Memory[] {
  const stored = readJSON<Memory[]>(KEYS.memory, []);
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((item): item is Memory => Boolean(item) && typeof item.text === 'string')
    .map((item) => ({
      id: item.id ?? uid(),
      text: item.text,
      createdAt: item.createdAt ?? Date.now(),
      updatedAt: item.updatedAt ?? item.createdAt ?? Date.now(),
      source: item.source === 'command' ? 'command' : 'user',
    }));
}

export function saveMemories(list: Memory[]): void {
  writeJSON(KEYS.memory, list.slice(0, MAX_MEMORIES));
}

export type MemoryWrite =
  | { ok: true; memory: Memory; list: Memory[] }
  | { ok: false; reason: string };

/** Adds one memory, de-duplicating identical text (case-insensitive). */
export function addMemory(
  text: string,
  source: Memory['source'] = 'user',
): MemoryWrite {
  const check = screenMemoryText(text);
  if (!check.ok) return { ok: false, reason: check.reason };

  const clean = text.trim();
  const list = loadMemories();
  const duplicate = list.find(
    (item) => item.text.toLowerCase() === clean.toLowerCase(),
  );
  if (duplicate) {
    return {
      ok: false,
      reason: 'I already remember that. You can edit it in the Memory section.',
    };
  }

  const now = Date.now();
  const memory: Memory = {
    id: uid(),
    text: clean,
    createdAt: now,
    updatedAt: now,
    source,
  };
  const next = [memory, ...list].slice(0, MAX_MEMORIES);
  saveMemories(next);
  return { ok: true, memory, list: next };
}

export function updateMemory(id: string, text: string): MemoryWrite {
  const check = screenMemoryText(text);
  if (!check.ok) return { ok: false, reason: check.reason };

  const clean = text.trim();
  const list = loadMemories();
  const existing = list.find((item) => item.id === id);
  if (!existing) return { ok: false, reason: 'That memory no longer exists.' };

  const memory: Memory = { ...existing, text: clean, updatedAt: Date.now() };
  const next = list.map((item) => (item.id === id ? memory : item));
  saveMemories(next);
  return { ok: true, memory, list: next };
}

export function deleteMemory(id: string): Memory[] {
  const next = loadMemories().filter((item) => item.id !== id);
  saveMemories(next);
  return next;
}

export function clearMemories(): void {
  saveMemories([]);
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'am', 'was', 'were', 'be', 'been', 'being',
  'i', 'you', 'my', 'me', 'your', 'it', 'its', 'of', 'to', 'in', 'on', 'for',
  'and', 'or', 'but', 'that', 'this', 'what', 'whats', 'do', 'does', 'did',
  'about', 'can', 'could', 'would', 'should', 'have', 'has', 'had', 'with',
  'tell', 'know', 'remember', 'please', 'jarvis', 's', 't', 're', 'm',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

/** Memories that share meaningful words with the question, best match first. */
export function findRelevantMemories(
  query: string,
  list: Memory[] = loadMemories(),
  limit = 4,
): Memory[] {
  const queryTokens = new Set(tokenize(query));
  if (queryTokens.size === 0) return [];

  const scored = list
    .map((memory) => {
      const tokens = tokenize(memory.text);
      let score = 0;
      for (const token of tokens) {
        if (queryTokens.has(token)) score += 1;
        else if (
          [...queryTokens].some(
            (q) => q.startsWith(token.slice(0, 4)) || token.startsWith(q.slice(0, 4)),
          )
        ) {
          score += 0.4;
        }
      }
      return { memory, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.memory.updatedAt - a.memory.updatedAt)
    .slice(0, limit);

  return scored.map((entry) => entry.memory);
}

/** Compact bullet list used inside the provider system prompt. */
export function formatMemoriesForPrompt(list: Memory[]): string {
  if (list.length === 0) return '';
  return list.map((memory) => `- ${memory.text}`).join('\n');
}
