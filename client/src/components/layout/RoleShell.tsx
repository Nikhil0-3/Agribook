import React, { useState } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { AlertTriangle, KeyRound, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ErrorBoundary } from '../ErrorBoundary';
import { AdminShell } from './AdminShell';
import { AppShell } from './AppShell';
import { WorkerShell } from './WorkerShell';
import { Button, Card, Input, notify } from '../ui';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthStore } from '../../stores/authStore';

export function RoleShell({ children }: { children?: React.ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, logout } = useAuth();
  const farmSuspendedMessage = useAuthStore((s) => s.farmSuspendedMessage);
  const impersonation = useAuthStore((s) => s.impersonation);
  const setInitialPin = useAuthStore((s) => s.setInitialPin);

  const [newPin, setNewPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const handleForcedPinSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPin.trim())) {
      notify.error(t('auth.pinIncomplete'));
      return;
    }
    setSavingPin(true);
    try {
      await setInitialPin(newPin.trim());
      setNewPin('');
      notify.success(t('resetCredentials.pinSuccessMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    } finally {
      setSavingPin(false);
    }
  };

  const outlet = (
    <ErrorBoundary resetKey={location.pathname}>
      {children ?? <Outlet />}
    </ErrorBoundary>
  );

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (farmSuspendedMessage) {
    return (
      <div className="min-h-screen bg-sand-50 flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-6 space-y-4 border-red-600/30 bg-red-50/60">
          <div className="flex items-center gap-3 text-red-600">
            <AlertTriangle className="w-6 h-6 shrink-0" aria-hidden="true" />
            <h1 className="text-lg font-bold">{t('adminApp.suspendedTitle')}</h1>
          </div>
          <p className="text-sm text-ink-900">{farmSuspendedMessage}</p>
          <Button
            variant="danger"
            leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void logout()}
          >
            {t('nav.logout')}
          </Button>
        </Card>
      </div>
    );
  }

  if (user.must_change_pin && !impersonation) {
    return (
      <div className="min-h-screen bg-sand-50 hero-field-rows flex items-center justify-center p-4">
        <Card variant="elevated" className="max-w-sm w-full p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-ink-900">
                {t('resetCredentials.mustChangePinTitle')}
              </h1>
              <p className="text-xs text-ink-500">
                {t('resetCredentials.mustChangePinSubtitle')}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleForcedPinSave(e)} className="space-y-3">
            <Input
              label={t('resetCredentials.pinInputLabel')}
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              className="tabular-nums font-bold tracking-widest text-lg"
            />
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={savingPin}
              disabled={newPin.trim().length !== 4}
            >
              {t('auth.savePin')}
            </Button>
          </form>

          <Button
            variant="ghost"
            fullWidth
            leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void logout()}
          >
            {t('nav.logout')}
          </Button>
        </Card>
      </div>
    );
  }

  if (user.role === 'worker') {
    return <WorkerShell>{outlet}</WorkerShell>;
  }

  if (user.role === 'superadmin') {
    return <AdminShell>{outlet}</AdminShell>;
  }

  return <AppShell>{outlet}</AppShell>;
}
