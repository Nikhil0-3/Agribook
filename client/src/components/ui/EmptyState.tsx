import React from 'react';
import { cn } from '../../lib/cn';

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  hint: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, hint, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-8 px-4 space-y-3',
        className
      )}
    >
      <div
        aria-hidden="true"
        className="w-12 h-12 rounded-card bg-sand-100 text-ink-500 flex items-center justify-center"
      >
        {icon}
      </div>
      <div className="space-y-1 max-w-sm">
        <h3 className="text-base font-semibold text-ink-900">{title}</h3>
        <p className="text-sm text-ink-500">{hint}</p>
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
