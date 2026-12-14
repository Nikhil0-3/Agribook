export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

/** Resolve browser SpeechRecognition constructor, or null when unavailable (e.g. Firefox, iOS Safari). */
export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithSpeechRecognition;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/** Map active UI language ('mr' | 'hi' | 'en') to the corresponding BCP-47 speech recognition tag. */
export function resolveSpeechLang(uiLanguage: string): 'mr-IN' | 'hi-IN' | 'en-IN' {
  const normalized = (uiLanguage || '').trim().toLowerCase();
  if (normalized.startsWith('mr')) return 'mr-IN';
  if (normalized.startsWith('hi')) return 'hi-IN';
  return 'en-IN';
}

export interface SpeechRecognizerOptions {
  language: string;
  onInterim: (transcript: string) => void;
  onFinal: (transcript: string) => void;
  onPermissionDenied: () => void;
  onEnd: () => void;
  onError?: (errorCode: string) => void;
}

/**
 * Create and wire a Web Speech API recognizer instance.
 * Returns null cleanly when `window.SpeechRecognition` and `window.webkitSpeechRecognition` are absent.
 */
export function createSpeechRecognizer(
  options: SpeechRecognizerOptions
): SpeechRecognitionInstance | null {
  const RecognitionCtor = getSpeechRecognitionConstructor();
  if (!RecognitionCtor) return null;

  const recognition = new RecognitionCtor();
  recognition.lang = resolveSpeechLang(options.language);
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  let latestTranscript = '';
  let denied = false;
  let ended = false;

  recognition.onresult = (event) => {
    const parts: string[] = [];
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      const alt = result?.[0];
      if (alt?.transcript) {
        parts.push(alt.transcript);
      }
    }
    latestTranscript = parts.join(' ').trim();
    if (latestTranscript) {
      options.onInterim(latestTranscript);
    }
  };

  recognition.onerror = (event) => {
    const code = String(event?.error ?? '');
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      denied = true;
      options.onPermissionDenied();
      return;
    }
    if (code !== 'aborted') {
      options.onError?.(code);
    }
  };

  recognition.onend = () => {
    if (ended) return;
    ended = true;
    if (!denied && latestTranscript) {
      options.onFinal(latestTranscript);
    }
    options.onEnd();
  };

  return recognition;
}
