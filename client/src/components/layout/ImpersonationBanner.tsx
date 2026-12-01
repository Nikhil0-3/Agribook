import React from 'react';
import { Eye, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../stores/authStore';
import { Button } from '../ui';

export function ImpersonationBanner() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const impersonation = useAuthStore((s) => s.impersonation);
  const exitImpersonation = useAuthStore((s) => s.exitImpersonation);

  if (!impersonation) return null;

  const handleExit = () => {
    exitImpersonation();
    navigate('/admin', { replace: true });
  };

  return (
    <div
      role="status"
      className="sticky top-0 z-50 w-full bg-amber-600 text-surface px-4 py-2 flex items-center justify-between gap-3 text-sm font-semibold print:hidden"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="truncate">
          {t('adminApp.impersonationBanner', { farm: impersonation.farmName })}
        </span>
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={handleExit}
        leftIcon={<LogOut className="w-3.5 h-3.5" aria-hidden="true" />}
        className="shrink-0 min-h-[34px] px-3 py-1 text-xs"
      >
        {t('adminApp.exitImpersonation')}
      </Button>
    </div>
  );
}
