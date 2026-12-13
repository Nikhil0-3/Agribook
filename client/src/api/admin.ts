import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadApiBlob } from '../lib/download';
import type { LocalizedNamesMap } from '../lib/localizedNames';
import { apiClient } from './client';
import type { FarmUsageReport } from './farms';
import type { ApiEnvelope } from './plotsAndCycles';
import type { AuthFarm, AuthUser, LastResetSummary } from '../stores/authStore';
import type { Capability } from '../lib/permissions';
import type { ResetCredentialResponse } from './authUsers';

export interface AdminFarmListItem {
  id: string;
  name: string;
  slug: string;
  district: string;
  village: string;
  plan: string;
  language: string;
  is_active: boolean;
  status: 'active' | 'suspended';
  owner_user_id: string | null;
  owner_name: string | null;
  owner_phone: string | null;
  users_count: number;
  cycles_count: number;
  last_active_at: string;
  created_at: string;
}

export interface AdminFarmUsage {
  farm_id: string;
  plots: number;
  cycles: number;
  expenses: number;
  users: number;
  last_activity: string | null;
}

export interface AdminAuditRow {
  id: string;
  farm_id: string | null;
  farm_name: string | null;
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
  created_at: string;
}

export interface AdminFarmUserItem {
  id: string;
  name: string;
  phone: string;
  role: string;
  language: string;
  is_active: boolean;
  must_change_pin?: boolean;
  last_login_at: string | null;
  last_reset?: LastResetSummary | null;
}

export interface AdminUserLookupItem extends AdminFarmUserItem {
  farm_id: string | null;
  farm: {
    id: string;
    name: string;
    slug: string;
    district: string;
    is_active: boolean;
  } | null;
}

export interface AdminFarmDetail {
  farm: AuthFarm & {
    id: string;
    name: string;
    district?: string;
    village?: string;
    plan?: string;
    is_active: boolean;
    status: 'active' | 'suspended';
  };
  usage: AdminFarmUsage;
  plan_usage?: FarmUsageReport;
  users: AdminFarmUserItem[];
  recent_audits: AdminAuditRow[];
}

export interface CreateAdminFarmPayload {
  farmName: string;
  ownerName: string;
  ownerPhone: string;
  district: string;
  village?: string;
  language: 'mr' | 'hi' | 'en';
  plan: string;
}

export interface CreateAdminFarmResult {
  farm: AuthFarm;
  owner: AuthUser;
  credentials: {
    phone: string;
    pin: string;
    farm_slug: string;
  };
  categories_created: number;
}

export interface AdminMasterCrop {
  id: string;
  name: string;
  names: LocalizedNamesMap;
  default_mode: 'batch' | 'orchard';
  sale_unit: 'kg' | 'quintal' | 'dozen' | 'tonne';
  is_perennial: boolean;
  typical_days: number;
}

export interface AdminMasterCategory {
  id: string;
  name: string;
  names: LocalizedNamesMap;
  group: string;
  default_bearer: 'both' | 'farmer' | 'partner';
  default_farmer_pct: number;
  default_partner_pct: number;
  is_labour: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface AdminStatsData {
  total_farms: number;
  active_farms: number;
  suspended_farms: number;
  active_farms_last_7_days: number;
  total_users: number;
  total_cycles: number;
  active_cycles: number;
}

export function useAdminFarms(filters: {
  search?: string;
  status?: 'all' | 'active' | 'suspended';
  district?: string;
  page?: number;
}) {
  return useQuery({
    queryKey: ['admin-farms', filters],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<AdminFarmListItem[]>>('/admin/farms', {
        params: {
          limit: 50,
          page: filters.page ?? 1,
          ...(filters.search ? { search: filters.search } : {}),
          ...(filters.status && filters.status !== 'all' ? { status: filters.status } : {}),
          ...(filters.district ? { district: filters.district } : {})
        }
      });
      return res.data;
    }
  });
}

export function useCreateAdminFarm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateAdminFarmPayload) => {
      const res = await apiClient.post<ApiEnvelope<CreateAdminFarmResult>>(
        '/admin/farms',
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-farms'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    }
  });
}

export function useAdminFarmDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['admin-farm', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<AdminFarmDetail>>(`/admin/farms/${id}`);
      return res.data.data;
    }
  });
}

