import React, { useState } from 'react';
import { ArrowRight, Clock, MessageSquare, Plus, Sprout, Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { usePartnerMineOverview, useRequests } from '../api/requests';
import { AssistantSheet } from '../components/domain/AssistantSheet';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, SectionCard, StatCard, UpdatingBadge } from '../components/ui';
import { formatINR } from '../lib/money';
import { useAuthStore } from '../stores/authStore';

export default function PartnerHome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const assistantEnabled = useAuthStore((s) => s.assistantEnabled);
  const canShowAssistant =
    assistantEnabled && (user?.role === 'owner' || user?.role === 'partner');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const {
    data: overview,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt,
    refetch
  } = usePartnerMineOverview(true);
  const { data: pendingRequests } = useRequests({ status: 'pending' });

  const totalBalance = overview?.total_balance_paise ?? 0;
  const pendingCount = pendingRequests?.length ?? 0;

  const balanceSentence =
    totalBalance > 0
      ? t('partnerApp.farmerPaysYou', { amount: formatINR(totalBalance) })
      : totalBalance < 0
        ? t('partnerApp.youPayFarmer', { amount: formatINR(Math.abs(totalBalance)) })
        : t('partnerApp.settledBalance');

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('partnerApp.homeTitle', { name: user?.name ?? '' })}
        subtitle={t('partnerApp.homeSubtitle')}
        action={
          canShowAssistant ? (
            <Button
              variant="secondary"
              size="sm"
              data-testid="dashboard-ask-btn"
              leftIcon={<MessageSquare className="w-4 h-4 text-brand-700" aria-hidden="true" />}
              onClick={() => setAssistantOpen(true)}
            >
              {t('assistant.askButton')}
            </Button>
          ) : undefined
        }
      />

      {isLoading || (!overview && isFetching) ? (
        <div className="space-y-4">
          <Card className="h-36 animate-pulse bg-sand-100" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="h-32 animate-pulse bg-sand-100" />
            <Card className="h-32 animate-pulse bg-sand-100" />
          </div>
        </div>
      ) : isError && !overview ? (
        <Card className="py-10 text-center space-y-3">
          <p className="text-sm text-red-600">{t('plots.loadError')}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </Card>
      ) : (
        <>
          {/* Hero Total Balance */}
          <Card variant="elevated" className="p-5 md:p-6 space-y-5">
            <div
              className={`rounded-card border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
                totalBalance < 0
                  ? 'bg-clay-50 border-clay/30'
                  : 'bg-brand-50 border-brand-100'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`w-8 h-8 rounded-full bg-surface flex items-center justify-center shrink-0 ${
                      totalBalance < 0 ? 'text-clay' : 'text-brand-700'
                    }`}
                  >
                    <Wallet className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div
                    className={`text-caption font-semibold uppercase tracking-wide ${
                      totalBalance < 0 ? 'text-clay' : 'text-brand-800'
                    }`}
                  >
                    {t('partnerApp.totalBalanceLabel')}
                  </div>
                  <UpdatingBadge
                    isFetching={isFetching}
                    isPaused={isPaused}
                    isFetchedAfterMount={isFetchedAfterMount}
                    isError={isError}
                    dataUpdatedAt={dataUpdatedAt}
                  />
                </div>
                <div
                  className={`text-[32px] sm:text-[36px] leading-tight tracking-[-0.02em] font-bold tabular-nums ${
                    totalBalance < 0 ? 'text-clay' : 'text-ink-900'
                  }`}
                >
                  {formatINR(Math.abs(totalBalance))}
                </div>
                <p
                  className={`text-base font-semibold ${
                    totalBalance > 0
                      ? 'text-brand-800'
                      : totalBalance < 0
                        ? 'text-clay'
                        : 'text-ink-700'
                  }`}
                >
                  {balanceSentence}
                </p>
                {((overview as { advance_outstanding_paise?: number } | undefined)?.advance_outstanding_paise ?? 0) > 0 ? (
                  <p className="text-xs font-semibold text-amber-600 tabular-nums">
                    {t('ledger.advanceOutstanding')}:{' '}
                    {formatINR(
                      (overview as { advance_outstanding_paise?: number }).advance_outstanding_paise ?? 0
                    )}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => navigate('/partner/statement')}
                  rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                >
                  {t('partnerApp.viewStatement')}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <StatCard
                label={t('ledger.credits')}
                value={formatINR(overview?.total_credit_paise ?? 0)}
                tone="success"
                icon={<Wallet className="w-4 h-4" aria-hidden="true" />}
              />
              <StatCard
                label={t('ledger.debits')}
                value={formatINR(overview?.total_debit_paise ?? 0)}
                tone="clay"
                icon={<Wallet className="w-4 h-4" aria-hidden="true" />}
              />
            </div>
          </Card>

          {/* Pending Requests Strip */}
          <Card className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-clay/20 bg-clay-50/70">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-clay-100 text-clay flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink-900">
                  {pendingCount > 0
                    ? t('partnerApp.pendingStripTitle', { count: pendingCount })
                    : t('partnerApp.pendingStripEmpty')}
                </div>
                <div className="text-caption text-ink-600">
                  {t('partnerApp.pendingStripHint')}
                </div>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/requests')}
              rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
            >
              {t('partnerApp.openRequests')}
            </Button>
          </Card>

          {/* Partnered Cycles */}
          <SectionCard
            title={t('partnerApp.myCyclesTitle')}
            action={
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => navigate('/requests?new=expense')}
              >
                {t('partnerApp.submitExpenseBtn')}
              </Button>
            }
          >
            {!overview || overview.partnerships.length === 0 ? (
              <EmptyState
                icon={<Sprout className="w-6 h-6" aria-hidden="true" />}
                title={t('partnerApp.noCyclesTitle')}
                hint={t('partnerApp.noCyclesHint')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {overview.partnerships.map((item) => {
                  const cycBalance = item.balance_paise;
                  const cycTone =
                    item.cycle_status === 'settled'
                      ? 'neutral'
                      : item.cycle_status === 'harvested'
                        ? 'warning'
                        : 'success';

                  return (
                    <Link
                      key={item.id}
                      to={`/partner/cycles/${item.cycle_id}`}
                      className="block rounded-card border border-sand-200 bg-surface shadow-soft p-4 hover:border-brand-600/50 hover:bg-brand-50/20 active:bg-brand-50/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-base font-semibold text-ink-900 truncate">
                            {item.crop_name ?? t('cycles.title')}
                            {item.variety ? ` (${item.variety})` : ''}
                          </div>
                          <div className="text-caption text-ink-500 truncate">
                            {[
                              item.plot_name,
                              item.area ? `${item.area} ${item.plot_area_unit}` : '',
                              item.season_label
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        </div>
                        <Badge tone={cycTone}>
                          {item.cycle_status ?? item.status}
                        </Badge>
                      </div>

                      <div className="mt-4 pt-3 border-t border-sand-200 flex items-center justify-between gap-2">
                        <Badge tone="info">
                          {t('partnerApp.shareBadge', { pct: item.revenue_share_pct })}
                        </Badge>
                        <div className="text-right">
                          <div
                            className={`text-caption ${
                              cycBalance < 0 ? 'text-clay font-medium' : 'text-ink-500'
                            }`}
                          >
                            {cycBalance >= 0
                              ? t('partnerApp.cycleFarmerPays')
                              : t('partnerApp.cycleYouPay')}
                          </div>
                          <div
                            className={`text-sm font-bold tabular-nums ${
                              cycBalance < 0 ? 'text-clay' : 'text-ink-900'
                            }`}
                          >
                            {formatINR(Math.abs(cycBalance))}
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </>
      )}
      {canShowAssistant ? (
        <AssistantSheet open={assistantOpen} onClose={() => setAssistantOpen(false)} />
      ) : null}
    </div>
  );
}
