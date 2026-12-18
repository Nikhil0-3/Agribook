import React from 'react';
import { cn } from '../../lib/cn';

export interface TabItem {
  value: string;
  label: string;
  count?: number;
}

export interface TabsProps {
  items: readonly TabItem[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
}

export function Tabs({ items, value, onChange, ariaLabel, className }: TabsProps) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex flex-nowrap items-center gap-1 border-b border-sand-200 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]',
        className
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'shrink-0 min-h-[44px] px-4 py-2 text-sm font-medium whitespace-nowrap border-b-[2.5px] rounded-t transition-colors cursor-pointer',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-inset',
              active
                ? 'border-brand-700 text-brand-800 bg-brand-50/40 font-semibold'
                : 'border-transparent text-ink-500 hover:text-ink-900 hover:bg-sand-100/60'
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined ? (
              <span
                className={cn(
                  'ml-2 rounded-chip px-2 py-0.5 text-caption tabular-nums',
                  active ? 'bg-brand-100 text-brand-900' : 'bg-sand-100 text-ink-700'
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
