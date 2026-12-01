import React from 'react';
import { cn } from '../../lib/cn';

export interface SkeletonProps {
  variant?: 'text' | 'card' | 'row';
  count?: number;
  className?: string;
}

const VARIANT_CLASSES: Record<NonNullable<SkeletonProps['variant']>, string> = {
  text: 'h-4 rounded',
  card: 'h-28 rounded-card',
  row: 'h-12 rounded'
};

export function Skeleton({ variant = 'text', count = 1, className }: SkeletonProps) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-live="polite">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={cn('animate-pulse bg-sand-200', VARIANT_CLASSES[variant], className)}
        />
      ))}
    </div>
  );
}
