import React, { useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { computeSusScore, dismissSusPrompt, saveSusResponse } from '../../lib/researchMetrics';
import { Badge, Button, Modal, notify } from '../ui';

export interface SusSurveyModalProps {
  open: boolean;
  onClose: () => void;
}

const SUS_QUESTION_KEYS = [
  'q1',
  'q2',
  'q3',
  'q4',
  'q5',
  'q6',
  'q7',
  'q8',
  'q9',
  'q10'
] as const;

export function SusSurveyModal({ open, onClose }: SusSurveyModalProps) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<number[]>(() => Array(10).fill(4));

  const setAnswer = (index: number, val: number) => {
    setAnswers((prev) => prev.map((cur, i) => (i === index ? val : cur)));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = saveSusResponse(answers);
    notify.success(t('researchPage.susSubmittedToast', { score: saved.sus_score }));
    onClose();
  };

  const handleDismiss = () => {
    dismissSusPrompt();
    onClose();
  };

  const previewScore = computeSusScore(answers);

  return (
    <Modal
      open={open}
      onClose={handleDismiss}
      title={t('researchPage.susModalTitle')}
      description={t('researchPage.susModalDesc')}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-xs text-ink-600 bg-sand-50 rounded-[10px] px-3 py-2 border border-sand-200">
          <span className="inline-flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-brand-700" aria-hidden="true" />
            {t('researchPage.susScaleLegend')}
          </span>
          <Badge tone="neutral">{t('researchPage.susPreviewScore', { score: previewScore })}</Badge>
        </div>

        <div className="space-y-3">
          {SUS_QUESTION_KEYS.map((qk, idx) => (
            <div key={qk} className="rounded-[12px] border border-sand-200 bg-surface p-3 space-y-2">
              <p className="text-sm font-medium text-ink-900">
                {idx + 1}. {t(`researchPage.susQuestions.${qk}`)}
              </p>
              <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label={t(`researchPage.susQuestions.${qk}`)}>
                {[1, 2, 3, 4, 5].map((rating) => {
                  const selected = answers[idx] === rating;
                  return (
                    <button
                      key={rating}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setAnswer(idx, rating)}
                      className={`min-h-[44px] rounded-[10px] border text-sm font-semibold tabular-nums transition-colors ${
                        selected
                          ? 'bg-brand-700 text-surface border-brand-700'
                          : 'bg-sand-50 text-ink-800 border-sand-200 hover:bg-sand-100'
                      }`}
                    >
                      {rating}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={handleDismiss}>
            {t('researchPage.susDismissBtn')}
          </Button>
          <Button type="submit" variant="primary">
            {t('researchPage.susSubmitBtn')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
