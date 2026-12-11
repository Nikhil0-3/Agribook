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

export interface NotificationPreferencesShape {
  channels: {
    in_app: boolean;
    push: boolean;
    whatsapp_share: boolean;
  };
  events: {
    partner_requests: boolean;
    settlements: boolean;
    daily_reminder: boolean;
    overdue_receivables: boolean;
    mandi_alerts: boolean;
  };
}

export function useNotificationPreferences(enabled = true) {
  return useQuery({
    queryKey: ['notification-preferences'],
    enabled,
    queryFn: async () => {
      const res = await apiClient.get<ApiEnvelope<NotificationPreferencesShape>>(
        '/notifications/preferences'
      );
      return res.data.data;
    }
  });
}

export function useUpdateNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: {
      channels?: Partial<NotificationPreferencesShape['channels']>;
      events?: Partial<NotificationPreferencesShape['events']>;
    }) => {
      const res = await apiClient.patch<ApiEnvelope<NotificationPreferencesShape>>(
        '/notifications/preferences',
        patch
      );
      return res.data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notification-preferences'] });
      void queryClient.invalidateQueries({ queryKey: ['push-status'] });
    }
  });
}
