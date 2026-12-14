import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadApiBlob } from '../lib/download';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export interface FarmExportCounts {
  expenses: number;
  sales: number;
  attendance: number;
  worker_payments: number;
  ledger_entries: number;
  sprays: number;
  cycles: number;
  audit: number;
}

export interface FarmExportResult {
  filename: string;
  total_records: number;
  counts: FarmExportCounts;
}

function parseContentDispositionFilename(headerValue: unknown, fallback: string): string {
  if (typeof headerValue !== 'string') return fallback;
  const match = headerValue.match(/filename="?([^";\n]+)"?/i);
  return match?.[1]?.trim() || fallback;
}

function parseCountsHeader(rawCounts: unknown, rawTotal: unknown): {
  counts: FarmExportCounts;
  total_records: number;
} {
  const emptyCounts: FarmExportCounts = {
    expenses: 0,
    sales: 0,
    attendance: 0,
    worker_payments: 0,
    ledger_entries: 0,
    sprays: 0,
    cycles: 0,
    audit: 0
  };
  try {
    if (typeof rawCounts === 'string' && rawCounts.trim()) {
      const parsed = JSON.parse(rawCounts) as Partial<FarmExportCounts>;
      const counts: FarmExportCounts = {
        expenses: Number(parsed.expenses ?? 0),
        sales: Number(parsed.sales ?? 0),
        attendance: Number(parsed.attendance ?? 0),
        worker_payments: Number(parsed.worker_payments ?? 0),
        ledger_entries: Number(parsed.ledger_entries ?? 0),
        sprays: Number(parsed.sprays ?? 0),
        cycles: Number(parsed.cycles ?? 0),
        audit: Number(parsed.audit ?? 0)
      };
      const totalFromHeader = Number(rawTotal);
      const sum = Object.values(counts).reduce((acc, v) => acc + v, 0);
      return {
        counts,
        total_records: Number.isFinite(totalFromHeader) && rawTotal !== undefined ? totalFromHeader : sum
      };
    }
  } catch {
    // Fall back to zeroed counts if header is absent or malformed
  }
  return { counts: emptyCounts, total_records: Number(rawTotal) || 0 };
}

export async function downloadCurrentFarmExport(
  format: 'json' | 'csv' | 'xlsx'
): Promise<FarmExportResult> {
  const res = await apiClient.get<Blob>('/farms/current/export', {
    params: { format },
    responseType: 'blob'
  });

  const headers = res.headers as Record<string, unknown>;
  const fallbackName = format === 'xlsx' ? 'farm-export.xlsx' : `farm-export-${format}.zip`;
  const filename = parseContentDispositionFilename(headers['content-disposition'], fallbackName);
  const { counts, total_records } = parseCountsHeader(
    headers['x-export-counts'],
    headers['x-export-total']
  );

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const url = window.URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }

  return { filename, total_records, counts };
}

export interface PeriodLockItem {
  id: string;
  scope_type: 'month' | 'season' | 'year';
  label: string;
  lock_date: string;
  crop_year: number | null;
  note: string;
  is_active: boolean;
  locked_by_name: string | null;
  locked_at: string;
  unlocked_by_name: string | null;
  unlocked_at: string | null;
  unlock_reason: string;
}

export interface CropYearClosingItem {
  id: string;
  cycle_id: string | null;
  crop_year: number;
  lock_date: string;
  note: string;
  closed_by_name: string | null;
  closed_at: string;
  carried_partnerships: Array<{
    partnership_id: string;
    partner_name: string;
    closing_balance_paise: number;
    next_cycle_id: string | null;
    next_partnership_id: string | null;
  }>;
}

export function usePeriodLocks() {
  return useQuery({
    queryKey: ['period-locks'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PeriodLockItem[]>>('/farms/current/period-locks');
      return res.data.data;
    }
  });
}

export function useCreatePeriodLock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      scope_type: 'month' | 'season' | 'year';
      label: string;
      lock_date: string;
      crop_year?: number | null;
      note?: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<PeriodLockItem>>(
        '/farms/current/period-locks',
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['period-locks'] });
    }
  });
}

export function useUnlockPeriodLock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string }) => {
      const res = await apiClient.post<ApiEnvelope<PeriodLockItem>>(
        `/farms/current/period-locks/${params.id}/unlock`,
        { reason: params.reason }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['period-locks'] });
    }
  });
}

