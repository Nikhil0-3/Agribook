import React from 'react';
import { AlertTriangle, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  computeFairnessPreview,
  type FairnessActualRow,
  type FairnessRuleRow
} from '../../lib/fairness';

export interface FairnessPanelProps {
  revenueSharePct: number;
  rules: readonly FairnessRuleRow[];
  actualRevenuePaise?: number;
  actualCategories?: readonly FairnessActualRow[];
}

export function FairnessPanel({
  revenueSharePct,
  rules,
  actualRevenuePaise = 0,
  actualCategories = []
}: FairnessPanelProps) {
  const { t } = useTranslation();

  const preview = computeFairnessPreview({
    revenueSharePct,
    rules,
    actualRevenuePaise,
    actualCategories
  });

  const reasonText = preview.reasonCodes
    .map((code) => t(`partnership.reasons.${code}`))
    .join('; ');

  return (
    <div className="rounded-card border border-sand-200 bg-sand-50 p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <Scale className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
          <span>{t('partnership.fairnessTitle')}</span>
        </div>
        <span className="text-caption text-ink-500">
          {preview.usingReferenceExample
            ? t('partnership.fairnessEstimateHint')
            : t('partnership.fairnessActualsHint')}
        </span>
      </div>

      <p className="text-base font-bold text-ink-900 tabular-nums">
        {t('partnership.fairnessSummary', { pct: preview.partnerProfitPct })}
      </p>

      <p className="text-sm text-ink-700">
        {preview.isEqual
          ? t('partnership.fairnessEqual')
          : t('partnership.fairnessUnequal', {
              farmerPct: preview.farmerProfitPct,
              partnerPct: preview.partnerProfitPct
            })}
      </p>

      {preview.showAmberNote ? (
        <div
          role="note"
          className="rounded-lg border border-amber-600/30 bg-amber-50 px-3 py-2.5 flex items-start gap-2 text-sm text-amber-600"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{reasonText}</span>
        </div>
      ) : null}
    </div>
  );
}
