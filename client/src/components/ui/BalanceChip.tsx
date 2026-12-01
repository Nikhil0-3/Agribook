import React from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { formatINR } from '../../lib/money';

export interface BalanceChipProps {
  amountPaise: number;
  className?: string;
}

export function BalanceChip({ amountPaise, className }: BalanceChipProps) {
  const { t } = useTranslation();

  if (amountPaise === 0) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-chip border border-sand-200 bg-sand-100 px-3 py-1 text-xs font-medium text-ink-700',
          className
        )}
      >
        <CheckCircle2 className="w-3.5 h-3.5 text-ink-500 shrink-0" aria-hidden="true" />
        <span>{t('ui.settledBalance')}</span>
        <span className="tabular-nums font-semibold">{formatINR(0)}</span>
      </span>
    );
  }

  const isPositive = amountPaise > 0;
  if (isPositive) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-chip border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800',
          className
        )}
      >
        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t('ui.farmOwesPartner')}</span>
        <span className="tabular-nums font-semibold">{formatINR(amountPaise)}</span>
        <span className="sr-only">{t('ui.payableTag')}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-chip border border-red-600/20 bg-red-50 px-3 py-1 text-xs font-medium text-red-600',
        className
      )}
    >
      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{t('ui.partnerOwesFarm')}</span>
      <span className="tabular-nums font-semibold">{formatINR(Math.abs(amountPaise))}</span>
    </span>
  );
}
