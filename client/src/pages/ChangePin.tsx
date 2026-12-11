import React, { useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, Input, notify } from '../components/ui';
import { getFirstAccessibleRoute } from '../lib/permissions';
import { extractNormalizedError, useAuthStore } from '../stores/authStore';

export default function ChangePin({ forced = false }: { forced?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const capabilities = useAuthStore((s) => s.capabilities);
  const setInitialPin = useAuthStore((s) => s.setInitialPin);
  const logout = useAuthStore((s) => s.logout);

  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!/^\d{4}$/.test(newPin.trim())) {
      setErrorMsg(t('auth.pinIncomplete'));
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      setErrorMsg(t('changePinPage.mismatchError'));
      return;
    }

    setSavingPin(true);
    try {
      await setInitialPin(newPin.trim());
      setNewPin('');
      setConfirmPin('');
      notify.success(t('resetCredentials.pinSuccessMsg'));
      if (!forced && user) {
        navigate(getFirstAccessibleRoute(capabilities, user.role), { replace: true });
      }
    } catch (err) {
      const normalized = extractNormalizedError(err);
      setErrorMsg(normalized.message);
      notify.error(normalized.message);
    } finally {
      setSavingPin(false);
    }
  };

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

        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <Input
            label={t('resetCredentials.pinInputLabel')}
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={newPin}
            onChange={(e) => {
              setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4));
              setErrorMsg('');
            }}
            placeholder="••••"
            className="tabular-nums font-bold tracking-widest text-lg"
            required
          />
          <Input
            label={t('changePinPage.confirmPinLabel')}
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={confirmPin}
            onChange={(e) => {
              setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4));
              setErrorMsg('');
            }}
            placeholder="••••"
            className="tabular-nums font-bold tracking-widest text-lg"
            hint={t('auth.weakPinHint')}
            error={errorMsg || undefined}
            required
          />
          <Button
            type="submit"
            variant="primary"
            fullWidth
            loading={savingPin}
            disabled={newPin.trim().length !== 4 || confirmPin.trim().length !== 4}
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