export function useCropYearClosings(cycleId?: string) {
  return useQuery({
    queryKey: ['year-end-closings', cycleId ?? 'farm'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CropYearClosingItem[]>>(
        '/farms/current/year-end-closings',
        { params: cycleId ? { cycle_id: cycleId } : undefined }
      );
      return res.data.data;
    }
  });
}

export function useCloseCropYear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      crop_year: number;
      cycle_id?: string;
      next_cycle_id?: string;
      note?: string;
    }) => {
      const url = payload.cycle_id
        ? `/cycles/${payload.cycle_id}/year-end-close`
        : '/farms/current/year-end-close';
      const res = await apiClient.post<ApiEnvelope<CropYearClosingItem>>(url, payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['year-end-closings'] });
      void queryClient.invalidateQueries({ queryKey: ['period-locks'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-years'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partners-directory'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  });
}

export interface FarmAuditRow {
  id: string;
  farm_id: string | null;
  user_id: string | null;
  user_name: string | null;
  user_phone: string | null;
  impersonated_by: string | null;
  impersonator_name: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  source: string;
  ip: string;
  user_agent: string;
  created_at: string;
}

export function useFarmAudit(filters: {
  user_id?: string;
  entity?: string;
  action?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}) {
  return useQuery({
    queryKey: ['farm-audit', filters],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<FarmAuditRow[]>>('/farms/current/audit', {
        params: {
          limit: 100,
          ...(filters.user_id ? { user_id: filters.user_id } : {}),
          ...(filters.entity ? { entity: filters.entity } : {}),
          ...(filters.action ? { action: filters.action } : {}),
          ...(filters.search ? { search: filters.search } : {}),
          ...(filters.date_from ? { date_from: filters.date_from } : {}),
          ...(filters.date_to ? { date_to: filters.date_to } : {})
        }
      });
      return res.data;
    }
  });
}

export async function downloadFarmAuditCsv(filters: {
  user_id?: string;
  entity?: string;
  action?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}): Promise<string> {
  return downloadApiBlob('/farms/current/audit/export', 'audit-log.csv', {
    user_id: filters.user_id,
    entity: filters.entity,
    action: filters.action,
    search: filters.search,
    date_from: filters.date_from,
    date_to: filters.date_to
  });
}

export interface JobStatusSummaryItem {
  job: string;
  last_status: 'queued' | 'running' | 'succeeded' | 'failed' | 'never_run';
  last_run_id: string | null;
  last_run_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  summary: Record<string, unknown> | null;
  error: string;
}

export interface OperationsHealthData {
  status: 'healthy' | 'degraded';
  db_connected: boolean;
  db_latency_ms: number | null;
  uptime_seconds: number;
  version: string;
  jobs: JobStatusSummaryItem[];
  log_retention: {
    log_dir: string;
    retention_days: number;
    active_file: string;
    file_count: number;
    total_bytes: number;
    oldest_file: string | null;
    newest_file: string | null;
  };
  recent_errors: Array<{
    source: string;
    time: string;
    level: string;
    message: string;
  }>;
}

export function useFarmOperationsHealth(enabled = true) {
  return useQuery({
    queryKey: ['farm-operations-health'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<OperationsHealthData>>(
        '/farms/current/operations/health'
      );
      return res.data.data;
    }
  });
}

export async function downloadAnonymisedResearchExport(): Promise<string> {
  const res = await apiClient.get<Blob>('/farms/current/research-export', {
    responseType: 'blob'
  });
  const headers = res.headers as Record<string, unknown>;
  const rawDisp = headers['content-disposition'];
  const match = typeof rawDisp === 'string' ? rawDisp.match(/filename="?([^";\n]+)"?/i) : null;
  const filename =
    match?.[1]?.trim() || `agribook-research-dataset-${new Date().toISOString().slice(0, 10)}.json`;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const url = window.URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }
  return filename;
}

export type PlanId = 'free' | 'starter' | 'pro' | 'enterprise';

export type PlanLimitKey =
  | 'farms'
  | 'users'
  | 'plots'
  | 'active_cycles'
  | 'photos'
  | 'exports'
  | 'push';

