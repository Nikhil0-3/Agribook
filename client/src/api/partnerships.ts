import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export type SplitBearer = 'both' | 'farmer' | 'partner';

export interface SplitRuleTemplateItem {
  category_id: string;
  category_name: string;
  local_name: string;
  group: string;
  is_labour: boolean;
  bearer: SplitBearer;
  farmer_pct: number;
  partner_pct: number;
}

export interface PartnershipRuleItem extends SplitRuleTemplateItem {
  id: string;
  partnership_id: string;
  sort_order: number;
  effective_from: string;
  effective_to: string | null;
  reason: string;
}

export interface PartnershipListItem {
  id: string;
  farm_id: string;
  cycle_id: string;
  partner_user_id: string;
  partner_name: string;
  partner_phone: string;
  revenue_share_pct: number;
  start_date: string;
  end_date: string | null;
  status: 'draft' | 'active' | 'closed';
  approval_required: boolean;
  settled_at: string | null;
  settled_paise: number;
  settlement_note: string;
}

export interface PartnershipDetail extends PartnershipListItem {
  cycle_expense_count: number;
  rules: PartnershipRuleItem[];
}

export interface FairnessActualCategory {
  category_id: string;
  category_name: string;
  local_name: string;
  group: string;
  is_labour: boolean;
  total_paise: number;
  farmer_pct: number;
  partner_pct: number;
  partner_share_paise: number;
}

export interface PartnershipFairness {
  partnership_id: string;
  cycle_id: string;
  revenue_share_pct: number;
  total_revenue_paise: number;
  total_expense_paise: number;
  total_profit_paise: number;
  partner_revenue_share_paise: number;
  partner_expense_share_paise: number;
  partner_profit_paise: number;
  farmer_profit_paise: number;
  partner_share_of_profit_pct: number;
  has_actuals: boolean;
  category_actuals: FairnessActualCategory[];
}

import type { LastResetSummary } from '../stores/authStore';

export interface FarmPartnerUser {
  id: string;
  name: string;
  phone: string;
  role: string;
  is_active: boolean;
  last_reset?: LastResetSummary | null;
}

export interface PartnerDirectoryItem {
  id: string;
  name: string;
  phone: string;
  last_reset: LastResetSummary | null;
  registered_devices_count: number;
  total_balance_paise: number;
  summary_sentence: string;
  primary_partnership_id: string | null;
  cycles: Array<{
    partnership_id: string;
    cycle_id: string;
    crop_name: string;
    season_label: string;
    status: string;
    settlement_status: string;
    revenue_share_pct: number;
    balance_paise: number;
    summary_sentence: string;
  }>;
}

export interface CreatePartnershipPayload {
  partner_user_id?: string;
  new_partner?: {
    name: string;
    phone: string;
    pin: string;
  };
  revenue_share_pct: number;
  approval_required?: boolean;
  rules?: Array<{
    category_id: string;
    category_name?: string;
    farmer_pct: number;
    partner_pct: number;
    bearer?: SplitBearer;
  }>;
}

export function useSplitRuleTemplate() {
  return useQuery({
    queryKey: ['partnership-rule-template'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<SplitRuleTemplateItem[]>>(
        '/partnerships/template'
      );
      return res.data.data;
    }
  });
}

export function useFarmPartners(enabled = true) {
  return useQuery({
    queryKey: ['farm-partners'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<FarmPartnerUser[]>>('/auth/users', {
        params: { role: 'partner', limit: 200 }
      });
      return res.data.data.filter((u) => u.is_active !== false);
    }
  });
}

export function useCyclePartnerships(cycleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['cycle-partners', cycleId],
    enabled: Boolean(cycleId) && enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnershipListItem[]>>(
        `/cycles/${cycleId}/partners`
      );
      return res.data.data;
    }
  });
}

export function usePartnershipDetail(partnershipId: string | undefined) {
  return useQuery({
    queryKey: ['partnership', partnershipId],
    enabled: Boolean(partnershipId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnershipDetail>>(
        `/partnerships/${partnershipId}`
      );
      return res.data.data;
    }
  });
}

export function usePartnershipRules(partnershipId: string | undefined) {
  return useQuery({
    queryKey: ['partnership-rules', partnershipId],
    enabled: Boolean(partnershipId),
    queryFn: async () => {
      const res = await apiClient.get<
        ApiEnvelope<{
          partnership_id: string;
          active_rules: PartnershipRuleItem[];
          history: PartnershipRuleItem[];
        }>
      >(`/partnerships/${partnershipId}/rules`);
      return res.data.data;
    }
  });
}

export function usePartnershipFairness(partnershipId: string | undefined) {
  return useQuery({
    queryKey: ['partnership-fairness', partnershipId],
    enabled: Boolean(partnershipId),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnershipFairness>>(
        `/partnerships/${partnershipId}/fairness`
      );
      return res.data.data;
    }
  });
}

export function useCreatePartnership(cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreatePartnershipPayload) => {
      const res = await apiClient.post<ApiEnvelope<PartnershipListItem>>(
        `/cycles/${cycleId}/partners`,
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cycle-partners', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-partners'] });
      void queryClient.invalidateQueries({ queryKey: ['partners-directory'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['partners-directory'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function useUpdatePartnership(partnershipId: string, cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { revenue_share_pct?: number; approval_required?: boolean }) => {
      const res = await apiClient.patch<ApiEnvelope<PartnershipListItem>>(
        `/partnerships/${partnershipId}`,
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['partnership', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-fairness', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-partners', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  });
}

export function useUpdatePartnershipRules(partnershipId: string, cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      effective_from: string;
      reason: string;
      rules: Array<{
        category_id: string;
        category_name?: string;
        farmer_pct: number;
        partner_pct: number;
        bearer?: SplitBearer;
      }>;
    }) => {
      const res = await apiClient.put<
        ApiEnvelope<{
          active_rules: PartnershipRuleItem[];
          history: PartnershipRuleItem[];
          affected_expenses_count: number;
        }>
      >(`/partnerships/${partnershipId}/rules`, payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['partnership', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-rules', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-fairness', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-partners', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function useClosePartnership(partnershipId: string, cycleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (settlementNote?: string) => {
      const res = await apiClient.post<ApiEnvelope<PartnershipListItem>>(
        `/partnerships/${partnershipId}/close`,
        { settlement_note: settlementNote }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['partnership', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-partners', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycle', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['cycles'] });
      void queryClient.invalidateQueries({ queryKey: ['cycle-ledger', cycleId] });
      void queryClient.invalidateQueries({ queryKey: ['partnership-ledger', partnershipId] });
      void queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['partners-directory'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  });
}

export function usePartnersDirectory() {
  return useQuery({
    queryKey: ['partners-directory'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<PartnerDirectoryItem[]>>(
        '/partnerships/partners'
      );
      return res.data.data;
    }
  });
}

export function useInvitePartnerDevice() {
  return useMutation({
    mutationFn: async (partnerUserId: string) => {
      const res = await apiClient.post<
        ApiEnvelope<{ invited: boolean; partner_name: string; partner_phone: string }>
      >(`/partnerships/partners/${partnerUserId}/invite-device`, {});
      return res.data.data;
    }
  });
}
