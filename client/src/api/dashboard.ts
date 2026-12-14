import { useQuery } from '@tanstack/react-query';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export interface DashboardSummary {
  total_plots: number;
  total_cycles: number;
  active_crops: number;
  total_workers: number;
  total_expenses_paise: number;
  total_revenue_paise: number;
  net_profit_paise: number;
  total_harvest_kg: number;
  cost_per_kg_paise: number | null;
}

export interface DashboardCategorySpend {
  category_id: string | null;
  category_name: string;
  names: LocalizedNamesMap | null;
  total_paise: number;
}

export interface DashboardMonthlySpend {
  month: string;
  total_paise: number;
}

export interface DashboardPartnerBalanceItem {
  partnership_id: string;
  cycle_id: string;
  crop_name: string;
  partner_name: string;
  balance_paise: number;
}

export interface DashboardObligations {
  has_partnership: boolean;
  partner_balance_paise: number;
  partner_count: number;
  primary_partner_name: string | null;
  primary_cycle_id: string | null;
  primary_partnership_id: string | null;
  receivables_paise: number;
  workers_due_paise: number;
  partners: DashboardPartnerBalanceItem[];
}

export interface DashboardFeaturedCycle {
  id: string;
  crop_name: string;
  crop_names?: LocalizedNamesMap | null;
  plot_name: string | null;
  season_label: string;
  status: string;
  expense_paise: number;
  revenue_paise: number;
  profit_paise: number;
  harvest_kg: number;
  cost_per_kg_paise: number | null;
}

export interface DashboardPhiBlockItem {
  cycle_id: string;
  crop_name: string;
  crop_names?: LocalizedNamesMap | null;
  chemical_name: string;
  safe_harvest_date: string;
  days_remaining: number;
}

export interface DashboardAttention {
  pending_requests_count: number;
  draft_attendance_count: number;
  unusual_expenses_count: number;
  phi_blocks: DashboardPhiBlockItem[];
  market_status: {
    is_configured: boolean;
    latest_run_status: string | null;
    last_sync_at: string | null;
    latest_arrival_date: string | null;
    no_prices_synced_today: boolean;
  };
}

export interface DashboardData {
  season: string;
  onboarding: {
    plots_count: number;
    cycles_count: number;
    expenses_count: number;
    has_plot: boolean;
    has_cycle: boolean;
    has_expense: boolean;
    completed: boolean;
  };
  obligations: DashboardObligations;
  featured_cycle: DashboardFeaturedCycle | null;
  attention: DashboardAttention;
  summary: DashboardSummary;
  expense_by_category: DashboardCategorySpend[];
  monthly_spend: DashboardMonthlySpend[];
}

export interface AuthMeSummary {
  pending_requests_count: number;
}

function assertFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Dashboard response missing numeric field "${field}"`);
  }
  return value;
}

function validateDashboardPayload(raw: unknown): DashboardData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dashboard response is missing payload');
  }
  const obj = raw as Record<string, unknown>;
  const rawSummary = obj.summary;
  if (!rawSummary || typeof rawSummary !== 'object') {
    throw new Error('Dashboard response missing "summary"');
  }
  const s = rawSummary as Record<string, unknown>;

  const costPerKgRaw = s.cost_per_kg_paise;
  if (costPerKgRaw !== null && (typeof costPerKgRaw !== 'number' || !Number.isFinite(costPerKgRaw))) {
    throw new Error('Dashboard response missing valid "summary.cost_per_kg_paise"');
  }

  if (!Array.isArray(obj.expense_by_category)) {
    throw new Error('Dashboard response missing "expense_by_category"');
  }
  if (!Array.isArray(obj.monthly_spend)) {
    throw new Error('Dashboard response missing "monthly_spend"');
  }

  const expenseByCategory: DashboardCategorySpend[] = obj.expense_by_category.map((row, idx) => {
    const r = row as Record<string, unknown>;
    return {
      category_id: r.category_id === null ? null : String(r.category_id ?? ''),
      category_name: typeof r.category_name === 'string' ? r.category_name : 'Other',
      names:
        r.names && typeof r.names === 'object'
          ? (r.names as LocalizedNamesMap)
          : { en: typeof r.category_name === 'string' ? r.category_name : 'Other', mr: '', hi: '' },
      total_paise: assertFiniteNumber(r.total_paise, `expense_by_category[${idx}].total_paise`)
    };
  });

  const monthlySpend: DashboardMonthlySpend[] = obj.monthly_spend.map((row, idx) => {
    const r = row as Record<string, unknown>;
    if (typeof r.month !== 'string') {
      throw new Error(`Dashboard response missing "monthly_spend[${idx}].month"`);
    }
    return {
      month: r.month,
      total_paise: assertFiniteNumber(r.total_paise, `monthly_spend[${idx}].total_paise`)
    };
  });

  const rawOnboarding =
    obj.onboarding && typeof obj.onboarding === 'object'
      ? (obj.onboarding as Record<string, unknown>)
      : null;

  const plotsCount =
    rawOnboarding && typeof rawOnboarding.plots_count === 'number'
      ? rawOnboarding.plots_count
      : assertFiniteNumber(s.total_plots, 'summary.total_plots');
  const cyclesCount =
    rawOnboarding && typeof rawOnboarding.cycles_count === 'number'
      ? rawOnboarding.cycles_count
      : assertFiniteNumber(s.total_cycles, 'summary.total_cycles');
  const expensesCount =
    rawOnboarding && typeof rawOnboarding.expenses_count === 'number'
      ? rawOnboarding.expenses_count
      : assertFiniteNumber(s.total_expenses_paise, 'summary.total_expenses_paise') > 0
        ? 1
        : 0;
  const hasPlot = Boolean(rawOnboarding?.has_plot ?? plotsCount > 0);
  const hasCycle = Boolean(rawOnboarding?.has_cycle ?? cyclesCount > 0);
  const hasExpense = Boolean(rawOnboarding?.has_expense ?? expensesCount > 0);

  const rawObs =
    obj.obligations && typeof obj.obligations === 'object'
      ? (obj.obligations as Record<string, unknown>)
      : {};
  const partnersList = Array.isArray(rawObs.partners)
    ? rawObs.partners.map((p) => {
        const pr = (p ?? {}) as Record<string, unknown>;
        return {
          partnership_id: String(pr.partnership_id ?? ''),
          cycle_id: String(pr.cycle_id ?? ''),
          crop_name: String(pr.crop_name ?? ''),
          partner_name: String(pr.partner_name ?? ''),
          balance_paise: Number(pr.balance_paise ?? 0)
        };
      })
    : [];

  const rawFeatured =
    obj.featured_cycle && typeof obj.featured_cycle === 'object'
      ? (obj.featured_cycle as Record<string, unknown>)
      : null;
  const featuredCycle: DashboardFeaturedCycle | null = rawFeatured
    ? {
        id: String(rawFeatured.id ?? ''),
        crop_name: String(rawFeatured.crop_name ?? ''),
        crop_names:
          rawFeatured.crop_names && typeof rawFeatured.crop_names === 'object'
            ? (rawFeatured.crop_names as LocalizedNamesMap)
            : null,
        plot_name: typeof rawFeatured.plot_name === 'string' ? rawFeatured.plot_name : null,
        season_label: String(rawFeatured.season_label ?? ''),
        status: String(rawFeatured.status ?? 'active'),
        expense_paise: Number(rawFeatured.expense_paise ?? 0),
        revenue_paise: Number(rawFeatured.revenue_paise ?? 0),
        profit_paise: Number(rawFeatured.profit_paise ?? 0),
        harvest_kg: Number(rawFeatured.harvest_kg ?? 0),
        cost_per_kg_paise:
          typeof rawFeatured.cost_per_kg_paise === 'number'
            ? rawFeatured.cost_per_kg_paise
            : null
      }
    : null;

  const rawAttention =
    obj.attention && typeof obj.attention === 'object'
      ? (obj.attention as Record<string, unknown>)
      : {};
  const rawMarketStatus =
    rawAttention.market_status && typeof rawAttention.market_status === 'object'
      ? (rawAttention.market_status as Record<string, unknown>)
      : {};
  const phiBlocks = Array.isArray(rawAttention.phi_blocks)
    ? rawAttention.phi_blocks.map((item) => {
        const r = (item ?? {}) as Record<string, unknown>;
        return {
          cycle_id: String(r.cycle_id ?? ''),
          crop_name: String(r.crop_name ?? ''),
          crop_names:
            r.crop_names && typeof r.crop_names === 'object'
              ? (r.crop_names as LocalizedNamesMap)
              : null,
          chemical_name: String(r.chemical_name ?? ''),
          safe_harvest_date: String(r.safe_harvest_date ?? ''),
          days_remaining: Number(r.days_remaining ?? 0)
        };
      })
    : [];

  return {
    season: typeof obj.season === 'string' ? obj.season : 'all',
    onboarding: {
      plots_count: plotsCount,
      cycles_count: cyclesCount,
      expenses_count: expensesCount,
      has_plot: hasPlot,
      has_cycle: hasCycle,
      has_expense: hasExpense,
      completed: Boolean(rawOnboarding?.completed ?? (hasPlot && hasCycle && hasExpense))
    },
    obligations: {
      has_partnership: Boolean(rawObs.has_partnership ?? partnersList.length > 0),
      partner_balance_paise: Number(rawObs.partner_balance_paise ?? 0),
      partner_count: Number(rawObs.partner_count ?? partnersList.length),
      primary_partner_name:
        typeof rawObs.primary_partner_name === 'string' ? rawObs.primary_partner_name : null,
      primary_cycle_id:
        typeof rawObs.primary_cycle_id === 'string' ? rawObs.primary_cycle_id : null,
      primary_partnership_id:
        typeof rawObs.primary_partnership_id === 'string'
          ? rawObs.primary_partnership_id
          : null,
      receivables_paise: Number(rawObs.receivables_paise ?? 0),
      workers_due_paise: Number(rawObs.workers_due_paise ?? 0),
      partners: partnersList
    },
    featured_cycle: featuredCycle,
    attention: {
      pending_requests_count: Number(rawAttention.pending_requests_count ?? 0),
      draft_attendance_count: Number(rawAttention.draft_attendance_count ?? 0),
      unusual_expenses_count: Number(rawAttention.unusual_expenses_count ?? 0),
      phi_blocks: phiBlocks,
      market_status: {
        is_configured: Boolean(rawMarketStatus.is_configured),
        latest_run_status:
          typeof rawMarketStatus.latest_run_status === 'string'
            ? rawMarketStatus.latest_run_status
            : null,
        last_sync_at:
          typeof rawMarketStatus.last_sync_at === 'string' ? rawMarketStatus.last_sync_at : null,
        latest_arrival_date:
          typeof rawMarketStatus.latest_arrival_date === 'string'
            ? rawMarketStatus.latest_arrival_date
            : null,
        no_prices_synced_today: Boolean(rawMarketStatus.no_prices_synced_today)
      }
    },
    summary: {
      total_plots: assertFiniteNumber(s.total_plots, 'summary.total_plots'),
      total_cycles: assertFiniteNumber(s.total_cycles, 'summary.total_cycles'),
      active_crops: assertFiniteNumber(s.active_crops, 'summary.active_crops'),
      total_workers: assertFiniteNumber(s.total_workers, 'summary.total_workers'),
      total_expenses_paise: assertFiniteNumber(s.total_expenses_paise, 'summary.total_expenses_paise'),
      total_revenue_paise: assertFiniteNumber(s.total_revenue_paise, 'summary.total_revenue_paise'),
      net_profit_paise: assertFiniteNumber(s.net_profit_paise, 'summary.net_profit_paise'),
      total_harvest_kg: assertFiniteNumber(s.total_harvest_kg, 'summary.total_harvest_kg'),
      cost_per_kg_paise: costPerKgRaw
    },
    expense_by_category: expenseByCategory,
    monthly_spend: monthlySpend
  };
}

export function useDashboard(season?: string) {
  return useQuery({
    queryKey: ['dashboard', season ?? 'all'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<unknown>>('/dashboard', {
        params: season && season !== 'all' ? { season } : undefined
      });
      return validateDashboardPayload(res.data.data);
    }
  });
}

export function useAuthMeSummary() {
  return useQuery({
    queryKey: ['auth-me-summary'],
    queryFn: async (): Promise<AuthMeSummary> => {
      const res = await apiClient.get<ApiEnvelope<Record<string, unknown>>>('/auth/me');
      const count = assertFiniteNumber(
        res.data.data?.pending_requests_count,
        'auth/me.pending_requests_count'
      );
      return { pending_requests_count: count };
    }
  });
}
