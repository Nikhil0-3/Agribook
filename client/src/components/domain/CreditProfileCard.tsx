import React, { useState } from 'react';
import { AlertCircle, FileDown, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  downloadCreditProfilePdf,
  useCreditProfile
} from '../../api/farms';
import { formatNumber, getActiveLanguage } from '../../lib/format';
import { Badge, Button, Card, SectionCard, notify } from '../ui';

export function CreditProfileCard() {
  const { t, i18n } = useTranslation();
  const activeLang = getActiveLanguage(i18n.language);
  const { data, isLoading, isError, refetch } = useCreditProfile(true, activeLang);
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadCreditProfilePdf(activeLang);
      notify.success(t('creditProfile.downloadedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <SectionCard
        title={t('creditProfile.cardTitle')}
        subtitle={t('creditProfile.cardSubtitle')}
      >
        <div className="space-y-3">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-10 rounded bg-sand-100 animate-pulse" />
          ))}
        </div>
      </SectionCard>
    );
  }

  if (isError || !data) {
    return (
      <SectionCard
        title={t('creditProfile.cardTitle')}
        subtitle={t('creditProfile.cardSubtitle')}
      >
        <div className="text-sm text-red-600 flex items-center justify-between gap-2">
          <span>{t('plots.loadError')}</span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="underline font-semibold min-h-[44px] px-2"
          >
            {t('common.retry')}
          </button>
        </div>
      </SectionCard>
    );
  }

  if (data.status === 'insufficient_history') {
    return (
      <SectionCard
        title={t('creditProfile.cardTitle')}
        subtitle={t('creditProfile.cardSubtitle')}
      >
        <div className="space-y-3" data-testid="credit-profile-card">
          <Card className="border-amber-300 bg-amber-50/70 p-4 space-y-2">
            <div className="flex items-start gap-2.5 text-amber-900">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <div className="font-semibold text-sm">{t('creditProfile.insufficientTitle')}</div>
                <p className="text-sm text-amber-900">{data.guard.message}</p>
              </div>
            </div>
          </Card>
          <p
            data-testid="credit-profile-disclaimer"
            className="rounded-lg border border-sand-200 bg-sand-50 px-3 py-2.5 text-xs text-ink-600 leading-relaxed"
          >
            {t('creditProfile.disclaimer')}
          </p>
        </div>
      </SectionCard>
    );
  }

  const bandTone =
    data.band.key === 'well_documented' || data.band.key === 'strong'
      ? ('success' as const)
      : data.band.key === 'developing'
        ? ('info' as const)
        : ('warning' as const);

  return (
    <SectionCard
      title={t('creditProfile.cardTitle')}
      subtitle={t('creditProfile.cardSubtitle')}
      action={
        <Badge tone={bandTone} data-testid="credit-profile-band-badge">
          <ShieldCheck className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
          {data.score_with_band}
        </Badge>
      }
    >
      <div className="space-y-4" data-testid="credit-profile-card">
        <div className="rounded-card border border-brand-200 bg-brand-50/60 p-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-brand-800">
              {t('creditProfile.bandLabel')}
            </div>
            <div
              data-testid="credit-profile-band-summary"
              className="text-lg font-bold text-ink-900 tabular-nums"
            >
              {data.score_with_band}
            </div>
          </div>
          <div className="text-xs text-ink-600 tabular-nums">
            {t('creditProfile.periodRange', {
              from: data.period.from,
              to: data.period.to,
              cycles: data.period.closed_cycles_count
            })}
          </div>
        </div>

        <div className="space-y-3">
          {data.factors.map((factor) => {
            const pct =
              factor.max_points > 0
                ? Math.max(0, Math.min(100, Math.round((factor.points / factor.max_points) * 100)))
                : 0;
            return (
              <div
                key={factor.key}
                data-testid={`credit-factor-${factor.key}`}
                className="rounded-lg border border-sand-200 bg-surface p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-ink-900">{factor.name}</span>
                  <span className="font-bold tabular-nums text-brand-800 shrink-0">
                    {formatNumber(factor.points)} / {formatNumber(factor.max_points)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-sand-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brand-700 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-xs text-ink-600 leading-snug">{factor.explanation}</p>
              </div>
            );
          })}
        </div>

        <p
          data-testid="credit-profile-disclaimer"
          className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900 leading-relaxed"
        >
          {t('creditProfile.disclaimer')}
        </p>

        <Button
          type="button"
          data-testid="credit-profile-download-btn"
          variant="primary"
          loading={downloading}
          leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
          onClick={() => void handleDownload()}
        >
          {t('creditProfile.downloadLenderBtn')}
        </Button>
      </div>
    </SectionCard>
  );
}
