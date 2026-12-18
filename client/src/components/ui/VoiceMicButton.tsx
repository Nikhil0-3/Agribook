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
  /** Visual variant: compact inline chip vs full-width primary Speak action button. */
  variant?: 'inline' | 'primary';
  /** Optional label override when idle. */
  label?: string;
  /** Optional hint shown in the live listening bar before words arrive. */
  hint?: string;
  /** Optional test identifier for reliable automated UI checks. */
  testId?: string;
}

/**
 * Microphone toggle button + live interim transcript indicator + single inline permission-denied line.
 * Follows the active UI language (mr-IN, hi-IN, en-IN) immediately without reload.
 * Renders nothing when the browser lacks Web Speech API support.
 */
export function VoiceMicButton({
  onTranscriptFinal,
  active = true,
  variant = 'inline',
  label,
  hint,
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
    // Abort active capture if UI language switches so next capture starts with updated BCP-47 tag.
    if (recognizerRef.current) {
      recognizerRef.current.abort();
      recognizerRef.current = null;
      setListening(false);
      setInterimText('');
    }
  }, [i18n.language]);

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

  const idleLabel = label ?? (variant === 'primary' ? t('voice.speakBtn') : t('voice.startListening'));
  const liveHint = hint ?? t('voice.speakNowHint');

  return (
    <div className="space-y-2">
      <div className={variant === 'primary' ? 'w-full' : 'flex items-center justify-end'}>
        <button
          type="button"
          data-testid={testId}
          onClick={listening ? stopListening : startListening}
          aria-label={listening ? t('voice.stopListening') : idleLabel}
          aria-pressed={listening}
          className={cn(
            'inline-flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1',
            variant === 'primary'
              ? cn(
                  'w-full min-h-[48px] px-4 py-2.5 rounded-[14px] text-base shadow-cta',
                  listening
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-brand-700 hover:bg-brand-800 text-surface'
                )
              : cn(
                  'rounded-chip border px-3 py-1.5 text-xs min-h-[44px]',
                  listening
                    ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                    : 'border-sand-200 bg-surface text-ink-900 hover:bg-sand-50'
                )
          )}
        >
          {listening ? (
            <>
              <Square
                className={cn(variant === 'primary' ? 'w-4 h-4' : 'w-3.5 h-3.5', 'fill-current shrink-0')}
                aria-hidden="true"
              />
              <span>
                {variant === 'primary' ? `${t('voice.listeningLabel')} — ${t('voice.stopListening')}` : t('voice.stopListening')}
              </span>
            </>
          ) : (
            <>
              <Mic
                className={cn(
                  variant === 'primary' ? 'w-5 h-5 text-surface' : 'w-3.5 h-3.5 text-brand-700',
                  'shrink-0'
                )}
                aria-hidden="true"
              />
              <span>{idleLabel}</span>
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
          <span>{interimText || liveHint}</span>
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
