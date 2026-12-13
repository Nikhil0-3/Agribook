import React, { useEffect, useState } from 'react';
import { Clock, Eye, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../stores/authStore';
import { Button, notify } from '../ui';

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ImpersonationBanner() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const impersonation = useAuthStore((s) => s.impersonation);
  const exitImpersonation = useAuthStore((s) => s.exitImpersonation);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!impersonation) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [impersonation]);

  useEffect(() => {
    if (!impersonation?.expiresAt) return;
    const expiresMs = new Date(impersonation.expiresAt).getTime();
    if (!Number.isFinite(expiresMs)) return;
    if (now >= expiresMs) {
      exitImpersonation();
      notify.info(t('adminApp.impersonationExpiredToast'));
      navigate('/admin', { replace: true });
    }
  }, [impersonation, now, exitImpersonation, navigate, t]);

  if (!impersonation) return null;

  const expiresMs = impersonation.expiresAt ? new Date(impersonation.expiresAt).getTime() : NaN;
  const remainingMs = Number.isFinite(expiresMs) ? Math.max(0, expiresMs - now) : null;

  const handleExit = () => {
    exitImpersonation();
    navigate('/admin', { replace: true });
  };

  return (
    <div
      role="status"
      className="sticky top-0 z-50 w-full bg-amber-600 text-surface px-4 py-2 flex items-center justify-between gap-3 text-sm font-semibold print:hidden"
    >
      <div className="flex items-center gap-2 min-w-0 flex-wrap">
        <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="truncate">
          {t('adminApp.impersonationBanner', { farm: impersonation.farmName })}
        </span>
        {impersonation.reason ? (
          <span
            data-testid="impersonation-reason-text"
            className="truncate rounded bg-surface/20 px-2 py-0.5 text-xs"
          >
            {impersonation.reason}
          </span>
        ) : null}
        {remainingMs !== null ? (
          <span className="inline-flex items-center gap-1 rounded bg-surface/20 px-2 py-0.5 text-xs tabular-nums">
            <Clock className="w-3 h-3" aria-hidden="true" />
            {t('adminApp.impersonationCountdown', { time: formatCountdown(remainingMs) })}
          </span>
        ) : null}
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
