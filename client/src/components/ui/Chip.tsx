import React from 'react';
import { cn } from '../../lib/cn';

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  icon?: React.ReactNode;
}

export function Chip({
  selected = false,
  icon,
  children,
  className,
  type = 'button',
  ...rest
}: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        'inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-chip border text-sm font-medium transition-colors cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50',
        selected
          ? 'bg-brand-700 text-surface border-brand-700'
          : 'bg-surface text-ink-700 border-sand-200 hover:bg-sand-100',
        className
      )}
      {...rest}
    >
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span>{children}</span>
    </button>
  );
}

export interface ChipGroupItem {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

export interface ChipGroupProps {
  label?: string;
  items: readonly ChipGroupItem[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

export function ChipGroup({ label, items, value, onChange, className }: ChipGroupProps) {
  return (
    <div className={cn('space-y-2', className)} role="group" aria-label={label}>
      {label ? <div className="text-sm font-medium text-ink-900">{label}</div> : null}
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <Chip
            key={item.value}
            selected={item.value === value}
            icon={item.icon}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}
