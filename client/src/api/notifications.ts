import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export interface NotificationItem {
  id: string;
  user_id: string;
  farm_id: string | null;
  type: string;
  title: string;
  body: string;
  link: string;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsPayload {
  items: NotificationItem[];
  unread_count: number;
}

export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: ['notifications'],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<NotificationsPayload>>('/notifications', {
        params: { limit: 40 }
      });
      return res.data.data;
    }
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (notificationId: string) => {
      const res = await apiClient.post<ApiEnvelope<{ unread_count: number }>>(
        `/notifications/${notificationId}/read`
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    }
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await apiClient.post<ApiEnvelope<{ unread_count: number }>>(
        '/notifications/read-all'
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    }
  });
}
