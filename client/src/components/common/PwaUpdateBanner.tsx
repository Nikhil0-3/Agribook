import { RefreshCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePwaUpdateStore } from '../../stores/pwaUpdateStore';

export function PwaUpdateBanner() {
  const { t } = useTranslation();
  const updateAvailable = usePwaUpdateStore((s) => s.updateAvailable);
  const applyUpdate = usePwaUpdateStore((s) => s.applyUpdate);
  const dismissUpdate = usePwaUpdateStore((s) => s.dismissUpdate);

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-20 lg:bottom-4 z-50 px-4 pointer-events-none flex justify-center"
    >
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-900 text-surface px-3.5 py-2 shadow-lg max-w-md w-full">
        <span className="text-sm font-medium flex-1">{t('pwa.updateAvailableBar')}</span>
        <button
          type="button"
          onClick={() => void applyUpdate()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-surface text-brand-900 px-3 py-1.5 text-xs font-semibold hover:bg-sand-100 min-h-[44px] shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('pwa.reloadAction')}</span>
        </button>
        <button
          type="button"
          onClick={dismissUpdate}
          aria-label={t('common.close')}
          className="inline-flex items-center justify-center rounded-lg text-surface/80 hover:text-surface min-h-[44px] min-w-[44px] shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
