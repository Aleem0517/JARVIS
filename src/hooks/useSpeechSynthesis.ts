/**
 * React binding for `lib/speechSynthesis`: voices, live speech state and the
 * controls the UI exposes (speak / stop / pause / resume).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { VoicePreferences } from '../lib/voiceSettings';
import {
  currentSpeechState,
  getVoices,
  pauseSpeaking,
  pickPreferredVoice,
  resumeSpeaking,
  speakText,
  speechSynthesisSupported,
  stopSpeaking,
  subscribeSpeechState,
  subscribeVoices,
} from '../lib/speechSynthesis';
import type { SpeechState } from '../lib/speechSynthesis';

export interface SpeakOverrides {
  rate?: number;
  volume?: number;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export function useSpeechSynthesis(preferences: VoicePreferences) {
  const [supported] = useState(() => speechSynthesisSupported());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => getVoices());
  const [state, setState] = useState<SpeechState>(() => currentSpeechState());
  const [error, setError] = useState('');

  useEffect(() => subscribeVoices(setVoices), []);
  useEffect(() => subscribeSpeechState(setState), []);

  const voice = useMemo(
    () => pickPreferredVoice(voices, preferences.voiceURI),
    [voices, preferences.voiceURI],
  );

  const speak = useCallback(
    (text: string, overrides: SpeakOverrides = {}) => {
      setError('');
      speakText(text, {
        voice,
        rate: overrides.rate ?? preferences.rate,
        volume: overrides.volume ?? preferences.volume,
        onEnd: overrides.onEnd,
        onError: (message) => {
          setError(message);
          overrides.onError?.(message);
        },
      });
    },
    [preferences.rate, preferences.volume, voice],
  );

  const stop = useCallback(() => {
    stopSpeaking();
    setError('');
  }, []);

  const pause = useCallback(() => pauseSpeaking(), []);
  const resume = useCallback(() => resumeSpeaking(), []);
  const clearError = useCallback(() => setError(''), []);

  return {
    supported,
    voices,
    voice,
    state,
    speaking: state === 'speaking',
    paused: state === 'paused',
    error,
    speak,
    stop,
    pause,
    resume,
    clearError,
  };
}
