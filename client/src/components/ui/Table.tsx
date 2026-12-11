import React, { useRef, useState } from 'react';
import { Card } from './Card';
import { cn } from '../../lib/cn';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export interface TableProps<T> {
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  emptyState?: React.ReactNode;
  onRowClick?: (row: T) => void;
  className?: string;
}

const VIRTUALIZE_THRESHOLD = 200;
const VIRTUAL_ROW_HEIGHT = 48;
const VIRTUAL_OVERSCAN = 10;

export function Table<T>({
  columns,
  rows,
  rowKey,
  emptyState,
  onRowClick,
  className
}: TableProps<T>) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  if (rows.length === 0 && emptyState) {
    return <Card padding="lg">{emptyState}</Card>;
  }

  const stackOnMobile = columns.length > 3;
  const shouldVirtualize = rows.length > VIRTUALIZE_THRESHOLD;
  const viewportHeight = 440;
  const startIdx = shouldVirtualize
    ? Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN)
    : 0;
  const visibleCount = Math.ceil(viewportHeight / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2;
  const endIdx = shouldVirtualize
    ? Math.min(rows.length, startIdx + visibleCount)
    : rows.length;
  const renderedRows = shouldVirtualize ? rows.slice(startIdx, endIdx) : rows;
  const topSpacerHeight = shouldVirtualize ? startIdx * VIRTUAL_ROW_HEIGHT : 0;
  const bottomSpacerHeight = shouldVirtualize
    ? Math.max(0, (rows.length - endIdx) * VIRTUAL_ROW_HEIGHT)
    : 0;

  return (
    <>
      {stackOnMobile ? (
        <div
          className={cn(
            'sm:hidden [@media(orientation:landscape)_and_(max-height:540px)]:hidden space-y-2.5',
            className
          )}
        >
          {(shouldVirtualize ? rows.slice(0, VIRTUALIZE_THRESHOLD) : rows).map((row) => (
            <Card
              key={rowKey(row)}
              padding="md"
              interactive={Boolean(onRowClick)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className="space-y-2 shadow-none"
            >
              {columns.map((col, idx) => (
                <div
                  key={col.key}
                  className={cn(
                    'flex items-start justify-between gap-3 text-sm',
                    idx === 0 && 'pb-2 border-b border-sand-200 font-semibold text-ink-900'
                  )}
                >
                  <span className="text-xs font-medium text-ink-500 shrink-0">
                    {col.header}
                  </span>
                  <div className="min-w-0 text-right text-ink-900 tabular-nums break-words">
                    {col.render(row)}
                  </div>
                </div>
              ))}
            </Card>
          ))}
        </div>
      ) : null}

      <div
        className={cn(
          'rounded-card border border-sand-200 bg-surface shadow-soft overflow-hidden',
          stackOnMobile &&
            'hidden sm:block [@media(orientation:landscape)_and_(max-height:540px)]:block',
          className
        )}
      >
        <div
          ref={scrollContainerRef}
          onScroll={shouldVirtualize ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
          className="overflow-x-auto overflow-y-auto overscroll-x-contain max-h-[440px] landscape-table-wrap"
        >
          <table className="w-full min-w-max border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-sand-100 border-b border-sand-200">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={cn(
                      'px-3.5 py-3 text-caption font-semibold uppercase tracking-wide text-ink-600 whitespace-nowrap',
                      col.align === 'right' && 'text-right'
                    )}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-200">
              {topSpacerHeight > 0 ? (
                <tr aria-hidden="true">
                  <td colSpan={columns.length} style={{ height: topSpacerHeight, padding: 0 }} />
                </tr>
              ) : null}
              {renderedRows.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  style={shouldVirtualize ? { height: VIRTUAL_ROW_HEIGHT } : undefined}
                  className={cn(
                    'bg-surface transition-colors',
                    onRowClick && 'hover:bg-brand-50/30 cursor-pointer'
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'px-3.5 py-3 text-sm text-ink-900',
                        col.align === 'right' && 'text-right tabular-nums font-medium'
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
              {bottomSpacerHeight > 0 ? (
                <tr aria-hidden="true">
                  <td colSpan={columns.length} style={{ height: bottomSpacerHeight, padding: 0 }} />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {shouldVirtualize ? (
          <div className="px-3.5 py-1.5 bg-sand-50 border-t border-sand-200 text-caption text-ink-500 tabular-nums">
            Showing {startIdx + 1}–{endIdx} of {rows.length} rows
          </div>
        ) : null}
      </div>
    </>
  );
}

export interface ListCardProps {
  title: string;
  subtitle?: string;
  value?: React.ReactNode;
  badge?: React.ReactNode;
  meta?: string;
  actions?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export function ListCard({
  title,
  subtitle,
  value,
  badge,
  meta,
  actions,
  onClick,
  className
}: ListCardProps) {
  return (
    <Card
      padding="md"
      interactive={Boolean(onClick)}
      onClick={onClick}
      className={cn('space-y-2', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base font-semibold text-ink-900 line-clamp-2 break-words">{title}</div>
          {subtitle ? <div className="text-sm text-ink-500 break-words">{subtitle}</div> : null}
        </div>
        {value ? (
          <div className="text-base font-bold text-ink-900 tabular-nums text-right shrink-0">
            {value}
          </div>
        ) : null}
      </div>

      {(badge || meta || actions) ? (
        <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {badge}
            {meta ? <span className="text-xs text-ink-500">{meta}</span> : null}
          </div>
          {actions ? <div className="flex items-center gap-1">{actions}</div> : null}
        </div>
      ) : null}
    </Card>
  );
}
