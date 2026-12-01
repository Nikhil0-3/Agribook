import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Coins,
  ReceiptIndianRupee,
  TrendingUp,
  Users,
  Wallet
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCloseCycle, useCycleDetail } from '../api/plotsAndCycles';
import { CycleExpensesSection } from '../components/domain/CycleExpensesSection';
import { CycleLedgerTab } from '../components/domain/CycleLedgerTab';
import { CyclePartnerTab } from '../components/domain/CyclePartnerTab';
import { CycleSalesTab } from '../components/domain/CycleSalesTab';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SectionCard,
  StatCard,
  Tabs,
  UpdatingBadge,
  notify,
  type TabItem
} from '../components/ui';
import { LazyChart } from '../components/ui/LazyChart';
import { formatINR } from '../lib/money';
import { useCapability } from '../hooks/useCapability';
import { useSeasonFilter } from '../lib/season';

const CHART_PALETTE = [
  'var(--color-brand)',
  'var(--color-amber)',
  'var(--color-blue)',
  'var(--color-brand-500)',
  'var(--color-muted)',
  'var(--color-danger)'
] as const;

export default function CycleDetail() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();
  const canClose = useCapability('cycle.close');

  const {
    data: cycle,
    isLoading,
    isFetching,
    isPaused,
    isFetchedAfterMount,
    isError,
    dataUpdatedAt,
    refetch
  } = useCycleDetail(id);
  const closeCycle = useCloseCycle(id ?? '');

  const [activeTab, setActiveTab] = useState('overview');
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closeBlockerMsg, setCloseBlockerMsg] = useState('');

  const tabs = useMemo<TabItem[]>(() => {
    const base: TabItem[] = [
      { value: 'overview', label: t('cycleDetail.tabs.overview') },
      { value: 'expenses', label: t('cycleDetail.tabs.expenses') },
      { value: 'labour', label: t('cycleDetail.tabs.labour') },
      { value: 'sales', label: t('cycleDetail.tabs.sales') }
    ];
    if (cycle?.has_partnership) {
      base.push(
        { value: 'partner', label: t('cycleDetail.tabs.partner') },
        { value: 'ledger', label: t('cycleDetail.tabs.ledger') }
      );
    }
    base.push({ value: 'documents', label: t('cycleDetail.tabs.documents') });
    return base;
  }, [cycle?.has_partnership, t]);

  const effectiveTab = useMemo(() => {
    if (!cycle?.has_partnership && (activeTab === 'partner' || activeTab === 'ledger')) {
      return 'overview';
    }
    return activeTab;
  }, [activeTab, cycle?.has_partnership]);

  const handleCloseCycle = async () => {
    setCloseBlockerMsg('');
    try {
      await closeCycle.mutateAsync();
      setCloseDialogOpen(false);
      notify.success(t('cycles.closedMsg'));
    } catch (err) {
      setCloseDialogOpen(false);
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      setCloseBlockerMsg(msg);
      notify.error(msg);
    }
  };

  if (isLoading || (!cycle && isFetching)) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 rounded bg-sand-200 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx} className="h-28 animate-pulse bg-sand-100" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !cycle) {
    return (
      <Card className="py-10 text-center space-y-3">
        <h2 className="text-lg font-semibold text-ink-900">{t('cycleDetail.notFoundTitle')}</h2>
        <p className="text-sm text-ink-500">{t('cycleDetail.notFoundHint')}</p>
        <div className="flex justify-center gap-2">
          <Button variant="secondary" onClick={() => navigate(withSeason('/plots'))}>
            {t('plots.backToPlots')}
          </Button>
          <Button variant="primary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      </Card>
    );
  }

  const netTone =
    cycle.summary.net_paise > 0
      ? ('success' as const)
      : cycle.summary.net_paise < 0
        ? ('danger' as const)
        : ('neutral' as const);

  const statusTone =
    cycle.status === 'active'
      ? ('success' as const)
      : cycle.status === 'harvested'
        ? ('warning' as const)
        : cycle.status === 'settled'
          ? ('neutral' as const)
          : ('info' as const);

  const isMarathi = i18n.language === 'mr';
  const displayCrop =
    isMarathi && cycle.crop_local_name ? cycle.crop_local_name : cycle.crop_name;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 md:hidden">
        <Link
          to={withSeason(`/plots/${cycle.plot_id}`)}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-brand-700"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{cycle.plot_name ?? t('plots.backToPlots')}</span>
        </Link>
      </div>

      <PageHeader
        title={`${displayCrop}${cycle.variety ? ` (${cycle.variety})` : ''}`}
        subtitle={[
          cycle.plot_name,
          `${cycle.area} ${cycle.plot_area_unit ?? 'guntha'}`,
          cycle.season_label,
          cycle.mode === 'orchard' ? t('cycles.modeOrchard') : t('cycles.modeBatch')
        ]
          .filter(Boolean)
          .join(' • ')}
        breadcrumbs={[
          { label: t('plots.title'), to: withSeason('/plots') },
          { label: cycle.plot_name ?? t('plots.title'), to: withSeason(`/plots/${cycle.plot_id}`) },
          { label: displayCrop }
        ]}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <UpdatingBadge
              isFetching={isFetching}
              isPaused={isPaused}
              isFetchedAfterMount={isFetchedAfterMount}
              isError={isError}
              dataUpdatedAt={dataUpdatedAt}
            />
            <Badge tone={statusTone}>
              {t(`cycles.status${cycle.status.charAt(0).toUpperCase()}${cycle.status.slice(1)}`)}
            </Badge>
            <Link to={withSeason(`/reports/cycles/${cycle.id}`)}>
              <Button variant="secondary" size="sm">
                {t('cyclePnl.title')}
              </Button>
            </Link>
            {canClose && cycle.status !== 'settled' ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setCloseDialogOpen(true)}
              >
                {t('cycles.closeCycle')}
              </Button>
            ) : null}
          </div>
        }
      />

      {closeBlockerMsg ? (
        <Card className="border-red-600/30 bg-red-50 text-red-600 text-sm font-medium">
          {closeBlockerMsg}
        </Card>
      ) : null}

      <Tabs
        items={tabs}
        value={effectiveTab}
        onChange={setActiveTab}
        ariaLabel={displayCrop}
      />

      {effectiveTab === 'overview' ? (
        <div className="space-y-6">
          <div
            className={`grid grid-cols-2 gap-4 ${
              cycle.has_partnership ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
            }`}
          >
            <StatCard
              label={t('cycleDetail.kpiExpense')}
              value={formatINR(cycle.summary.total_expense_paise)}
              icon={<ReceiptIndianRupee className="w-5 h-5" aria-hidden="true" />}
              tone="warning"
            />
            <StatCard
              label={t('cycleDetail.kpiRevenue')}
              value={formatINR(cycle.summary.total_revenue_paise)}
              icon={<TrendingUp className="w-5 h-5" aria-hidden="true" />}
              tone="success"
            />
            <StatCard
              label={t('cycleDetail.kpiNet')}
              value={formatINR(cycle.summary.net_paise)}
              icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
              tone={netTone}
            />
            <StatCard
              label={t('cycleDetail.kpiWorkerDays')}
              value={`${cycle.summary.worker_days} ${t('cycleDetail.daysUnit')}`}
              delta={
                cycle.summary.last_activity_date
                  ? `${t('cycleDetail.lastActivity')}: ${new Date(
                      cycle.summary.last_activity_date
                    ).toLocaleDateString('en-IN')}`
                  : t('cycleDetail.noActivityYet')
              }
              icon={<Calendar className="w-5 h-5" aria-hidden="true" />}
              tone="info"
            />
            {cycle.has_partnership ? (
              <StatCard
                label={t('cycleDetail.kpiPartners')}
                value={String(cycle.summary.partner_count)}
                icon={<Users className="w-5 h-5" aria-hidden="true" />}
                tone="neutral"
              />
            ) : null}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard title={t('cycleDetail.costBreakdownTitle')}>
              {cycle.cost_breakdown.length === 0 ? (
                <EmptyState
                  icon={<Coins className="w-6 h-6" aria-hidden="true" />}
                  title={t('cycleDetail.costBreakdownEmpty')}
                  hint={t('cycleDetail.recentActivityEmpty')}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <LazyChart heightClass="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={cycle.cost_breakdown}
                          dataKey="total_paise"
                          nameKey={isMarathi ? 'local_name' : 'category_name'}
                          innerRadius={52}
                          outerRadius={82}
                          paddingAngle={2}
                        >
                          {cycle.cost_breakdown.map((entry, idx) => (
                            <Cell
                              key={entry.category_id}
                              fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(val: unknown) => formatINR(Number(val) || 0)}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </LazyChart>

                  <div className="space-y-2.5">
                    {cycle.cost_breakdown.map((item, idx) => (
                      <div
                        key={item.category_id}
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                          />
                          <span className="truncate text-ink-700">
                            {isMarathi && item.local_name ? item.local_name : item.category_name}
                          </span>
                        </div>
                        <span className="font-semibold tabular-nums text-ink-900 shrink-0">
                          {formatINR(item.total_paise)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </SectionCard>

            <SectionCard title={t('cycleDetail.recentActivityTitle')}>
              {cycle.recent_activity.length === 0 ? (
                <EmptyState
                  icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
                  title={t('cycleDetail.recentActivityEmpty')}
                  hint={t('cycleDetail.costBreakdownEmpty')}
                />
              ) : (
                <div className="divide-y divide-sand-200">
                  {cycle.recent_activity.map((act) => (
                    <div
                      key={`${act.type}-${act.id}`}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink-900 truncate">
                          {act.title}
                        </div>
                        <div className="text-caption text-ink-500">
                          {new Date(act.date).toLocaleDateString('en-IN')}
                          {act.subtitle ? ` • ${act.subtitle}` : ''}
                        </div>
                      </div>
                      <div
                        className={`text-sm font-semibold tabular-nums shrink-0 ${
                          act.tone === 'sale' ? 'text-brand-700' : 'text-ink-900'
                        }`}
                      >
                        {act.tone === 'sale' ? '+' : ''}
                        {formatINR(act.amount_paise)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      ) : effectiveTab === 'expenses' ? (
        <CycleExpensesSection
          cycleId={cycle.id}
          hasPartnership={cycle.has_partnership}
          isSettled={cycle.status === 'settled'}
        />
      ) : effectiveTab === 'labour' ? (
        <SectionCard
          title={t('cycleDetail.tabs.labour')}
          action={
            <Link to={withSeason(`/attendance?cycleId=${cycle.id}`)}>
              <Button variant="primary" size="sm">
                {t('attendancePage.title')}
              </Button>
            </Link>
          }
        >
          <EmptyState
            icon={<Users className="w-6 h-6" aria-hidden="true" />}
            title={`${cycle.summary.worker_days} ${t('cycleDetail.daysUnit')}`}
            hint={t('attendancePage.subtitle')}
            action={
              <Link to={withSeason(`/attendance?cycleId=${cycle.id}`)}>
                <Button variant="secondary">{t('attendancePage.title')}</Button>
              </Link>
            }
          />
        </SectionCard>
      ) : effectiveTab === 'sales' ? (
        <CycleSalesTab
          cycleId={cycle.id}
          hasPartnership={cycle.has_partnership}
          isSettled={cycle.status === 'settled'}
        />
      ) : effectiveTab === 'partner' && cycle.has_partnership ? (
        <CyclePartnerTab cycleId={cycle.id} isSettled={cycle.status === 'settled'} />
      ) : effectiveTab === 'ledger' && cycle.has_partnership ? (
        <CycleLedgerTab cycleId={cycle.id} isSettled={cycle.status === 'settled'} />
      ) : (
        <SectionCard title={t(`cycleDetail.tabs.${effectiveTab}`)}>
          <EmptyState
            icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
            title={t('cycleDetail.placeholderTitle')}
            hint={t('cycleDetail.placeholderHint')}
          />
        </SectionCard>
      )}

      <ConfirmDialog
        open={closeDialogOpen}
        onClose={() => setCloseDialogOpen(false)}
        onConfirm={() => void handleCloseCycle()}
        title={t('cycles.closeConfirmTitle')}
        consequence={t('cycles.closeConfirmBody')}
        confirmLabel={t('cycles.closeCycle')}
        destructive
        requireTypedText={t('cycles.closeConfirmWord')}
        loading={closeCycle.isPending}
      />
    </div>
  );
}
