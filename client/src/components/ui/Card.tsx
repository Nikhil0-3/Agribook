import React from 'react';
import { cn } from '../../lib/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
}

const PADDING_MAP: Record<NonNullable<CardProps['padding']>, string> = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4 md:p-5',
  lg: 'p-5 md:p-6'
};

export function Card({
  padding = 'md',
  interactive = false,
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-card border border-sand-200 bg-surface shadow-soft',
        PADDING_MAP[padding],
        interactive && 'hover:border-brand-500/40 transition-colors cursor-pointer',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
