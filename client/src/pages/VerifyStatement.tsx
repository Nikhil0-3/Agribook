import React, { useState } from 'react';
import { CheckCircle2, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useVerifyStatementHash } from '../api/reports';
import { Badge, Button, Card, Input } from '../components/ui';
import { enumLabel } from '../lib/enums';
import { formatDateTime, formatNumber } from '../lib/format';
import { LanguageToggle } from '../components/ui/LanguageToggle';

export default function VerifyStatement() {
  const { hash = '' } = useParams<{ hash?: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [manualHash, setManualHash] = useState(hash);
  const { data: result, isLoading, isError, error } = useVerifyStatementHash(hash);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualHash.trim();
    if (!cleaned) return;
    navigate(`/verify/${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="min-h-screen bg-sand-50 hero-field-rows text-ink-900 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg flex items-center justify-between gap-3 mb-5">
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

      <Card variant="elevated" className="w-full max-w-lg p-6 space-y-5">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-ink-900">{t('verifyPage.title')}</h1>
            <p className="text-xs text-ink-500 mt-0.5">{t('verifyPage.subtitle')}</p>
          </div>
        </div>

        {hash ? (
          isLoading ? (
            <div className="rounded-card border border-sand-200 bg-sand-50 p-4 text-sm text-ink-600 animate-pulse">
              {t('verifyPage.checkingMsg')}
            </div>
          ) : isError || !result ? (
            <div
              className="rounded-card border border-red-600/30 bg-red-50 p-4 space-y-1 text-red-700"
              data-testid="statement-verify-not-found"
            >
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="text-sm font-bold">{t('verifyPage.failedHeadline')}</span>
              </div>
              <p className="text-xs text-red-700 pl-7">
                {error instanceof Error ? error.message : t('verifyPage.failedHeadline')}
              </p>
            </div>
          ) : (
            <div
              className={`rounded-card border p-4 space-y-3 ${
                result.verified
                  ? 'border-brand-200 bg-brand-50/70'
                  : 'border-red-600/30 bg-red-50'
              }`}
              data-testid="statement-verify-result"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div
                  className={`flex items-center gap-2 text-base font-bold ${
                    result.verified ? 'text-brand-800' : 'text-red-700'
                  }`}
                >
                  {result.verified ? (
                    <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {result.verified ? t('enums.verifyStatus.VERIFIED') : t('verifyPage.failedHeadline')}
                  </span>
                </div>
                <Badge tone={result.verified ? 'success' : 'danger'}>
                  {result.verified
                    ? t('verifyPage.verifiedHeadline')
                    : enumLabel(t, 'verifyStatus', result.status)}
                </Badge>
              </div>

              {!result.verified ? (
                <p className="text-xs text-red-700 font-medium">
                  {enumLabel(t, 'verifyStatus', result.status)}
                </p>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2 border-t border-sand-200/80">
                <div>
                  <div className="text-ink-500">{t('verifyPage.farmLabel')}</div>
                  <div className="font-semibold text-ink-900">{result.farm_name ?? '—'}</div>
                </div>
                <div>
                  <div className="text-ink-500">{t('verifyPage.partnerLabel')}</div>
                  <div className="font-semibold text-ink-900">{result.partner_name ?? '—'}</div>
                </div>
                <div>
                  <div className="text-ink-500">{t('verifyPage.cropLabel')}</div>
                  <div className="font-semibold text-ink-900">{result.crop_name ?? '—'}</div>
                </div>
                <div>
                  <div className="text-ink-500">{t('verifyPage.entriesVerifiedLabel')}</div>
                  <div className="font-semibold text-ink-900 tabular-nums">
                    {formatNumber(result.verified_count)} / {formatNumber(result.entry_count)}
                  </div>
                </div>
                <div>
                  <div className="text-ink-500">{t('verifyPage.statusLabel')}</div>
                  <div className="font-semibold text-ink-900">
                    {result.settlement_status
                      ? enumLabel(t, 'settlementStatus', result.settlement_status)
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-ink-500">{t('verifyPage.checkedAtLabel')}</div>
                  <div className="font-semibold text-ink-900 tabular-nums">
                    {formatDateTime(result.verified_at)}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-ink-500">{t('verifyPage.hashLabel')}</div>
                  <div className="font-mono text-[11px] text-ink-800 break-all">
                    {result.head_hash}
                  </div>
                </div>
              </div>
            </div>
          )
        ) : null}

        <form onSubmit={handleLookup} className="space-y-3 pt-2 border-t border-sand-200">
          <Input
            label={t('verifyPage.lookupHashLabel')}
            value={manualHash}
            onChange={(e) => setManualHash(e.target.value)}
            placeholder={t('verifyPage.lookupHashPlaceholder')}
            className="font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="primary"
              leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
              disabled={!manualHash.trim()}
            >
              {t('verifyPage.verifyBtn')}
            </Button>
            <Link to="/">
              <Button type="button" variant="secondary">
                {t('verifyPage.backHomeBtn')}
              </Button>
            </Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
