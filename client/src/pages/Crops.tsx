import React from 'react';
import { Plus, Sprout } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCycles } from '../api/plotsAndCycles';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge, Button, Card, EmptyState } from '../components/ui';
import { formatINR } from '../lib/money';
import { useCapability } from '../hooks/useCapability';
import { useSeasonFilter } from '../lib/season';

export default function Crops() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { season, withSeason } = useSeasonFilter();
  const canWrite = useCapability('cycle.write');

  const { data: cycles, isLoading, isError, refetch } = useCycles(season);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('cycles.title')}
        subtitle={t('cycles.subtitle')}
        action={
          canWrite ? (
            <Button
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              onClick={() => navigate(withSeason('/cycles/new'))}
            >
              {t('plots.addCycle')}
            </Button>
          ) : null
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <Card key={idx} className="h-36 animate-pulse bg-sand-100" />
          ))}
        </div>
      ) : isError ? (
        <Card className="py-8 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : !cycles || cycles.length === 0 ? (
        <EmptyState
          icon={<Sprout className="w-6 h-6" aria-hidden="true" />}
          title={t('cycles.allCyclesEmpty')}
          hint={t('cycles.allCyclesEmptyHint')}
          action={
            canWrite ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => navigate(withSeason('/cycles/new'))}
              >
                {t('plots.addCycle')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {cycles.map((cycle) => {
            const netClass =
              cycle.net_paise > 0
                ? 'text-brand-700'
                : cycle.net_paise < 0
                  ? 'text-red-600'
                  : 'text-ink-700';

            return (
              <Card
                key={cycle.id}
                onClick={() => navigate(withSeason(`/cycles/${cycle.id}`))}
                className="space-y-3 hover:border-brand-500 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-ink-900 line-clamp-2 break-words leading-snug">
                      {cycle.crop_name}
                    </h2>
                    <p className="text-caption text-ink-500 break-words">
                      {[cycle.plot_name, cycle.season_label].filter(Boolean).join(' • ')}
                    </p>
                  </div>
                  <Badge
                    className="shrink-0"
                    tone={
                      cycle.status === 'active'
                        ? 'success'
                        : cycle.status === 'harvested'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {t(
                      `cycles.status${cycle.status.charAt(0).toUpperCase()}${cycle.status.slice(1)}`
                    )}
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-sand-200 text-right">
                  <div className="text-left">
                    <div className="text-caption text-ink-500">{t('cycles.expenses')}</div>
                    <div className="text-sm font-medium tabular-nums text-ink-700">
                      {formatINR(cycle.total_expense_paise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-caption text-ink-500">{t('cycles.revenue')}</div>
                    <div className="text-sm font-medium tabular-nums text-ink-700">
                      {formatINR(cycle.total_revenue_paise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-caption text-ink-500">{t('cycles.net')}</div>
                    <div className={`text-sm font-bold tabular-nums ${netClass}`}>
                      {formatINR(cycle.net_paise)}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {canWrite && cycles && cycles.length > 0 ? (
        <div className="sm:hidden sticky bottom-20 z-10 flex justify-end pointer-events-none">
          <Button
            variant="primary"
            className="pointer-events-auto min-h-[44px] shadow-soft"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => navigate(withSeason('/cycles/new'))}
          >
            {t('plots.addCycle')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
