import React from 'react';
import { Card } from './Card';
import { cn } from '../../lib/cn';

export interface SectionCardProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function SectionCard({ title, subtitle, action, children, className }: SectionCardProps) {
  return (
    <Card padding="none" className={cn('overflow-hidden', className)}>
      <div className="px-4 py-3 md:px-5 md:py-4 border-b border-sand-200 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-display-sm text-ink-900">{title}</h2>
          {subtitle ? <p className="text-xs text-ink-500 mt-0.5">{subtitle}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className="p-4 md:p-5">{children}</div>
    </Card>
  );
}
