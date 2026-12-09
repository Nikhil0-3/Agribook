import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  options: readonly SelectOption[];
  containerClassName?: string;
}

export function Select({
  label,
  hint,
  error,
  placeholder,
  options,
  id,
  className,
  containerClassName,
  disabled,
  ...rest
}: SelectProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const selectId = id ?? autoId;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label ? (
        <label htmlFor={selectId} className="block text-sm font-semibold text-ink-800">
          {label}
        </label>
      ) : null}

      <div className="relative">
        <select
          id={selectId}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={errorId ?? hintId}
          className={cn(
            'w-full min-h-[44px] appearance-none rounded-[12px] border bg-surface pl-3 pr-10 text-base md:text-sm text-ink-900 transition-colors',
            'focus:outline-none disabled:bg-sand-100 disabled:opacity-60 disabled:cursor-not-allowed',
            error
              ? 'border-red-600 focus:ring-2 focus:ring-red-600/20'
              : 'border-sand-200 hover:border-ink-300 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20',
            className
          )}
          {...rest}
        >
          {placeholder !== undefined ? (
            <option value="">{placeholder || t('ui.selectPlaceholder')}</option>
          ) : null}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="w-4 h-4 text-ink-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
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
}
