import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellOff,
  Clock,
  Fingerprint,
  Laptop,
  LogOut,
  Send,
  Smartphone,
  Trash2
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useLogoutAllDevices,
  useRevokeUserSession,
  useUserSessions
} from '../../api/authUsers';
import { extractNormalizedError, useAuthStore } from '../../stores/authStore';
import { enumLabel } from '../../lib/enums';
import { formatDateTime } from '../../lib/format';
import {
  clearStoredBiometricDevice,
  forgetCurrentBiometricDevice,
  getStoredBiometricDevice,
  isBasicWebAuthnSupported,
  listServerWebAuthnCredentials,
  registerBiometricCredential,
  reportWebAuthnFailure
} from '../../lib/webauthn';
import {
  fetchPushStatus,
  getNotificationPermissionState,
  isWebPushSupported,
  requestPermissionAndSubscribePush,
  sendTestPush,
  updatePushPreference,
  type PushStatusResponse
} from '../../lib/webPush';
import { Badge, Button, Card, Checkbox, ConfirmDialog, SectionCard, notify } from '../ui';

export function DeviceSecuritySection({ showPush = true }: { showPush?: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);

  const [webAuthnSupported] = useState(() => isBasicWebAuthnSupported());
  const [localBiometric, setLocalBiometric] = useState(() => getStoredBiometricDevice(user?.id));
  const [serverCredCount, setServerCredCount] = useState(0);
  const [registeredAt, setRegisteredAt] = useState<string | null>(
    () => getStoredBiometricDevice(user?.id)?.registeredAt ?? null
  );
  const [registeringBio, setRegisteringBio] = useState(false);
  const [forgetConfirmOpen, setForgetConfirmOpen] = useState(false);
  const [forgettingBio, setForgettingBio] = useState(false);

  const [pushSupported] = useState(() => isWebPushSupported());
  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [pushStatus, setPushStatus] = useState<PushStatusResponse | null>(null);
  const [togglingPush, setTogglingPush] = useState(false);
  const [enablingBrowserPush, setEnablingBrowserPush] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);

  const { data: sessionOverview } = useUserSessions(Boolean(accessToken && user?.id));
  const revokeSession = useRevokeUserSession();
  const logoutAllDevices = useLogoutAllDevices();

  const { data: serverCreds } = useQuery({
    queryKey: ['webauthn', 'credentials', user?.id],
    enabled: Boolean(accessToken && user?.id),
    queryFn: () => listServerWebAuthnCredentials(accessToken!)
  });

  useEffect(() => {
    const currentLocal = getStoredBiometricDevice(user?.id);
    setLocalBiometric(currentLocal);
    setRegisteredAt(currentLocal?.registeredAt ?? null);
    if (!user || !serverCreds) return;

    setServerCredCount(serverCreds.length);
    const matching = currentLocal
      ? serverCreds.find((c) => c.credential_id === currentLocal.credentialId)
      : serverCreds[0];
    if (matching?.created_at) {
      setRegisteredAt(matching.created_at);
    }
    if (currentLocal && serverCreds.length === 0) {
      clearStoredBiometricDevice(user.id);
      setLocalBiometric(null);
      setRegisteredAt(null);
    }
  }, [user, serverCreds]);

  useEffect(() => {
    if (!accessToken || !user || !showPush) return;
    void fetchPushStatus()
      .then((status) => setPushStatus(status))
      .catch(() => undefined);
  }, [accessToken, user, showPush]);

  if (!user) return null;

  const isRegisteredOnThisDevice =
    Boolean(localBiometric && localBiometric.userId === user.id) || serverCredCount > 0;
  const formattedRegisteredDate =
    registeredAt && !Number.isNaN(new Date(registeredAt).getTime())
      ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(registeredAt))
      : null;

  const handleEnableBiometric = async () => {
    if (!accessToken || !user) return;
    setRegisteringBio(true);
    try {
      const staySignedIn =
        typeof window !== 'undefined' &&
        window.localStorage.getItem('agribook_stay_signed_in') !== 'false';
      const saved = await registerBiometricCredential({
        accessToken,
        userId: user.id,
        phone: user.phone,
        userName: user.name,
        staySignedIn
      });
      setLocalBiometric(saved);
      setRegisteredAt(saved.registeredAt);
      setServerCredCount((c) => Math.max(1, c));
      await queryClient.invalidateQueries({ queryKey: ['webauthn', 'credentials'] });
      notify.success(t('biometric.enabledToast'));
    } catch (err) {
      const isCancelled =
        err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError');
      const normalized = extractNormalizedError(err);
      void reportWebAuthnFailure({
        errorName: err instanceof Error ? err.name : normalized.code,
        reason: normalized.message,
        stage: 'registration'
      });
      if (!isCancelled) {
        notify.error(normalized.message);
      }
    } finally {
      setRegisteringBio(false);
    }
  };

  const handleForgetDevice = async () => {
    if (!accessToken) return;
    setForgettingBio(true);
    try {
      await forgetCurrentBiometricDevice(accessToken, user.id);
      setLocalBiometric(null);
      setRegisteredAt(null);
      setServerCredCount(0);
      await queryClient.invalidateQueries({ queryKey: ['webauthn', 'credentials'] });
      setForgetConfirmOpen(false);
      notify.success(t('biometric.forgotToast'));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setForgettingBio(false);
    }
  };

  const handleTogglePush = async (checked: boolean) => {
    setTogglingPush(true);
    try {
      const updated = await updatePushPreference(checked);
      setPushStatus((prev) =>
        prev
          ? {
              ...prev,
              push_reminders_enabled: updated.push_reminders_enabled,
              consecutive_ignored_count: updated.consecutive_ignored_count,
              paused_for_inactivity: updated.paused_for_inactivity
            }
          : prev
      );
      if (checked && permState === 'default') {
        const subRes = await requestPermissionAndSubscribePush(
          user.id,
          pushStatus?.vapid_public_key
        );
        setPermState(subRes.permission);
      }
      notify.success(t('pushReminders.prefsSavedToast'));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setTogglingPush(false);
    }
  };

  const handleEnableBrowserReminders = async () => {
    setEnablingBrowserPush(true);
    try {
      const res = await requestPermissionAndSubscribePush(
        user.id,
        pushStatus?.vapid_public_key
      );
      setPermState(res.permission);
      const fresh = await fetchPushStatus().catch(() => null);
      if (fresh) setPushStatus(fresh);
      if (res.subscribed) {
        notify.success(t('pushReminders.enabledToast'));
      }
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setEnablingBrowserPush(false);
    }
  };

  const handleSendTestPush = async () => {
    setSendingTestPush(true);
    try {
      const result = await sendTestPush();
      const fresh = await fetchPushStatus().catch(() => null);
      if (fresh) setPushStatus(fresh);
      notify.success(t('pushReminders.testSentToast', { count: result.sent }));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setSendingTestPush(false);
    }
  };

  const remindersEnabled = pushStatus?.push_reminders_enabled ?? true;
  const subscribedCount = pushStatus?.subscriptions.length ?? 0;

  return (
    <div className="space-y-5">
      <SectionCard
        title={t('biometric.sectionTitle')}
        subtitle={t('biometric.sectionSubtitle')}
      >
        <div className="space-y-4">
          <Card variant="sand" className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-10 h-10 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-medium text-ink-900">
                  {!webAuthnSupported
                    ? t('biometric.unsupportedHint')
                    : isRegisteredOnThisDevice
                      ? t('biometric.activeOnDevice')
                      : t('biometric.notEnabledHint')}
                </div>
                {isRegisteredOnThisDevice && formattedRegisteredDate ? (
                  <div className="text-xs text-brand-700 font-medium">
                    {t('biometric.registeredOnDevice', { date: formattedRegisteredDate })}
                  </div>
                ) : null}
                {serverCredCount > 0 ? (
                  <div className="flex items-center gap-1.5 text-xs text-ink-500">
                    <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('biometric.registeredCount', { count: serverCredCount })}</span>
                  </div>
                ) : null}
              </div>
            </div>

            {webAuthnSupported ? (
              <div className="flex flex-wrap gap-2 shrink-0">
                {!localBiometric ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={registeringBio}
                    leftIcon={<Fingerprint className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => void handleEnableBiometric()}
                  >
                    {t('biometric.enableBtn')}
                  </Button>
                ) : null}

                {isRegisteredOnThisDevice ? (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    leftIcon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setForgetConfirmOpen(true)}
                  >
                    {t('biometric.forgetBtn')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Card>
        </div>
      </SectionCard>

      {showPush ? (
        <SectionCard
          title={t('pushReminders.sectionTitle')}
          subtitle={t('pushReminders.sectionSubtitle')}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <Checkbox
                  label={t('pushReminders.toggleLabel')}
                  description={t('pushReminders.toggleHint')}
                  checked={remindersEnabled}
                  disabled={togglingPush}
                  onChange={(checked) => void handleTogglePush(checked)}
                />
              </div>
              <Badge tone={remindersEnabled ? 'success' : 'neutral'}>
                {remindersEnabled ? (
                  <span className="inline-flex items-center gap-1">
                    <Bell className="w-3 h-3" aria-hidden="true" />
                    19:00 IST
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <BellOff className="w-3 h-3" aria-hidden="true" />
                    {t('pushReminders.badgeOff')}
                  </span>
                )}
              </Badge>
            </div>

            {pushStatus?.paused_for_inactivity ? (
              <div className="rounded-[12px] border border-amber-600/30 bg-amber-50 p-3 text-xs text-ink-800">
                {t('pushReminders.pausedNotice')}
              </div>
            ) : null}

            {pushSupported && permState === 'default' ? (
              <div className="rounded-[12px] border border-sand-200 bg-sand-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-ink-600">{t('pushReminders.permissionDefaultHint')}</p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={enablingBrowserPush}
                  leftIcon={<Bell className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleEnableBrowserReminders()}
                >
                  {t('pushReminders.enableBrowserBtn')}
                </Button>
              </div>
            ) : null}

            {pushSupported && permState === 'denied' ? (
              <p className="text-xs text-amber-700">{t('pushReminders.permissionDeniedHint')}</p>
            ) : null}

            {pushSupported && permState === 'granted' && subscribedCount === 0 ? (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={enablingBrowserPush}
                  leftIcon={<Bell className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleEnableBrowserReminders()}
                >
                  {t('pushReminders.enableBrowserBtn')}
                </Button>
              </div>
            ) : null}

            {subscribedCount > 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={sendingTestPush}
                  leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => void handleSendTestPush()}
                >
                  {t('pushReminders.testBtn')}
                </Button>
              </div>
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      <ConfirmDialog
        open={forgetConfirmOpen}
        onClose={() => setForgetConfirmOpen(false)}
        onConfirm={() => void handleForgetDevice()}
        loading={forgettingBio}
        title={t('biometric.forgetTitle')}
        consequence={t('biometric.forgetConsequence')}
        destructive
      />

      <SectionCard
        title={t('sessionsSecurity.activeDevicesTitle')}
        subtitle={t('sessionsSecurity.activeDevicesSubtitle')}
        action={
          <Button
            type="button"
            variant="danger"
            size="sm"
            leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setLogoutAllOpen(true)}
          >
            {t('sessionsSecurity.logoutAllBtn')}
          </Button>
        }
      >
        <div className="space-y-3">
          {!sessionOverview?.sessions?.length ? (
            <p className="text-sm text-ink-500">{t('sessionsSecurity.noActiveDevices')}</p>
          ) : (
            <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-surface">
              {sessionOverview.sessions.map((sess) => (
                <div
                  key={sess.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex items-start gap-3">
                    <span className="w-9 h-9 rounded-full bg-sand-100 text-ink-700 flex items-center justify-center shrink-0">
                      <Laptop className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-ink-900">
                          {sess.device_label || t('sessionsSecurity.unknownDevice')}
                        </span>
                        {sess.is_current ? (
                          <Badge tone="success">{t('sessionsSecurity.currentDeviceBadge')}</Badge>
                        ) : null}
                      </div>
                      <div className="text-xs text-ink-500 tabular-nums">
                        {sess.ip || '—'} ·{' '}
                        {formatDateTime(sess.last_active_at || sess.created_at)}
                      </div>
                    </div>
                  </div>
                  {!sess.is_current ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={revokeSession.isPending}
                      onClick={() => {
                        void revokeSession.mutateAsync(sess.id).then(
                          () => notify.success(t('sessionsSecurity.revokedDeviceToast')),
                          (err) => notify.error(extractNormalizedError(err).message)
                        );
                      }}
                    >
                      {t('sessionsSecurity.revokeDeviceBtn')}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard
        title={t('sessionsSecurity.loginHistoryTitle')}
        subtitle={t('sessionsSecurity.loginHistorySubtitle')}
      >
        {!sessionOverview?.login_history?.length ? (
          <p className="text-sm text-ink-500">{t('sessionsSecurity.noLoginHistory')}</p>
        ) : (
          <div className="divide-y divide-sand-200 rounded-card border border-sand-200 bg-surface">
            {sessionOverview.login_history.map((evt) => (
              <div
                key={evt.id}
                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Clock className="w-4 h-4 text-ink-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-medium text-ink-900 truncate">
                      {evt.device_label || t('sessionsSecurity.unknownDevice')}
                    </div>
                    <div className="text-ink-500 tabular-nums">{evt.ip || '—'}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge tone="neutral">{enumLabel(t, 'loginMethod', evt.method)}</Badge>
                  <span className="text-ink-600 tabular-nums">
                    {formatDateTime(evt.at)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <ConfirmDialog
        open={logoutAllOpen}
        onClose={() => setLogoutAllOpen(false)}
        onConfirm={() => {
          void logoutAllDevices.mutateAsync().then(
            () => {
              setLogoutAllOpen(false);
              notify.success(t('sessionsSecurity.logoutAllToast'));
            },
            (err) => notify.error(extractNormalizedError(err).message)
          );
        }}
        loading={logoutAllDevices.isPending}
        title={t('sessionsSecurity.logoutAllTitle')}
        consequence={t('sessionsSecurity.logoutAllConsequence')}
        confirmLabel={t('sessionsSecurity.logoutAllBtn')}
        destructive
      />
    </div>
  );
}
