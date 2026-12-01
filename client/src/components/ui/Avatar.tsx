import React from 'react';
import { cn } from '../../lib/cn';

export interface AvatarProps {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base'
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function Avatar({ name, src, size = 'md', className }: AvatarProps) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={cn('rounded-chip object-cover border border-sand-200 shrink-0', SIZE_MAP[size], className)}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={cn(
        'rounded-chip bg-brand-100 text-brand-900 font-semibold inline-flex items-center justify-center shrink-0 select-none',
        SIZE_MAP[size],
        className
      )}
    >
      {getInitials(name)}
    </span>
  );
}
