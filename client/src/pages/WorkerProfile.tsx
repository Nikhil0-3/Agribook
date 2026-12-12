import React, { useState } from 'react';
import { KeyRound, Lock, LogOut, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useUpdateOwnProfile } from '../api/workerApp';
import {
  LastResetMeta,
  ResetCredentialsModal
} from '../components/domain/ResetCredentialsModal';
import { DeviceSecuritySection } from '../components/domain/DeviceSecuritySection';
import { Avatar, Button, Card, Input, notify } from '../components/ui';
import { normalizeAppLanguage, setAppLanguage, type AppLanguage } from '../lib/i18n';
import { formatINR } from '../lib/money';
import { useAuthStore } from '../stores/authStore';

export default function WorkerProfile() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const updateProfile = useUpdateOwnProfile();

  const [phone, setPhone] = useState(user?.phone ?? '');
  const [language, setLanguage] = useState<AppLanguage>(
    normalizeAppLanguage(user?.language ?? i18n.language)
  );
  const [resetOpen, setResetOpen] = useState(false);

  const wageRateDisplay = (() => {
    const type = user?.wage_type ?? 'daily';
    if (type === 'hourly') {
      return `${formatINR(user?.hourly_rate_paise ?? 0)} / ${t('workerApp.hoursUnit')}`;
    }
    if (type === 'piece') {
      return `${formatINR(user?.piece_rate_paise ?? 0)} / ${t('workerApp.pieceUnit')}`;
    }
    return `${formatINR(user?.daily_rate_paise ?? 0)} / ${t('workerApp.dayUnit')}`;
  })();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || phone.trim().length < 4) {
      notify.error(t('auth.phoneRequired'));
      return;
    }
    try {
      await updateProfile.mutateAsync({
        phone: phone.trim(),
        language
      });
      await setAppLanguage(language);
      notify.success(t('workerApp.profileSavedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  return (
    <div className="space-y-5 text-[16px]">
      <Card className="p-5 flex items-center gap-4">
        <Avatar name={user?.name || user?.phone || 'W'} size="lg" />
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold text-ink-900 truncate">
            {user?.name ?? '—'}
          </h1>
          <div className="text-[14px] text-ink-500">{t('workerApp.workerRoleLabel')}</div>
        </div>
      </Card>

      {/* Read-only fields with note */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2 text-[14px] text-amber-600 bg-amber-50 border border-amber-600/20 rounded px-3 py-2">
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('workerApp.askFarmerToChange')}</span>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <div>
            <div className="text-[14px] text-ink-500">{t('workersPage.name')}</div>
            <div className="font-semibold text-ink-900">{user?.name ?? '—'}</div>
          </div>

          <div>
            <div className="text-[14px] text-ink-500">{t('workersPage.village')}</div>
            <div className="font-semibold text-ink-900">{user?.village || '—'}</div>
          </div>

          <div>
            <div className="text-[14px] text-ink-500">{t('workerApp.rateLabel')}</div>
            <div className="font-semibold text-ink-900 tabular-nums">{wageRateDisplay}</div>
          </div>
        </div>
      </Card>

      {/* Editable phone and language */}
      <Card className="p-5">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <Input
            label={t('auth.phoneLabel')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            type="tel"
            inputMode="tel"
          />

          <div className="space-y-1.5">
            <div className="text-[14px] font-medium text-ink-700">
              {t('workerApp.languageLabel')}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant={language === 'en' ? 'primary' : 'secondary'}
                onClick={() => setLanguage('en')}
                className="min-h-[48px]"
              >
                English
              </Button>
              <Button
                type="button"
                variant={language === 'mr' ? 'primary' : 'secondary'}
                onClick={() => setLanguage('mr')}
                className="min-h-[48px]"
              >
                मराठी
              </Button>
              <Button
                type="button"
                variant={language === 'hi' ? 'primary' : 'secondary'}
                onClick={() => setLanguage('hi')}
                className="min-h-[48px]"
              >
                हिंदी
              </Button>
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            loading={updateProfile.isPending}
            leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
            className="w-full min-h-[48px]"
          >
            {t('workerApp.saveProfileBtn')}
          </Button>
        </form>
      </Card>

      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <LastResetMeta lastReset={user?.last_reset} />
          {user ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
              onClick={() => setResetOpen(true)}
            >
              {t('resetCredentials.resetPinBtn')}
            </Button>
          ) : null}
        </div>
      </Card>

      <DeviceSecuritySection showPush={false} />

      <Button
        variant="danger"
        leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
        onClick={() => void logout()}
        className="w-full min-h-[48px]"
      >
        {t('nav.logout')}
      </Button>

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