export interface PlanUsageLimitRow {
  key: PlanLimitKey;
  used: number;
  limit: number | null;
  allowed: boolean;
  plan: PlanId;
}

export interface FarmUsageReport {
  farm_id: string;
  farm_name: string;
  plan: PlanId;
  plan_name: string;
  next_plan: PlanId | null;
  next_plan_name: string | null;
  unlocks: string[];
  downgrade_export_grace: boolean;
  whatsapp_upgrade_url: string;
  limits: PlanUsageLimitRow[];
  counts: {
    farms: number;
    users: number;
    plots: number;
    active_cycles: number;
    photos: number;
    exports: number;
    push_devices: number;
  };
}

export function useCurrentFarmUsage(enabled = true) {
  return useQuery({
    queryKey: ['farm-current-usage'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<FarmUsageReport>>('/farms/current/usage');
      return res.data.data;
    }
  });
}

export interface CreditFactorBreakdown {
  key:
    | 'verified_income'
    | 'settlement_discipline'
    | 'cost_stability'
    | 'record_completeness'
    | 'receivables_health'
    | 'operating_history';
  name: string;
  raw_value: number | string;
  points: number;
  max_points: number;
  explanation: string;
}

export interface CreditProfileInsufficientResult {
  status: 'insufficient_history';
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    owner_name: string;
    owner_phone: string;
    support_email: string;
  };
  guard: {
    closed_cycles_count: number;
    required_closed_cycles: number;
    history_days: number;
    required_history_days: number;
    cycles_remaining: number;
    days_remaining: number;
    first_record_date: string | null;
    missing: Array<'closed_cycle' | 'history_90_days'>;
    message: string;
  };
  disclaimer: string;
  disclaimer_all: { en: string; mr: string; hi: string };
  generated_at: string;
}

export interface CreditProfileReadyResult {
  status: 'ready';
  score: number;
  max_score: 100;
  band: {
    key: 'building' | 'developing' | 'strong' | 'well_documented';
    label: string;
    range: string;
  };
  score_with_band: string;
  factors: CreditFactorBreakdown[];
  period: {
    from: string;
    to: string;
    history_days: number;
    closed_cycles_count: number;
  };
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    owner_name: string;
    owner_phone: string;
    support_email: string;
  };
  disclaimer: string;
  disclaimer_all: { en: string; mr: string; hi: string };
  generated_at: string;
}

export type CreditProfileResult = CreditProfileInsufficientResult | CreditProfileReadyResult;

export function useCreditProfile(enabled = true, lang = 'en') {
  return useQuery({
    queryKey: ['farm-credit-profile', lang],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CreditProfileResult>>(
        '/farms/current/credit-profile',
        { params: { lang } }
      );
      return res.data.data;
    }
  });
}

export async function downloadCreditProfilePdf(lang: string): Promise<void> {
  await downloadApiBlob(
    `/farms/current/credit-profile?format=pdf&lang=${encodeURIComponent(lang)}`,
    'agribook-credit-profile.pdf'
  );
}

export interface ReferenceYieldRow {
  crop_key: string;
  names: { en: string; mr: string; hi: string };
  yield_kg_per_acre: number;
  is_default: boolean;
  editable: boolean;
  authoritative: boolean;
}

export interface CurrentFarmDetail {
  id: string;
  name: string;
  village?: string;
  district?: string;
  area_unit?: 'guntha' | 'acre' | 'hectare';
  reference_yield_rows?: ReferenceYieldRow[];
  reference_yield_disclaimer?: string;
}

export function useCurrentFarm(enabled = true) {
  return useQuery({
    queryKey: ['current-farm'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<CurrentFarmDetail>>('/farms/current');
      return res.data.data;
    }
  });
}

export function useUpdateReferenceYields() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      reference_yields: Array<{ crop_key: string; yield_kg_per_acre: number }>
    ) => {
      const res = await apiClient.patch<ApiEnvelope<CurrentFarmDetail>>('/farms/current', {
        settings: { reference_yields }
      });
      return res.data.data;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['current-farm'] }),
        qc.invalidateQueries({ queryKey: ['cycles'] }),
        qc.invalidateQueries({ queryKey: ['cycle'] })
      ]);
    }
  });
}
