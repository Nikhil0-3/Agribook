import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { formatINR } from '../../lib/money';

export interface SplitPreviewProps {
  amountPaise: number;
  farmerPct: number;
  partnerPct: number;
  farmerLabel?: string;
  partnerLabel?: string;
  className?: string;
}

export function SplitPreview({
  amountPaise,
  farmerPct,
  partnerPct,
  farmerLabel,
  partnerLabel,
  className
}: SplitPreviewProps) {
  const { t } = useTranslation();
  const safePaise = Number.isFinite(amountPaise) && amountPaise > 0 ? Math.round(amountPaise) : 0;
  const partnerPaise = Math.floor((safePaise * partnerPct) / 100);
  const farmerPaise = safePaise - partnerPaise;

  return (
    <div className={cn('rounded border border-sand-200 bg-sand-50 p-3 space-y-2', className)}>
      <div className="flex items-center justify-between text-sm">
        <span className="text-ink-700">
          {farmerLabel ?? t('ui.farmerShare')} ({farmerPct}%)
        </span>
        <span className="font-semibold text-ink-900 tabular-nums">{formatINR(farmerPaise)}</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-ink-700">
          {partnerLabel ?? t('ui.partnerShare')} ({partnerPct}%)
        </span>
        <span className="font-semibold text-brand-800 tabular-nums">{formatINR(partnerPaise)}</span>
      </div>
    </div>
  );
}
