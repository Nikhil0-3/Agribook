import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

import type { LastResetSummary } from '../stores/authStore';

export interface WorkerItem {
  id: string;
  farm_id: string | null;
  name: string;
  phone: string;
  village: string;
  wage_type: 'daily' | 'hourly' | 'piece';
  daily_rate_paise: number;
  hourly_rate_paise: number;
  piece_rate_paise: number;
  joining_date: string | null;
  is_active: boolean;
  language: 'mr' | 'hi' | 'en';
  wages_earned_paise: number;
  payments_made_paise: number;
  balance_paise: number;
  advances_outstanding_paise: number;
  last_paid_date: string | null;
  last_reset?: LastResetSummary | null;
}

export interface WorkerLedgerEntryItem {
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
  earned_paise: number;
  paid_paise: number;
  running_balance_paise: number;
}

export interface WorkerLedgerData {
  worker: WorkerItem;
  farm: { id: string; name: string; village: string; district: string } | null;
  wages_earned_paise: number;
  payments_made_paise: number;
  balance_paise: number;
  advances_outstanding_paise: number;
  days_by_cycle: Array<{
    cycle_id: string;
    crop_name: string;
    days: number;
    wage_paise: number;
  }>;
  entries: WorkerLedgerEntryItem[];
}

export interface AttendanceItem {
  id: string;
  worker_id: string;
  worker_name: string | null;
  cycle_id: string;
  crop_name: string | null;
  plot_id: string | null;
  plot_name: string | null;
  work_date: string;
  work_type: string;
  employer_type: 'farmer' | 'partner';
  employer_user_id: string | null;
  day_fraction: 1 | 0.5 | 0.25;
  hours_worked: number;
  wage_type: 'daily' | 'hourly' | 'piece';
  rate_paise: number;
  pieces: number;
  wage_paise: number;
  overtime_paise: number;
  status: 'draft' | 'submitted' | 'approved' | 'void';
  notes: string;
}

export interface WorkerPaymentItem {
  id: string;
  worker_id: string;
  worker_name: string | null;
  type: 'settlement' | 'advance' | 'bonus' | 'deduction';
  amount_paise: number;
  mode: 'cash' | 'upi' | 'bank';
  payment_date: string;
  covers_from: string | null;
  covers_to: string | null;
  notes: string;
  status: 'draft' | 'posted' | 'reversed' | 'void';
  is_reversal?: boolean;
  reversal_of?: string | null;
  reversed_by_id?: string | null;
  reversal_reason?: string;
}

export interface WorkerRateItem {
  id: string;
  worker_id: string;
  effective_from: string;
  wage_type: 'daily' | 'hourly' | 'piece';
  daily_rate_paise: number;
  hourly_rate_paise: number;
  piece_rate_paise: number;
  note: string;
  created_at: string;
}

export interface WorkerFormPayload {
  name: string;
  phone: string;
  pin?: string;
  language?: 'mr' | 'hi' | 'en';
  village?: string;
  wage_type: 'daily' | 'hourly' | 'piece';
  daily_rate_paise: number;
  hourly_rate_paise: number;
  piece_rate_paise: number;
  joining_date?: string | null;
  rate_effective_from?: string;
  rate_note?: string;
}

export function useWorkers() {
  return useQuery({
    queryKey: ['workers'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WorkerItem[]>>('/workers', {
        params: { limit: 200 }
      });
      return res.data.data;
    }
  });
}

export function useWorkerDetail(workerId: string | undefined) {
  return useQuery({
    queryKey: ['worker', workerId],
    enabled: Boolean(workerId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WorkerItem>>(`/workers/${workerId}`);
      return res.data.data;
    }
  });
}

export function useWorkerLedger(
  workerId: string | undefined,
  options: { from?: string; to?: string } = {}
) {
  return useQuery({
    queryKey: ['worker-ledger', workerId, options.from ?? '', options.to ?? ''],
    enabled: Boolean(workerId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WorkerLedgerData>>(
        `/workers/${workerId}/ledger`,
        {
          params: {
            ...(options.from ? { from: options.from } : {}),
            ...(options.to ? { to: options.to } : {})
          }
        }
      );
      return res.data.data;
    }
  });
}

export function useCreateWorker() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: WorkerFormPayload) => {
      const res = await apiClient.post<ApiEnvelope<WorkerItem>>('/workers', payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
    }
  });
}

export function useUpdateWorker(workerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<WorkerFormPayload>) => {
      const res = await apiClient.patch<ApiEnvelope<WorkerItem>>(
        `/workers/${workerId}`,
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker', workerId] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger', workerId] });
    }
  });
}

