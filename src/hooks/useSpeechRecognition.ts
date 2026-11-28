/**
 * React binding for `lib/speechRecognition`.
 *
 * Exposes honest status: `starting` means the permission prompt is open and the
 * microphone has not opened yet, `listening` is only true after the browser
 * fires `start`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RECOGNITION_MESSAGES,
  speechRecognitionSupported,
  startRecognition,
} from '../lib/speechRecognition';
import type { RecognitionError, RecognitionSession } from '../lib/speechRecognition';

export type RecognitionStatus = 'idle' | 'starting' | 'listening';

export interface UseSpeechRecognitionOptions {
  lang?: string;
  continuous?: boolean;
  /** Live text (committed + interim) while the microphone is open. */
  onTranscript?: (text: string) => void;
  /** Committed text once the session closes with something to keep. */
  onFinal?: (text: string) => void;
}

export function useSpeechRecognition(options: UseSpeechRecognitionOptions = {}) {
  const { lang, continuous = false } = options;
  const [supported] = useState(() => speechRecognitionSupported());
  const [status, setStatus] = useState<RecognitionStatus>('idle');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<RecognitionError | null>(null);

  const sessionRef = useRef<RecognitionSession | null>(null);
  const finalRef = useRef('');
  const mountedRef = useRef(true);
  const onTranscriptRef = useRef(options.onTranscript);
  const onFinalRef = useRef(options.onFinal);

  useEffect(() => {
    onTranscriptRef.current = options.onTranscript;
    onFinalRef.current = options.onFinal;
  }, [options.onTranscript, options.onFinal]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Never leave the microphone open after a screen unmounts.
      sessionRef.current?.abort();
      sessionRef.current = null;
    };
  }, []);

  const start = useCallback(() => {
    if (sessionRef.current) return;
    if (!supported) {
      setError({ kind: 'unsupported', message: RECOGNITION_MESSAGES.unsupported });
      return;
    }

    setError(null);
    setTranscript('');
    finalRef.current = '';
    setStatus('starting');

    const result = startRecognition(
      {
        onStart: () => {
          if (mountedRef.current) setStatus('listening');
        },
        onTranscript: ({ finalText, interimText }) => {
          finalRef.current = finalText;
          const live = `${finalText} ${interimText}`.trim();
          if (!mountedRef.current) return;
          setTranscript(live);
          onTranscriptRef.current?.(live);
        },
        onError: (next) => {
          if (!mountedRef.current) return;
          setError(next);
        },
        onEnd: () => {
          if (!mountedRef.current) return;
          setStatus('idle');
          setTranscript('');
          sessionRef.current = null;
          const committed = finalRef.current.trim();
          finalRef.current = '';
          if (committed) onFinalRef.current?.(committed);
        },
      },
      { lang, continuous },
    );

    if (!result.ok) {
      setStatus('idle');
      setError(result.error);
      return;
    }

    sessionRef.current = result.session;
  }, [continuous, lang, supported]);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    session.stop();
    setStatus('idle');
    // Safety net: if the browser never fires `end`, release the session so the
    // microphone indicator cannot stay on forever.
    window.setTimeout(() => {
      if (sessionRef.current !== session) return;
      sessionRef.current = null;
      const committed = finalRef.current.trim();
      finalRef.current = '';
      setTranscript('');
      if (committed) onFinalRef.current?.(committed);
    }, 1400);
  }, []);

  const abort = useCallback(() => {
    sessionRef.current?.abort();
    sessionRef.current = null;
    finalRef.current = '';
    setStatus('idle');
    setTranscript('');
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return {
    supported,
    status,
    listening: status === 'listening',
    starting: status === 'starting',
    transcript,
    error,
    start,
    stop,
    abort,
    clearError,
  };
}
