import React from 'react';
import { Card } from './Card';
import { cn } from '../../lib/cn';

export type StatTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'clay';

export interface StatCardProps {
  label: string;
  value: string;
  delta?: string;
  icon?: React.ReactNode;
  tone?: StatTone;
  className?: string;
}

const TONE_ACCENTS: Record<StatTone, { badge: string; iconWrap: string; value: string }> = {
  neutral: {
    badge: 'text-ink-700 bg-sand-100',
    iconWrap: 'bg-sand-100 text-ink-700',
    value: 'text-ink-900'
  },
  success: {
    badge: 'text-brand-800 bg-brand-50',
    iconWrap: 'bg-brand-50 text-brand-700',
    value: 'text-brand-800'
  },
  warning: {
    badge: 'text-amber-600 bg-amber-50',
    iconWrap: 'bg-amber-50 text-amber-600',
    value: 'text-ink-900'
  },
  danger: {
    badge: 'text-red-600 bg-red-50',
    iconWrap: 'bg-red-50 text-red-600',
    value: 'text-red-600'
  },
  info: {
    badge: 'text-blue-600 bg-blue-50',
    iconWrap: 'bg-blue-50 text-blue-600',
    value: 'text-ink-900'
  },
  clay: {
    badge: 'text-clay bg-clay-50',
    iconWrap: 'bg-clay-50 text-clay',
    value: 'text-ink-900'
  }
};

export function StatCard({
  label,
  value,
  delta,
  icon,
  tone = 'neutral',
  className
}: StatCardProps) {
  const styles = TONE_ACCENTS[tone];

  return (
    <Card padding="md" className={cn('space-y-2.5', className)}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-ink-500 leading-snug">{label}</span>
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              'w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0',
              styles.iconWrap
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>

      <div
        className={cn(
          'text-[17px] sm:text-[23px] leading-tight font-bold tracking-[-0.015em] tabular-nums whitespace-nowrap',
          styles.value
        )}
      >
        {value}
      </div>

      {delta ? (
        <div className={cn('inline-flex items-center rounded-chip px-2.5 py-0.5 text-caption font-semibold', styles.badge)}>
          {delta}
        </div>
      ) : null}
    </Card>
  );
}
