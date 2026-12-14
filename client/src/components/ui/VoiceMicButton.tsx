import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  createSpeechRecognizer,
  getSpeechRecognitionConstructor,
  type SpeechRecognitionInstance
} from '../../lib/speechRecognition';
import { cn } from '../../lib/cn';

export interface VoiceMicButtonProps {
  /** Called with recognized final transcript when listening stops. */
  onTranscriptFinal: (transcript: string) => void;
  /** Optional parent visibility flag (e.g. sheet open state) to abort active listening on close. */
  active?: boolean;
  /** Optional test identifier for reliable automated UI checks. */
  testId?: string;
}

/**
 * Microphone toggle button + live interim transcript indicator + single inline permission-denied line.
 * Renders nothing when the browser lacks Web Speech API support.
 */
export function VoiceMicButton({
  onTranscriptFinal,
  active = true,
  testId = 'voice-mic-btn'
}: VoiceMicButtonProps) {
  const { t, i18n } = useTranslation();
  const [isSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionConstructor()));
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const recognizerRef = useRef<SpeechRecognitionInstance | null>(null);
  const onTranscriptFinalRef = useRef(onTranscriptFinal);

  useEffect(() => {
    onTranscriptFinalRef.current = onTranscriptFinal;
  }, [onTranscriptFinal]);

  useEffect(() => {
    if (!active && recognizerRef.current) {
      recognizerRef.current.abort();
      recognizerRef.current = null;
      setListening(false);
      setInterimText('');
    }
  }, [active]);

  useEffect(() => {
    return () => {
      if (recognizerRef.current) {
        recognizerRef.current.abort();
        recognizerRef.current = null;
      }
    };
  }, []);

  if (!isSupported) {
    return null;
  }

  const startListening = () => {
    if (listening) return;
    setPermissionDenied(false);
    setInterimText('');

    const instance = createSpeechRecognizer({
      language: i18n.language,
      onInterim: (text) => setInterimText(text),
      onFinal: (text) => {
        if (!text.trim()) return;
        onTranscriptFinalRef.current(text);
      },
      onPermissionDenied: () => {
        setPermissionDenied(true);
        setListening(false);
        setInterimText('');
        recognizerRef.current = null;
      },
      onEnd: () => {
        setListening(false);
        setInterimText('');
        recognizerRef.current = null;
      },
      onError: () => {
        setListening(false);
        setInterimText('');
        recognizerRef.current = null;
      }
    });

    if (!instance) return;
    recognizerRef.current = instance;
    setListening(true);
    try {
      instance.start();
    } catch {
      recognizerRef.current = null;
      setListening(false);
    }
  };

  const stopListening = () => {
    if (!recognizerRef.current) {
      setListening(false);
      return;
    }
    recognizerRef.current.stop();
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-end">
        <button
          type="button"
          data-testid={testId}
          onClick={listening ? stopListening : startListening}
          aria-label={listening ? t('voice.stopListening') : t('voice.startListening')}
          aria-pressed={listening}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-chip border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
            listening
              ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
              : 'border-sand-200 bg-surface text-ink-900 hover:bg-sand-50'
          )}
        >
          {listening ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
              <span>{t('voice.stopListening')}</span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5 text-brand-700 shrink-0" aria-hidden="true" />
              <span>{t('voice.startListening')}</span>
            </>
          )}
        </button>
      </div>

      {listening ? (
        <div
          data-testid="voice-interim-bar"
          role="status"
          aria-live="polite"
          className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900"
        >
          <span className="font-semibold">{t('voice.listeningLabel')}: </span>
          <span>{interimText || t('voice.speakNowHint')}</span>
        </div>
      ) : null}

      {permissionDenied ? (
        <div
          data-testid="voice-permission-denied"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <span>{t('voice.permissionDenied')}</span>
          <button
            type="button"
            onClick={startListening}
            className="inline-flex items-center justify-center rounded border border-amber-400 bg-surface px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 min-h-[44px]"
          >
            {t('voice.retryBtn')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