export function useUpdateAdminFarm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      id: string;
      action?: 'suspend' | 'reactivate';
      plan?: string;
      reason?: string;
    }) => {
      const res = await apiClient.patch<ApiEnvelope<AdminFarmListItem>>(
        `/admin/farms/${params.id}`,
        {
          ...(params.action ? { action: params.action } : {}),
          ...(params.plan ? { plan: params.plan } : {}),
          ...(params.reason ? { reason: params.reason } : {})
        }
      );
      return res.data.data;
    },
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-farms'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-farm', vars.id] });
      void queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] });
    }
  });
}

export function useImpersonateUser() {
  return useMutation({
    mutationFn: async (payload: { userId: string; reason: string }) => {
      const res = await apiClient.post<
        ApiEnvelope<{
          token: string;
          expires_in_seconds: number;
          expires_at?: string;
          reason?: string;
          impersonated_by: string;
          user: AuthUser;
          farm: AuthFarm | null;
          capabilities: Capability[];
        }>
      >(`/admin/impersonate/${payload.userId}`, { reason: payload.reason });
      return res.data.data;
    }
  });
}

export function useAdminAudit(filters: {
  farm_id?: string;
  user_id?: string;
  entity?: string;
  action?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}) {
  return useQuery({
    queryKey: ['admin-audit', filters],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<AdminAuditRow[]>>('/admin/audit', {
        params: {
          limit: 100,
          ...(filters.farm_id ? { farm_id: filters.farm_id } : {}),
          ...(filters.user_id ? { user_id: filters.user_id } : {}),
          ...(filters.entity ? { entity: filters.entity } : {}),
          ...(filters.action ? { action: filters.action } : {}),
          ...(filters.search ? { search: filters.search } : {}),
          ...(filters.date_from ? { date_from: filters.date_from } : {}),
          ...(filters.date_to ? { date_to: filters.date_to } : {})
        }
      });
      return res.data.data;
    }
  });
}

export async function downloadAdminAuditCsv(filters: {
  farm_id?: string;
  user_id?: string;
  entity?: string;
  action?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}): Promise<string> {
  return downloadApiBlob('/admin/audit/export', 'admin-audit-log.csv', {
    farm_id: filters.farm_id,
    user_id: filters.user_id,
    entity: filters.entity,
    action: filters.action,
    search: filters.search,
    date_from: filters.date_from,
    date_to: filters.date_to
  });
}

export function useAdminMasters() {
  return useQuery({
    queryKey: ['admin-masters'],
    queryFn: async () => {
      const res = await apiClient.get<
        ApiEnvelope<{ crops: AdminMasterCrop[]; categories: AdminMasterCategory[] }>
      >('/admin/masters');
      return res.data.data;
    }
  });
}

export function useUpdateMasterCrop() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<AdminMasterCrop> }) => {
      const res = await apiClient.patch<ApiEnvelope<AdminMasterCrop>>(
        `/admin/masters/crops/${params.id}`,
        params.patch
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-masters'] });
    }
  });
}

export function useCreateMasterCrop() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Omit<AdminMasterCrop, 'id'>) => {
      const res = await apiClient.post<ApiEnvelope<AdminMasterCrop>>(
        '/admin/masters/crops',
        payload
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-masters'] });
    }
  });
}

export function useUpdateMasterCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; patch: Partial<AdminMasterCategory> }) => {
      const res = await apiClient.patch<ApiEnvelope<AdminMasterCategory>>(
        `/admin/masters/categories/${params.id}`,
        params.patch
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-masters'] });
    }
  });
}

export function useAdminStats() {
  return useQuery({
    queryKey: ['admin-stats'],
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<AdminStatsData>>('/admin/stats');
      return res.data.data;
    }
  });
}

export function useAdminUsersByPhone(phone: string) {
  const clean = phone.trim();
  return useQuery({
    queryKey: ['admin-users-search', clean],
    enabled: clean.length >= 3,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<AdminUserLookupItem[]>>('/admin/users', {
        params: { phone: clean }
      });
      return res.data.data;
    }
  });
}

export function useAdminResetPin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { userId: string; pin: string }) => {
      const res = await apiClient.post<ApiEnvelope<ResetCredentialResponse>>(
        `/admin/users/${payload.userId}/reset-pin`,
        { pin: payload.pin }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-farm'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-users-search'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] });
    }
  });
}

export function useAdminResetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { userId: string; password: string }) => {
      const res = await apiClient.post<ApiEnvelope<ResetCredentialResponse>>(
        `/admin/users/${payload.userId}/reset-password`,
        { password: payload.password }
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-farm'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-users-search'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] });
    }
  });
}
