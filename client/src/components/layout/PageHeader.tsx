import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  breadcrumbs?: readonly BreadcrumbItem[];
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  action,
  breadcrumbs,
  className
}: PageHeaderProps) {
  return (
    <header className={cn('space-y-2', className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav aria-label="Breadcrumb" className="hidden md:flex items-center gap-1.5 text-caption text-ink-500">
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={`${crumb.label}-${idx}`}>
              {idx > 0 ? <ChevronRight className="w-3.5 h-3.5 text-ink-300" aria-hidden="true" /> : null}
              {crumb.to ? (
                <Link
                  to={crumb.to}
                  className="hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="text-ink-700 font-medium">{crumb.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      ) : null}

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-display-md md:text-display-lg tracking-[-0.015em] text-ink-900">
            {title}
          </h1>
          {subtitle ? <p className="text-sm text-ink-500 mt-1">{subtitle}</p> : null}
        </div>
        {action ? <div className="min-w-0 max-w-full sm:shrink-0">{action}</div> : null}
      </div>
    </header>
  );
}
