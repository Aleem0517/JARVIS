/**
 * ON-DEVICE NOTE ANALYSIS (Stage 4)
 * ================================
 * Summary, rewrite and question-answering over the user's own notes.
 *
 * These are deterministic text tools that run entirely on the device — not a
 * language model. Every reply produced from this module is labelled as
 * on-device output so it is never mistaken for a provider AI answer. When a
 * provider is connected, the Assistant still uses `aiEngine` for conversation;
 * these helpers keep note features working with no key and no network.
 */
import type { Note } from '../types';

export interface NoteSummary {
  summary: string;
  bullets: string[];
  words: number;
}

export interface NoteAnswer {
  found: boolean;
  reply: string;
}

const STOP_WORDS = new Set([
  'the','a','an','and','or','but','if','then','than','that','this','these','those',
  'is','are','was','were','be','been','being','to','of','in','on','at','for','with',
  'from','by','as','it','its','i','you','we','they','he','she','my','your','our',
  'their','me','us','them','not','no','so','do','does','did','have','has','had',
  'will','would','can','could','should','about','into','over','after','before',
  'just','also','very','really','up','down','out','off','again','there','here',
  'when','what','which','who','how','why','all','any','some','more','most','other',
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function keyTerms(text: string): string[] {
  return words(text).filter((word) => word.length > 3 && !STOP_WORDS.has(word));
}

/** Splits prose into sentences while keeping bullet lines as their own units. */
function sentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((part) => part.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((part) => part.length > 0);
}

function frequency(terms: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
  return counts;
}

/** Extractive summary: the highest-signal sentences, kept in original order. */
export function summariseNote(note: Note): NoteSummary {
  const list = sentences(note.text);
  const total = words(note.text).length;

  if (list.length === 0) {
    return { summary: 'This note is empty, so there is nothing to summarise.', bullets: [], words: 0 };
  }

  if (list.length <= 2) {
    return {
      summary: list.join(' '),
      bullets: list.map((line) => truncate(line, 140)),
      words: total,
    };
  }

  const counts = frequency(keyTerms(note.text));
  const scored = list.map((sentence, index) => {
    const terms = keyTerms(sentence);
    const base = terms.reduce((sum, term) => sum + (counts.get(term) ?? 0), 0);
    // Normalise by length so one long sentence cannot dominate, and reward
    // sentences near the start where people usually state the point.
    const density = terms.length === 0 ? 0 : base / Math.sqrt(terms.length);
    const position = index === 0 ? 2 : index === 1 ? 1 : 0;
    return { sentence, index, score: density + position };
  });

  const chosen = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(3, list.length))
    .sort((a, b) => a.index - b.index);

  return {
    summary: chosen.map((item) => ensureStop(item.sentence)).join(' '),
    bullets: chosen.map((item) => truncate(item.sentence, 140)),
    words: total,
  };
}

/** Deterministic tidy-up: structure, punctuation and spacing, not new ideas. */
export function rewriteNote(note: Note): string {
  const raw = note.text.trim();
  if (!raw) return '';

  const list = sentences(raw);
  if (list.length === 0) return '';

  const cleaned = list.map((sentence) => {
    const spaced = sentence
      .replace(/\s+/g, ' ')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/\bi\b/g, 'I')
      .replace(/\s+/g, ' ')
      .trim();
    const capitalised = spaced.charAt(0).toUpperCase() + spaced.slice(1);
    return ensureStop(capitalised);
  });

  const header = note.title.trim() ? `${note.title.trim()}\n` : '';
  const body =
    cleaned.length === 1
      ? cleaned[0]
      : cleaned.map((sentence) => `• ${sentence}`).join('\n');

  return `${header}${body}`.trim();
}

function ensureStop(sentence: string): string {
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > 40 ? cut.slice(0, space) : cut).trim()}…`;
}

/** Ranked search across title, category and body. */
export function searchNotes(list: Note[], query: string): Note[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return list;

  const terms = keyTerms(needle);
  const scored = list.map((note) => {
    const title = note.title.toLowerCase();
    const category = note.category.toLowerCase();
    const body = note.text.toLowerCase();
    let score = 0;
    if (title.includes(needle)) score += 12;
    if (category.includes(needle)) score += 6;
    if (body.includes(needle)) score += 4;
    for (const term of terms) {
      if (title.includes(term)) score += 5;
      if (category.includes(term)) score += 3;
      if (body.includes(term)) score += 2;
    }
    return { note, score };
  });

  return scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt)
    .map((item) => item.note);
}

/** Answers a question using sentences from the saved notes, or says it cannot. */
export function answerFromNotes(list: Note[], query: string): NoteAnswer {
  const clean = query.trim();
  if (list.length === 0) {
    return {
      found: false,
      reply: 'You have no saved notes yet, so there is nothing for me to search.',
    };
  }

  const terms = keyTerms(clean);
  if (terms.length === 0) {
    return { found: false, reply: `I need a little more detail to search for "${clean}".` };
  }

  const ranked = searchNotes(list, clean);
  if (ranked.length === 0) {
    return {
      found: false,
      reply: `I could not find anything about "${clean}" in your ${list.length === 1 ? 'note' : `${list.length} notes`}.`,
    };
  }

  const best = ranked[0];
  const matching = sentences(best.text).filter((sentence) => {
    const lower = sentence.toLowerCase();
    return terms.some((term) => lower.includes(term));
  });

  const evidence = (matching.length > 0 ? matching : sentences(best.text)).slice(0, 2);
  if (evidence.length === 0) {
    return {
      found: false,
      reply: `Your note "${best.title}" matched, but it has no text to quote.`,
    };
  }

  return {
    found: true,
    reply: [
      `From your note "${best.title}" (${best.category}, updated ${formatDate(best.updatedAt)}):`,
      evidence.map((line) => `“${truncate(line, 220)}”`).join(' '),
      ranked.length > 1 ? `I found ${ranked.length} related notes in total.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(
    new Date(timestamp),
  );
}
