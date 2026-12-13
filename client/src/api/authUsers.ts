import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';
import type { Capability, UserRole } from '../lib/permissions';
import { useAuthStore, type LastResetSummary } from '../stores/authStore';

export interface FarmUserItem {
  id: string;
  farm_id: string | null;
  name: string;
  phone: string;
  role: 'owner' | 'partner' | 'worker' | 'manager' | 'superadmin';
  language: 'mr' | 'hi' | 'en';
  is_active: boolean;
  must_change_pin?: boolean;
  last_login_at?: string | null;
  last_reset?: LastResetSummary | null;
}

export interface ResetCredentialResponse {
  id: string;
  pin_reset?: boolean;
  password_reset?: boolean;
  must_change_pin: boolean;
  push_delivered?: boolean;
  manual_notification_required?: boolean;
  reset_at?: string;
  last_reset: LastResetSummary;
}

export function useFarmUsers(enabled = true) {
  return useQuery({
    queryKey: ['farm-users'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<FarmUserItem[]>>('/auth/users', {
        params: { limit: 200 }
      });
      return res.data.data;
    }
  });
}

export function useResetUserPin() {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const refreshAuthContext = useAuthStore((s) => s.refreshAuthContext);

  return useMutation({
    mutationFn: async (payload: { userId: string; pin: string }) => {
      const res = await apiClient.post<ApiEnvelope<ResetCredentialResponse>>(
        `/auth/users/${payload.userId}/reset-pin`,
        { pin: payload.pin }
      );
      return res.data.data;
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['farm-users'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-partners'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['worker-ledger', variables.userId] });
      if (variables.userId === currentUserId) {
        void refreshAuthContext();
      }
    }
  });
}

export interface AuthDeviceSessionItem {
  id: string;
  device_label: string;
  ip: string;
  remember_me: boolean;
  last_active_at: string;
  expires_at: string;
  created_at: string;
  is_current: boolean;
}

export interface LoginHistoryItem {
  id: string;
  method: string;
  device_label: string;
  ip: string;
  at: string;
}

export interface SessionsOverviewData {
  sessions: AuthDeviceSessionItem[];
  login_history: LoginHistoryItem[];
}

export function useUserSessions(enabled = true) {
  return useQuery({
    queryKey: ['auth-sessions'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<SessionsOverviewData>>('/auth/sessions');
      return res.data.data;
    }
  });
}

export function useRevokeUserSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await apiClient.delete<ApiEnvelope<{ revoked: boolean }>>(
        `/auth/sessions/${encodeURIComponent(sessionId)}`
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    }
  });
}

export function useLogoutAllDevices() {
  const queryClient = useQueryClient();
  const forceClearLocalSession = useAuthStore((s) => s.forceClearLocalSession);
  return useMutation({
    mutationFn: async () => {
      const res = await apiClient.post<ApiEnvelope<{ revoked_count: number }>>(
        '/auth/logout-all',
        {}
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
      forceClearLocalSession();
    }
  });
}

export function usePermissionMatrix() {
  return useQuery({
    queryKey: ['auth-permissions'],
    queryFn: async () => {
      const res = await apiClient.get<
        ApiEnvelope<{
          capabilities: Capability[];
          roles: Record<UserRole, Capability[]>;
        }>
      >('/auth/permissions');
      return res.data.data;
    }
  });
}

export function useCreateFarmUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      name: string;
      phone: string;
      role: 'partner' | 'worker' | 'manager';
      pin?: string;
      language?: 'mr' | 'hi' | 'en';
    }) => {
      const res = await apiClient.post<
        ApiEnvelope<FarmUserItem & { invite?: { code: string; expires_at: string } }>
      >('/auth/users', payload);
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['farm-users'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-partners'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
    }
  });
}

export function useUpdateFarmUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      userId: string;
      patch: { name?: string; phone?: string; role?: 'partner' | 'worker' | 'manager'; is_active?: boolean };
    }) => {
      const res = await apiClient.patch<ApiEnvelope<FarmUserItem>>(
        `/auth/users/${params.userId}`,
        params.patch
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['farm-users'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-partners'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
    }
  });
}

export function useEraseUserData() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { userId: string; reason?: string }) => {
      const res = await apiClient.post<
        ApiEnvelope<{
          id: string;
          anonymized: boolean;
          deleted_at: string;
          erased_counts: Record<string, number>;
        }>
      >(`/auth/users/${params.userId}/erase`, {
        confirm: 'DELETE',
        reason: params.reason
      });
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['farm-users'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-partners'] });
      void queryClient.invalidateQueries({ queryKey: ['workers'] });
      void queryClient.invalidateQueries({ queryKey: ['farm-audit'] });
    }
  });
}
