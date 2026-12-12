import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { toLocaleDigits } from '../../lib/format';
import { Badge } from './Badge';

export interface UpdatingBadgeProps {
  isFetching: boolean;
  isPaused?: boolean;
  isFetchedAfterMount?: boolean;
  isError?: boolean;
  dataUpdatedAt?: number;
  className?: string;
}

export function UpdatingBadge({
  isFetching,
  isPaused = false,
  isFetchedAfterMount = true,
  isError = false,
  dataUpdatedAt = 0,
  className
}: UpdatingBadgeProps) {
  const { t, i18n } = useTranslation();

  const isStaleOrUpdating = isFetching || isPaused || isError || !isFetchedAfterMount;
  if (!isStaleOrUpdating) {
    return null;
  }

  const timeStr =
    dataUpdatedAt > 0
      ? toLocaleDigits(
          new Date(dataUpdatedAt).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit'
          }),
          i18n.language
        )
      : '';

  return (
    <Badge
      tone="warning"
      className={cn('gap-1.5', className)}
      aria-live="polite"
    >
      <RefreshCw
        className={cn('w-3 h-3 shrink-0', isFetching && 'animate-spin')}
        aria-hidden="true"
      />
      <span>
        {timeStr
          ? t('common.updatingWithTime', { time: timeStr })
          : t('common.updating')}
      </span>
    </Badge>
  );
}
