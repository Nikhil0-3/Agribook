import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNetworkStatusStore } from '../../stores/networkStatusStore';
import { Button, Spinner } from '../ui';
import { LoadingSkeleton } from './LoadingSkeleton';

export function WakingServerPill() {
  const { t } = useTranslation();
  const isServerWaking = useNetworkStatusStore((s) => s.isServerWaking);

  if (!isServerWaking) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="waking-server-indicator"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-3 w-full max-w-md flex justify-center"
    >
      <div className="pointer-events-auto inline-flex items-center gap-2.5 rounded-full border border-sand-200 bg-surface/95 backdrop-blur px-4 py-2.5 shadow-card text-sm text-ink-800">
        <Spinner size="sm" />
        <span className="font-medium leading-snug">{t('serverStatus.wakingMessage')}</span>
      </div>
    </div>
  );
}

export function SessionLoadingScreen({
  reconnecting = false,
  onRetry,
  skeletonCount = 3,
  skeletonHeight = '200px'
}: {
  reconnecting?: boolean;
  onRetry?: () => void;
  skeletonCount?: number;
  skeletonHeight?: string;
}) {
  const { t } = useTranslation();
  const isServerWaking = useNetworkStatusStore((s) => s.isServerWaking);

  if (!reconnecting && !isServerWaking) {
    return (
      <div className="p-6 min-h-screen bg-sand-50">
        <LoadingSkeleton count={skeletonCount} height={skeletonHeight} />
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={reconnecting ? 'reconnecting-screen' : 'waking-server-screen'}
      className="min-h-screen bg-sand-50 flex flex-col items-center justify-center p-6 text-center"
    >
      <div className="w-full max-w-sm rounded-card border border-sand-200 bg-surface p-6 shadow-card space-y-4">
        <div className="flex justify-center">
          <Spinner size="lg" />
        </div>
        {reconnecting ? (
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-ink-900">
              {t('serverStatus.reconnectingTitle')}
            </h2>
            <p className="text-sm text-ink-600">{t('serverStatus.reconnectingSubtitle')}</p>
          </div>
        ) : null}
        {isServerWaking ? (
          <p className="text-sm font-medium text-ink-700" data-testid="waking-server-indicator">
            {t('serverStatus.wakingMessage')}
          </p>
        ) : null}
        {reconnecting && onRetry ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            onClick={onRetry}
          >
            {t('serverStatus.retryNowBtn')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
