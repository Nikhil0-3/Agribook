import { useQuery } from '@tanstack/react-query';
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
  local_name: string;
  total_paise: number;
}

export interface DashboardMonthlySpend {
  month: string;
  total_paise: number;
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
      local_name: typeof r.local_name === 'string' ? r.local_name : '',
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
