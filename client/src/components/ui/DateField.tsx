import React, { useEffect, useId, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { formatDate } from '../../lib/format';

export interface DateFieldProps {
  label?: string;
  hint?: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

function parseYmd(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return new Date();
}

function toYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DateField({
  label,
  hint,
  error,
  value,
  onChange,
  disabled = false,
  className
}: DateFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<Date>(() => parseYmd(value));

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = formatDate(cursor, { month: 'long', year: 'numeric' });

  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <div ref={containerRef} className={cn('space-y-1.5 relative', className)}>
      {label ? (
        <label htmlFor={id} className="block text-sm font-medium text-ink-900">
          {label}
        </label>
      ) : null}

      {/* Native input on mobile */}
      <div className="md:hidden">
        <input
          id={id}
          type="date"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={errorId ?? hintId}
          className={cn(
            'w-full min-h-[44px] px-3 rounded border bg-surface text-base text-ink-900 tabular-nums',
            'focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600',
            error ? 'border-red-600' : 'border-sand-200',
            disabled && 'bg-sand-100 opacity-60'
          )}
        />
      </div>

      {/* Custom picker on desktop */}
      <div className="hidden md:block">
        <button
          type="button"
          disabled={disabled}
          aria-label={label ?? t('ui.openCalendar')}
          aria-expanded={open}
          aria-invalid={Boolean(error)}
          aria-describedby={errorId ?? hintId}
          onClick={() => {
            setCursor(parseYmd(value));
            setOpen((prev) => !prev);
          }}
          className={cn(
            'w-full min-h-[44px] px-3 rounded border bg-surface flex items-center justify-between text-sm text-ink-900 tabular-nums transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50',
            error ? 'border-red-600' : 'border-sand-200 hover:border-ink-300',
            disabled && 'bg-sand-100 opacity-60 cursor-not-allowed'
          )}
        >
          <span>{value || t('ui.openCalendar')}</span>
          <Calendar className="w-4 h-4 text-ink-500" aria-hidden="true" />
        </button>

        {open ? (
          <div className="absolute z-30 mt-1 w-72 rounded-card border border-sand-200 bg-surface p-3 shadow-soft">
            <div className="flex items-center justify-between mb-2">
              <button
                type="button"
                aria-label={t('ui.previous')}
                onClick={() => setCursor(new Date(year, month - 1, 1))}
                className="min-h-[44px] min-w-[44px] rounded flex items-center justify-center hover:bg-sand-100 text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="text-sm font-semibold text-ink-900">{monthLabel}</span>
              <button
                type="button"
                aria-label={t('ui.next')}
                onClick={() => setCursor(new Date(year, month + 1, 1))}
                className="min-h-[44px] min-w-[44px] rounded flex items-center justify-center hover:bg-sand-100 text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-caption text-ink-500 mb-1">
              {WEEKDAYS.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {cells.map((day, idx) => {
                if (day === null) return <div key={`empty-${idx}`} />;
                const cellYmd = toYmd(new Date(year, month, day));
                const isSelected = cellYmd === value;
                return (
                  <button
                    key={cellYmd}
                    type="button"
                    onClick={() => {
                      onChange(cellYmd);
                      setOpen(false);
                    }}
                    className={cn(
                      'h-9 rounded text-sm tabular-nums transition-colors',
                      isSelected
                        ? 'bg-brand-700 text-surface font-semibold'
                        : 'text-ink-900 hover:bg-sand-100'
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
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
}
