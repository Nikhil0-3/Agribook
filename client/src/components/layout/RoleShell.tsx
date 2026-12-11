import React from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { AlertTriangle, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ChangePin from '../../pages/ChangePin';
import { ErrorBoundary } from '../ErrorBoundary';
import { AdminShell } from './AdminShell';
import { AppShell } from './AppShell';
import { WorkerShell } from './WorkerShell';
import { Button, Card } from '../ui';
import { useAuth } from '../../contexts/AuthContext';
import { useAuthStore } from '../../stores/authStore';

export function RoleShell({ children }: { children?: React.ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, logout } = useAuth();
  const farmSuspendedMessage = useAuthStore((s) => s.farmSuspendedMessage);
  const impersonation = useAuthStore((s) => s.impersonation);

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
    return <ChangePin forced />;
  }

  if (user.role === 'worker') {
    return <WorkerShell>{outlet}</WorkerShell>;
  }

  if (user.role === 'superadmin') {
    return <AdminShell>{outlet}</AdminShell>;
  }

  return <AppShell>{outlet}</AppShell>;
}
