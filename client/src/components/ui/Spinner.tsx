import React from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<SpinnerProps['size']>, string> = {
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-7 h-7'
};

export function Spinner({ size = 'md', label, className }: SpinnerProps) {
  const { t } = useTranslation();
  return (
    <span role="status" aria-label={label ?? t('ui.loading')} className={cn('inline-flex items-center gap-2', className)}>
      <Loader2 className={cn('animate-spin text-brand-700', SIZE_MAP[size])} aria-hidden="true" />
      {label ? <span className="text-sm text-ink-700">{label}</span> : null}
    </span>
  );
}
