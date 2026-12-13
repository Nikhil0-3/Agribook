import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Delete, Fingerprint, KeyRound, Phone, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Checkbox, notify } from '../components/ui';
import { LanguageToggle } from '../components/ui/LanguageToggle';
import { getFirstAccessibleRoute } from '../lib/permissions';
import {
  clearPrefetchedBiometricLoginOptions,
  clearStoredBiometricDevice,
  formatBiometricShortDate,
  getStoredBiometricDevice,
  isBiometricPromptSuppressed,
  isBiometricUnlockSupported,
  isCredentialNotFoundOrRevokedError,
  prefetchBiometricLoginOptions,
  registerBiometricCredential,
  reportWebAuthnFailure,
  suppressBiometricPrompt,
  unlockWithBiometricCredential,
  type StoredBiometricDevice
} from '../lib/webauthn';
import { ApiClientError, useAuthStore, type SessionPayload } from '../stores/authStore';

type LoginMode = 'pin' | 'setPin' | 'password' | 'offerBiometric' | 'acceptInvite';

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export default function Login({ adminOnly = false }: { adminOnly?: boolean } = {}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const capabilities = useAuthStore((s) => s.capabilities);
  const needsPin = useAuthStore((s) => s.needsPin);
  const login = useAuthStore((s) => s.login);
  const loginWithPassword = useAuthStore((s) => s.loginWithPassword);
  const acceptPartnerInvite = useAuthStore((s) => s.acceptPartnerInvite);
  const applyBiometricSession = useAuthStore((s) => s.applyBiometricSession);
  const setInitialPin = useAuthStore((s) => s.setInitialPin);

  const [mode, setMode] = useState<LoginMode>(adminOnly ? 'password' : 'pin');
  const [phone, setPhone] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [pin, setPin] = useState('');
  const [staySignedIn, setStaySignedIn] = useState(true);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [holdRedirect, setHoldRedirect] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [dontAskBiometric, setDontAskBiometric] = useState(false);
  const [postLoginSession, setPostLoginSession] = useState<SessionPayload | null>(null);
  const [biometricDevice, setBiometricDevice] = useState<StoredBiometricDevice | null>(() =>
    getStoredBiometricDevice()
  );

  const [phoneError, setPhoneError] = useState('');
  const [inviteCodeError, setInviteCodeError] = useState('');
  const [pinError, setPinError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    setMode(adminOnly ? 'password' : 'pin');
    setPhoneError('');
    setPinError('');
    setPasswordError('');
    setLockoutSeconds(0);
  }, [adminOnly]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setPinError('');
          setPasswordError('');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  useEffect(() => {
    if (!user && !adminOnly && biometricDevice?.credentialId) {
      void prefetchBiometricLoginOptions(biometricDevice.credentialId);
    }
  }, [user, adminOnly, biometricDevice?.credentialId]);

  if (user && !needsPin && !holdRedirect && mode !== 'setPin' && mode !== 'offerBiometric') {
    return <Navigate to={getFirstAccessibleRoute(capabilities, user.role)} replace />;
  }

  const clearErrors = () => {
    setPhoneError('');
    setInviteCodeError('');
    setPinError('');
    setPasswordError('');
  };

  const handleDigitPress = (digit: string) => {
    clearErrors();
    setPin((prev) => (prev.length < 4 ? `${prev}${digit}` : prev));
  };

  const handleBackspace = () => {
    clearErrors();
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClearPin = () => {
    clearErrors();
    setPin('');
  };

  const applyApiErrors = (err: unknown, fallbackTarget: 'pin' | 'password') => {
    if (err instanceof ApiClientError) {
      if (err.code === 'RATE_LIMITED' || err.fields.retry_after_seconds || err.fields.unlock_at) {
        const retrySec = Number(err.fields.retry_after_seconds ?? 0);
        const unlockMs = err.fields.unlock_at ? new Date(err.fields.unlock_at).getTime() : NaN;
        const computedSec =
          Number.isFinite(retrySec) && retrySec > 0
            ? Math.ceil(retrySec)
            : Number.isFinite(unlockMs)
              ? Math.max(1, Math.ceil((unlockMs - Date.now()) / 1000))
              : 60;
        setLockoutSeconds(computedSec);
      }
      if (err.fields.phone) setPhoneError(err.fields.phone);
      if (err.fields.invite_code) setInviteCodeError(err.fields.invite_code);
      if (err.fields.pin) setPinError(err.fields.pin);
      if (err.fields.password) setPasswordError(err.fields.password);
      if (!err.fields.phone && !err.fields.invite_code && !err.fields.pin && !err.fields.password) {
        if (fallbackTarget === 'pin') setPinError(err.message);
        if (fallbackTarget === 'password') setPasswordError(err.message);
      }
      return;
    }
    const msg = err instanceof Error ? err.message : 'Request failed';
    if (fallbackTarget === 'pin') setPinError(msg);
    if (fallbackTarget === 'password') setPasswordError(msg);
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();

    if (!phone.trim()) {
      setPhoneError(t('auth.phoneRequired'));
      return;
    }
    if (pin.length !== 4) {
      setPinError(t('auth.pinIncomplete'));
      return;
    }

    setSubmitting(true);
    setHoldRedirect(true);
    try {
      const session = await login(phone, pin, undefined, staySignedIn);
      if (session.needs_pin || session.user.must_change_pin) {
        setPin('');
        setMode('setPin');
        setHoldRedirect(false);
      } else {
        const bioSupported = await isBiometricUnlockSupported();
        const existing = getStoredBiometricDevice(session.user.id);
        const suppressed = isBiometricPromptSuppressed();
        if (bioSupported && !existing && !suppressed) {
          setDontAskBiometric(false);
          setPostLoginSession(session);
          setMode('offerBiometric');
          setHoldRedirect(false);
        } else {
          setHoldRedirect(false);
          navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), {
            replace: true
          });
        }
      }
    } catch (err) {
      setHoldRedirect(false);
      applyApiErrors(err, 'pin');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    if (pin.length !== 4) {
      setPinError(t('auth.pinIncomplete'));
      return;
    }

    setSubmitting(true);
    try {
      await setInitialPin(pin);
      const currentUser = useAuthStore.getState().user;
      navigate(getFirstAccessibleRoute(capabilities, currentUser?.role), { replace: true });
    } catch (err) {
      applyApiErrors(err, 'pin');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    if (!phone.trim()) {
      setPhoneError(t('auth.phoneRequired'));
      return;
    }
    if (!/^\d{6}$/.test(inviteCode.trim())) {
      setInviteCodeError(t('auth.inviteCodeIncomplete'));
      return;
    }
    if (pin.length !== 4) {
      setPinError(t('auth.pinIncomplete'));
      return;
    }

    setSubmitting(true);
    setHoldRedirect(true);
    try {
      const session = await acceptPartnerInvite({
        phone,
        inviteCode: inviteCode.trim(),
        pin,
        staySignedIn
      });
      notify.success(t('auth.inviteActivatedToast'));
      const bioSupported = await isBiometricUnlockSupported();
      const existing = getStoredBiometricDevice(session.user.id);
      const suppressed = isBiometricPromptSuppressed();
      if (bioSupported && !existing && !suppressed) {
        setDontAskBiometric(false);
        setPostLoginSession(session);
        setMode('offerBiometric');
        setHoldRedirect(false);
      } else {
        setHoldRedirect(false);
        navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), {
          replace: true
        });
      }
    } catch (err) {
      setHoldRedirect(false);
      applyApiErrors(err, 'pin');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    if (!phone.trim()) {
      setPhoneError(t('auth.phoneRequired'));
      return;
    }
    if (!password) {
      setPasswordError(t('auth.passwordPlaceholder'));
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginWithPassword(phone, password, staySignedIn);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), { replace: true });
    } catch (err) {
      applyApiErrors(err, 'password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricUnlock = async () => {
    const activeMarker = biometricDevice ?? getStoredBiometricDevice();
    if (!activeMarker) {
      return;
    }
    setBiometricBusy(true);
    try {
      const session = await unlockWithBiometricCredential({
        credentialId: activeMarker.credentialId,
        staySignedIn: activeMarker.staySignedIn !== false
      });
      applyBiometricSession(session, activeMarker.staySignedIn !== false);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), { replace: true });
    } catch (err) {
      let errorName = 'Error';
      let reason = 'WebAuthn assertion failed';

      if (axios.isAxiosError(err)) {
        const status = err.response?.status;
        const body = err.response?.data as { error?: { code?: string; message?: string } } | undefined;
        errorName = body?.error?.code ?? `HTTP_${status ?? 'ERR'}`;
        reason = body?.error?.message ?? err.message;
      } else if (err instanceof Error) {
        errorName = err.name || 'Error';
        reason = err.message || err.name;
      }

      void reportWebAuthnFailure({
        credentialId: activeMarker.credentialId,
        errorName,
        reason,
        stage: 'authentication'
      });

      if (isCredentialNotFoundOrRevokedError(err)) {
        clearStoredBiometricDevice(activeMarker.userId);
        clearPrefetchedBiometricLoginOptions();
        setBiometricDevice(getStoredBiometricDevice());
      }
      // Always fall back silently to PIN pad without showing an error toast
      setMode('pin');
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleRegisterBiometric = async () => {
    const activeToken = postLoginSession?.token ?? accessToken;
    const activeUser = postLoginSession?.user ?? user;
    const activeCaps = postLoginSession?.capabilities ?? capabilities;
    if (!activeToken || !activeUser) {
      navigate('/', { replace: true });
      return;
    }

    setBiometricBusy(true);
    try {
      const saved = await registerBiometricCredential({
        accessToken: activeToken,
        userId: activeUser.id,
        phone: activeUser.phone,
        userName: activeUser.name,
        staySignedIn
      });
      setBiometricDevice(saved);
      notify.success(t('biometric.enabledToast'));
      navigate(getFirstAccessibleRoute(activeCaps, activeUser.role), { replace: true });
    } catch (err) {
      const isCancelled =
        err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError');
      let errorName = err instanceof Error ? err.name : 'Error';
      let reason = err instanceof Error ? err.message : 'Biometric registration failed';
      if (axios.isAxiosError(err)) {
        const body = err.response?.data as { error?: { code?: string; message?: string } } | undefined;
        errorName = body?.error?.code ?? errorName;
        reason = body?.error?.message ?? reason;
      }
      void reportWebAuthnFailure({
        errorName,
        reason,
        stage: 'registration'
      });
      if (isCancelled && dontAskBiometric) {
        suppressBiometricPrompt();
      }
      if (!isCancelled) {
        notify.error(reason);
      }
      navigate(getFirstAccessibleRoute(activeCaps, activeUser.role), { replace: true });
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleSkipBiometric = () => {
    if (dontAskBiometric) {
      suppressBiometricPrompt();
    }
    const activeUser = postLoginSession?.user ?? user;
    const activeCaps = postLoginSession?.capabilities ?? capabilities;
    navigate(getFirstAccessibleRoute(activeCaps, activeUser?.role), { replace: true });
  };

  const lockoutFormatted =
    lockoutSeconds > 0
      ? `${String(Math.floor(lockoutSeconds / 60)).padStart(2, '0')}:${String(lockoutSeconds % 60).padStart(2, '0')}`
      : '';

  const biometricRegisteredDate = biometricDevice
    ? formatBiometricShortDate(biometricDevice.registeredAt, i18n.language)
    : '';
  const biometricAccountCaption = biometricDevice
    ? biometricRegisteredDate
      ? t('biometric.registeredAccountLine', {
          name: biometricDevice.userName,
          date: biometricRegisteredDate
        })
      : biometricDevice.userName
    : '';

  return (
    <div className="min-h-screen bg-sand-50 hero-field-rows text-ink-900 flex flex-col items-center justify-center p-4 sm:p-6 relative">
      <div className="w-full max-w-sm flex items-center justify-between gap-3 mb-5">
        <Link
          to="/"
          className="inline-flex items-center gap-2 min-h-[44px] pr-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          <img
            src="/brand/logo-mark.png"
            alt={t('app.title')}
            className="w-7 h-7 object-contain shrink-0"
          />
          <span className="text-lg font-bold tracking-[-0.01em] text-ink-900">
            {t('app.title')}
          </span>
        </Link>
        <LanguageToggle />
      </div>

      <div className="relative w-full max-w-sm">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute inset-0 translate-x-2.5 translate-y-2.5 rounded-card bg-brand-50/60"
        />
        <div className="relative w-full rounded-card border border-sand-200 bg-surface p-6 sm:p-7 shadow-card">
          <div className="text-center mb-6">
            <div className="mx-auto max-w-[180px] flex flex-col items-center">
              <div className="w-14 h-14 rounded-full bg-brand-50 flex items-center justify-center mb-3">
                <img
                  src="/brand/logo-mark.png"
                  alt={t('app.title')}
                  className="w-9 h-9 object-contain"
                />
              </div>
              <h1 className="text-2xl font-bold tracking-[-0.015em] text-brand-800">
                {t('app.title')}
              </h1>
            </div>
            <p className="text-sm text-ink-500 mt-1">
              {mode === 'setPin'
                ? t('resetCredentials.mustChangePinTitle')
                : mode === 'acceptInvite'
                  ? t('auth.inviteModeTitle')
                  : adminOnly
                    ? t('adminApp.consoleLabel')
                    : t('auth.title')}
            </p>
            {mode === 'setPin' && (
              <p className="text-xs text-ink-500 mt-1">{t('resetCredentials.mustChangePinSubtitle')}</p>
            )}
            {mode === 'acceptInvite' && (
              <p className="text-xs text-ink-500 mt-1">{t('auth.inviteModeSubtitle')}</p>
            )}
          </div>

          {!adminOnly && mode === 'pin' && biometricDevice && (
            <div className="mb-5 pb-4 border-b border-sand-200 space-y-2 text-center">
              <button
                type="button"
                disabled={biometricBusy}
                onClick={() => void handleBiometricUnlock()}
                data-testid="biometric-unlock-btn"
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Fingerprint className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>
                  {biometricBusy
                    ? t('biometric.unlockingBtn')
                    : t('biometric.unlockWithFingerprint')}
                </span>
              </button>
              {biometricAccountCaption ? (
                <p className="text-xs text-ink-500" data-testid="biometric-device-caption">
                  {biometricAccountCaption}
                </p>
              ) : null}
            </div>
          )}

          {mode !== 'setPin' && mode !== 'offerBiometric' && (
            <div className="mb-4">
              <label htmlFor="login-phone" className="block text-sm font-semibold text-ink-800 mb-1.5">
                {t('auth.phoneLabel')}
              </label>
              <div className="relative">
                <Phone
                  className="w-4 h-4 text-ink-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setPhoneError('');
                  }}
                  placeholder={t('auth.phonePlaceholder')}
                  className="w-full min-h-[46px] pl-10 pr-3 rounded-[12px] border border-sand-200 bg-sand-50 text-base text-ink-900 placeholder:text-ink-300 tabular-nums focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
                />
              </div>
              {phoneError && (
                <p className="mt-1.5 text-sm font-medium text-red-600" role="alert">
                  {phoneError}
                </p>
              )}
            </div>
          )}

          {(mode === 'pin' || mode === 'setPin' || mode === 'acceptInvite') && (
            <form
              onSubmit={
                mode === 'setPin'
                  ? handleSetPinSubmit
                  : mode === 'acceptInvite'
                    ? handleInviteSubmit
                    : handlePinSubmit
              }
            >
              {mode === 'acceptInvite' && (
                <div className="mb-4">
                  <label htmlFor="invite-code" className="block text-sm font-semibold text-ink-800 mb-1.5">
                    {t('auth.inviteCodeLabel')}
                  </label>
                  <input
                    id="invite-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={inviteCode}
                    onChange={(e) => {
                      setInviteCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setInviteCodeError('');
                    }}
                    placeholder={t('auth.inviteCodePlaceholder')}
                    className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-sand-200 bg-sand-50 text-base font-bold tracking-[0.25em] text-ink-900 placeholder:text-ink-300 placeholder:tracking-normal placeholder:font-normal tabular-nums focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
                  />
                  {inviteCodeError && (
                    <p className="mt-1.5 text-sm font-medium text-red-600" role="alert">
                      {inviteCodeError}
                    </p>
                  )}
                </div>
              )}

              <div className="mb-3">
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="pin-hidden-input" className="text-sm font-semibold text-ink-800">
                    {mode === 'acceptInvite' ? t('auth.choosePinLabel') : t('auth.pinLabel')}
                  </label>
                  <KeyRound className="w-4 h-4 text-ink-500" aria-hidden="true" />
                </div>

                <input
                  id="pin-hidden-input"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                    clearErrors();
                    setPin(digits);
                  }}
                  className="sr-only"
                  aria-label={t('auth.pinLabel')}
                />

                <div className="grid grid-cols-4 gap-2.5 mb-2">
                  {[0, 1, 2, 3].map((slot) => (
                    <div
                      key={slot}
                      className={`h-12 rounded-[12px] border flex items-center justify-center text-xl font-bold transition-colors ${
                        pin.length > slot
                          ? 'border-brand-600 bg-brand-50 text-brand-800'
                          : pin.length === slot
                            ? 'border-brand-500/50 bg-surface text-ink-300'
                            : 'border-sand-200 bg-sand-50 text-ink-300'
                      }`}
                    >
                      {pin.length > slot ? '•' : ''}
                    </div>
                  ))}
                </div>

                {lockoutSeconds > 0 ? (
                  <p
                    role="alert"
                    data-testid="login-lockout-countdown"
                    className="mt-2 rounded-[10px] border border-amber-600/30 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 tabular-nums"
                  >
                    {t('auth.lockoutCountdown', { time: lockoutFormatted })}
                  </p>
                ) : pinError ? (
                  <p className="mt-1.5 text-sm font-medium text-red-600" role="alert">
                    {pinError}
                  </p>
                ) : null}
                {(mode === 'setPin' || mode === 'acceptInvite') && (
                  <p className="mt-1.5 text-xs text-ink-500">{t('auth.weakPinHint')}</p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5 my-4">
                {KEYPAD_DIGITS.map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleDigitPress(digit)}
                    className="min-h-[52px] rounded-[14px] border border-sand-200 bg-sand-100/80 text-xl font-semibold tabular-nums text-ink-900 hover:border-brand-600/40 hover:bg-brand-50/60 active:bg-brand-100 transition-colors cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleClearPin}
                  className="min-h-[52px] rounded-[14px] border border-sand-200 bg-sand-50 text-sm font-medium text-ink-500 hover:text-ink-900 hover:bg-sand-100 transition-colors cursor-pointer"
                >
                  {t('auth.clear')}
                </button>
                <button
                  type="button"
                  onClick={() => handleDigitPress('0')}
                  className="min-h-[52px] rounded-[14px] border border-sand-200 bg-sand-100/80 text-xl font-semibold tabular-nums text-ink-900 hover:border-brand-600/40 hover:bg-brand-50/60 active:bg-brand-100 transition-colors cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  aria-label={t('auth.backspace')}
                  className="min-h-[52px] rounded-[14px] border border-sand-200 bg-sand-50 flex items-center justify-center text-ink-500 hover:text-ink-900 hover:bg-sand-100 transition-colors cursor-pointer"
                >
                  <Delete className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              {(mode === 'pin' || mode === 'acceptInvite') && (
                <div className="my-3">
                  <Checkbox
                    label={t('auth.staySignedIn')}
                    checked={staySignedIn}
                    onChange={(checked) => setStaySignedIn(checked)}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || lockoutSeconds > 0}
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting
                  ? t('auth.signingIn')
                  : mode === 'setPin'
                    ? t('auth.savePin')
                    : mode === 'acceptInvite'
                      ? t('auth.activateAndSignIn')
                      : t('auth.signIn')}
              </button>

              {!adminOnly && mode === 'pin' && (
                <button
                  type="button"
                  onClick={() => {
                    clearErrors();
                    setPin('');
                    setInviteCode('');
                    setMode('acceptInvite');
                  }}
                  className="mt-3 w-full min-h-[44px] text-xs font-semibold text-brand-800 hover:underline"
                >
                  {t('auth.useInviteCodeBtn')}
                </button>
              )}

              {!adminOnly && mode === 'acceptInvite' && (
                <button
                  type="button"
                  onClick={() => {
                    clearErrors();
                    setPin('');
                    setMode('pin');
                  }}
                  className="mt-3 w-full min-h-[44px] text-xs font-semibold text-ink-600 hover:text-ink-900"
                >
                  {t('auth.backToPinLoginBtn')}
                </button>
              )}
            </form>
          )}

          {mode === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor="admin-password" className="block text-sm font-semibold text-ink-800 mb-1.5">
                  {t('auth.passwordLabel')}
                </label>
                <div className="relative">
                  <ShieldCheck
                    className="w-4 h-4 text-ink-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="admin-password"
                    type="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setPasswordError('');
                    }}
                    placeholder={t('auth.passwordPlaceholder')}
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-[12px] border border-sand-200 bg-sand-50 text-base text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
                  />
                </div>
                {passwordError && (
                  <p className="mt-1.5 text-sm font-medium text-red-600" role="alert">
                    {passwordError}
                  </p>
                )}
              </div>

              <div className="my-2">
                <Checkbox
                  label={t('auth.staySignedIn')}
                  checked={staySignedIn}
                  onChange={(checked) => setStaySignedIn(checked)}
                />
              </div>

              <button
                type="submit"
                disabled={submitting || lockoutSeconds > 0}
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? t('auth.signingIn') : t('auth.signIn')}
              </button>
            </form>
          )}

          {mode === 'offerBiometric' && (
            <div className="space-y-4 text-center">
              <div className="mx-auto w-14 h-14 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center">
                <Fingerprint className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-ink-900">{t('biometric.offerTitle')}</h2>
                <p className="text-sm text-ink-500">{t('biometric.offerSubtitle')}</p>
              </div>
              <div className="text-left">
                <Checkbox
                  label={t('biometric.dontAskAgainLabel')}
                  checked={dontAskBiometric}
                  onChange={(checked) => setDontAskBiometric(checked)}
                />
              </div>
              <button
                type="button"
                disabled={biometricBusy}
                onClick={() => void handleRegisterBiometric()}
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Fingerprint className="w-5 h-5" aria-hidden="true" />
                {biometricBusy ? t('biometric.enablingBtn') : t('biometric.enableBtn')}
              </button>
              <button
                type="button"
                disabled={biometricBusy}
                onClick={handleSkipBiometric}
                className="w-full min-h-[44px] text-sm text-ink-600 hover:text-ink-900 font-semibold"
              >
                {t('biometric.skipBtn')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
