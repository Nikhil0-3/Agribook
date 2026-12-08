import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Delete, Globe, KeyRound, Phone, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setAppLanguage } from '../lib/i18n';
import { getFirstAccessibleRoute } from '../lib/permissions';
import { ApiClientError, useAuthStore } from '../stores/authStore';

type LoginMode = 'pin' | 'otp' | 'setPin' | 'password';

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export default function Login() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const capabilities = useAuthStore((s) => s.capabilities);
  const needsPin = useAuthStore((s) => s.needsPin);
  const login = useAuthStore((s) => s.login);
  const loginWithPassword = useAuthStore((s) => s.loginWithPassword);
  const requestOtp = useAuthStore((s) => s.requestOtp);
  const loginWithOtp = useAuthStore((s) => s.loginWithOtp);
  const setInitialPin = useAuthStore((s) => s.setInitialPin);

  const [mode, setMode] = useState<LoginMode>('pin');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [phoneError, setPhoneError] = useState('');
  const [pinError, setPinError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [passwordError, setPasswordError] = useState('');

  if (user && !needsPin && mode !== 'setPin') {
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
    try {
      const session = await login(phone, pin);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), { replace: true });
    } catch (err) {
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
      const session = await loginWithPassword(phone, password);
      navigate(getFirstAccessibleRoute(session.capabilities, session.user.role), { replace: true });
    } catch (err) {
      applyApiErrors(err, 'password');
    } finally {
      setSubmitting(false);
    }
  };

  const currentLang = i18n.language === 'mr' ? 'mr' : 'en';

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <Globe className="w-4 h-4 text-muted" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setAppLanguage(currentLang === 'en' ? 'mr' : 'en')}
          className="min-h-[44px] px-3 rounded-lg border border-border bg-surface text-sm font-medium text-ink hover:bg-elevated transition-colors"
        >
          {currentLang === 'en' ? 'मराठी' : t('common.languageEnglish')}
        </button>
      </div>

      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl">
        <div className="text-center mb-6">
          <div className="mx-auto max-w-[180px] flex flex-col items-center">
            <img
              src="/brand/logo-mark.png"
              alt={t('app.title')}
              className="w-16 h-16 max-w-[180px] object-contain mb-2"
            />
            <h1 className="text-3xl font-bold tracking-tight text-brand">{t('app.title')}</h1>
          </div>
          <p className="text-sm text-muted mt-1">
            {mode === 'setPin' ? t('auth.setPinTitle') : t('auth.title')}
          </p>
          {mode === 'setPin' && (
            <p className="text-xs text-muted mt-1">{t('auth.setPinSubtitle')}</p>
          )}
        </div>

        {mode !== 'setPin' && (
          <div className="mb-4">
            <label htmlFor="login-phone" className="block text-sm font-medium text-ink mb-1.5">
              {t('auth.phoneLabel')}
            </label>
            <div className="relative">
              <Phone
                className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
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
                className="w-full min-h-[44px] pl-10 pr-3 rounded-lg border border-border bg-canvas text-base text-ink placeholder:text-muted focus:outline-none focus:border-brand"
              />
            </div>
            {phoneError && (
              <p className="mt-1.5 text-sm text-danger" role="alert">
                {phoneError}
              </p>
            )}
          </div>
        )}

        {(mode === 'pin' || mode === 'setPin') && (
          <form onSubmit={mode === 'setPin' ? handleSetPinSubmit : handlePinSubmit}>
            <div className="mb-3">
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="pin-hidden-input" className="text-sm font-medium text-ink">
                  {t('auth.pinLabel')}
                </label>
                <KeyRound className="w-4 h-4 text-muted" aria-hidden="true" />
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

              <div className="grid grid-cols-4 gap-3 mb-2">
                {[0, 1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    className={`h-12 rounded-lg border flex items-center justify-center text-xl font-semibold ${
                      pin.length > slot
                        ? 'border-brand bg-elevated text-ink'
                        : 'border-border bg-canvas text-muted'
                    }`}
                  >
                    {pin.length > slot ? '•' : ''}
                  </div>
                ))}
              </div>

              {pinError && (
                <p className="mt-1.5 text-sm text-danger" role="alert">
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
                  className="min-h-[52px] rounded-xl border border-border bg-elevated text-xl font-semibold text-ink hover:border-brand active:scale-95 transition-all"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={handleClearPin}
                className="min-h-[52px] rounded-xl border border-border bg-canvas text-sm font-medium text-muted hover:text-ink transition-colors"
              >
                {t('auth.clear')}
              </button>
              <button
                type="button"
                onClick={() => handleDigitPress('0')}
                className="min-h-[52px] rounded-xl border border-border bg-elevated text-xl font-semibold text-ink hover:border-brand active:scale-95 transition-all"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label={t('auth.backspace')}
                className="min-h-[52px] rounded-xl border border-border bg-canvas flex items-center justify-center text-muted hover:text-ink transition-colors"
              >
                <Delete className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-canvas font-semibold text-base disabled:opacity-60 transition-colors"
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
                  className="min-h-[44px] text-brand hover:underline font-medium"
                >
                  {t('auth.getCodeInstead')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearErrors();
                    setMode('password');
                  }}
                  className="min-h-[44px] text-muted hover:text-ink text-xs"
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
                className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-canvas font-semibold text-base disabled:opacity-60 transition-colors"
              >
                {t('auth.sendCode')}
              </button>
            ) : (
              <div>
                <label htmlFor="otp-code" className="block text-sm font-medium text-ink mb-1.5">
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
                  className="w-full min-h-[44px] px-3 rounded-lg border border-border bg-canvas text-base text-ink tracking-widest placeholder:text-muted focus:outline-none focus:border-brand"
                />
                {devCode && (
                  <p className="mt-1.5 text-xs text-muted">
                    {t('auth.devCodeHint')}: {devCode}
                  </p>
                )}
              </div>
            )}

            {otpError && (
              <p className="text-sm text-danger" role="alert">
                {otpError}
              </p>
            )}

            {otpSent && (
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-canvas font-semibold text-base disabled:opacity-60 transition-colors"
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
              className="w-full min-h-[44px] text-sm text-brand hover:underline font-medium"
            >
              {t('auth.usePinInstead')}
            </button>
          </form>
        )}

        {mode === 'password' && (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-password" className="block text-sm font-medium text-ink mb-1.5">
                {t('auth.passwordLabel')}
              </label>
              <div className="relative">
                <ShieldCheck
                  className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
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
                  className="w-full min-h-[44px] pl-10 pr-3 rounded-lg border border-border bg-canvas text-base text-ink placeholder:text-muted focus:outline-none focus:border-brand"
                />
              </div>
              {passwordError && (
                <p className="mt-1.5 text-sm text-danger" role="alert">
                  {passwordError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-canvas font-semibold text-base disabled:opacity-60 transition-colors"
            >
              {submitting ? t('auth.signingIn') : t('auth.signIn')}
            </button>

            <button
              type="button"
              onClick={() => {
                clearErrors();
                setMode('pin');
              }}
              className="w-full min-h-[44px] text-sm text-brand hover:underline font-medium"
            >
              {t('auth.usePinInstead')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
