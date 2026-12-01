import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

export interface ComboboxOption {
  value: string;
  label: string;
  meta?: string;
}

export interface ComboboxProps {
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  options: readonly ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

export function Combobox({
  label,
  hint,
  error,
  placeholder,
  options,
  value,
  onChange,
  disabled = false,
  className
}: ComboboxProps) {
  const { t } = useTranslation();
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = options.find((opt) => opt.value === value) ?? null;

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = options.filter((opt) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      opt.label.toLowerCase().includes(q) ||
      (opt.meta ? opt.meta.toLowerCase().includes(q) : false)
    );
  });

  return (
    <div ref={containerRef} className={cn('space-y-1.5 relative', className)}>
      {label ? (
        <label htmlFor={id} className="block text-sm font-medium text-ink-900">
          {label}
        </label>
      ) : null}

      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'w-full min-h-[44px] px-3 rounded border bg-surface flex items-center justify-between gap-2 text-left transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50',
          'disabled:bg-sand-100 disabled:opacity-60 disabled:cursor-not-allowed',
          error ? 'border-red-600' : 'border-sand-200 hover:border-ink-300'
        )}
      >
        <span className={cn('text-base md:text-sm truncate', selected ? 'text-ink-900' : 'text-ink-500')}>
          {selected ? selected.label : placeholder ?? t('ui.selectPlaceholder')}
        </span>
        <ChevronDown className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute z-30 mt-1 w-full rounded border border-sand-200 bg-surface shadow-soft overflow-hidden"
        >
          <div className="p-2 border-b border-sand-200 flex items-center gap-2 bg-sand-50">
            <Search className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('ui.searchPlaceholder')}
              aria-label={t('ui.searchPlaceholder')}
              className="w-full min-h-[36px] bg-transparent text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none"
              autoFocus
            />
          </div>

          <div className="max-h-56 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-sm text-ink-500 text-center">{t('ui.noResults')}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={cn(
                      'w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left text-sm transition-colors',
                      'hover:bg-brand-50 focus-visible:outline-none focus-visible:bg-brand-50',
                      isSelected ? 'bg-brand-50 text-brand-800 font-medium' : 'text-ink-900'
                    )}
                  >
                    <span className="truncate">
                      {opt.label}
                      {opt.meta ? <span className="ml-2 text-xs text-ink-500">{opt.meta}</span> : null}
                    </span>
                    {isSelected ? <Check className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" /> : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}
