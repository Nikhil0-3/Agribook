import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';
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
