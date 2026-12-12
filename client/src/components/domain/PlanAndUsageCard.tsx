import React from 'react';
import { ArrowUpRight, CheckCircle2, Lock, MessageCircle, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrentFarmUsage, type PlanId, type PlanLimitKey } from '../../api/farms';
import { formatNumber } from '../../lib/format';
import { Badge, Card, SectionCard } from '../ui';

const UNLOCK_KEYS_BY_PLAN: Record<PlanId, string[]> = {
  free: [
    'planUsage.unlocks.starterUsersPlots',
    'planUsage.unlocks.starterCycles',
    'planUsage.unlocks.starterPhotos',
    'planUsage.unlocks.starterExports',
    'planUsage.unlocks.starterPush'
  ],
  starter: [
    'planUsage.unlocks.proFarms',
    'planUsage.unlocks.proUsersPlots',
    'planUsage.unlocks.proCycles',
    'planUsage.unlocks.proPhotos'
  ],
  pro: [
    'planUsage.unlocks.enterpriseFarms',
    'planUsage.unlocks.enterpriseLimits',
    'planUsage.unlocks.enterpriseSupport'
  ],
  enterprise: []
};

export function PlanAndUsageCard() {
  const { t } = useTranslation();
  const { data: usage, isLoading, isError, refetch } = useCurrentFarmUsage(true);

  if (isLoading) {
    return (
      <SectionCard title={t('planUsage.cardTitle')} subtitle={t('planUsage.cardSubtitle')}>
        <div className="space-y-3">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-10 rounded bg-sand-100 animate-pulse" />
          ))}
        </div>
      </SectionCard>
    );
  }

  if (isError || !usage) {
    return (
      <SectionCard title={t('planUsage.cardTitle')} subtitle={t('planUsage.cardSubtitle')}>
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

  const planBadgeTone =
    usage.plan === 'enterprise'
      ? ('success' as const)
      : usage.plan === 'pro'
        ? ('info' as const)
        : usage.plan === 'starter'
          ? ('warning' as const)
          : ('neutral' as const);

  const planDisplayName = t(`planUsage.plans.${usage.plan}`, {
    defaultValue: usage.plan_name
  });
  const nextPlanDisplayName = usage.next_plan
    ? t(`planUsage.plans.${usage.next_plan}`, {
        defaultValue: usage.next_plan_name ?? usage.next_plan
      })
    : null;

  const unlockKeys = UNLOCK_KEYS_BY_PLAN[usage.plan] ?? [];

  const getLimitLabel = (key: PlanLimitKey) =>
    t(`planUsage.limitNames.${key}`, { defaultValue: key });

  return (
    <SectionCard
      title={t('planUsage.cardTitle')}
      subtitle={t('planUsage.cardSubtitle')}
      action={
        <Badge tone={planBadgeTone}>
          {t('planUsage.currentPlanBadge', { plan: planDisplayName })}
        </Badge>
      }
    >
      <div className="space-y-5" data-testid="plan-and-usage-card">
        {usage.downgrade_export_grace ? (
          <div className="rounded-card border border-brand-200 bg-brand-50/70 px-3.5 py-2.5 text-xs text-brand-900">
            {t('planUsage.downgradeGraceNote')}
          </div>
        ) : null}

        <div className="space-y-3.5">
          {usage.limits.map((row) => {
            const isFeatureFlag = row.key === 'exports' || row.key === 'push';
            const isUnlimited = row.limit === null;

            if (isFeatureFlag) {
              const barPct = row.allowed ? 100 : 0;
              return (
                <div key={row.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-ink-900">{getLimitLabel(row.key)}</span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        row.allowed ? 'text-brand-700' : 'text-ink-500'
                      }`}
                    >
                      {row.allowed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {row.allowed
                        ? t('planUsage.featureIncluded')
                        : t('planUsage.featureLocked')}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full rounded-full bg-sand-200 overflow-hidden"
                    role="progressbar"
                    aria-label={getLimitLabel(row.key)}
                    aria-valuenow={barPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`h-full rounded-full transition-all ${
                        row.allowed ? 'bg-brand-600' : 'bg-sand-300'
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            }

            const maxVal = row.limit ?? 0;
            const rawPct =
              isUnlimited || maxVal <= 0
                ? 20
                : Math.min(100, Math.round((row.used / maxVal) * 100));
            const atOrOver = !isUnlimited && maxVal > 0 && row.used >= maxVal;
            const nearLimit = !isUnlimited && !atOrOver && maxVal > 0 && row.used / maxVal >= 0.8;
            const barClass = atOrOver
              ? 'bg-red-600'
              : nearLimit
                ? 'bg-amber-500'
                : 'bg-brand-600';

            return (
              <div key={row.key} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-ink-900">{getLimitLabel(row.key)}</span>
                  <span
                    className={`tabular-nums text-xs font-semibold ${
                      atOrOver ? 'text-red-700' : nearLimit ? 'text-amber-700' : 'text-ink-700'
                    }`}
                  >
                    {formatNumber(row.used)} /{' '}
                    {isUnlimited ? t('planUsage.unlimitedLabel') : formatNumber(maxVal)}
                  </span>
                </div>
                <div
                  className="h-2 w-full rounded-full bg-sand-200 overflow-hidden"
                  role="progressbar"
                  aria-label={getLimitLabel(row.key)}
                  aria-valuenow={isUnlimited ? 100 : rawPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`h-full rounded-full transition-all ${barClass}`}
                    style={{ width: `${isUnlimited ? 100 : Math.max(row.used > 0 ? 4 : 0, rawPct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {nextPlanDisplayName && unlockKeys.length > 0 ? (
          <Card padding="md" className="bg-sand-50 border-sand-200 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-900">
              <Sparkles className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
              <span>{t('planUsage.nextPlanHeading', { plan: nextPlanDisplayName })}</span>
            </div>
            <ul className="space-y-1.5 text-xs text-ink-700">
              {unlockKeys.map((k) => (
                <li key={k} className="flex items-start gap-2">
                  <CheckCircle2
                    className="w-3.5 h-3.5 text-brand-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{t(k)}</span>
                </li>
              ))}
            </ul>
            <a
              href={usage.whatsapp_upgrade_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 min-h-[44px] px-4 rounded-button bg-brand-700 text-white text-sm font-semibold hover:bg-brand-800 transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('planUsage.whatsappUpgradeBtn')}</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </a>
          </Card>
        ) : (
          <div className="rounded-card border border-brand-200 bg-brand-50/50 px-3.5 py-2.5 text-xs font-medium text-brand-800">
            {t('planUsage.topPlanMessage')}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
