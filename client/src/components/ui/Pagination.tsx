import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { Button } from './Button';

export interface PaginationProps {
  page: number;
  limit: number;
  total: number;
  onPageChange: (page: number) => void;
  className?: string;
}

export function Pagination({
  page,
  limit,
  total,
  onPageChange,
  className
}: PaginationProps) {
  const { t } = useTranslation();
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, limit)));

  return (
    <div className={cn('flex items-center justify-between gap-3 flex-wrap', className)}>
      <span className="text-sm text-ink-500 tabular-nums">
        {t('ui.pageOf', { page, total: totalPages })}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          leftIcon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
        >
          {t('ui.previous')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          rightIcon={<ChevronRight className="w-4 h-4" aria-hidden="true" />}
        >
          {t('ui.next')}
        </Button>
      </div>
    </div>
  );
}
