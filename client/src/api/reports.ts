import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isEnglishNumeralsPreferred, type AppLocale } from '../lib/format';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export interface CyclePnlReport {
  cycle: {
    id: string;
    crop_name: string;
    crop_names: LocalizedNamesMap | null;
    variety: string;
    season_label: string;
    mode: string;
    status: string;
    area: number;
    area_unit: string;
    plot_name: string | null;
    planting_date: string;
    expected_harvest_date: string | null;
    end_date: string | null;
    has_partnership: boolean;
  };
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  gross_revenue_paise: number;
  deductions_total_paise: number;
  net_revenue_paise: number;
  total_cost_paise: number;
  gross_profit_paise: number;
  total_harvest_kg: number;
  cost_per_kg_paise: number | null;
  break_even_rate_paise: number | null;
  sales_count: number;
  expenses_count: number;
  has_expenses: boolean;
  has_sales: boolean;
  expenses_by_group: Array<{
    group: string;
    total_paise: number;
    share_pct: number;
    count: number;
  }>;
  expenses_by_category: Array<{
    category_id: string;
    category_name: string;
    names: LocalizedNamesMap | null;
    group: string;
    total_paise: number;
    share_pct: number;
    count: number;
  }>;
  partner_split: {
    partnership_id: string;
    partner_user_id: string;
    partner_name: string;
    revenue_share_pct: number;
    farmer_revenue_share_pct: number;
    partner_revenue_paise: number;
    farmer_revenue_paise: number;
    partner_expense_paise: number;
    farmer_expense_paise: number;
    partner_net_paise: number;
    farmer_net_paise: number;
  } | null;
}

export interface CashflowReport {
  farm_id: string;
  period: { from: string | null; to: string | null };
  total_inflow_paise: number;
  total_outflow_paise: number;
  net_cashflow_paise: number;
  weeks: Array<{
    week_start: string;
    week_end: string;
    inflow_paise: number;
    outflow_paise: number;
    net_paise: number;
    running_position_paise: number;
  }>;
}

export interface ReceivablesReportResult {
  farm: { id: string; name: string; village: string; district: string } | null;
  summary: {
    bucket_0_15_paise: number;
    bucket_16_30_paise: number;
    bucket_31_60_paise: number;
    bucket_60_plus_paise: number;
    total_outstanding_paise: number;
  };
  buyers: Array<{
    buyer_name: string;
    buyer_type: string;
    outstanding_paise: number;
    oldest_sale_date: string;
    oldest_age_days: number;
    bucket_0_15_paise: number;
    bucket_16_30_paise: number;
    bucket_31_60_paise: number;
    bucket_60_plus_paise: number;
    sales_count: number;
  }>;
}

export interface CategorySpendReport {
  farm_id: string | null;
  season: string | null;
  total_spend_paise: number;
  categories: Array<{
    category_id: string;
    category_name: string;
    names: LocalizedNamesMap | null;
    group: string;
    total_paise: number;
    share_pct: number;
    count: number;
  }>;
}

export interface LabourByEmployerReport {
  cycle_id: string;
  crop_name: string;
  total_days: number;
  total_wages_paise: number;
  employers: Array<{
    employer_type: 'farmer' | 'partner';
    employer_user_id: string | null;
    employer_name: string;
    days: number;
    hours: number;
    pieces: number;
    wages_paise: number;
    entries_count: number;
  }>;
}

export function useCyclePnlReport(cycleId?: string) {
  return useQuery({
    queryKey: ['cycle', cycleId, 'pnl'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<CyclePnlReport>>(
        `/reports/cycle/${cycleId}`
      );
      return data.data;
    },
    enabled: Boolean(cycleId)
  });
}

export function useCashflowReport(from?: string, to?: string, enabled = true) {
  return useQuery({
    queryKey: ['reports', 'cashflow', from ?? '', to ?? ''],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<CashflowReport>>('/reports/cashflow', {
        params: {
          ...(from ? { from } : {}),
          ...(to ? { to } : {})
        }
      });
      return data.data;
    },
    enabled
  });
}

export function useReceivablesReport(enabled = true) {
  return useQuery({
    queryKey: ['reports', 'receivables'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<ReceivablesReportResult>>(
        '/reports/receivables'
      );
      return data.data;
    },
    enabled
  });
}

export function useCategorySpendReport(season?: string, enabled = true) {
  return useQuery({
    queryKey: ['reports', 'category-spend', season ?? ''],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<CategorySpendReport>>(
        '/reports/category-spend',
        { params: season ? { season } : undefined }
      );
      return data.data;
    },
    enabled
  });
}

export function useLabourByEmployerReport(cycleId?: string) {
  return useQuery({
    queryKey: ['reports', 'labour-by-employer', cycleId ?? ''],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<LabourByEmployerReport>>(
        '/reports/labour-by-employer',
        { params: { cycle_id: cycleId } }
      );
      return data.data;
    },
    enabled: Boolean(cycleId)
  });
}

