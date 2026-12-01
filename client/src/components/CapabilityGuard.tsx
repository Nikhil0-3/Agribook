import React from 'react';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getFirstAccessibleRoute, hasCapability, type Capability } from '../lib/permissions';
import { useAuthStore } from '../stores/authStore';

interface CapabilityGuardProps {
  capability: Capability;
  children: React.ReactNode;
}

export function CapabilityGuard({ capability, children }: CapabilityGuardProps) {
  const user = useAuthStore((s) => s.user);
  const capabilities = useAuthStore((s) => s.capabilities);
  const loading = useAuthStore((s) => s.loading);

  if (loading) {
    return null;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasCapability(capabilities, capability)) {
    const target = getFirstAccessibleRoute(capabilities, user.role);
    if (target === '/unauthorized') {
      return <UnauthorizedFallback />;
    }
    return <Navigate to={target} replace />;
  }

  return <>{children}</>;
}

export function LandingRedirect() {
  const user = useAuthStore((s) => s.user);
  const capabilities = useAuthStore((s) => s.capabilities);
  const loading = useAuthStore((s) => s.loading);

  if (loading) {
    return null;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  const target = getFirstAccessibleRoute(capabilities, user.role);
  if (target === '/unauthorized') {
    return <UnauthorizedFallback />;
  }
  return <Navigate to={target} replace />;
}

function UnauthorizedFallback() {
  const { t } = useTranslation();
  return (
    <div className="p-8 text-center text-muted">
      {t('common.noAccess')}
    </div>
  );
}
