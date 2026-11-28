/**
 * Voice preferences for JARVIS Phone Edition.
 *
 * Stored on the device with the same persistence layer as the rest of the app,
 * so a future synced backend only requires changing `storage.ts`.
 */
import { useCallback } from 'react';
import { KEYS, readJSON, usePersistentState } from './storage';

export interface VoicePreferences {
  /** Speak every JARVIS reply automatically. Off by default. */
  autoSpeak: boolean;
  /** `voiceURI` of the chosen device voice; empty means "system default". */
  voiceURI: string;
  /** Speech speed multiplier. */
  rate: number;
  /** Speech volume, 0–1. */
  volume: number;
  /** Whether the dedicated Voice Mode screen may be started. */
  voiceModeEnabled: boolean;
}

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  autoSpeak: false,
  voiceURI: '',
  rate: 1,
  volume: 1,
  voiceModeEnabled: true,
};

export const RATE_RANGE = { min: 0.5, max: 1.6, step: 0.05 } as const;
export const VOLUME_RANGE = { min: 0, max: 1, step: 0.05 } as const;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Defensive normalisation: stored values may predate a setting or be corrupt. */
export function normalizeVoicePreferences(
  input: Partial<VoicePreferences> | null | undefined,
): VoicePreferences {
  const base = DEFAULT_VOICE_PREFERENCES;
  if (!input || typeof input !== 'object') return { ...base };
  return {
    autoSpeak:
      typeof input.autoSpeak === 'boolean' ? input.autoSpeak : base.autoSpeak,
    voiceURI: typeof input.voiceURI === 'string' ? input.voiceURI : base.voiceURI,
    rate: clamp(Number(input.rate), RATE_RANGE.min, RATE_RANGE.max, base.rate),
    volume: clamp(
      Number(input.volume),
      VOLUME_RANGE.min,
      VOLUME_RANGE.max,
      base.volume,
    ),
    voiceModeEnabled:
      typeof input.voiceModeEnabled === 'boolean'
        ? input.voiceModeEnabled
        : base.voiceModeEnabled,
  };
}

export function loadVoicePreferences(): VoicePreferences {
  return normalizeVoicePreferences(
    readJSON<Partial<VoicePreferences>>(KEYS.voice, {}),
  );
}

/** Shared hook: `update()` merges a partial patch and persists it. */
export function useVoicePreferences() {
  const [stored, setStored] = usePersistentState<VoicePreferences>(
    KEYS.voice,
    DEFAULT_VOICE_PREFERENCES,
  );

  const prefs = normalizeVoicePreferences(stored);

  const update = useCallback(
    (patch: Partial<VoicePreferences>) => {
      setStored((previous) =>
        normalizeVoicePreferences({
          ...normalizeVoicePreferences(previous),
          ...patch,
        }),
      );
    },
    [setStored],
  );

  return { prefs, update };
}
