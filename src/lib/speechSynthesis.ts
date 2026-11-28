/**
 * JARVIS VOICE — Speech Synthesis wrapper
 * ======================================
 * Wraps the Web Speech API SpeechSynthesis interface behind a small,
 * observable module. State is reported only from real browser events, so the
 * UI never claims JARVIS is speaking when it is silent.
 *
 * Long replies are split into sentence-sized utterances: several mobile
 * browsers cut off utterances after roughly 15 seconds, and chunking keeps the
 * whole answer audible.
 */

export type SpeechState = 'idle' | 'speaking' | 'paused';

export const TTS_UNSUPPORTED_MESSAGE =
  'Spoken replies are not supported in this browser. You can still read every response in the chat.';

export const TTS_FAILED_MESSAGE =
  'JARVIS could not speak that response on this device. The text is still shown in the chat.';

const MAX_CHUNK = 200;

const stateListeners = new Set<(state: SpeechState) => void>();
let state: SpeechState = 'idle';
let token = 0;
let cachedVoices: SpeechSynthesisVoice[] = [];

function setState(next: SpeechState) {
  if (state === next) return;
  state = next;
  stateListeners.forEach((listener) => listener(next));
}

export function speechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

export function currentSpeechState(): SpeechState {
  return state;
}

export function subscribeSpeechState(listener: (next: SpeechState) => void): () => void {
  stateListeners.add(listener);
  listener(state);
  return () => {
    stateListeners.delete(listener);
  };
}

/* -------------------------------------------------------------- voices -- */

export function getVoices(): SpeechSynthesisVoice[] {
  if (!speechSynthesisSupported()) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    // Chrome populates voices asynchronously; keep the last non-empty list.
    if (list.length > 0) cachedVoices = list;
  } catch {
    // Fall back to the cached list.
  }
  return cachedVoices;
}

export function subscribeVoices(
  listener: (voices: SpeechSynthesisVoice[]) => void,
): () => void {
  if (!speechSynthesisSupported()) {
    listener([]);
    return () => undefined;
  }
  const emit = () => listener(getVoices());
  emit();
  window.speechSynthesis.addEventListener('voiceschanged', emit);
  return () => {
    window.speechSynthesis.removeEventListener('voiceschanged', emit);
  };
}

/**
 * Picks the most natural available voice: an explicit user choice first, then
 * an English voice, preferring higher-quality (Google/neural) engines.
 */
export function pickPreferredVoice(
  voices: SpeechSynthesisVoice[],
  voiceURI: string,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  if (voiceURI) {
    const chosen = voices.find((voice) => voice.voiceURI === voiceURI);
    if (chosen) return chosen;
  }

  const score = (voice: SpeechSynthesisVoice): number => {
    const lang = (voice.lang || '').toLowerCase();
    let value = 0;
    if (lang.startsWith('en-gb')) value += 30;
    else if (lang.startsWith('en')) value += 22;
    if (/google/i.test(voice.name)) value += 6;
    if (/natural|neural|premium|enhanced/i.test(voice.name)) value += 4;
    if (voice.localService) value += 1;
    return value;
  };

  return [...voices].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/* --------------------------------------------------------------- speak -- */

export interface SpeakOptions {
  voice?: SpeechSynthesisVoice | null;
  rate?: number;
  volume?: number;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

function chunkText(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const sentences = clean.match(/[^.!?…;:]+[.!?…;:]*/g) ?? [clean];
  const chunks: string[] = [];
  let buffer = '';

  const flush = () => {
    if (buffer) {
      chunks.push(buffer);
      buffer = '';
    }
  };

  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (piece.length > MAX_CHUNK) {
      flush();
      for (let index = 0; index < piece.length; index += MAX_CHUNK) {
        chunks.push(piece.slice(index, index + MAX_CHUNK));
      }
      continue;
    }
    if (!buffer) {
      buffer = piece;
    } else if (`${buffer} ${piece}`.length <= MAX_CHUNK) {
      buffer = `${buffer} ${piece}`;
    } else {
      flush();
      buffer = piece;
    }
  }
  flush();
  return chunks;
}

/** Speaks `text`, replacing anything currently being spoken. */
export function speakText(text: string, options: SpeakOptions = {}): void {
  if (!speechSynthesisSupported()) {
    options.onError?.(TTS_UNSUPPORTED_MESSAGE);
    return;
  }

  const synth = window.speechSynthesis;
  const current = (token += 1);

  try {
    synth.cancel();
  } catch {
    // Ignore cancel failures; the new utterance still queues.
  }

  const chunks = chunkText(text);
  if (chunks.length === 0) {
    setState('idle');
    options.onEnd?.();
    return;
  }

  const voice = options.voice ?? null;
  const rate = Math.min(2, Math.max(0.5, options.rate ?? 1));
  const volume = Math.min(1, Math.max(0, options.volume ?? 1));
  let index = 0;

  const speakNext = () => {
    if (current !== token) return;
    if (index >= chunks.length) {
      setState('idle');
      options.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    index += 1;

    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.rate = rate;
    utterance.volume = volume;
    utterance.pitch = 1;

    utterance.onstart = () => {
      if (current === token) setState('speaking');
    };
    utterance.onend = () => {
      if (current !== token) return;
      speakNext();
    };
    utterance.onerror = (event) => {
      if (current !== token) return;
      const code = (event as SpeechSynthesisErrorEvent).error;
      if (code === 'interrupted' || code === 'canceled') {
        setState('idle');
        return;
      }
      setState('idle');
      options.onError?.(TTS_FAILED_MESSAGE);
    };

    try {
      synth.speak(utterance);
    } catch {
      setState('idle');
      options.onError?.(TTS_FAILED_MESSAGE);
    }
  };

  speakNext();
}

export function stopSpeaking(): void {
  token += 1;
  if (speechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore.
    }
  }
  setState('idle');
}

export function pauseSpeaking(): void {
  if (!speechSynthesisSupported()) return;
  try {
    window.speechSynthesis.pause();
    setState('paused');
  } catch {
    // Some engines cannot pause; the UI simply keeps its current state.
  }
}

export function resumeSpeaking(): void {
  if (!speechSynthesisSupported()) return;
  try {
    window.speechSynthesis.resume();
    setState('speaking');
  } catch {
    // Ignore.
  }
}