export function useArchiveWorker(workerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiClient.delete<ApiEnvelope<{ id: string; is_active: boolean }>>(
        `/workers/${workerId}`,
        { data: { reason } }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
    }
  });
}

export function useAttendanceList(params: {
  cycle_id?: string;
  crop_year?: number;
  worker_id?: string;
  from?: string;
  to?: string;
  work_date?: string;
}) {
  return useQuery({
    queryKey: ['attendance', params],
    enabled: Boolean(
      params.cycle_id || params.worker_id || params.work_date || typeof params.crop_year === 'number'
    ),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<AttendanceItem[]>>('/attendance', {
        params: {
          limit: 200,
          ...(params.cycle_id ? { cycle_id: params.cycle_id } : {}),
          ...(typeof params.crop_year === 'number' ? { crop_year: params.crop_year } : {}),
          ...(params.worker_id ? { worker_id: params.worker_id } : {}),
          ...(params.from ? { from: params.from } : {}),
          ...(params.to ? { to: params.to } : {}),
          ...(params.work_date ? { work_date: params.work_date } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useBulkMarkAttendance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      cycle_id: string;
      work_date: string;
      rows: Array<{
        worker_id: string;
        employer_type: 'farmer' | 'partner';
        employer_user_id?: string | null;
        day_fraction: 1 | 0.5 | 0.25;
        wage_type?: 'daily' | 'hourly' | 'piece';
        hours_worked?: number;
        pieces?: number;
        work_type?: string;
      }>;
    }) => {
      const res = await apiClient.post<ApiEnvelope<AttendanceItem[]>>(
        '/attendance/bulk',
        payload
      );
      return res.data.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
    }
  });
}

export function useApproveAttendanceBatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      attendance_ids: string[];
      paid_by_user_id?: string;
      expense_date?: string;
    }) => {
      const res = await apiClient.post<
        ApiEnvelope<{ approved_count: number; total_wage_paise: number }>
      >('/attendance/approve', payload);
      return res.data.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-fairness'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
    }
  });
}

export function useVoidAttendance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string }) => {
      const res = await apiClient.post(`/attendance/${params.id}/void`, {
        reason: params.reason
      });
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  });
}

export function useWorkerPayments(workerId?: string) {
  return useQuery({
    queryKey: ['worker-payments', workerId ?? 'all'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WorkerPaymentItem[]>>('/worker-payments', {
        params: {
          limit: 200,
          ...(workerId ? { worker_id: workerId } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useRecordWorkerPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      client_uuid?: string;
      worker_id: string;
      type: 'settlement' | 'advance' | 'bonus' | 'deduction';
      amount_paise: number;
      mode: 'cash' | 'upi' | 'bank';
      payment_date: string;
      covers_from?: string | null;
      covers_to?: string | null;
      notes?: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<WorkerPaymentItem>>(
        '/worker-payments',
        payload
      );
      return res.data.data;
    },
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker', vars.worker_id] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger', vars.worker_id] });
      void queryClient.invalidateQueries({ queryKey: ['worker-payments'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  });
}

export function useVoidWorkerPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string }) => {
      const res = await apiClient.post(`/worker-payments/${params.id}/void`, {
        reason: params.reason
      });
      return res.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-payments'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  });
}

export function useReverseWorkerPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; reason: string; reversal_date?: string }) => {
      const res = await apiClient.post<
        ApiEnvelope<{
          original: WorkerPaymentItem;
          reversal: WorkerPaymentItem;
          balance: { wages_earned_paise: number; payments_made_paise: number; balance_paise: number; advances_outstanding_paise: number };
        }>
      >(`/worker-payments/${params.id}/reverse`, {
        reason: params.reason,
        ...(params.reversal_date ? { reversal_date: params.reversal_date } : {})
      });
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-payments'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  });
}

export function useWorkerRates(workerId: string | undefined) {
  return useQuery({
    queryKey: ['worker-rates', workerId],
    enabled: Boolean(workerId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<WorkerRateItem[]>>(`/workers/${workerId}/rates`);
      return res.data.data;
    }
  });
}

export function useAddWorkerRate(workerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      effective_from: string;
      wage_type: 'daily' | 'hourly' | 'piece';
      daily_rate_paise: number;
      hourly_rate_paise: number;
      piece_rate_paise: number;
      note?: string;
    }) => {
      const res = await apiClient.post<ApiEnvelope<WorkerRateItem>>(
        `/workers/${workerId}/rates`,
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['worker-rates', workerId] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker', workerId] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger', workerId] });
    }
  });
}
