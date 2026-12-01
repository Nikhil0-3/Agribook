import React from 'react';
import { cn } from '../../lib/cn';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon: React.ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<IconButtonProps['variant']>, string> = {
  primary: 'bg-brand-700 text-surface hover:bg-brand-800 border border-brand-700',
  secondary: 'bg-sand-100 text-ink-900 hover:bg-sand-200 border border-sand-200',
  ghost: 'bg-transparent text-ink-700 hover:bg-sand-100 border border-transparent',
  danger: 'bg-red-50 text-red-600 hover:bg-red-600 hover:text-surface border border-red-600/20'
};

const SIZE_CLASSES: Record<NonNullable<IconButtonProps['size']>, string> = {
  sm: 'min-h-[44px] min-w-[44px] p-2',
  md: 'min-h-[44px] min-w-[44px] p-2.5',
  lg: 'min-h-[48px] min-w-[48px] p-3'
};

export function IconButton({
  variant = 'ghost',
  size = 'md',
  icon,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center rounded transition-colors cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}
