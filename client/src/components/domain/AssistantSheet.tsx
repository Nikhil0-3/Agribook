import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Send, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { askAssistantStream } from '../../api/assistant';
import { Button, Input, Sheet } from '../ui';

export interface AssistantSheetProps {
  open: boolean;
  onClose: () => void;
}

export function AssistantSheet({ open, onClose }: AssistantSheetProps) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const suggestions = [
    t('assistant.suggestion1'),
    t('assistant.suggestion2'),
    t('assistant.suggestion3')
  ];

  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setStreaming(false);
      setActiveTool(null);
    }
  }, [open]);

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setStreaming(false);
    setActiveTool(null);
  };

  const submitQuestion = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || streaming) return;

    setQuestion(q);
    setAnswer('');
    setErrorMsg('');
    setActiveTool(null);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await askAssistantStream({
        question: q,
        signal: controller.signal,
        onEvent: (ev) => {
          if (ev.type === 'tool') {
            setActiveTool(ev.name);
          } else if (ev.type === 'delta') {
            setActiveTool(null);
            setAnswer((prev) => prev + ev.text);
          } else if (ev.type === 'error') {
            setErrorMsg(ev.message);
          } else if (ev.type === 'done') {
            setActiveTool(null);
          }
        }
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Assistant request failed';
      setErrorMsg(msg);
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setActiveTool(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('assistant.sheetTitle')}>
      <div className="space-y-4">
        <p className="text-sm text-ink-600">{t('assistant.sheetSubtitle')}</p>

        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            {t('assistant.suggestionsLabel')}
          </div>
          <div className="flex flex-col gap-2">
            {suggestions.map((item, idx) => (
              <button
                key={idx}
                type="button"
                data-testid={`assistant-suggestion-${idx}`}
                disabled={streaming}
                onClick={() => void submitQuestion(item)}
                className="w-full min-h-[44px] rounded-card border border-sand-200 bg-sand-50 hover:bg-brand-50 hover:border-brand-500 px-3 py-2 text-left text-sm font-medium text-ink-900 transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                <MessageSquare className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
                <span>{item}</span>
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="space-y-3"
        >
          <Input
            data-testid="assistant-question-input"
            label={t('assistant.questionLabel')}
            placeholder={t('assistant.questionPlaceholder')}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={streaming}
          />
          <div className="flex items-center justify-end gap-2">
            {streaming ? (
              <Button
                type="button"
                data-testid="assistant-stop-btn"
                variant="secondary"
                leftIcon={<Square className="w-4 h-4 fill-current" aria-hidden="true" />}
                onClick={handleStop}
              >
                {t('assistant.stopBtn')}
              </Button>
            ) : (
              <Button
                type="submit"
                data-testid="assistant-submit-btn"
                variant="primary"
                disabled={!question.trim()}
                leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
              >
                {t('assistant.submitBtn')}
              </Button>
            )}
          </div>
        </form>

        {streaming ? (
          <div
            data-testid="assistant-spinner"
            role="status"
            className="flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2.5 text-sm text-brand-900"
          >
            <Loader2 className="w-4 h-4 animate-spin text-brand-700 shrink-0" aria-hidden="true" />
            <span>{activeTool ? t('assistant.checkingTool') : t('assistant.thinkingLabel')}</span>
          </div>
        ) : null}

        {errorMsg ? (
          <div
            data-testid="assistant-error"
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            {errorMsg}
          </div>
        ) : null}

        {answer ? (
          <div
            data-testid="assistant-answer-box"
            className="rounded-card border border-brand-200 bg-surface p-4 space-y-1.5"
          >
            <div className="text-xs font-semibold uppercase tracking-wide text-brand-700">
              {t('assistant.answerLabel')}
            </div>
            <p className="text-base text-ink-900 leading-relaxed">{answer}</p>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
