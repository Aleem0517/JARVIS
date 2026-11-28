/**
 * JARVIS CONTACTS (Stage 5)
 * ========================
 * Manually saved names and numbers only. JARVIS never reads the device address
 * book: browsers cannot expose it, and silently importing private contacts
 * would break the privacy promise. Everything here stays on this device.
 */
import type { Contact } from '../types';
import { KEYS, readJSON, uid, writeJSON } from './storage';

interface RawContact {
  id?: unknown;
  name?: unknown;
  phone?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

/** Keeps an optional leading `+` plus the digits, so `tel:` links stay valid. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return `${plus ? '+' : ''}${digits}`;
}

/** Local numbers need at least 5 digits; E.164 allows up to 15. */
export function isValidPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (!/^[\d\s()+.\-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 5 && digits.length <= 20;
}

/** Groups digits for readability without changing what is dialled. */
export function formatPhone(raw: string): string {
  const normalized = normalizePhone(raw);
  if (!normalized) return '';
  const plus = normalized.startsWith('+');
  const digits = plus ? normalized.slice(1) : normalized;
  if (digits.length <= 4) return normalized;
  const grouped = digits.replace(/(\d{3,4})(?=\d)/g, '$1 ').trim();
  return plus ? `+${grouped}` : grouped;
}

function cleanName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Defensive upgrade of stored rows; older or corrupt entries are repaired. */
function normalizeContact(raw: RawContact, index: number): Contact | null {
  const phone = typeof raw.phone === 'string' ? normalizePhone(raw.phone) : '';
  const rawName = typeof raw.name === 'string' ? cleanName(raw.name) : '';
  if (!phone && !rawName) return null;
  const name = rawName || formatPhone(phone);
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
    ? raw.createdAt
    : Date.now() + index;
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
    ? raw.updatedAt
    : createdAt;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    name,
    phone,
    createdAt,
    updatedAt,
  };
}

export function loadContacts(): Contact[] {
  const raw = readJSON<RawContact[]>(KEYS.contacts, []);
  if (!Array.isArray(raw)) return [];
  const list = raw
    .map((item, index) => normalizeContact(item ?? {}, index))
    .filter((item): item is Contact => item !== null);
  return sortContacts(list);
}

export function saveContacts(list: Contact[]): void {
  writeJSON(KEYS.contacts, list);
}

export function sortContacts(list: Contact[]): Contact[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Inserts or replaces a contact and stamps `updatedAt`. */
export function upsertContact(
  list: Contact[],
  input: { id?: string; name: string; phone: string },
): Contact[] {
  const now = Date.now();
  const name = cleanName(input.name);
  const phone = normalizePhone(input.phone);
  const existing = input.id ? list.find((contact) => contact.id === input.id) : undefined;
  if (existing) {
    return sortContacts(
      list.map((contact) =>
        contact.id === existing.id ? { ...contact, name, phone, updatedAt: now } : contact,
      ),
    );
  }
  return sortContacts([
    ...list,
    { id: uid(), name, phone, createdAt: now, updatedAt: now },
  ]);
}

export function removeContact(list: Contact[], id: string): Contact[] {
  return list.filter((contact) => contact.id !== id);
}

export function searchContacts(list: Contact[], query: string): Contact[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return list;
  const digits = needle.replace(/\D/g, '');
  return list.filter((contact) => {
    if (contact.name.toLowerCase().includes(needle)) return true;
    if (digits.length >= 2 && normalizePhone(contact.phone).includes(digits)) return true;
    return false;
  });
}

/** Best-effort name match used by "Jarvis, call Alex" commands. */
export function findContactByName(list: Contact[], name: string): Contact | undefined {
  const needle = name
    .toLowerCase()
    .replace(/\b(my|the|a|an|contact|contacts|phone|number|please)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!needle) return undefined;

  const scored = list
    .map((contact) => {
      const haystack = contact.name.toLowerCase();
      let score = 0;
      if (haystack === needle) score += 30;
      else if (haystack.startsWith(needle)) score += 16;
      else if (haystack.includes(needle)) score += 10;
      for (const term of needle.split(' ')) {
        if (term.length > 1 && haystack.includes(term)) score += term.length;
      }
      return { contact, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.contact;
}

/** Splits "Alex Morgan 07700 900123" into a name and a number. */
export function splitContactPhrase(text: string): { name: string; phone: string } {
  const trimmed = text.trim();
  const numberMatch = /(\+?[\d][\d\s().-]{4,})$/.exec(trimmed);
  if (!numberMatch) return { name: cleanName(trimmed), phone: '' };
  const phone = numberMatch[1].trim();
  const name = cleanName(trimmed.slice(0, trimmed.length - phone.length).replace(/[,;:-]+$/, ''));
  return { name, phone };
}
