import React, { useId } from 'react';
import { cn } from '../../lib/cn';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: string;
  hint?: string;
  error?: string;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  containerClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, prefix, suffix, id, className, containerClassName, disabled, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label ? (
        <label htmlFor={inputId} className="block text-sm font-semibold text-ink-800">
          {label}
        </label>
      ) : null}

      <div
        className={cn(
          'flex items-center min-h-[44px] rounded-[12px] border bg-surface transition-colors overflow-hidden',
          error
            ? 'border-red-600 focus-within:ring-2 focus-within:ring-red-600/20'
            : 'border-sand-200 hover:border-ink-300 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20',
          disabled && 'bg-sand-100 opacity-60'
        )}
      >
        {prefix ? (
          <span className="pl-3 pr-2 text-ink-500 text-sm font-medium shrink-0 select-none">
            {prefix}
          </span>
        ) : null}

        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={errorId ?? hintId}
          className={cn(
            'w-full min-h-[44px] bg-transparent text-base md:text-sm text-ink-900 placeholder:text-ink-300',
            'focus:outline-none disabled:cursor-not-allowed',
            prefix ? 'pl-0' : 'pl-3',
            suffix ? 'pr-0' : 'pr-3',
            className
          )}
          {...rest}
        />

        {suffix ? (
          <span className="pr-3 pl-2 text-ink-500 text-sm shrink-0 select-none">{suffix}</span>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
