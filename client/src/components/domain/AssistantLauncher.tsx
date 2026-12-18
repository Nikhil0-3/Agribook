import React, { useEffect, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { cn } from '../../lib/cn';
import { useUiStore } from '../../stores/uiStore';

export interface AssistantLauncherProps {
  hasQuickAddFab: boolean;
}

export function AssistantLauncher({ hasQuickAddFab }: AssistantLauncherProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const assistantHasOpened = useUiStore((s) => s.assistantHasOpened);
  const openAssistant = useUiStore((s) => s.openAssistant);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const [extraBottomPx, setExtraBottomPx] = useState(0);

  // Guard against any dynamic collision with mobile primary FAB
  useEffect(() => {
    if (isDesktop) {
      setExtraBottomPx(0);
      return;
    }

    const measureCollision = () => {
      const fab = document.querySelector<HTMLElement>('[data-testid="mobile-quick-add-fab"]');
      const launcher = launcherRef.current;
      if (!fab || !launcher) {
        setExtraBottomPx(0);
        return;
      }
      const fabRect = fab.getBoundingClientRect();
      const lRect = launcher.getBoundingClientRect();
      if (fabRect.width === 0 || fabRect.height === 0 || lRect.width === 0) {
        return;
      }
      const horizOverlap = !(lRect.right <= fabRect.left || lRect.left >= fabRect.right);
      const verticalGap = fabRect.top - lRect.bottom;
      if (horizOverlap && verticalGap < 16 && lRect.bottom > fabRect.top - 16) {
        setExtraBottomPx((prev) => prev + Math.ceil(16 - verticalGap));
      }
    };

    const timer = window.setTimeout(measureCollision, 60);
    window.addEventListener('resize', measureCollision);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measureCollision);
    };
  }, [isDesktop, hasQuickAddFab]);

  const shouldBounce = !assistantHasOpened && !prefersReducedMotion;
  const mobileBaseBottomPx = hasQuickAddFab ? 148 : 88;
  const bottomStylePx = isDesktop ? 24 : mobileBaseBottomPx + extraBottomPx;

  return (
    <button
      ref={launcherRef}
      type="button"
      data-testid="assistant-launcher-btn"
      onClick={openAssistant}
      aria-label={t('assistant.headerTitle')}
      title={t('assistant.headerTitle')}
      style={{
        right: '24px',
        bottom: `${bottomStylePx}px`
      }}
      className={cn(
        'fixed z-30 w-14 h-14 min-w-[56px] min-h-[56px] rounded-full',
        'bg-surface border-2 border-brand-600 text-brand-700 hover:bg-brand-50 hover:text-brand-800 active:scale-95',
        'shadow-card flex items-center justify-center transition-colors print:hidden',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2',
        shouldBounce ? 'assistant-launcher-nudge' : ''
      )}
    >
      <Bot className="w-6 h-6" aria-hidden="true" />
    </button>
  );
}
