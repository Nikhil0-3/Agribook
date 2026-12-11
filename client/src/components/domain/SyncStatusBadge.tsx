import React from 'react';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../ui/Badge';
import { useOfflineStore } from '../../stores/offlineStore';

export type RecordSyncState = 'pending' | 'synced' | 'failed';

export interface SyncStatusBadgeProps {
  recordId?: string;
  clientUuid?: string | null;
  stateOverride?: RecordSyncState;
  compact?: boolean;
}

export function SyncStatusBadge({
  recordId,
  clientUuid,
  stateOverride,
  compact = false
}: SyncStatusBadgeProps) {
  const { t } = useTranslation();
  const outboxItems = useOfflineStore((s) => s.outboxItems);

  let state: RecordSyncState = stateOverride ?? 'synced';
  if (!stateOverride) {
    const matching = outboxItems.find((item) => {
      if (clientUuid && (item.client_uuid === clientUuid || item.body?.client_uuid === clientUuid)) {
        return true;
      }
      if (recordId && (item.url.includes(recordId) || item.body?.id === recordId)) {
        return true;
      }
      return false;
    });
    if (matching) {
      state = matching.status === 'needs_attention' ? 'failed' : 'pending';
    }
  }

  if (state === 'failed') {
    return (
      <Badge tone="danger" icon={<AlertTriangle className="w-3 h-3 shrink-0" />}>
        {compact ? t('offline.badgeFailedShort') : t('offline.badgeFailed')}
      </Badge>
    );
  }

  if (state === 'pending') {
    return (
      <Badge tone="warning" icon={<Clock className="w-3 h-3 shrink-0" />}>
        {compact ? t('offline.badgePendingShort') : t('offline.badgePending')}
      </Badge>
    );
  }

  return (
    <Badge tone="success" icon={<CheckCircle2 className="w-3 h-3 shrink-0" />}>
      {compact ? t('offline.badgeSyncedShort') : t('offline.badgeSynced')}
    </Badge>
  );
}