const PDF_LABEL_KEYS = [
  'farmHeaderSubtitle',
  'cyclePnlTitle',
  'partnerStatementTitle',
  'workerStatementTitle',
  'receivablesTitle',
  'generatedOn',
  'pageOf',
  'periodLabel',
  'allDatesLabel',
  'cropLabel',
  'seasonLabel',
  'statusLabel',
  'netRevenueLabel',
  'grossRevenueLabel',
  'deductionsLabel',
  'totalCostLabel',
  'grossProfitLabel',
  'harvestedWeightLabel',
  'costPerKgLabel',
  'breakEvenRateLabel',
  'categoryGroupBreakdownTitle',
  'categoryBreakdownTitle',
  'colGroup',
  'colCategory',
  'colSharePct',
  'colAmount',
  'partnerSplitTitle',
  'farmerShareLabel',
  'partnerShareLabel',
  'revenueShareLabel',
  'expenseShareLabel',
  'netResultLabel',
  'noExpensesTitle',
  'noExpensesHint',
  'partnerLabel',
  'openingBalanceLabel',
  'closingBalanceLabel',
  'closingStatementLabel',
  'totalDebitLabel',
  'totalCreditLabel',
  'colDate',
  'colNarration',
  'colDebit',
  'colCredit',
  'colBalance',
  'workerLabel',
  'wageTypeLabel',
  'baseRateLabel',
  'daysWorkedLabel',
  'earnedLabel',
  'paidLabel',
  'attendanceSectionTitle',
  'paymentsSectionTitle',
  'colCrop',
  'colEmployer',
  'colUnits',
  'colMode',
  'colType',
  'totalOutstandingLabel',
  'colBuyer',
  'col0_15',
  'col16_30',
  'col31_60',
  'col60Plus',
  'noReceivablesMessage',
  'farmerSignature',
  'partnerSignature',
  'workerSignature',
  'settledBadge',
  'totalLabel',
  'orchardReportTitle',
  'allOrchardsTitle',
  'lifetimeSummaryTitle',
  'cropYearLabel',
  'establishmentLabel',
  'maintenanceLabel',
  'avgAnnualMaintenanceLabel',
  'breakEvenYearLabel',
  'breakEvenReached',
  'breakEvenNotReached',
  'cumulativeNetLabel',
  'yearsCountLabel',
  'yearBreakdownTitle',
  'harvestSalesTitle',
  'noOrchardsMessage',
  'plantingDateLabel'
] as const;

export function buildPdfLabelsDict(t: TFunction): Record<string, string> {
  const dict: Record<string, string> = {};
  for (const key of PDF_LABEL_KEYS) {
    dict[key] = t(`reportsPdf.${key}`);
  }
  return dict;
}

export function toPrintHtmlPath(pdfPath: string): string {
  const [pathname, query] = pdfPath.split('?');
  const printPath = (pathname ?? pdfPath).replace(/(\.pdf|\/pdf)$/, '/print');
  return query ? `${printPath}?${query}` : printPath;
}

export interface StatementVerificationResult {
  verified: boolean;
  status: string;
  head_hash: string;
  entry_count: number;
  verified_count: number;
  farm_name: string | null;
  crop_name: string | null;
  partner_name: string | null;
  settlement_status: string | null;
  attested_at: string | null;
  verified_at: string;
}

export interface BankIncomeReport {
  crop_year: number;
  available_years: number[];
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    farmer_name: string;
    farmer_phone: string;
  };
  cycles: Array<{
    id: string;
    crop_name: string;
    crop_names: LocalizedNamesMap | null;
    plot_name: string;
    area: number;
    area_unit: string;
    status: string;
    gross_revenue_paise: number;
    net_revenue_paise: number;
    total_cost_paise: number;
    net_surplus_paise: number;
    attestation_state: 'attested' | 'pending' | 'disputed' | 'farmer_only';
  }>;
  costs_by_category: Array<{
    category_id: string;
    category_name: string;
    names: LocalizedNamesMap | null;
    group: string;
    total_paise: number;
    share_pct: number;
  }>;
  totals: {
    cycles_count: number;
    gross_revenue_paise: number;
    net_revenue_paise: number;
    total_cost_paise: number;
    net_surplus_paise: number;
  };
  attestation_summary: {
    state: 'attested' | 'pending' | 'disputed' | 'farmer_only';
    attested_count: number;
    pending_count: number;
    disputed_count: number;
    farmer_only_count: number;
  };
}

export interface InsuranceClaimReport {
  cycle: CyclePnlReport['cycle'];
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    farmer_name: string;
    farmer_phone: string;
  };
  damage_date: string;
  damage_description: string;
  expected_yield_kg: number;
  realised_yield_kg: number;
  expected_revenue_paise: number;
  realised_revenue_paise: number;
  estimated_loss_paise: number;
  costs_incurred_paise: number;
  expenses_by_category: CyclePnlReport['expenses_by_category'];
}

