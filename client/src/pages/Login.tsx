import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Delete, Fingerprint, KeyRound, Phone, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Checkbox, notify } from '../components/ui';
import { LanguageToggle } from '../components/ui/LanguageToggle';
import { getFirstAccessibleRoute } from '../lib/permissions';
import {
  getStoredBiometricDevice,
  getStoredBiometricDeviceForRefreshToken,
  isBiometricUnlockSupported,
  registerBiometricCredential,
  reportWebAuthnFailure,
  unlockWithBiometricCredential
} from '../lib/webauthn';
import { ApiClientError, useAuthStore, type SessionPayload } from '../stores/authStore';

type LoginMode = 'pin' | 'otp' | 'setPin' | 'password' | 'offerBiometric' | 'biometricUnlock';

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export default function Login() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const capabilities = useAuthStore((s) => s.capabilities);
  const needsPin = useAuthStore((s) => s.needsPin);
  const login = useAuthStore((s) => s.login);
  const loginWithPassword = useAuthStore((s) => s.loginWithPassword);
  const applyBiometricSession = useAuthStore((s) => s.applyBiometricSession);
  const clearBiometricLockToken = useAuthStore((s) => s.clearBiometricLockToken);
  const requestOtp = useAuthStore((s) => s.requestOtp);
  const loginWithOtp = useAuthStore((s) => s.loginWithOtp);
  const setInitialPin = useAuthStore((s) => s.setInitialPin);

  const [mode, setMode] = useState<LoginMode>('pin');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [staySignedIn, setStaySignedIn] = useState(true);
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [holdRedirect, setHoldRedirect] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [postLoginSession, setPostLoginSession] = useState<SessionPayload | null>(null);
  const [biometricDevice, setBiometricDevice] = useState(() =>
    getStoredBiometricDeviceForRefreshToken(refreshToken)
  );
  const autoSwitchedToBiometricRef = useRef(false);

  const [phoneError, setPhoneError] = useState('');
  const [pinError, setPinError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [passwordError, setPasswordError] = useState('');

  useEffect(() => {
    if (user) {
      autoSwitchedToBiometricRef.current = false;
      return;
    }
    let active = true;
    const bio = getStoredBiometricDeviceForRefreshToken(refreshToken);
    setBiometricDevice(bio);
    if (bio && refreshToken) {
      if (!autoSwitchedToBiometricRef.current) {
        void isBiometricUnlockSupported().then((supported) => {
          if (!active || !supported) return;
          autoSwitchedToBiometricRef.current = true;
          setPhone((prev) => prev || bio.phone);
          setMode((current) => (current === 'pin' ? 'biometricUnlock' : current));
        });
      }
    } else {
      autoSwitchedToBiometricRef.current = false;
      setMode((current) => (current === 'biometricUnlock' ? 'pin' : current));
    }
    return () => {
      active = false;
    };
  }, [user, refreshToken]);

  if (user && !needsPin && !holdRedirect && mode !== 'setPin' && mode !== 'offerBiometric') {
    return <Navigate to={getFirstAccessibleRoute(capabilities, user.role)} replace />;
  }

  const clearErrors = () => {
    setPhoneError('');
    setPinError('');
    setOtpError('');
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

  const applyApiErrors = (err: unknown, fallbackTarget: 'pin' | 'otp' | 'password') => {
    if (err instanceof ApiClientError) {
      if (err.fields.phone) setPhoneError(err.fields.phone);
      if (err.fields.pin) setPinError(err.fields.pin);
      if (err.fields.code) setOtpError(err.fields.code);
      if (err.fields.password) setPasswordError(err.fields.password);
      if (!err.fields.phone && !err.fields.pin && !err.fields.code && !err.fields.password) {
        if (fallbackTarget === 'pin') setPinError(err.message);
        if (fallbackTarget === 'otp') setOtpError(err.message);
        if (fallbackTarget === 'password') setPasswordError(err.message);
      }
      return;
    }
    const msg = err instanceof Error ? err.message : 'Request failed';
    if (fallbackTarget === 'pin') setPinError(msg);
    if (fallbackTarget === 'otp') setOtpError(msg);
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
        if (bioSupported && !existing) {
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

  const handleRequestOtp = async () => {
    clearErrors();
    if (!phone.trim()) {
      setPhoneError(t('auth.phoneRequired'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestOtp(phone);
      setOtpSent(true);
      setDevCode(res.code ?? null);
    } catch (err) {
      applyApiErrors(err, 'otp');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    if (!phone.trim()) {
      setPhoneError(t('auth.phoneRequired'));
      return;
    }
    if (otpCode.trim().length !== 6) {
      setOtpError(t('auth.otpIncomplete'));
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginWithOtp(phone, otpCode);
      if (session.needs_pin) {
        setPin('');
        setMode('setPin');
      } else {
        navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), { replace: true });
      }
    } catch (err) {
      applyApiErrors(err, 'otp');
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
    if (!refreshToken) {
      setMode('pin');
      return;
    }
    const activeMarker = biometricDevice ?? getStoredBiometricDeviceForRefreshToken(refreshToken);
    setBiometricBusy(true);
    try {
      const session = await unlockWithBiometricCredential({
        refreshToken,
        credentialId: activeMarker?.credentialId
      });
      applyBiometricSession(session);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), { replace: true });
    } catch (err) {
      let errorName = 'Error';
      let reason = 'WebAuthn assertion failed';
      let status: number | undefined;
      let code: string | undefined;

      if (axios.isAxiosError(err)) {
        status = err.response?.status;
        const body = err.response?.data as { error?: { code?: string; message?: string } } | undefined;
        code = body?.error?.code;
        errorName = code ?? `HTTP_${status ?? 'ERR'}`;
        reason = body?.error?.message ?? err.message;
      } else if (err instanceof Error) {
        errorName = err.name || 'Error';
        reason = err.message || err.name;
      }

      void reportWebAuthnFailure({
        credentialId: activeMarker?.credentialId,
        errorName,
        reason,
        stage: 'authentication'
      });

      // Only discard the refresh token if the server explicitly rejected it;
      // user/browser cancel (NotAllowedError) leaves the session token intact for retry or PIN fallback.
      if (status === 401 && code === 'UNAUTHENTICATED') {
        clearBiometricLockToken();
      }
      if (activeMarker?.phone) {
        setPhone((prev) => prev || activeMarker.phone);
      }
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
        userName: activeUser.name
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
      if (!isCancelled) {
        notify.error(reason);
      }
      navigate(getFirstAccessibleRoute(activeCaps, activeUser.role), { replace: true });
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleSkipBiometric = () => {
    const activeUser = postLoginSession?.user ?? user;
    const activeCaps = postLoginSession?.capabilities ?? capabilities;
    navigate(getFirstAccessibleRoute(activeCaps, activeUser?.role), { replace: true });
  };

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
              {mode === 'setPin' ? t('resetCredentials.mustChangePinTitle') : t('auth.title')}
            </p>
            {mode === 'setPin' && (
              <p className="text-xs text-ink-500 mt-1">{t('resetCredentials.mustChangePinSubtitle')}</p>
            )}
          </div>

          {mode !== 'setPin' && mode !== 'offerBiometric' && mode !== 'biometricUnlock' && (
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

          {(mode === 'pin' || mode === 'setPin') && (
            <form onSubmit={mode === 'setPin' ? handleSetPinSubmit : handlePinSubmit}>
              <div className="mb-3">
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="pin-hidden-input" className="text-sm font-semibold text-ink-800">
                    {t('auth.pinLabel')}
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

                {pinError && (
                  <p className="mt-1.5 text-sm font-medium text-red-600" role="alert">
                    {pinError}
                  </p>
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

              {mode === 'pin' && (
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
                disabled={submitting}
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting
                  ? t('auth.signingIn')
                  : mode === 'setPin'
                    ? t('auth.savePin')
                    : t('auth.signIn')}
              </button>

              {mode === 'pin' && (
                <div className="mt-4 flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      clearErrors();
                      setMode('otp');
                    }}
                    className="min-h-[44px] text-brand-700 hover:underline font-semibold"
                  >
                    {t('auth.getCodeInstead')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearErrors();
                      setMode('password');
                    }}
                    className="min-h-[44px] text-ink-500 hover:text-ink-900 text-xs font-medium"
                  >
                    {t('auth.superadminLink')}
                  </button>
                </div>
              )}
            </form>
          )}

          {mode === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              {!otpSent ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRequestOtp}
                  className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {t('auth.sendCode')}
                </button>
              ) : (
                <div>
                  <label htmlFor="otp-code" className="block text-sm font-semibold text-ink-800 mb-1.5">
                    {t('auth.otpLabel')}
                  </label>
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setOtpError('');
                    }}
                    placeholder={t('auth.otpPlaceholder')}
                    className="w-full min-h-[46px] px-3.5 rounded-[12px] border border-sand-200 bg-sand-50 text-base text-ink-900 tracking-widest tabular-nums placeholder:text-ink-300 focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
                  />
                  {devCode && (
                    <p className="mt-1.5 text-xs text-ink-500">
                      {t('auth.devCodeHint')}: {devCode}
                    </p>
                  )}
                </div>
              )}

              {otpError && (
                <p className="text-sm font-medium text-red-600" role="alert">
                  {otpError}
                </p>
              )}

              {otpSent && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {submitting ? t('auth.signingIn') : t('auth.verifyCode')}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  clearErrors();
                  setOtpSent(false);
                  setDevCode(null);
                  setMode('pin');
                }}
                className="w-full min-h-[44px] text-sm text-brand-700 hover:underline font-semibold"
              >
                {t('auth.usePinInstead')}
              </button>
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
                disabled={submitting}
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? t('auth.signingIn') : t('auth.signIn')}
              </button>

              <button
                type="button"
                onClick={() => {
                  clearErrors();
                  setMode('pin');
                }}
                className="w-full min-h-[44px] text-sm text-brand-700 hover:underline font-semibold"
              >
                {t('auth.usePinInstead')}
              </button>
            </form>
          )}

          {mode === 'biometricUnlock' && (
            <div className="space-y-4 text-center">
              <div className="mx-auto w-14 h-14 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center">
                <Fingerprint className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-ink-900">
                  {t('biometric.unlockTitle', {
                    name: biometricDevice?.userName || t('app.title')
                  })}
                </h2>
                <p className="text-sm text-ink-500">{t('biometric.unlockSubtitle')}</p>
              </div>
              <button
                type="button"
                disabled={biometricBusy}
                onClick={() => void handleBiometricUnlock()}
                className="w-full min-h-[48px] rounded-[14px] bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface font-semibold text-base shadow-cta disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Fingerprint className="w-5 h-5" aria-hidden="true" />
                {biometricBusy ? t('biometric.unlockingBtn') : t('biometric.unlockBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearErrors();
                  setMode('pin');
                }}
                className="w-full min-h-[44px] text-sm text-brand-700 hover:underline font-semibold"
              >
                {t('auth.usePinInstead')}
              </button>
            </div>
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
