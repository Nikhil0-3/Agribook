import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  MessageCircle,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAdminResetPassword, useAdminResetPin } from '../../api/admin';
import { useResetUserPin } from '../../api/authUsers';
import { APP_NAME } from '../../lib/brand';
import { formatDateTime } from '../../lib/format';
import type { LastResetSummary } from '../../stores/authStore';
import { Button, Input, Modal, notify } from '../ui';

export interface ResetTargetUser {
  id: string;
  name: string;
  phone: string;
  role?: string;
}

export interface ResetCredentialsModalProps {
  open: boolean;
  onClose: () => void;
  target: ResetTargetUser | null;
  mode: 'pin' | 'password';
  endpointMode: 'auth' | 'admin';
  isSelf?: boolean;
}

function generateRandomPin(): string {
  const buf = new Uint32Array(1);
  window.crypto.getRandomValues(buf);
  return String(1000 + (buf[0]! % 9000));
}

function generateRandomPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(10);
  window.crypto.getRandomValues(buf);
  return Array.from(buf, (n) => alphabet[n % alphabet.length]).join('');
}

function normalizeWaPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function LastResetMeta({
  lastReset,
  className = ''
}: {
  lastReset?: LastResetSummary | null;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!lastReset) {
    return (
      <span className={`text-caption text-ink-400 ${className}`}>
        {t('resetCredentials.neverReset')}
      </span>
    );
  }
  const actorLabel = lastReset.actor_name || lastReset.actor_role || 'Admin';
  const timeLabel = formatDateTime(lastReset.at, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <span className={`text-caption text-ink-500 ${className}`}>
      {t('resetCredentials.lastResetBy', { actor: actorLabel, time: timeLabel })}
    </span>
  );
}

