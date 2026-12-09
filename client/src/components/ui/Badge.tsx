import React from 'react';
import { cn } from '../../lib/cn';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'clay';

export interface BadgeProps {
  tone?: BadgeTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-sand-100 text-ink-700 border-sand-200',
  success: 'bg-brand-50 text-brand-800 border-brand-100',
  warning: 'bg-amber-50 text-amber-600 border-amber-600/20',
  danger: 'bg-red-50 text-red-600 border-red-600/20',
  info: 'bg-blue-50 text-blue-600 border-blue-600/20',
  clay: 'bg-clay-50 text-clay border-clay/20'
};

export function Badge({ tone = 'neutral', icon, children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-chip border px-2.5 py-0.5 text-caption font-semibold whitespace-nowrap',
        TONE_CLASSES[tone],
        className
      )}
    >
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span>{children}</span>
    </span>
  );
}
