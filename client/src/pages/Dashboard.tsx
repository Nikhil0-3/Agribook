import React, { useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  Coins,
  MapPin,
  Plus,
  ReceiptIndianRupee,
  Scale,
  Sprout,
  TrendingUp,
  Users,
  Wallet
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthMeSummary, useDashboard } from '../api/dashboard';
import { useCycleSeasons, useCycles } from '../api/plotsAndCycles';
import { WeatherDashboardCard } from '../components/domain/WeatherDashboardCard';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionCard,
  Select,
  StatCard,
  UpdatingBadge
} from '../components/ui';
import { LazyChart } from '../components/ui/LazyChart';
import { useCapability } from '../hooks/useCapability';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';
import { useAuthStore } from '../stores/authStore';

const CHART_PALETTE = [
  'var(--color-brand)',
  'var(--color-amber)',
  'var(--color-blue)',
  'var(--color-brand-500)',
  'var(--color-muted)',
  'var(--color-danger)'
] as const;

function formatMonthLabel(ym: string): string {
  const [yearStr, monthStr] = ym.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return ym;
  }
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC'
  });
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isMarathi = i18n.language === 'mr';
  const currentUser = useAuthStore((s) => s.user);
  const canWriteCycle = useCapability('cycle.write');
  const { season, setSeason, withSeason } = useSeasonFilter();

  const {
    data: dashboard,
    isLoading: dashLoading,
    isFetching: dashFetching,
    isPaused: dashPaused,
    isFetchedAfterMount: dashFetched,
    isError: dashError,
    error: dashErrObj,
    dataUpdatedAt: dashUpdatedAt,
    refetch: refetchDash
  } = useDashboard(season);
  const {
    data: authMe,
    isLoading: meLoading,
    isError: meError,
    error: meErrObj,
    refetch: refetchMe
  } = useAuthMeSummary();
  const { data: seasonsList } = useCycleSeasons();
  const {
    data: cycles,
    isLoading: cyclesLoading,
    isError: cyclesError,
    refetch: refetchCycles
  } = useCycles(season);

  const seasonOptions = useMemo(() => {
    const distinct = new Set<string>(seasonsList ?? []);
    if (season !== 'all') {
      distinct.add(season);
    }
    return [
      { value: 'all', label: t('seasons.all') },
      ...Array.from(distinct).map((s) => ({
        value: s,
        label: t(`seasons.${s}`, { defaultValue: s })
      }))
    ];
  }, [seasonsList, season, t]);

  const monthlySeries = useMemo(
    () =>
      (dashboard?.monthly_spend ?? []).map((row) => ({
        monthLabel: formatMonthLabel(row.month),
        total_paise: row.total_paise
      })),
    [dashboard?.monthly_spend]
  );

  const categorySeries = useMemo(
    () =>
      (dashboard?.expense_by_category ?? []).map((item) => ({
        ...item,
        label: isMarathi && item.local_name ? item.local_name : item.category_name
      })),
    [dashboard?.expense_by_category, isMarathi]
  );

  if (dashLoading || meLoading) {
    return (
      <div className="space-y-6">
        <div className="h-12 w-64 rounded bg-sand-200 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx} className="h-28 animate-pulse bg-sand-100" />
          ))}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx} className="h-24 animate-pulse bg-sand-100" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="h-72 animate-pulse bg-sand-100" />
          <Card className="h-72 animate-pulse bg-sand-100" />
        </div>
      </div>
    );
  }

  if (dashError || meError || !dashboard || !authMe) {
    const errMsg =
      (dashErrObj instanceof Error && dashErrObj.message) ||
      (meErrObj instanceof Error && meErrObj.message) ||
      t('plots.loadError');

    return (
      <Card className="py-10 text-center space-y-3">
        <p className="text-sm text-red-600">{errMsg}</p>
        <Button
          variant="secondary"
          onClick={() => {
            void refetchDash();
            void refetchMe();
          }}
        >
          {t('common.retry')}
        </Button>
      </Card>
    );
  }

  const { summary, onboarding } = dashboard;
  const showFirstRun = currentUser?.role === 'owner' && !onboarding.completed;
  const onboardingSteps = [
    {
      key: 'plot',
      done: onboarding.has_plot,
      title: t('dashboardPage.onboardingStep1Title'),
      hint: t('dashboardPage.onboardingStep1Hint'),
      to: withSeason('/plots')
    },
    {
      key: 'cycle',
      done: onboarding.has_cycle,
      title: t('dashboardPage.onboardingStep2Title'),
      hint: t('dashboardPage.onboardingStep2Hint'),
      to: withSeason('/cycles/new')
    },
    {
      key: 'expense',
      done: onboarding.has_expense,
      title: t('dashboardPage.onboardingStep3Title'),
      hint: t('dashboardPage.onboardingStep3Hint'),
      to: withSeason('/expenses')
    }
  ];
  const pendingCount = authMe.pending_requests_count;
  const netTone =
    summary.net_profit_paise > 0
      ? ('success' as const)
      : summary.net_profit_paise < 0
        ? ('danger' as const)
        : ('neutral' as const);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dashboardPage.title')}
        subtitle={t('dashboardPage.subtitle')}
        action={
          <div className="flex flex-wrap items-end gap-3">
            <UpdatingBadge
              isFetching={dashFetching}
              isPaused={dashPaused}
              isFetchedAfterMount={dashFetched}
              isError={dashError}
              dataUpdatedAt={dashUpdatedAt}
            />
            <div className="min-w-[180px]">
              <Select
                label={t('dashboardPage.seasonFilterLabel')}
                value={season}
                onChange={(e) => setSeason(e.target.value)}
                options={seasonOptions}
              />
            </div>
            {canWriteCycle ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => navigate(withSeason('/cycles/new'))}
              >
                {t('plots.addCycle')}
              </Button>
            ) : null}
          </div>
        }
      />

      <WeatherDashboardCard />

      {showFirstRun ? (
        <SectionCard
          title={t('dashboardPage.onboardingTitle')}
          subtitle={t('dashboardPage.onboardingSubtitle')}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {onboardingSteps.map((step) => (
              <Link
                key={step.key}
                to={step.to}
                className={`block rounded-card border p-4 transition-colors min-h-[44px] ${
                  step.done
                    ? 'border-brand-600/30 bg-brand-50/70'
                    : 'border-sand-200 bg-white hover:border-brand-500'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {step.done ? (
                    <CheckCircle2
                      className="w-5 h-5 text-brand-700 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="w-5 h-5 text-ink-400 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-semibold ${
                        step.done ? 'line-through text-ink-500' : 'text-ink-900'
                      }`}
                    >
                      {step.title}
                    </div>
                    <div className="text-caption text-ink-500 mt-0.5">{step.hint}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-ink-400 mt-0.5 shrink-0" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {/* Header Row: Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label={t('dashboardPage.kpiExpenses')}
          value={formatINR(summary.total_expenses_paise)}
          icon={<ReceiptIndianRupee className="w-5 h-5" aria-hidden="true" />}
          tone="warning"
        />
        <StatCard
          label={t('dashboardPage.kpiRevenue')}
          value={formatINR(summary.total_revenue_paise)}
          icon={<Coins className="w-5 h-5" aria-hidden="true" />}
          tone="info"
        />
        <StatCard
          label={t('dashboardPage.kpiProfit')}
          value={formatINR(summary.net_profit_paise)}
          icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
          tone={netTone}
        />
        <StatCard
          label={t('dashboardPage.kpiCostPerKg')}
          value={summary.cost_per_kg_paise !== null ? formatINR(summary.cost_per_kg_paise) : '—'}
          delta={
            summary.total_harvest_kg > 0
              ? t('dashboardPage.harvestVolume', {
                  kg: summary.total_harvest_kg.toLocaleString('en-IN')
                })
              : t('dashboardPage.noHarvestYet')
          }
          icon={<Scale className="w-5 h-5" aria-hidden="true" />}
          tone="neutral"
        />
      </div>

      {/* Second Row: Farm Operational Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label={t('dashboardPage.kpiPlots')}
          value={String(summary.total_plots)}
          icon={<MapPin className="w-5 h-5" aria-hidden="true" />}
          tone="neutral"
        />
        <StatCard
          label={t('dashboardPage.kpiActiveCycles')}
          value={String(summary.active_crops)}
          icon={<Sprout className="w-5 h-5" aria-hidden="true" />}
          tone="success"
        />
        <StatCard
          label={t('dashboardPage.kpiWorkers')}
          value={String(summary.total_workers)}
          icon={<Users className="w-5 h-5" aria-hidden="true" />}
          tone="info"
        />
        <StatCard
          label={t('dashboardPage.kpiPendingApprovals')}
          value={String(pendingCount)}
          icon={<Clock className="w-5 h-5" aria-hidden="true" />}
          tone={pendingCount > 0 ? 'warning' : 'neutral'}
        />
      </div>

      {/* Pending Approvals Card (reading pending_requests_count from /auth/me) */}
      <Link
        to={withSeason('/requests')}
        className="block rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      >
        <Card
          className={
            pendingCount > 0
              ? 'p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-amber-600/30 bg-amber-50/70 hover:border-amber-600 transition-colors'
              : 'p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:border-brand-500 transition-colors'
          }
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={
                pendingCount > 0
                  ? 'w-10 h-10 rounded-chip bg-amber-50 border border-amber-600/20 text-amber-600 flex items-center justify-center shrink-0'
                  : 'w-10 h-10 rounded-chip bg-sand-100 text-ink-500 flex items-center justify-center shrink-0'
              }
            >
              <Clock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-ink-900">
                {pendingCount > 0
                  ? t('dashboardPage.pendingCardTitle', { count: pendingCount })
                  : t('dashboardPage.pendingCardEmpty')}
              </div>
              <div className="text-caption text-ink-500">{t('dashboardPage.pendingCardHint')}</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 shrink-0 min-h-[44px]">
            <span>{t('dashboardPage.reviewRequestsBtn')}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </span>
        </Card>
      </Link>

      {/* Two Lazy-Rendered Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard title={t('dashboardPage.costBreakdownTitle')}>
          {categorySeries.length === 0 ? (
            <EmptyState
              icon={<Coins className="w-6 h-6" aria-hidden="true" />}
              title={t('dashboardPage.costBreakdownEmpty')}
              hint={t('dashboardPage.costBreakdownEmptyHint')}
            />
          ) : (
            <div className="flex flex-col gap-5">
              <div className="w-full max-w-[260px] mx-auto">
                <LazyChart heightClass="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categorySeries}
                        dataKey="total_paise"
                        nameKey="label"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={2}
                      >
                        {categorySeries.map((entry, idx) => (
                          <Cell
                            key={entry.category_id ?? `cat-${idx}`}
                            fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: unknown) => formatINR(Number(val))} />
                    </PieChart>
                  </ResponsiveContainer>
                </LazyChart>
              </div>

              <div className="space-y-2.5 w-full">
                {categorySeries.map((item, idx) => (
                  <div
                    key={item.category_id ?? `legend-${idx}`}
                    className="flex items-start justify-between gap-3 text-sm"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 mt-1"
                        style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                      />
                      <span className="text-ink-700 leading-snug break-words">{item.label}</span>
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

        <SectionCard title={t('dashboardPage.monthlySpendTitle')}>
          {monthlySeries.length === 0 ? (
            <EmptyState
              icon={<TrendingUp className="w-6 h-6" aria-hidden="true" />}
              title={t('dashboardPage.monthlySpendEmpty')}
              hint={t('dashboardPage.monthlySpendEmptyHint')}
            />
          ) : (
            <LazyChart heightClass="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlySeries} margin={{ top: 12, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 12 }} />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    tickFormatter={(val: unknown) => formatINR(Number(val))}
                    width={84}
                  />
                  <Tooltip formatter={(val: unknown) => formatINR(Number(val))} />
                  <Line
                    type="monotone"
                    dataKey="total_paise"
                    name={t('dashboardPage.kpiExpenses')}
                    stroke="var(--color-brand)"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </LazyChart>
          )}
        </SectionCard>
      </div>

      {/* Crop Cycles List + Empty State */}
      <SectionCard title={t('dashboardPage.cyclesSectionTitle')}>
        {cyclesLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2].map((idx) => (
              <Card key={idx} className="h-32 animate-pulse bg-sand-100" />
            ))}
          </div>
        ) : cyclesError ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-red-600">{t('plots.loadError')}</p>
            <Button variant="secondary" onClick={() => void refetchCycles()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : !cycles || cycles.length === 0 ? (
          <EmptyState
            icon={<Sprout className="w-6 h-6" aria-hidden="true" />}
            title={
              season !== 'all'
                ? t('dashboardPage.emptySeasonTitle')
                : t('dashboardPage.emptyFarmTitle')
            }
            hint={
              season !== 'all'
                ? t('dashboardPage.emptySeasonHint')
                : t('dashboardPage.emptyFarmHint')
            }
            action={
              season !== 'all' ? (
                <Button variant="secondary" onClick={() => setSeason('all')}>
                  {t('seasons.all')}
                </Button>
              ) : canWriteCycle ? (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={() =>
                    navigate(summary.total_plots === 0 ? '/plots' : withSeason('/cycles/new'))
                  }
                >
                  {summary.total_plots === 0
                    ? t('dashboardPage.addPlotFirstBtn')
                    : t('plots.addCycle')}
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
                      <h3 className="text-base font-semibold text-ink-900 truncate">
                        {cycle.crop_name}
                      </h3>
                      <p className="text-caption text-ink-500 truncate">
                        {[cycle.plot_name, cycle.season_label].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                    <Badge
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
      </SectionCard>
    </div>
  );
}