export interface SeasonComparisonReport {
  farm: { id: string; name: string; village: string; district: string } | null;
  plot_id: string | null;
  plot_name: string;
  crop_name: string;
  year_a: number;
  year_b: number;
  available_plots: Array<{ id: string; name: string }>;
  available_crops: string[];
  available_years: number[];
  metrics: Array<{
    key: 'harvest_kg' | 'total_cost_paise' | 'net_revenue_paise' | 'net_profit_paise' | 'cost_per_kg_paise';
    year_a_val: number;
    year_b_val: number;
    delta_val: number;
    delta_pct: number | null;
    is_money: boolean;
  }>;
  summary_sentence: string;
  summary_sentence_mr: string;
  summary_sentence_hi?: string;
}

export function useVerifyStatementHash(hash?: string) {
  return useQuery({
    queryKey: ['verify-statement', hash ?? ''],
    enabled: Boolean(hash && hash.trim().length > 0),
    retry: false,
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<StatementVerificationResult>>(
        `/verify/${encodeURIComponent(hash!.trim())}`
      );
      return data.data;
    }
  });
}

export function useBankIncomeReport(cropYear?: number, enabled = true) {
  return useQuery({
    queryKey: ['reports', 'bank-income', cropYear ?? 'latest'],
    enabled,
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<BankIncomeReport>>('/reports/bank-income', {
        params: cropYear ? { crop_year: cropYear } : undefined
      });
      return data.data;
    }
  });
}

export function useInsuranceClaimReport(
  params: {
    cycle_id?: string;
    damage_description?: string;
    damage_date?: string;
    expected_revenue_paise?: number;
  },
  enabled = true
) {
  return useQuery({
    queryKey: ['reports', 'insurance-claim', params],
    enabled: enabled && Boolean(params.cycle_id),
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<InsuranceClaimReport>>(
        '/reports/insurance-claim',
        { params }
      );
      return data.data;
    }
  });
}

export function useSeasonComparisonReport(
  params: { plot_id?: string; crop_name?: string; year_a?: number; year_b?: number },
  enabled = true
) {
  return useQuery({
    queryKey: ['reports', 'season-comparison', params],
    enabled,
    queryFn: async () => {
      const { data } = await apiClient.get<ApiEnvelope<SeasonComparisonReport>>(
        '/reports/season-comparison',
        { params }
      );
      return data.data;
    }
  });
}

export async function fetchReportPrintHtml(
  printPath: string,
  options: {
    lang: AppLocale;
    from?: string;
    to?: string;
    extraParams?: Record<string, string | undefined>;
    labels?: Record<string, string>;
  }
): Promise<string> {
  const res = await apiClient.get<string>(printPath, {
    responseType: 'text',
    params: {
      lang: options.lang,
      english_numerals: isEnglishNumeralsPreferred() ? '1' : '0',
      ...(options.from ? { from: options.from } : {}),
      ...(options.to ? { to: options.to } : {}),
      ...(options.extraParams ?? {}),
      ...(options.labels ? { labels: JSON.stringify(options.labels) } : {})
    }
  });
  return res.data;
}

export async function fetchReportPdfBlob(
  pdfPath: string,
  options: {
    lang: AppLocale;
    from?: string;
    to?: string;
    extraParams?: Record<string, string | undefined>;
    labels?: Record<string, string>;
    download?: boolean;
  }
): Promise<Blob> {
  const res = await apiClient.get<Blob>(pdfPath, {
    responseType: 'blob',
    params: {
      lang: options.lang,
      ...(options.from ? { from: options.from } : {}),
      ...(options.to ? { to: options.to } : {}),
      ...(options.extraParams ?? {}),
      ...(options.download ? { download: '1' } : {}),
      ...(options.labels ? { labels: JSON.stringify(options.labels) } : {})
    }
  });
  return res.data;
}

export async function requestReportShareLink(payload: {
  type: 'cycle' | 'partner' | 'worker' | 'receivables';
  entity_id?: string;
  lang: AppLocale;
  from?: string;
  to?: string;
}): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<{ path: string }>>(
    '/reports/share-link',
    payload
  );
  return `${window.location.origin}${data.data.path}`;
}

export function buildWhatsappShareHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export async function fetchSettlementReceiptHtml(
  partnershipId: string,
  options: { lang: AppLocale; settlement_id?: string }
): Promise<string> {
  const res = await apiClient.get<string>(
    `/reports/settlement-receipt/${partnershipId}/print`,
    {
      responseType: 'text',
      params: {
        lang: options.lang,
        english_numerals: isEnglishNumeralsPreferred() ? '1' : '0',
        ...(options.settlement_id ? { settlement_id: options.settlement_id } : {})
      }
    }
  );
  return res.data;
}

export async function fetchSettlementReceiptPdfBlob(
  partnershipId: string,
  options: { lang: AppLocale; settlement_id?: string; download?: boolean }
): Promise<Blob> {
  const res = await apiClient.get<Blob>(
    `/reports/settlement-receipt/${partnershipId}/pdf`,
    {
      responseType: 'blob',
      params: {
        lang: options.lang,
        ...(options.settlement_id ? { settlement_id: options.settlement_id } : {}),
        ...(options.download ? { download: '1' } : {})
      }
    }
  );
  return res.data;
}
