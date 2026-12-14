import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  Coins,
  MapPin,
  MessageSquare,
  Plus,
  ReceiptIndianRupee,
  Scale,
  ShieldAlert,
  Sprout,
  Store,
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
import { pickLocalizedName } from '../lib/localizedNames';
import { useAuthMeSummary, useDashboard } from '../api/dashboard';
import { useCycleSeasons, useCycles } from '../api/plotsAndCycles';
import { AssistantSheet } from '../components/domain/AssistantSheet';
import { ExpenseEntrySheet } from '../components/domain/ExpenseEntrySheet';
import { SaleEntrySheet } from '../components/domain/SaleEntrySheet';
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
import { formatNumber, getDateLocale, toLocaleDigits } from '../lib/format';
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
  const raw = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(
    getDateLocale(),
    {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC'
    }
  );
  return toLocaleDigits(raw);
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const assistantEnabled = useAuthStore((s) => s.assistantEnabled);
  const canShowAssistant =
    assistantEnabled && (currentUser?.role === 'owner' || currentUser?.role === 'partner');
  const canWriteCycle = useCapability('cycle.write');
  const canWriteExpense = useCapability('expense.write');
  const canWriteSale = useCapability('sale.write');
  const { season, setSeason, withSeason } = useSeasonFilter();

  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [saleSheetOpen, setSaleSheetOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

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
        label: pickLocalizedName(item.names, i18n.language, item.category_name)
      })),
    [dashboard?.expense_by_category, i18n.language]
  );

  if (dashLoading || meLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-56 rounded bg-sand-200 animate-pulse" />
        <div className="h-12 rounded-card bg-sand-100 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx} className="h-16 animate-pulse bg-sand-100" />
          ))}
        </div>
        <Card className="h-28 animate-pulse bg-sand-100" />
        <Card className="h-28 animate-pulse bg-sand-100" />
        <Card className="h-28 animate-pulse bg-sand-100" />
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

  const { summary, onboarding, obligations, featured_cycle: featuredCycle, attention } = dashboard;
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

  const pendingCount = Math.max(authMe.pending_requests_count, attention.pending_requests_count);
  const draftAttendanceCount = attention.draft_attendance_count;
  const unusualExpensesCount = attention.unusual_expenses_count ?? 0;
  const phiBlocks = attention.phi_blocks;
  const noPricesSynced = attention.market_status.no_prices_synced_today;

  // Answer 1: What do I owe, or what is owed to me?
  let oweFigurePaise = 0;
  let oweHeadlineSentence = t('dashboardPage.allSettledSentence');
  let oweToneClass = 'text-brand-800';
  let oweTargetRoute = withSeason('/reports');

  if (obligations.has_partnership) {
    const partnerBal = obligations.partner_balance_paise;
    const partnerName = obligations.primary_partner_name ?? t('dashboardPage.partnerFallback');
    if (obligations.primary_cycle_id) {
      oweTargetRoute = withSeason(`/cycles/${obligations.primary_cycle_id}`);
    }
    if (partnerBal > 0) {
      oweFigurePaise = partnerBal;
      oweHeadlineSentence = t('dashboardPage.youOwePartnerSentence', {
        partner: partnerName,
        amount: formatINR(partnerBal)
      });
      oweToneClass = 'text-amber-600';
    } else if (partnerBal < 0) {
      oweFigurePaise = Math.abs(partnerBal);
      oweHeadlineSentence = t('dashboardPage.partnerOwesYouSentence', {
        partner: partnerName,
        amount: formatINR(oweFigurePaise)
      });
      oweToneClass = 'text-brand-800';
    } else if (obligations.receivables_paise > 0) {
      oweFigurePaise = obligations.receivables_paise;
      oweHeadlineSentence = t('dashboardPage.buyersOweYouSentence', {
        amount: formatINR(oweFigurePaise)
      });
      oweTargetRoute = '/receivables';
      oweToneClass = 'text-brand-800';
    } else if (obligations.workers_due_paise > 0) {
      oweFigurePaise = obligations.workers_due_paise;
      oweHeadlineSentence = t('dashboardPage.youOweWorkersSentence', {
        amount: formatINR(oweFigurePaise)
      });
      oweTargetRoute = '/payments';
      oweToneClass = 'text-amber-600';
    } else {
      oweFigurePaise = 0;
      oweHeadlineSentence = t('dashboardPage.partnerSettledSentence', { partner: partnerName });
      oweToneClass = 'text-brand-800';
    }
  } else {
    // Farmer-only farm (no partnerships - hide partner controls per Domain Rule 9)
    const netFarmerBalance = obligations.receivables_paise - obligations.workers_due_paise;
    if (obligations.receivables_paise > 0 && obligations.workers_due_paise === 0) {
      oweFigurePaise = obligations.receivables_paise;
      oweHeadlineSentence = t('dashboardPage.buyersOweYouSentence', {
        amount: formatINR(oweFigurePaise)
      });
      oweTargetRoute = '/receivables';
      oweToneClass = 'text-brand-800';
    } else if (obligations.workers_due_paise > 0 && obligations.receivables_paise === 0) {
      oweFigurePaise = obligations.workers_due_paise;
      oweHeadlineSentence = t('dashboardPage.youOweWorkersSentence', {
        amount: formatINR(oweFigurePaise)
      });
      oweTargetRoute = '/payments';
      oweToneClass = 'text-amber-600';
    } else if (obligations.receivables_paise > 0 || obligations.workers_due_paise > 0) {
      oweFigurePaise = Math.abs(netFarmerBalance);
      oweHeadlineSentence =
        netFarmerBalance >= 0
          ? t('dashboardPage.netOwedToYouSentence', { amount: formatINR(oweFigurePaise) })
          : t('dashboardPage.netYouOweSentence', { amount: formatINR(oweFigurePaise) });
      oweTargetRoute = netFarmerBalance >= 0 ? '/receivables' : '/payments';
      oweToneClass = netFarmerBalance >= 0 ? 'text-brand-800' : 'text-amber-600';
    } else {
      oweFigurePaise = 0;
      oweHeadlineSentence = t('dashboardPage.allSettledSentence');
      oweToneClass = 'text-brand-800';
    }
  }

  // Answer 3: Attention items list
  const attentionItems: Array<{
    key: string;
    tone: 'warning' | 'danger' | 'info';
    label: string;
    detail: string;
    to: string;
  }> = [];

  if (pendingCount > 0) {
    attentionItems.push({
      key: 'pending-requests',
      tone: 'warning',
      label: t('dashboardPage.pendingCardTitle', { count: pendingCount }),
      detail: t('dashboardPage.reviewRequestsBtn'),
      to: withSeason('/requests')
    });
  }

  if (draftAttendanceCount > 0) {
    attentionItems.push({
      key: 'draft-attendance',
      tone: 'warning',
      label: t('dashboardPage.draftAttendanceTitle', { count: draftAttendanceCount }),
      detail: t('dashboardPage.reviewAttendanceBtn'),
      to: withSeason('/attendance')
    });
  }

  if (unusualExpensesCount > 0) {
    attentionItems.push({
      key: 'unusual-expenses',
      tone: 'warning',
      label:
        unusualExpensesCount === 1
          ? t('dashboardPage.unusualExpensesTitleSingle')
          : t('dashboardPage.unusualExpensesTitle', { count: unusualExpensesCount }),
      detail: t('dashboardPage.unusualExpensesAction'),
      to: withSeason('/expenses')
    });
  }

  for (const phi of phiBlocks) {
    attentionItems.push({
      key: `phi-${phi.cycle_id}`,
      tone: 'danger',
      label: t('dashboardPage.phiBlockedItemTitle', {
        crop: pickLocalizedName(phi.crop_names, i18n.language, phi.crop_name),
        date: phi.safe_harvest_date
      }),
      detail: t('dashboardPage.phiBlockedItemHint', {
        chemical: phi.chemical_name,
        days: formatNumber(phi.days_remaining)
      }),
      to: withSeason(`/cycles/${phi.cycle_id}`)
    });
  }

  if (noPricesSynced) {
    attentionItems.push({
      key: 'market-sync',
      tone: 'info',
      label: attention.market_status.latest_arrival_date
        ? t('dashboardPage.noFreshPricesTodayTitle')
        : t('dashboardPage.noPricesSyncedYetTitle'),
      detail: t('dashboardPage.checkPricesAction'),
      to: '/market'
    });
  }

  const quickActions = [
    {
      key: 'expense',
      label: t('dashboardPage.quickAddExpense'),
      icon: ReceiptIndianRupee,
      onClick: () => {
        if (canWriteExpense) {
          setExpenseSheetOpen(true);
        } else {
          navigate(withSeason('/expenses'));
        }
      }
    },
    {
      key: 'sale',
      label: t('dashboardPage.quickRecordSale'),
      icon: Coins,
      onClick: () => {
        if (canWriteSale) {
          setSaleSheetOpen(true);
        } else {
          navigate('/sales');
        }
      }
    },
    {
      key: 'attendance',
      label: t('dashboardPage.quickMarkAttendance'),
      icon: Users,
      onClick: () => navigate(withSeason('/attendance'))
    },
    {
      key: 'prices',
      label: t('dashboardPage.quickCheckPrices'),
      icon: Store,
      onClick: () => navigate('/market')
    }
  ] as const;

  const netTone =
    summary.net_profit_paise > 0
      ? ('success' as const)
      : summary.net_profit_paise < 0
        ? ('danger' as const)
        : ('neutral' as const);

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={t('dashboardPage.title')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <UpdatingBadge
              isFetching={dashFetching}
              isPaused={dashPaused}
              isFetchedAfterMount={dashFetched}
              isError={dashError}
              dataUpdatedAt={dashUpdatedAt}
            />
            <div className="min-w-[140px]">
              <Select
                label={t('dashboardPage.seasonFilterLabel')}
                value={season}
                onChange={(e) => setSeason(e.target.value)}
                options={seasonOptions}
              />
            </div>
            {canShowAssistant ? (
              <Button
                variant="secondary"
                size="sm"
                data-testid="dashboard-ask-btn"
                leftIcon={<MessageSquare className="w-4 h-4 text-brand-700" aria-hidden="true" />}
                onClick={() => setAssistantOpen(true)}
              >
                {t('assistant.askButton')}
              </Button>
            ) : null}
            {canWriteCycle ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => navigate(withSeason('/cycles/new'))}
              >
                {t('plots.addCycle')}
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Compact single-line weather strip for the default place */}
      <WeatherDashboardCard compact />

      {/* Quick Actions row (4 large >=44px cards, visible without scrolling at 360px) */}
      <section aria-label={t('dashboardPage.quickActionsTitle')} data-testid="quick-actions-row">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.key}
                type="button"
                onClick={act.onClick}
                className="min-w-0 w-full rounded-card border border-sand-200 bg-surface shadow-soft hover:border-brand-600/50 hover:bg-brand-50/30 active:bg-brand-50/60 p-3 min-h-[64px] flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <div className="w-9 h-9 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                  <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                </div>
                <span className="min-w-0 w-full text-sm font-semibold text-ink-900 leading-snug break-words">
                  {act.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* First-screen Three Core Questions (in strict order) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. What do I owe, or what is owed to me? */}
        <Link
          to={oweTargetRoute}
          data-testid="home-q1-obligations"
          className="block rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          <Card variant="elevated" interactive className="h-full p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                {t('dashboardPage.q1Title')}
              </span>
              <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>

            <div className={`text-[28px] sm:text-[32px] leading-tight font-bold tracking-[-0.015em] tabular-nums ${oweToneClass}`}>
              {formatINR(oweFigurePaise)}
            </div>

            <p className="text-sm font-medium text-ink-800 break-words">{oweHeadlineSentence}</p>

            {obligations.receivables_paise > 0 || obligations.workers_due_paise > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1 text-xs text-ink-700">
                {obligations.receivables_paise > 0 ? (
                  <span className="rounded-chip bg-brand-50 border border-brand-100 px-2.5 py-0.5 font-semibold text-brand-800 tabular-nums">
                    {t('dashboardPage.receivablesBadge', {
                      amount: formatINR(obligations.receivables_paise)
                    })}
                  </span>
                ) : null}
                {obligations.workers_due_paise > 0 ? (
                  <span className="rounded-chip bg-amber-50 border border-amber-600/20 px-2.5 py-0.5 font-semibold text-amber-600 tabular-nums">
                    {t('dashboardPage.workersDueBadge', {
                      amount: formatINR(obligations.workers_due_paise)
                    })}
                  </span>
                ) : null}
              </div>
            ) : null}
          </Card>
        </Link>

        {/* 2. Did I make money on this crop? */}
        <Link
          to={
            featuredCycle
              ? withSeason(`/cycles/${featuredCycle.id}`)
              : summary.total_plots === 0
                ? '/plots'
                : withSeason('/cycles/new')
          }
          data-testid="home-q2-crop-profit"
          className="block rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          <Card variant="elevated" interactive className="h-full p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                {t('dashboardPage.q2Title')}
              </span>
              <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                <Sprout className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>

            {featuredCycle ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-base text-ink-900 break-words">
                    {pickLocalizedName(
                      featuredCycle.crop_names,
                      i18n.language,
                      featuredCycle.crop_name
                    )}
                    {featuredCycle.plot_name ? (
                      <span className="font-normal text-sm text-ink-500">
                        {' '}
                        • {featuredCycle.plot_name}
                      </span>
                    ) : null}
                  </div>
                  <Badge
                    tone={
                      featuredCycle.status === 'active'
                        ? 'success'
                        : featuredCycle.status === 'harvested'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {t(
                      `cycles.status${featuredCycle.status.charAt(0).toUpperCase()}${featuredCycle.status.slice(1)}`
                    )}
                  </Badge>
                </div>

                <div
                  className={`text-[28px] sm:text-[32px] leading-tight font-bold tracking-[-0.015em] tabular-nums ${
                    featuredCycle.profit_paise >= 0 ? 'text-brand-800' : 'text-red-600'
                  }`}
                >
                  {formatINR(featuredCycle.profit_paise)}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-700">
                  <span className="font-semibold tabular-nums">
                    {featuredCycle.cost_per_kg_paise !== null
                      ? t('dashboardPage.costPerKgSummary', {
                          rate: formatINR(featuredCycle.cost_per_kg_paise),
                          kg: formatNumber(featuredCycle.harvest_kg)
                        })
                      : t('dashboardPage.spentWithoutHarvest', {
                          spent: formatINR(featuredCycle.expense_paise)
                        })}
                  </span>
                </div>
              </>
            ) : (
              <div className="space-y-1.5 pt-1">
                <div className="text-base font-bold text-ink-900">
                  {t('dashboardPage.emptyFarmTitle')}
                </div>
                <p className="text-xs text-ink-600">{t('dashboardPage.emptyFarmHint')}</p>
              </div>
            )}
          </Card>
        </Link>

        {/* 3. What needs my attention today? */}
        <Card
          data-testid="home-q3-attention"
          variant="elevated"
          className="h-full p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              {t('dashboardPage.q3Title')}
            </span>
            {attentionItems.length > 0 ? (
              <span className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              </span>
            ) : (
              <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </span>
            )}
          </div>

          {attentionItems.length === 0 ? (
            <div className="rounded-xl bg-brand-50/70 border border-brand-100 p-3 flex items-center gap-2.5 text-sm font-medium text-brand-800">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('dashboardPage.allCaughtUp')}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {attentionItems.map((item) => (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`block rounded-xl border px-3 py-2.5 min-h-[44px] transition-colors ${
                    item.tone === 'danger'
                      ? 'border-red-600/30 bg-red-50/70 hover:border-red-600'
                      : item.tone === 'warning'
                        ? 'border-amber-600/30 bg-amber-50/70 hover:border-amber-600'
                        : 'border-blue-600/30 bg-blue-50/70 hover:border-blue-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink-900 break-words">{item.label}</div>
                      <div className="text-[11px] text-ink-700 break-words">{item.detail}</div>
                    </div>
                    {item.tone === 'danger' ? (
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                    ) : item.tone === 'warning' ? (
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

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

      {/* Farm Financial Totals & Operational Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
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
          value={
            summary.cost_per_kg_paise !== null
              ? formatINR(summary.cost_per_kg_paise)
              : formatINR(0)
          }
          delta={
            summary.total_harvest_kg > 0
              ? t('dashboardPage.harvestVolume', {
                  kg: formatNumber(summary.total_harvest_kg)
                })
              : t('dashboardPage.noHarvestYet')
          }
          icon={<Scale className="w-5 h-5" aria-hidden="true" />}
          tone="neutral"
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={t('dashboardPage.kpiPlots')}
          value={formatNumber(summary.total_plots)}
          icon={<MapPin className="w-5 h-5" aria-hidden="true" />}
          tone="neutral"
        />
        <StatCard
          label={t('dashboardPage.kpiActiveCycles')}
          value={formatNumber(summary.active_crops)}
          icon={<Sprout className="w-5 h-5" aria-hidden="true" />}
          tone="success"
        />
        <StatCard
          label={t('dashboardPage.kpiWorkers')}
          value={formatNumber(summary.total_workers)}
          icon={<Users className="w-5 h-5" aria-hidden="true" />}
          tone="info"
        />
        <StatCard
          label={t('dashboardPage.kpiPendingApprovals')}
          value={formatNumber(pendingCount)}
          icon={<Clock className="w-5 h-5" aria-hidden="true" />}
          tone={pendingCount > 0 ? 'warning' : 'neutral'}
        />
      </div>

      {/* Two Lazy-Rendered Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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

              <div className="divide-y divide-sand-200 w-full">
                {categorySeries.map((item, idx) => {
                  const totalCatPaise = categorySeries.reduce((sum, c) => sum + c.total_paise, 0);
                  const pct =
                    totalCatPaise > 0 ? Math.round((item.total_paise / totalCatPaise) * 100) : 0;
                  return (
                    <div
                      key={item.category_id ?? `legend-${idx}`}
                      className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0 text-sm"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                        />
                        <span className="text-ink-700 leading-snug break-words">{item.label}</span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                        <span className="text-xs font-medium text-ink-500">{pct}%</span>
                        <span className="font-semibold text-ink-900">
                          {formatINR(item.total_paise)}
                        </span>
                      </div>
                    </div>
                  );
                })}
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
                  interactive
                  onClick={() => navigate(withSeason(`/cycles/${cycle.id}`))}
                  className="space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-ink-900 break-words line-clamp-2">
                        {pickLocalizedName(cycle.crop_names, i18n.language, cycle.crop_name)}
                      </h3>
                      <p className="text-caption text-ink-500 break-words">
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

      {canWriteExpense && expenseSheetOpen ? (
        <ExpenseEntrySheet
          open={expenseSheetOpen}
          onClose={() => setExpenseSheetOpen(false)}
          lockedCycleId={featuredCycle?.id}
        />
      ) : null}

      {canWriteSale && saleSheetOpen ? (
        <SaleEntrySheet
          open={saleSheetOpen}
          onClose={() => setSaleSheetOpen(false)}
          lockedCycleId={featuredCycle?.id}
        />
      ) : null}
      {canShowAssistant ? (
        <AssistantSheet open={assistantOpen} onClose={() => setAssistantOpen(false)} />
      ) : null}
    </div>
  );
}
