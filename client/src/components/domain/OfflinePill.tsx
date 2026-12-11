import React from 'react';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { OUTBOX_WARN_THRESHOLD } from '../../lib/syncEngine';
import { useOfflineStore } from '../../stores/offlineStore';

export function OfflinePill() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isOnline = useOfflineStore((s) => s.isOnline);
  const pendingCount = useOfflineStore((s) => s.pendingCount);
  const attentionCount = useOfflineStore((s) => s.attentionCount);
  const isSyncing = useOfflineStore((s) => s.isSyncing);

  const totalWaiting = pendingCount + attentionCount;
  if (isOnline && totalWaiting === 0 && !isSyncing) {
    return null;
  }

  let label = '';
  let pillTone = 'bg-amber-600 text-surface border-amber-700';
  let Icon = WifiOff;

  if (attentionCount > 0) {
    Icon = AlertTriangle;
    pillTone = 'bg-red-600 text-surface border-red-700';
    label = t('offline.pillAttention', { count: attentionCount });
  } else if (totalWaiting > OUTBOX_WARN_THRESHOLD) {
    Icon = AlertTriangle;
    pillTone = 'bg-amber-700 text-surface border-amber-800';
    label = t('offline.pillOverLimit', { count: totalWaiting });
  } else if (!isOnline) {
    Icon = WifiOff;
    pillTone = 'bg-ink-900 text-surface border-ink-700';
    label =
      totalWaiting > 0
        ? t('offline.pillWaiting', { count: totalWaiting })
        : t('offline.pillOfflineOnly');
  } else if (isSyncing) {
    Icon = RefreshCw;
    pillTone = 'bg-brand-700 text-surface border-brand-800';
    label = t('offline.pillSyncing', { count: pendingCount });
  } else {
    Icon = RefreshCw;
    pillTone = 'bg-amber-600 text-surface border-amber-700';
    label = t('offline.pillQueuedOnline', { count: pendingCount });
  }

  return (
    <div className="fixed bottom-[76px] left-4 lg:bottom-auto lg:top-2 lg:left-1/2 lg:-translate-x-1/2 z-30 max-w-[calc(100vw-6rem)] print:hidden">
      <button
        type="button"
        onClick={() => navigate('/sync')}
        className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-1.5 rounded-chip border text-xs font-semibold shadow-soft transition-transform hover:scale-[1.01] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${pillTone}`}
      >
        <Icon
          className={`w-4 h-4 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
        <span>{label}</span>
      </button>
    </div>
  );
}
