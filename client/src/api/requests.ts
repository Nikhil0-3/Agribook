import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';
import { useAuthStore } from '../stores/authStore';

export type RequestEntityType = 'expense' | 'sale' | 'receipt' | 'attendance';
export type RequestAction = 'create' | 'update' | 'void';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'expired';

export interface ChangeRequestItem {
  id: string;
  farm_id: string;
  entity_type: RequestEntityType;
  entity_id: string | null;
  action: RequestAction;
  payload: Record<string, unknown>;
  requested_by: string;
  requested_at: string;
  status: RequestStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string;
  applied_at: string | null;
  cycle_id: string | null;
  crop_name: string | null;
  season_label: string | null;
  cycle_status: string | null;
  category_name: string | null;
  category_names: LocalizedNamesMap | null;
  requester_name: string | null;
  requester_phone: string | null;
  decider_name: string | null;
}

export interface RequestFilters {
  status?: RequestStatus | 'all' | '';
  entity?: RequestEntityType | '';
  cycle?: string;
}

export interface PartnerMineCycleItem {
  id: string;
  cycle_id: string;
  partner_user_id: string;
  partner_name: string;
  revenue_share_pct: number;
  approval_required: boolean;
  status: 'draft' | 'active' | 'closed';
  settled_at: string | null;
  settled_paise: number;
  credit_paise: number;
  debit_paise: number;
  balance_paise: number;
  crop_name: string | null;
  variety: string;
  season_label: string;
  cycle_status: 'planned' | 'active' | 'harvested' | 'settled' | null;
  planting_date: string | null;
  expected_harvest_date: string | null;
  area: number;
  plot_id: string | null;
  plot_name: string | null;
  plot_area_unit: string;
}

export interface PartnerMineOverview {
  total_credit_paise: number;
  total_debit_paise: number;
  total_balance_paise: number;
  partnerships: PartnerMineCycleItem[];
}

export function usePartnerMineOverview(enabled = true) {
  return useQuery({
    queryKey: ['partner-mine'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnerMineOverview>>('/partnerships/mine');
      return res.data.data;
    }
  });
}

export function useRequests(filters: RequestFilters = {}) {
  return useQuery({
    queryKey: ['requests', filters],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<ChangeRequestItem[]>>('/requests', {
        params: {
          limit: 200,
          ...(filters.status ? { status: filters.status } : {}),
          ...(filters.entity ? { entity: filters.entity } : {}),
          ...(filters.cycle ? { cycle: filters.cycle } : {})
        }
      });
      return res.data.data;
    }
  });
}

export function useRequestDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['request', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<ChangeRequestItem>>(`/requests/${id}`);
      return res.data.data;
    }
  });
}

export function useCreateRequest() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (payload: {
      entity_type: RequestEntityType;
      entity_id?: string | null;
      action: RequestAction;
      payload: Record<string, unknown>;
    }) => {
      const res = await apiClient.post<
        ApiEnvelope<{ mode: 'pending' | 'applied'; request: ChangeRequestItem | null; applied_result?: unknown }>
      >('/requests', payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['requests'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['receivables'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void refreshAuthContext();
    }
  });
}

export function useApproveRequest() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await apiClient.post<
        ApiEnvelope<{ request: ChangeRequestItem; applied_result: unknown }>
      >(`/requests/${id}/approve`);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['requests'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['receivables'] });
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['plots'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-fairness'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void refreshAuthContext();
    }
  });
}

export function useRejectRequest() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (params: { id: string; note: string }) => {
      const res = await apiClient.post<ApiEnvelope<ChangeRequestItem>>(
        `/requests/${params.id}/reject`,
        { note: params.note }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['requests'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void refreshAuthContext();
    }
  });
}

export function useWithdrawRequest() {
  const queryClient = useQueryClient();
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await apiClient.post<ApiEnvelope<ChangeRequestItem>>(
        `/requests/${id}/withdraw`
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['requests'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void refreshAuthContext();
    }
  });
}
