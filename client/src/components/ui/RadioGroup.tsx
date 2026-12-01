import React from 'react';
import { cn } from '../../lib/cn';

export interface RadioOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  label?: string;
  name: string;
  options: readonly RadioOption[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
  className?: string;
}

export function RadioGroup({
  label,
  name,
  options,
  value,
  onChange,
  error,
  className
}: RadioGroupProps) {
  return (
    <fieldset className={cn('space-y-2', className)}>
      {label ? <legend className="text-sm font-medium text-ink-900 mb-1">{label}</legend> : null}

      <div className="space-y-2">
        {options.map((opt) => {
          const checked = opt.value === value;
          return (
            <label
              key={opt.value}
              className={cn(
                'flex items-center gap-3 min-h-[44px] px-3 py-2 rounded border cursor-pointer transition-colors',
                checked
                  ? 'border-brand-600 bg-brand-50'
                  : 'border-sand-200 bg-surface hover:bg-sand-50',
                opt.disabled && 'opacity-60 cursor-not-allowed'
              )}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={checked}
                disabled={opt.disabled}
                onChange={() => onChange(opt.value)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  'h-4 w-4 rounded-chip border flex items-center justify-center shrink-0',
                  checked ? 'border-brand-700' : 'border-ink-300'
                )}
              >
                {checked ? <span className="h-2 w-2 rounded-chip bg-brand-700" /> : null}
              </span>
              <span>
                <span className="block text-sm font-medium text-ink-900">{opt.label}</span>
                {opt.hint ? <span className="block text-xs text-ink-500">{opt.hint}</span> : null}
              </span>
            </label>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
