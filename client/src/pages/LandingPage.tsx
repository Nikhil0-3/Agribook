import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  ArrowRight,
  BookOpen,
  Download,
  Fingerprint,
  Globe,
  MessageCircle,
  Store,
  Users,
  WifiOff
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { APP_NAME, APP_WHATSAPP_URL } from '../lib/brand';
import { normalizeAppLanguage, setAppLanguage } from '../lib/i18n';
import { getFirstAccessibleRoute } from '../lib/permissions';
import {
  clearPrefetchedBiometricLoginOptions,
  clearStoredBiometricDevice,
  formatBiometricShortDate,
  getStoredBiometricDevice,
  isCredentialNotFoundOrRevokedError,
  prefetchBiometricLoginOptions,
  reportWebAuthnFailure,
  unlockWithBiometricCredential,
  type StoredBiometricDevice
} from '../lib/webauthn';
import { useAuthStore } from '../stores/authStore';

function setMetaTag(selector: string, attribute: 'name' | 'property', key: string, value: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(selector);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', value);
}

export default function LandingPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const applyBiometricSession = useAuthStore((s) => s.applyBiometricSession);
  const [biometricDevice, setBiometricDevice] = useState<StoredBiometricDevice | null>(() =>
    getStoredBiometricDevice()
  );
  const [biometricBusy, setBiometricBusy] = useState(false);

  const currentLang = normalizeAppLanguage(i18n.language);
  const isDevanagari = currentLang === 'mr' || currentLang === 'hi';
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    if (biometricDevice?.credentialId) {
      void prefetchBiometricLoginOptions(biometricDevice.credentialId);
    }
  }, [biometricDevice?.credentialId]);

  const handleLandingBiometricUnlock = async () => {
    const activeMarker = biometricDevice ?? getStoredBiometricDevice();
    if (!activeMarker) return;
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
        navigate('/login');
      }
    } finally {
      setBiometricBusy(false);
    }
  };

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

  useEffect(() => {
    const title = `${APP_NAME} — ${t('landing.heroHeadline')}`;
    const desc = t('landing.seoDescription');
    document.title = title;
    document.documentElement.lang =
      currentLang === 'mr' ? 'mr-IN' : currentLang === 'hi' ? 'hi-IN' : 'en';
    setMetaTag('meta[name="description"]', 'name', 'description', desc);
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', desc);
    setMetaTag('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary');
  }, [currentLang, t]);

  const proofMetrics = [
    {
      key: 'settled',
      figure: t('landing.proof1Figure'),
      caption: t('landing.proof1Caption')
    },
    {
      key: 'commodities',
      figure: t('landing.proof2Figure'),
      caption: t('landing.proof2Caption')
    },
    {
      key: 'villages',
      figure: t('landing.proof3Figure'),
      caption: t('landing.proof3Caption')
    }
  ] as const;

  const features = [
    {
      key: 'ledger',
      icon: BookOpen,
      title: t('landing.featureLedgerTitle'),
      body: t('landing.featureLedgerBody')
    },
    {
      key: 'mandi',
      icon: Store,
      title: t('landing.featureMandiTitle'),
      body: t('landing.featureMandiBody')
    },
    {
      key: 'labour',
      icon: Users,
      title: t('landing.featureLabourTitle'),
      body: t('landing.featureLabourBody')
    }
  ] as const;

  const steps = [
    {
      num: '1',
      title: t('landing.step1Title'),
      body: t('landing.step1Body')
    },
    {
      num: '2',
      title: t('landing.step2Title'),
      body: t('landing.step2Body')
    },
    {
      num: '3',
      title: t('landing.step3Title'),
      body: t('landing.step3Body')
    }
  ] as const;

  const trustItems = [
    {
      key: 'lang',
      icon: Globe,
      label: t('landing.trustLanguage')
    },
    {
      key: 'offline',
      icon: WifiOff,
      label: t('landing.trustOffline')
    },
    {
      key: 'export',
      icon: Download,
      label: t('landing.trustExport')
    }
  ] as const;

  const ledgerPreviewRows = [
    {
      id: 'row-1',
      date: t('landing.previewRow1Date'),
      desc: t('landing.previewRow1Desc'),
      payer: t('landing.previewRow1Payer'),
      amount: t('landing.previewRow1Amount')
    },
    {
      id: 'row-2',
      date: t('landing.previewRow2Date'),
      desc: t('landing.previewRow2Desc'),
      payer: t('landing.previewRow2Payer'),
      amount: t('landing.previewRow2Amount')
    },
    {
      id: 'row-3',
      date: t('landing.previewRow3Date'),
      desc: t('landing.previewRow3Desc'),
      payer: t('landing.previewRow3Payer'),
      amount: t('landing.previewRow3Amount')
    }
  ] as const;

  return (
    <div className="min-h-screen bg-sand-50 text-ink-900 flex flex-col">
      {/* Top Bar */}
      <header className="w-full bg-sand-50">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/brand/logo-mark.png"
              alt={APP_NAME}
              width={32}
              height={32}
              className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0"
            />
            <span className="font-bold text-base sm:text-lg tracking-tight text-ink-900 truncate">
              {APP_NAME}
            </span>
          </div>

          <div
            className="flex items-center gap-0.5 rounded-chip border border-sand-200 bg-sand-100 p-0.5 shrink-0"
            role="group"
            aria-label={t('ui.toggleLanguageLabel')}
          >
            {([
              { code: 'en', label: 'English' },
              { code: 'mr', label: 'मराठी' },
              { code: 'hi', label: 'हिंदी' }
            ] as const).map((opt) => (
              <button
                key={opt.code}
                type="button"
                aria-pressed={currentLang === opt.code}
                onClick={() => void setAppLanguage(opt.code)}
                className={`min-h-[44px] px-2 sm:px-3 rounded-chip text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                  currentLang === opt.code
                    ? 'bg-brand-700 text-white'
                    : 'text-ink-700 hover:bg-sand-200/70'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero with subtle field-row pattern & soft radial glow behind card */}
        <section className="relative overflow-x-clip bg-sand-50 hero-field-rows py-12 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Hero Left */}
              <div className="lg:col-span-6 space-y-5 min-w-0 relative z-10">
                <h1
                  className={`text-[44px] lg:text-[56px] font-bold text-ink-900 break-words ${
                    isDevanagari
                      ? 'leading-[1.25] tracking-normal'
                      : 'leading-[1.1] tracking-[-0.02em]'
                  }`}
                >
                  {t('landing.heroHeadlineLead')}
                  <span className="underline decoration-clay decoration-[3px] underline-offset-[6px]">
                    {t('landing.heroHeadlineAccent')}
                  </span>
                </h1>

                <p className="text-base sm:text-lg text-ink-700 leading-relaxed max-w-xl">
                  {t('landing.heroSubtitle')}
                </p>

                {biometricDevice ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <button
                        type="button"
                        disabled={biometricBusy}
                        onClick={() => void handleLandingBiometricUnlock()}
                        data-testid="landing-biometric-unlock-btn"
                        className="inline-flex items-center justify-center gap-2 rounded-[14px] bg-brand-700 hover:bg-brand-800 shadow-[0_4px_14px_rgba(31,91,58,0.18)] text-white font-semibold text-base px-6 py-3 min-h-[48px] w-full sm:w-auto disabled:opacity-60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                      >
                        <Fingerprint className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>
                          {biometricBusy
                            ? t('biometric.unlockingBtn')
                            : t('biometric.unlockWithFingerprint')}
                        </span>
                      </button>

                      <Link
                        to="/login"
                        data-testid="landing-login-secondary-link"
                        className="inline-flex items-center justify-center gap-2 rounded-[14px] border border-sand-200 bg-sand-100 hover:bg-sand-200/70 text-ink-900 font-semibold text-sm px-5 py-3 min-h-[44px] w-full sm:w-auto transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                      >
                        <span>{t('landing.loginCta')}</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </Link>
                    </div>

                    {biometricAccountCaption ? (
                      <p className="text-xs text-ink-600 font-medium" data-testid="landing-biometric-caption">
                        {biometricAccountCaption}
                      </p>
                    ) : null}

                    <div>
                      <a
                        href={APP_WHATSAPP_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline min-h-[44px]"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{t('landing.whatsappCta')}</span>
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                    <Link
                      to="/login"
                      className="inline-flex items-center justify-center gap-2 rounded-[14px] bg-brand-700 hover:bg-brand-800 shadow-[0_4px_14px_rgba(31,91,58,0.18)] text-white font-semibold text-base px-6 py-3 min-h-[44px] w-full sm:w-auto transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                    >
                      <span>{t('landing.loginCta')}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>

                    <a
                      href={APP_WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 rounded-[14px] border border-sand-200 bg-sand-100 hover:bg-sand-200/70 text-ink-900 font-semibold text-sm px-5 py-3 min-h-[44px] w-full sm:w-auto transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                    >
                      <MessageCircle className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
                      <span>{t('landing.whatsappCta')}</span>
                    </a>
                  </div>
                )}

                <p className="text-xs text-ink-500">{t('landing.ownerAccountNote')}</p>
              </div>

              {/* Hero Right — Static HTML/CSS Ledger Preview Card + 12px Depth Rectangle */}
              <div className="lg:col-span-6 min-w-0 relative">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[1200px] h-[1200px] hero-card-glow"
                />

                <div className="relative pr-3 pb-3">
                  {/* Offset 12px down and right depth layer (brand-50 at 60%, no border) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 translate-x-3 translate-y-3 rounded-card bg-brand-50/60"
                  />

                  <div
                    data-testid="hero-ledger-preview"
                    aria-label={t('landing.previewHeading')}
                    className="relative rounded-card border border-sand-200 bg-surface shadow-[0_12px_32px_rgba(31,91,58,0.10)] p-5 sm:p-6 space-y-4 select-none"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-base font-bold text-ink-900">
                          {t('landing.previewHeading')}
                        </div>
                        <div className="text-xs text-ink-500 mt-0.5">
                          {t('landing.previewCycleMeta')}
                        </div>
                      </div>
                      <span
                        data-testid="hero-sample-badge"
                        className="inline-flex items-center text-xs font-semibold text-clay shrink-0"
                      >
                        {t('landing.previewStatusPill')}
                      </span>
                    </div>

                    {/* Only nested filled surface inside the card */}
                    <div
                      data-testid="hero-net-balance-panel"
                      className="rounded-xl bg-brand-50 p-4 space-y-1"
                    >
                      <div className="text-xs font-medium text-brand-800">
                        {t('landing.previewBalanceLabel')}
                      </div>
                      <div className="text-3xl sm:text-4xl font-bold text-brand-800 tabular-nums leading-tight">
                        {t('landing.previewBalanceAmount')}
                      </div>
                      <div className="text-sm font-semibold text-ink-900 pt-0.5">
                        {t('landing.previewBalanceSentence')}
                      </div>
                    </div>

                    {/* Three rows separated by 1px sand-200 dividers, no tinted row boxes */}
                    <div className="divide-y divide-sand-200">
                      {ledgerPreviewRows.map((row) => (
                        <div
                          key={row.id}
                          data-testid={`hero-ledger-${row.id}`}
                          className="py-3 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="text-xs text-ink-500 tabular-nums">{row.date}</div>
                            <div className="font-medium text-ink-900 break-words">{row.desc}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-xs text-ink-500">{row.payer}</div>
                            <div className="font-semibold text-ink-900 tabular-nums">
                              {row.amount}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Proof Band — directly below Hero, alternating surface background */}
        <section className="bg-surface py-12 lg:py-24" data-testid="proof-band">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {proofMetrics.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="text-[32px] leading-tight font-bold tabular-nums text-brand-800">
                    {item.figure}
                  </div>
                  <p className="text-sm font-medium text-ink-700">{item.caption}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Three Feature Columns — alternating sand-50 */}
        <section className="bg-sand-50 py-12 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl">
              <h2 className="text-display-md text-ink-900">{t('landing.featuresTitle')}</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-start">
              {features.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div key={feat.key} className="space-y-2.5">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-chip bg-brand-50 flex items-center justify-center shrink-0">
                        <Icon className="w-6 h-6 text-brand-700" aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-bold text-ink-900">{feat.title}</h3>
                    </div>
                    <p className="text-sm text-ink-700 leading-relaxed">{feat.body}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Three-Step How It Works — alternating surface */}
        <section className="bg-surface py-12 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl">
              <h2 className="text-display-md text-ink-900">{t('landing.howItWorksTitle')}</h2>
            </div>

            <div className="relative grid grid-cols-1 md:grid-cols-3 gap-8">
              <div
                className="hidden md:block absolute top-6 left-[16%] right-[16%] h-0.5 bg-sand-100"
                aria-hidden="true"
              />
              {steps.map((step) => (
                <div
                  key={step.num}
                  className="relative flex md:flex-col items-start md:items-center md:text-center gap-4 md:gap-3"
                >
                  <div
                    data-testid={`step-num-${step.num}`}
                    className="relative z-10 w-12 h-12 rounded-chip bg-sand-50 text-clay font-bold text-lg tabular-nums flex items-center justify-center shrink-0"
                  >
                    {step.num}
                  </div>
                  <div className="space-y-1 min-w-0 pt-1 md:pt-0">
                    <h3 className="text-base font-bold text-ink-900">{step.title}</h3>
                    <p className="text-sm text-ink-700">{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Trust Strip — alternating sand-50 */}
        <section className="bg-sand-50 py-12 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center gap-4 sm:gap-12">
              {trustItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.key} className="inline-flex items-center gap-2 text-caption text-ink-500">
                    <Icon className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer — alternating surface */}
      <footer className="bg-surface py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-ink-500">
          <div className="flex items-center gap-2 font-semibold text-ink-700">
            <span>{APP_NAME}</span>
            <span aria-hidden="true">•</span>
            <span>{currentYear}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={APP_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ink-900 underline-offset-2 hover:underline py-1"
            >
              {t('landing.whatsappCta')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