export function ResetCredentialsModal({
  open,
  onClose,
  target,
  mode,
  endpointMode,
  isSelf = false
}: ResetCredentialsModalProps) {
  const { t } = useTranslation();
  const resetAuthPin = useResetUserPin();
  const resetAdminPin = useAdminResetPin();
  const resetAdminPassword = useAdminResetPassword();

  const [secretValue, setSecretValue] = useState('');
  const [ackText, setAckText] = useState('');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [manualShareRequired, setManualShareRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (open) {
      setSecretValue(mode === 'pin' ? generateRandomPin() : generateRandomPassword());
      setAckText('');
      setRevealedSecret(null);
      setManualShareRequired(false);
      setErrorMsg('');
    } else {
      setSecretValue('');
      setAckText('');
      setRevealedSecret(null);
      setManualShareRequired(false);
      setErrorMsg('');
    }
  }, [open, mode, target?.id]);

  const confirmWord = t('resetCredentials.confirmWord');
  const trimmedSecret = secretValue.trim();
  const isSecretValid =
    mode === 'pin' ? /^\d{4}$/.test(trimmedSecret) : secretValue.length >= 6;
  const isAckValid = ackText.trim().toUpperCase() === confirmWord.toUpperCase();
  const isPending =
    resetAuthPin.isPending || resetAdminPin.isPending || resetAdminPassword.isPending;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || !isSecretValid || !isAckValid) return;
    setErrorMsg('');
    try {
      if (mode === 'password') {
        await resetAdminPassword.mutateAsync({ userId: target.id, password: secretValue });
        setManualShareRequired(false);
        notify.success(t('resetCredentials.passwordSuccessMsg'));
      } else if (endpointMode === 'admin') {
        const res = await resetAdminPin.mutateAsync({ userId: target.id, pin: trimmedSecret });
        setManualShareRequired(Boolean(res.manual_notification_required));
        notify.success(t('resetCredentials.pinSuccessMsg'));
      } else {
        const res = await resetAuthPin.mutateAsync({ userId: target.id, pin: trimmedSecret });
        setManualShareRequired(Boolean(res.manual_notification_required));
        notify.success(t('resetCredentials.pinSuccessMsg'));
      }
      setRevealedSecret(mode === 'pin' ? trimmedSecret : secretValue);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      setErrorMsg(msg);
      notify.error(msg);
    }
  };

  const handleCopy = async () => {
    if (!revealedSecret || !target) return;
    try {
      await navigator.clipboard.writeText(revealedSecret);
      notify.success(t('resetCredentials.copiedMsg'));
    } catch {
      notify.error('Clipboard unavailable');
    }
  };

  const whatsappUrl = (() => {
    if (!revealedSecret || !target) return '#';
    const message =
      mode === 'pin'
        ? t('resetCredentials.whatsappPinMsg', {
            appName: APP_NAME,
            phone: target.phone,
            secret: revealedSecret
          })
        : t('resetCredentials.whatsappPasswordMsg', {
            appName: APP_NAME,
            phone: target.phone,
            secret: revealedSecret
          });
    const waDigits = normalizeWaPhone(target.phone);
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`;
  })();

  const title =
    mode === 'pin'
      ? t('resetCredentials.modalPinTitle')
      : t('resetCredentials.modalPasswordTitle');

  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      {!target ? null : revealedSecret ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 text-sm text-brand-800">
            <CheckCircle2 className="w-5 h-5 text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">
              {mode === 'password'
                ? t('resetCredentials.revealedPasswordHint', { name: target.name })
                : isSelf
                  ? t('resetCredentials.revealedSelfPinHint')
                  : t('resetCredentials.revealedPinHint', { name: target.name })}
            </p>
          </div>

          <div
            data-testid="reset-secret-reveal"
            className="rounded-card border border-brand-100 bg-brand-50 px-4 py-5 text-center space-y-1"
          >
            <div className="text-caption font-semibold text-brand-800 uppercase tracking-wide">
              {t('resetCredentials.targetLabel', { name: target.name, phone: target.phone })}
            </div>
            <div
              className={
                mode === 'pin'
                  ? 'text-4xl font-bold tracking-[0.25em] text-brand-900 tabular-nums select-all'
                  : 'text-2xl font-bold tracking-wide text-brand-900 font-mono break-all select-all'
              }
            >
              {revealedSecret}
            </div>
          </div>

          {manualShareRequired && !isSelf ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-[12px] border border-amber-600/30 bg-amber-50 p-3 text-xs text-ink-800"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t('resetCredentials.manualShareRequired', { name: target.name })}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="secondary"
              leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleCopy()}
            >
              {t('resetCredentials.copyBtn')}
            </Button>
            {!isSelf && target.phone ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-[14px] bg-brand-700 hover:bg-brand-800 text-surface text-sm font-semibold shadow-cta transition-colors"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                <span>{t('resetCredentials.whatsappShareBtn')}</span>
              </a>
            ) : null}
          </div>

          <Button type="button" variant="ghost" fullWidth onClick={onClose}>
            {t('ui.close')}
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleConfirm(e)} className="space-y-4">
          <div className="text-sm font-semibold text-ink-900">
            {t('resetCredentials.targetLabel', { name: target.name, phone: target.phone })}
          </div>

          <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-600/25 bg-amber-50 p-3 text-xs text-ink-800">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('resetCredentials.logoutWarning', { name: target.name })}</span>
          </div>

          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <Input
                  label={
                    mode === 'pin'
                      ? t('resetCredentials.pinInputLabel')
                      : t('resetCredentials.passwordInputLabel')
                  }
                  value={secretValue}
                  inputMode={mode === 'pin' ? 'numeric' : 'text'}
                  maxLength={mode === 'pin' ? 4 : 64}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSecretValue(mode === 'pin' ? val.replace(/\D/g, '').slice(0, 4) : val);
                  }}
                  prefix={
                    mode === 'pin' ? (
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    )
                  }
                  className={mode === 'pin' ? 'tabular-nums font-bold tracking-widest text-lg' : 'font-mono'}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                onClick={() =>
                  setSecretValue(mode === 'pin' ? generateRandomPin() : generateRandomPassword())
                }
              >
                {t('resetCredentials.generateBtn')}
              </Button>
            </div>
          </div>

          <Input
            label={t('ui.typeToConfirm', { word: confirmWord })}
            hint={t('resetCredentials.ackHint', { word: confirmWord })}
            value={ackText}
            onChange={(e) => setAckText(e.target.value)}
            placeholder={confirmWord}
          />

          {errorMsg ? (
            <p role="alert" className="text-xs font-medium text-red-600">
              {errorMsg}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose} disabled={isPending}>
              {t('ui.cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={isPending}
              disabled={!isSecretValid || !isAckValid}
            >
              {mode === 'pin'
                ? t('resetCredentials.submitPinBtn')
                : t('resetCredentials.submitPasswordBtn')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
