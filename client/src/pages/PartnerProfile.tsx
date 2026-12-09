import React, { useState } from 'react';
import { KeyRound, LogOut, Phone, Shield, Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  LastResetMeta,
  ResetCredentialsModal
} from '../components/domain/ResetCredentialsModal';
import { DeviceSecuritySection } from '../components/domain/DeviceSecuritySection';
import { PageHeader } from '../components/layout/PageHeader';
import { Avatar, Badge, Button, Card, LanguageToggle } from '../components/ui';
import { useAuthStore } from '../stores/authStore';

export default function PartnerProfile() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const logout = useAuthStore((s) => s.logout);
  const [resetOpen, setResetOpen] = useState(false);

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        title={t('partnerApp.nav.profile')}
        subtitle={t('partnerApp.profileSubtitle')}
      />

      <Card className="p-5 space-y-5">
        <div className="flex items-center gap-4">
          <Avatar name={user?.name || user?.phone || t('common.partnerRole')} size="lg" />
          <div className="min-w-0 space-y-1">
            <h2 className="text-display-md font-bold text-ink-900 truncate">
              {user?.name ?? '—'}
            </h2>
            <Badge tone="info">{t('partnerApp.partnerRoleBadge')}</Badge>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-sand-200 text-sm">
          <div className="flex items-center gap-2 text-ink-700">
            <Phone className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-caption text-ink-500">{t('auth.phoneLabel')}</div>
              <div className="font-medium text-ink-900">{user?.phone ?? '—'}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-ink-700">
            <Sprout className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-caption text-ink-500">{t('partnerApp.farmLabel')}</div>
              <div className="font-medium text-ink-900">{farm?.name ?? '—'}</div>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-sand-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-ink-700">
            <Shield className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
            <span>{t('partnerApp.languageLabel')}</span>
          </div>
          <LanguageToggle />
        </div>

        <div className="pt-4 border-t border-sand-200 flex flex-wrap items-center justify-between gap-3">
          <LastResetMeta lastReset={user?.last_reset} />
          {user ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setResetOpen(true)}
            >
              {t('resetCredentials.resetPinBtn')}
            </Button>
          ) : null}
        </div>

        <div className="pt-4 border-t border-sand-200">
          <Button
            variant="danger"
            leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            onClick={() => void logout()}
          >
            {t('nav.logout')}
          </Button>
        </div>
      </Card>

      <DeviceSecuritySection showPush />

      <ResetCredentialsModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        target={
          user
            ? { id: user.id, name: user.name, phone: user.phone, role: user.role }
            : null
        }
        mode="pin"
        endpointMode="auth"
        isSelf
      />
    </div>
  );
}
