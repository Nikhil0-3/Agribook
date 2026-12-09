import React from 'react';
import { cn } from '../../lib/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  variant?: 'default' | 'sand' | 'brand' | 'elevated';
  interactive?: boolean;
}

const PADDING_MAP: Record<NonNullable<CardProps['padding']>, string> = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4 md:p-5',
  lg: 'p-5 md:p-6'
};

const VARIANT_MAP: Record<NonNullable<CardProps['variant']>, string> = {
  default: 'border-sand-200 bg-surface shadow-soft',
  sand: 'border-sand-200 bg-sand-100/70',
  brand: 'border-brand-100 bg-brand-50',
  elevated: 'border-sand-200 bg-surface shadow-card'
};

export function Card({
  padding = 'md',
  variant = 'default',
  interactive = false,
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-card border',
        VARIANT_MAP[variant],
        PADDING_MAP[padding],
        interactive &&
          'transition-colors hover:border-brand-600/50 hover:bg-brand-50/25 active:bg-brand-50/50 cursor-pointer',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
