import React, { useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

export interface PullToRefreshProps {
  onRefresh: () => Promise<unknown> | void;
  children: React.ReactNode;
  className?: string;
}

const TRIGGER_THRESHOLD_PX = 64;
const MAX_PULL_PX = 96;

export function PullToRefresh({ onRefresh, children, className }: PullToRefreshProps) {
  const { t } = useTranslation();
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (refreshing || e.touches.length !== 1) return;
    if (typeof window !== 'undefined' && window.scrollY <= 2) {
      startYRef.current = e.touches[0].clientY;
    } else {
      startYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startYRef.current === null || refreshing) return;
    const dy = e.touches[0].clientY - startYRef.current;
    if (dy > 8 && (typeof window === 'undefined' || window.scrollY <= 2)) {
      setPullPx(Math.min(MAX_PULL_PX, Math.round(dy * 0.45)));
    } else if (dy <= 0) {
      setPullPx(0);
    }
  };

  const handleTouchEnd = async () => {
    if (startYRef.current === null) return;
    startYRef.current = null;
    if (pullPx >= TRIGGER_THRESHOLD_PX) {
      setRefreshing(true);
      setPullPx(48);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullPx(0);
      }
      return;
    }
    setPullPx(0);
  };

  const showIndicator = pullPx > 8 || refreshing;

  return (
    <div
      className={cn('relative', className)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
    >
      {showIndicator ? (
        <div
          aria-live="polite"
          style={{ height: refreshing ? 44 : Math.max(28, pullPx) }}
          className="flex items-center justify-center gap-2 text-xs font-semibold text-brand-700 transition-all overflow-hidden"
        >
          <RefreshCw
            className={cn(
              'w-4 h-4 shrink-0',
              refreshing && 'animate-spin'
            )}
            aria-hidden="true"
          />
          <span>
            {refreshing
              ? t('offline.pullRefreshing')
              : pullPx >= TRIGGER_THRESHOLD_PX
                ? t('offline.pullRelease')
                : t('offline.pullPrompt')}
          </span>
        </div>
      ) : null}
      {children}
    </div>
  );
}
