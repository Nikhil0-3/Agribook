import React, { useId } from 'react';
import { cn } from '../../lib/cn';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, id, rows = 3, className, containerClassName, disabled, ...rest },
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

      <textarea
        ref={ref}
        id={inputId}
        rows={rows}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={errorId ?? hintId}
        className={cn(
          'w-full rounded-[12px] border bg-surface p-3 text-base md:text-sm text-ink-900 placeholder:text-ink-300 transition-colors',
          'focus:outline-none disabled:bg-sand-100 disabled:opacity-60 disabled:cursor-not-allowed',
          error
            ? 'border-red-600 focus:ring-2 focus:ring-red-600/20'
            : 'border-sand-200 hover:border-ink-300 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20',
          className
        )}
        {...rest}
      />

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
