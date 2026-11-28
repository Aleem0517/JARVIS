/**
 * VOICE INPUT — Speech Recognition wrapper
 * ========================================
 * A thin, framework-free layer over the browser's SpeechRecognition API. It
 * never invents state: `onStart` only fires when the browser actually opens the
 * microphone, and every failure is mapped to a message the UI can show.
 *
 * The wrapper is intentionally separate from the AI engine and from React so
 * Voice Mode and the chat composer can share exactly one implementation.
 */

export type RecognitionErrorKind =
  | 'unsupported'
  | 'permission'
  | 'unavailable'
  | 'no-speech'
  | 'network'
  | 'aborted'
  | 'unknown';

export interface RecognitionError {
  kind: RecognitionErrorKind;
  message: string;
}

/** Plain-language messages, safe to render directly. */
export const RECOGNITION_MESSAGES: Record<RecognitionErrorKind, string> = {
  unsupported:
    'Speech recognition is not supported in this browser. Typing works normally — Chrome on Android supports voice input.',
  permission:
    'Microphone access was blocked. Allow the microphone for this site in your browser settings, then try again.',
  unavailable:
    'No microphone is available on this device. Check that a microphone is connected and not in use by another app.',
  'no-speech': "I didn't hear anything. Tap the microphone and speak a little closer.",
  network:
    'Speech recognition needs a network connection and this device appears to be offline.',
  aborted: 'Listening stopped.',
  unknown: 'Voice input stopped unexpectedly. Please try again.',
};

export interface RecognitionHandlers {
  onStart?: () => void;
  /** Live text: `finalText` is committed, `interimText` is still being refined. */
  onTranscript?: (payload: { finalText: string; interimText: string }) => void;
  onError?: (error: RecognitionError) => void;
  /** Always fires when the microphone closes, including after `stop()`. */
  onEnd?: () => void;
}

export interface RecognitionSession {
  stop: () => void;
  abort: () => void;
}

export interface RecognitionOptions {
  lang?: string;
  continuous?: boolean;
}

export type RecognitionStartResult =
  | { ok: true; session: RecognitionSession }
  | { ok: false; error: RecognitionError };

function getCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

export function speechRecognitionSupported(): boolean {
  return getCtor() !== null;
}

function mapErrorCode(code: string): RecognitionErrorKind {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'permission';
    case 'audio-capture':
      return 'unavailable';
    case 'no-speech':
      return 'no-speech';
    case 'network':
      return 'network';
    case 'aborted':
      return 'aborted';
    default:
      return 'unknown';
  }
}

export function startRecognition(
  handlers: RecognitionHandlers,
  options: RecognitionOptions = {},
): RecognitionStartResult {
  const Ctor = getCtor();
  if (!Ctor) {
    return {
      ok: false,
      error: { kind: 'unsupported', message: RECOGNITION_MESSAGES.unsupported },
    };
  }

  let recognition: SpeechRecognitionLike;
  try {
    recognition = new Ctor();
  } catch {
    return {
      ok: false,
      error: { kind: 'unknown', message: RECOGNITION_MESSAGES.unknown },
    };
  }

  recognition.lang =
    options.lang ??
    (typeof navigator !== 'undefined' && navigator.language
      ? navigator.language
      : 'en-US');
  recognition.continuous = options.continuous ?? false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalText = '';
  let stopping = false;

  recognition.onstart = () => {
    handlers.onStart?.();
  };

  recognition.onresult = (event) => {
    let interimText = '';
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const alternative = result?.[0];
      if (!alternative) continue;
      const spoken = alternative.transcript ?? '';
      if (result.isFinal) {
        finalText = `${finalText} ${spoken}`.trim();
      } else {
        interimText = `${interimText} ${spoken}`.trim();
      }
    }
    handlers.onTranscript?.({ finalText, interimText });
  };

  recognition.onerror = (event) => {
    const kind = mapErrorCode(event.error);
    // `aborted` is raised by our own stop(); it is not a user-facing failure.
    if (kind === 'aborted' && stopping) return;
    handlers.onError?.({ kind, message: RECOGNITION_MESSAGES[kind] });
  };

  recognition.onend = () => {
    handlers.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    // Calling start() twice throws InvalidStateError.
    return {
      ok: false,
      error: {
        kind: 'unknown',
        message: 'Voice input is already active. Stop listening first, then try again.',
      },
    };
  }

  return {
    ok: true,
    session: {
      stop: () => {
        stopping = true;
        try {
          recognition.stop();
        } catch {
          // Already closed.
        }
      },
      abort: () => {
        stopping = true;
        try {
          recognition.abort();
        } catch {
          // Already closed.
        }
      },
    },
  };
}
