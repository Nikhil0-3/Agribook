import React, { useId } from 'react';
import { cn } from '../../lib/cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className
}: SwitchProps) {
  const id = useId();

  return (
    <div className={cn('flex items-center justify-between gap-3 min-h-[44px]', className)}>
      <label htmlFor={id} className={cn('cursor-pointer select-none', disabled && 'opacity-60')}>
        <div className="text-sm font-medium text-ink-900">{label}</div>
        {description ? <div className="text-xs text-ink-500">{description}</div> : null}
      </label>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-7 w-12 shrink-0 items-center rounded-chip border transition-colors cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          checked ? 'bg-brand-700 border-brand-700' : 'bg-sand-200 border-sand-200'
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 transform rounded-chip bg-surface shadow-soft transition-transform',
            checked ? 'translate-x-6' : 'translate-x-1'
          )}
        />
      </button>
    </div>
  );
}
