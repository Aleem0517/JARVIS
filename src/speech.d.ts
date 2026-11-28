/**
 * Minimal Web Speech API typings for the parts JARVIS uses.
 *
 * TypeScript's DOM library ships `SpeechSynthesis` but not
 * `SpeechRecognition`, so the recognition surface is declared here instead of
 * pulling in an external @types package.
 */

export {};

declare global {
  interface SpeechAlternativeLike {
    transcript: string;
    confidence: number;
  }

  interface SpeechResultLike {
    readonly length: number;
    readonly isFinal: boolean;
    [index: number]: SpeechAlternativeLike;
  }

  interface SpeechResultListLike {
    readonly length: number;
    [index: number]: SpeechResultLike;
  }

  interface SpeechRecognitionEventLike extends Event {
    readonly resultIndex: number;
    readonly results: SpeechResultListLike;
  }

  interface SpeechRecognitionErrorEventLike extends Event {
    readonly error: string;
    readonly message: string;
  }

  interface SpeechRecognitionLike extends EventTarget {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    maxAlternatives: number;
    start(): void;
    stop(): void;
    abort(): void;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
    onend: ((event: Event) => void) | null;
    onstart: ((event: Event) => void) | null;
    onspeechend: ((event: Event) => void) | null;
  }

  type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}
