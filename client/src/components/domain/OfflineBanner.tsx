import React from 'react';
import { WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useOfflineStore } from '../../stores/offlineStore';

export interface OfflineBannerProps {
  className?: string;
}

export function OfflineBanner({ className = '' }: OfflineBannerProps) {
  const { t, i18n } = useTranslation();
  const isOnline = useOfflineStore((s) => s.isOnline);
  const lastSyncAt = useOfflineStore((s) => s.lastSyncAt);
  const pendingCount = useOfflineStore((s) => s.pendingCount);
  const attentionCount = useOfflineStore((s) => s.attentionCount);

  if (isOnline) {
    return null;
  }

  const lastSyncFormatted = lastSyncAt
    ? new Date(lastSyncAt).toLocaleString(i18n.language === 'mr' ? 'mr-IN' : 'en-IN', {
        dateStyle: 'short',
        timeStyle: 'short'
      })
    : null;

  return (
    <div
      role="status"
      className={`rounded-card border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 print:hidden ${className}`}
    >
      <div className="flex items-start sm:items-center gap-2.5">
        <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
        <div>
          <span className="font-semibold">{t('offline.offlineReadTitle')}</span>{' '}
          <span className="text-amber-900">
            {lastSyncFormatted
              ? t('offline.offlineReadWithSync', { time: lastSyncFormatted })
              : t('offline.offlineReadBody')}
          </span>
        </div>
      </div>
      {pendingCount + attentionCount > 0 ? (
        <Link
          to="/sync"
          className="text-xs font-semibold text-brand-800 underline shrink-0 min-h-[44px] inline-flex items-center sm:min-h-0"
        >
          {t('offline.viewSyncQueueLink', { count: pendingCount + attentionCount })}
        </Link>
      ) : null}
    </div>
  );
}
