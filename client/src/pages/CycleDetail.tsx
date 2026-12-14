import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Coins,
  ReceiptIndianRupee,
  Sprout,
  Trash2,
  TrendingUp,
  Users,
  Wallet
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber } from '../lib/format';
import { pickLocalizedName } from '../lib/localizedNames';
import {
  useCloseCycle,
  useCycleDetail,
  useCycleYears,
  useDeleteCycle,
  useHarvestCycle
} from '../api/plotsAndCycles';
import { useAttendanceList } from '../api/workersAndAttendance';
import { CycleExpensesSection } from '../components/domain/CycleExpensesSection';
import { CycleHealthTab } from '../components/domain/CycleHealthTab';
import { CycleLedgerTab } from '../components/domain/CycleLedgerTab';
import { CyclePartnerTab } from '../components/domain/CyclePartnerTab';
import { CycleSalesTab } from '../components/domain/CycleSalesTab';
import { OrchardYearsTab } from '../components/domain/OrchardYearsTab';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SectionCard,
  Select,
  StatCard,
  Tabs,
  UpdatingBadge,
  notify,
  type TabItem
} from '../components/ui';
import { LazyChart } from '../components/ui/LazyChart';
import { enumLabel } from '../lib/enums';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const { withSeason } = useSeasonFilter();
  const canClose = useCapability('cycle.close');
  const canWriteCycle = useCapability('cycle.write');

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
  const deleteCycle = useDeleteCycle(id ?? '');
  const harvestCycle = useHarvestCycle(id ?? '');
  const isOrchard = cycle?.mode === 'orchard';
  const { data: orchardYears = [] } = useCycleYears(id, Boolean(isOrchard));

  const selectedCropYear = useMemo<number | null>(() => {
    if (!isOrchard) return null;
    const raw = searchParams.get('crop_year');
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) ? parsed : null;
  }, [isOrchard, searchParams]);

  const handleSelectCropYear = (year: number | null) => {
    const next = new URLSearchParams(searchParams);
    if (year === null) {
      next.delete('crop_year');
    } else {
      next.set('crop_year', String(year));
    }
    setSearchParams(next, { replace: true });
  };

  const [activeTab, setActiveTab] = useState('overview');
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [closeBlockerMsg, setCloseBlockerMsg] = useState('');

  const { data: orchardLabourRows = [], isLoading: orchardLabourLoading } = useAttendanceList({
    cycle_id: isOrchard && activeTab === 'labour' ? id : undefined,
    ...(isOrchard && selectedCropYear !== null ? { crop_year: selectedCropYear } : {})
  });

  const tabs = useMemo<TabItem[]>(() => {
    const base: TabItem[] = [{ value: 'overview', label: t('cycleDetail.tabs.overview') }];
    if (isOrchard) {
      base.push({ value: 'years', label: t('cycleDetail.tabs.years') });
    }
    base.push(
      { value: 'expenses', label: t('cycleDetail.tabs.expenses') },
      { value: 'labour', label: t('cycleDetail.tabs.labour') },
      { value: 'sales', label: t('cycleDetail.tabs.sales') },
      { value: 'health', label: t('cycleDetail.tabs.health') }
    );
    if (cycle?.has_partnership) {
      base.push(
        { value: 'partner', label: t('cycleDetail.tabs.partner') },
        { value: 'ledger', label: t('cycleDetail.tabs.ledger') }
      );
    }
    base.push({ value: 'documents', label: t('cycleDetail.tabs.documents') });
    return base;
  }, [cycle?.has_partnership, isOrchard, t]);

  const effectiveTab = useMemo(() => {
    if (!isOrchard && activeTab === 'years') {
      return 'overview';
    }
    if (!cycle?.has_partnership && (activeTab === 'partner' || activeTab === 'ledger')) {
      return 'overview';
    }
    return activeTab;
  }, [activeTab, cycle?.has_partnership, isOrchard]);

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

  const handleHarvestCycle = async () => {
    setCloseBlockerMsg('');
    try {
      await harvestCycle.mutateAsync();
      notify.success(t('cropHealth.harvestedMsg'));
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      setCloseBlockerMsg(msg);
      notify.error(msg);
    }
  };

  const handleDeleteCycle = async () => {
    try {
      await deleteCycle.mutateAsync('Owner cycle deletion confirmed');
      setDeleteDialogOpen(false);
      notify.success(t('cycles.deletedMsg'));
      navigate(withSeason('/crops'), { replace: true });
    } catch (err) {
      setDeleteDialogOpen(false);
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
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

  const displayCrop = pickLocalizedName(cycle.crop_names, i18n.language, cycle.crop_name);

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
          `${cycle.area} ${enumLabel(t, 'areaUnit', cycle.plot_area_unit ?? 'guntha')}`,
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
            {canWriteCycle && cycle.status === 'active' ? (
              <Button
                variant="secondary"
                size="sm"
                loading={harvestCycle.isPending}
                leftIcon={<Sprout className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void handleHarvestCycle()}
              >
                {t('cropHealth.markHarvestedBtn')}
              </Button>
            ) : null}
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
            {canWriteCycle && canClose && cycle.status !== 'settled' ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                onClick={() => setDeleteDialogOpen(true)}
              >
                {t('cycles.deleteCycle')}
              </Button>
            ) : null}
          </div>
        }
      />

      {cycle.yield_estimate?.status === 'ready' ? (
        <div
          data-testid="cycle-yield-header-line"
          className="rounded-lg border border-brand-200 bg-brand-50/70 px-3 py-2 text-sm text-ink-900 flex flex-wrap items-center gap-x-2 gap-y-0.5"
        >
          <Sprout className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
          <span className="font-semibold tabular-nums">
            {t('cycleDetail.yieldEstimateHeader', {
              low: formatNumber(cycle.yield_estimate.low_kg),
              high: formatNumber(cycle.yield_estimate.high_kg),
              lowQtl: formatNumber(cycle.yield_estimate.low_qtl, { maximumFractionDigits: 1 }),
              highQtl: formatNumber(cycle.yield_estimate.high_qtl, { maximumFractionDigits: 1 })
            })}
          </span>
          <span className="text-xs text-ink-600">
            —{' '}
            {cycle.yield_estimate.basis_line[
              i18n.language === 'mr' || i18n.language === 'hi' ? i18n.language : 'en'
            ] || cycle.yield_estimate.basis_line.en}
          </span>
        </div>
      ) : null}

      {closeBlockerMsg ? (
        <Card className="border-red-600/30 bg-red-50 text-red-600 text-sm font-medium">
          {closeBlockerMsg}
        </Card>
      ) : null}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="w-full max-w-full flex-1 min-w-0 overflow-x-hidden">
          <Tabs
            items={tabs}
            value={effectiveTab}
            onChange={setActiveTab}
            ariaLabel={displayCrop}
          />
        </div>
        {isOrchard ? (
          <div className="w-full sm:w-52 shrink-0">
            <Select
              label={t('orchard.cropYearSelectLabel')}
              value={selectedCropYear !== null ? String(selectedCropYear) : ''}
              onChange={(e) => {
                const v = e.target.value;
                handleSelectCropYear(v ? Number(v) : null);
              }}
              options={[
                { value: '', label: t('orchard.allYears') },
                ...orchardYears.map((yr) => ({
                  value: String(yr.crop_year),
                  label: `${t('orchard.yearPrefix')} ${yr.crop_year}`
                }))
              ]}
            />
          </div>
        ) : null}
      </div>

      {effectiveTab === 'overview' ? (
        <div className="space-y-6">
          {cycle.yield_estimate?.status === 'ready' ? (
            <SectionCard
              title={t('cycleDetail.yieldEstimateCardTitle')}
              action={
                <Badge tone={cycle.yield_estimate.source === 'own_history' ? 'success' : 'info'}>
                  {cycle.yield_estimate.source === 'own_history'
                    ? t('cycleDetail.yieldSourceHistory')
                    : t('cycleDetail.yieldSourceReference')}
                </Badge>
              }
            >
              <div data-testid="cycle-yield-card" className="space-y-3">
                <div className="grid grid-cols-3 gap-2 sm:gap-4">
                  <div className="rounded-xl bg-sand-50 border border-border p-3">
                    <div className="text-xs text-ink-600">{t('cycleDetail.yieldLow')} (-15%)</div>
                    <div className="text-base sm:text-lg font-bold text-ink-900 tabular-nums mt-0.5">
                      {formatNumber(cycle.yield_estimate.low_kg)} {t('cycleDetail.yieldUnitKg')}
                    </div>
                    <div className="text-xs text-ink-600 tabular-nums">
                      {formatNumber(cycle.yield_estimate.low_qtl, { maximumFractionDigits: 1 })}{' '}
                      {t('cycleDetail.yieldUnitQtl')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-brand-50/70 border border-brand-200 p-3">
                    <div className="text-xs font-medium text-brand-800">
                      {t('cycleDetail.yieldExpected')}
                    </div>
                    <div className="text-base sm:text-lg font-bold text-brand-900 tabular-nums mt-0.5">
                      {formatNumber(cycle.yield_estimate.expected_kg)} {t('cycleDetail.yieldUnitKg')}
                    </div>
                    <div className="text-xs text-brand-800 tabular-nums">
                      {formatNumber(cycle.yield_estimate.expected_qtl, {
                        maximumFractionDigits: 1
                      })}{' '}
                      {t('cycleDetail.yieldUnitQtl')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-sand-50 border border-border p-3">
                    <div className="text-xs text-ink-600">{t('cycleDetail.yieldHigh')} (+15%)</div>
                    <div className="text-base sm:text-lg font-bold text-ink-900 tabular-nums mt-0.5">
                      {formatNumber(cycle.yield_estimate.high_kg)} {t('cycleDetail.yieldUnitKg')}
                    </div>
                    <div className="text-xs text-ink-600 tabular-nums">
                      {formatNumber(cycle.yield_estimate.high_qtl, { maximumFractionDigits: 1 })}{' '}
                      {t('cycleDetail.yieldUnitQtl')}
                    </div>
                  </div>
                </div>
                <p
                  data-testid="cycle-yield-basis-line"
                  className="text-xs sm:text-sm text-ink-700 font-medium"
                >
                  {cycle.yield_estimate.basis_line[
                    i18n.language === 'mr' || i18n.language === 'hi' ? i18n.language : 'en'
                  ] || cycle.yield_estimate.basis_line.en}
                </p>
              </div>
            </SectionCard>
          ) : null}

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
              value={`${formatNumber(cycle.summary.worker_days)} ${t('cycleDetail.daysUnit')}`}
              delta={
                cycle.summary.last_activity_date
                  ? `${t('cycleDetail.lastActivity')}: ${formatDate(cycle.summary.last_activity_date)}`
                  : t('cycleDetail.noActivityYet')
              }
              icon={<Calendar className="w-5 h-5" aria-hidden="true" />}
              tone="info"
            />
            {cycle.has_partnership ? (
              <StatCard
                label={t('cycleDetail.kpiPartners')}
                value={formatNumber(cycle.summary.partner_count)}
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
                <div className="flex flex-col gap-5">
                  <div className="w-full max-w-[260px] mx-auto">
                    <LazyChart heightClass="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={cycle.cost_breakdown.map((c) => ({
                              ...c,
                              display_name: pickLocalizedName(c.names, i18n.language, c.category_name)
                            }))}
                            dataKey="total_paise"
                            nameKey="display_name"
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
                  </div>

                  <div className="space-y-2.5 w-full">
                    {cycle.cost_breakdown.map((item, idx) => (
                      <div
                        key={item.category_id}
                        className="flex items-start justify-between gap-3 text-sm"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 mt-1"
                            style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                          />
                          <span className="text-ink-700 leading-snug break-words">
                            {pickLocalizedName(item.names, i18n.language, item.category_name)}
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
                          {formatDate(act.date)}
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
      ) : effectiveTab === 'years' && isOrchard ? (
        <OrchardYearsTab
          cycleId={cycle.id}
          selectedYear={selectedCropYear}
          onSelectYear={handleSelectCropYear}
        />
      ) : effectiveTab === 'expenses' ? (
        <CycleExpensesSection
          cycleId={cycle.id}
          cropYear={isOrchard ? selectedCropYear : null}
          hasPartnership={cycle.has_partnership}
          isSettled={cycle.status === 'settled'}
        />
      ) : effectiveTab === 'labour' ? (
        <SectionCard
          title={
            isOrchard && selectedCropYear !== null
              ? `${t('cycleDetail.tabs.labour')} (${selectedCropYear})`
              : t('cycleDetail.tabs.labour')
          }
          action={
            <Link
              to={withSeason(
                `/attendance?cycleId=${cycle.id}${
                  isOrchard && selectedCropYear !== null ? `&crop_year=${selectedCropYear}` : ''
                }`
              )}
            >
              <Button variant="primary" size="sm">
                {t('attendancePage.title')}
              </Button>
            </Link>
          }
        >
          {isOrchard ? (
            orchardLabourLoading ? (
              <div className="h-32 rounded-card bg-sand-100 animate-pulse" />
            ) : orchardLabourRows.length === 0 ? (
              <EmptyState
                icon={<Users className="w-6 h-6" aria-hidden="true" />}
                title={t('orchard.noLabourInYear')}
                hint={t('attendancePage.subtitle')}
                action={
                  <Link
                    to={withSeason(
                      `/attendance?cycleId=${cycle.id}${
                        selectedCropYear !== null ? `&crop_year=${selectedCropYear}` : ''
                      }`
                    )}
                  >
                    <Button variant="secondary">{t('attendancePage.title')}</Button>
                  </Link>
                }
              />
            ) : (
              <div className="space-y-2.5">
                {orchardLabourRows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 py-2 border-b border-border/60 last:border-b-0 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink-900 truncate">
                        {row.worker_name ?? row.worker_id}
                      </div>
                      <div className="text-caption text-ink-500">
                        {formatDate(row.work_date, {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          timeZone: 'UTC'
                        })}{' '}
                        · {formatNumber(row.day_fraction)} {t('cycleDetail.daysUnit')}
                      </div>
                    </div>
                    <div className="font-semibold tabular-nums text-ink-900 shrink-0">
                      {formatINR(row.wage_paise + row.overtime_paise)}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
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
          )}
        </SectionCard>
      ) : effectiveTab === 'sales' ? (
        <CycleSalesTab
          cycleId={cycle.id}
          cropYear={isOrchard ? selectedCropYear : null}
          hasPartnership={cycle.has_partnership}
          isSettled={cycle.status === 'settled'}
        />
      ) : effectiveTab === 'health' ? (
        <CycleHealthTab
          cycleId={cycle.id}
          plotId={cycle.plot_id}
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
        consequence={t('cycles.closeConfirmBodyAmount', {
          amount: String(Math.round((cycle.summary.total_expense_paise ?? 0) / 100))
        })}
        confirmLabel={t('cycles.closeCycle')}
        destructive
        requireTypedText={String(Math.round((cycle.summary.total_expense_paise ?? 0) / 100))}
        loading={closeCycle.isPending}
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={() => void handleDeleteCycle()}
        title={t('cycles.deleteConfirmTitle')}
        consequence={t('cycles.deleteConfirmBody', {
          amount: String(Math.round((cycle.summary.total_expense_paise ?? 0) / 100))
        })}
        confirmLabel={t('cycles.deleteCycle')}
        destructive
        requireTypedText={String(Math.round((cycle.summary.total_expense_paise ?? 0) / 100))}
        loading={deleteCycle.isPending}
      />
    </div>
  );
}
