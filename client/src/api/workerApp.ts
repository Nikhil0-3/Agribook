import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';
import type { AttendanceItem } from './workersAndAttendance';
import { useAuthStore, type AuthUser, type AuthFarm } from '../stores/authStore';
import type { Capability } from '../lib/permissions';

export interface WorkerActiveCycleItem {
  id: string;
  crop_name: string;
  season_label: string;
  plot_name: string;
}

export interface WorkerSelfLedgerEntry {
  id: string;
  kind: 'wage' | 'payment';
  date: string;
  description: string;
  cycle_id: string | null;
  crop_name: string | null;
  employer_type: 'farmer' | 'partner' | null;
  wage_type: string | null;
  day_fraction: number | null;
  hours_worked: number | null;
  pieces: number | null;
  rate_paise: number | null;
  payment_type: string | null;
  mode: string | null;
  covers_from: string | null;
  covers_to: string | null;
  earned_paise: number;
  paid_paise: number;
  running_balance_paise: number;
}

export interface WorkerSelfLedgerData {
  worker: {
    id: string;
    name: string;
    phone: string;
    village: string;
    wage_type: 'daily' | 'hourly' | 'piece';
    daily_rate_paise: number;
    hourly_rate_paise: number;
    piece_rate_paise: number;
    language: 'mr' | 'hi' | 'en';
  };
  farm: { id: string; name: string; village: string; district: string } | null;
  wages_earned_paise: number;
  payments_made_paise: number;
  balance_paise: number;
  advances_outstanding_paise: number;
  entries: WorkerSelfLedgerEntry[];
}

export interface WorkerMonthSnapshot {
  monthKey: string;
  cachedAt: string;
  ledger: WorkerSelfLedgerData | null;
  attendance: AttendanceItem[];
}

function cacheKey(workerId: string, monthKey: string): string {
  return `krishios_worker_month_${workerId}_${monthKey}`;
}

function readSnapshot(workerId: string, monthKey: string): WorkerMonthSnapshot | null {
  if (typeof window === 'undefined' || !workerId || !monthKey) return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(workerId, monthKey));
    if (!raw) return null;
    return JSON.parse(raw) as WorkerMonthSnapshot;
  } catch {
    return null;
  }
}

function writeSnapshot(workerId: string, monthKey: string, snapshot: WorkerMonthSnapshot): void {
  if (typeof window === 'undefined' || !workerId || !monthKey) return;
  try {
    window.localStorage.setItem(cacheKey(workerId, monthKey), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function getMonthRange(monthKey: string): { from: string; to: string } {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || new Date().getMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${dd}`
  };
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function useWorkerMonthData(workerId: string | undefined, monthKey: string) {
  const cached = useMemo(
    () => (workerId ? readSnapshot(workerId, monthKey) : null),
    [workerId, monthKey]
  );

  const query = useQuery({
    queryKey: ['worker-app-month', workerId, monthKey],
    enabled: Boolean(workerId),
    retry: 1,
    queryFn: async (): Promise<WorkerMonthSnapshot> => {
      const { from, to } = getMonthRange(monthKey);
      const [ledgerRes, attRes] = await Promise.all([
        apiClient.get<ApiEnvelope<WorkerSelfLedgerData>>(`/workers/${workerId}/ledger`),
        apiClient.get<ApiEnvelope<AttendanceItem[]>>('/attendance', {
          params: { from, to, limit: 200 }
        })
      ]);

      const snapshot: WorkerMonthSnapshot = {
        monthKey,
        cachedAt: new Date().toISOString(),
        ledger: ledgerRes.data.data,
        attendance: attRes.data.data
      };
      if (workerId) {
        writeSnapshot(workerId, monthKey, snapshot);
      }
      return snapshot;
    }
  });

  const effectiveData = query.data ?? cached;
  const isOfflineFallback = Boolean(!query.data && cached && query.isError);

  return {
    data: effectiveData,
    cachedAt: effectiveData?.cachedAt ?? null,
    isLoading: query.isLoading && !cached,
    isError: query.isError && !cached,
    isOfflineFallback,
    refetch: query.refetch
  };
}

export function useWorkerLatestAttendance(
  workerId: string | undefined,
  enabled = true
) {
  return useQuery({
    queryKey: ['worker-app-latest-attendance', workerId],
    enabled: Boolean(workerId) && enabled,
    retry: 1,
    queryFn: async (): Promise<AttendanceItem | null> => {
      const res = await apiClient.get<ApiEnvelope<AttendanceItem[]>>('/attendance', {
        params: { limit: 1 }
      });
      return res.data.data[0] ?? null;
    }
  });
}

export function useWorkerActiveCycles(enabled: boolean) {
  return useQuery({
    queryKey: ['worker-active-cycles'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WorkerActiveCycleItem[]>>(
        '/workers/me/active-cycles'
      );
      return res.data.data;
    }
  });
}

export function useWorkerSelfMark() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      cycle_id?: string;
      photo_url?: string;
      work_type?: string;
      notes?: string;
      client_uuid?: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<AttendanceItem>>('/workers/me/self-mark', payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['worker-app-month'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    }
  });
}

export function useWorkerDayQuery() {
  return useMutation({
    mutationFn: async (payload: {
      attendance_id: string;
      work_date: string;
      message: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<{ sent: boolean; id: string }>>(
        '/workers/me/query',
        payload
      );
      return res.data.data;
    }
  });
}

export function useUpdateOwnProfile() {
  return useMutation({
    mutationFn: async (payload: {
      phone?: string;
      language?: 'en' | 'mr' | 'hi';
      use_english_numerals?: boolean;
    }) => {
      const res = await apiClient.patch<
        ApiEnvelope<{
          user: AuthUser;
          farm: AuthFarm | null;
          capabilities: Capability[];
          pending_requests_count?: number;
        }>
      >('/auth/me', payload);
      return res.data.data;
    },
    onSuccess: (ctx) => {
      useAuthStore.setState({
        user: ctx.user,
        farm: ctx.farm ?? null,
        capabilities: ctx.capabilities
      });
    }
  });
}
