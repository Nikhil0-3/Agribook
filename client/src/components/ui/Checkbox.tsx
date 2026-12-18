import React, { useId } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  error?: string;
  className?: string;
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  error,
  className
}: CheckboxProps) {
  const id = useId();

  return (
    <div className={cn('space-y-1', className)}>
      <label
        htmlFor={id}
        className={cn(
          'flex items-start gap-3 min-h-[44px] py-1.5 cursor-pointer select-none',
          disabled && 'opacity-60 cursor-not-allowed'
        )}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only peer"
        />
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 h-5 w-5 rounded border flex items-center justify-center shrink-0 transition-colors',
            'peer-focus-visible:ring-2 peer-focus-visible:ring-brand-600 peer-focus-visible:ring-offset-2',
            checked
              ? 'bg-brand-700 border-brand-700 text-surface'
              : 'bg-surface border-ink-300 text-transparent'
          )}
        >
          <Check className="w-3.5 h-3.5" />
        </span>
        <span>
          <span className="block text-sm font-medium text-ink-900">{label}</span>
          {description ? <span className="block text-xs text-ink-500">{description}</span> : null}
        </span>
      </label>

      {error ? (
        <p role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
