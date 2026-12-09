import { apiClient } from '../api/client';

export interface PushStatusResponse {
  vapid_public_key: string;
  push_configured: boolean;
  push_reminders_enabled: boolean;
  consecutive_ignored_count: number;
  paused_for_inactivity: boolean;
  last_reminder_date: string;
  last_interaction_at: string | null;
  subscriptions: Array<{
    id: string;
    user_id: string;
    farm_id: string | null;
    endpoint: string;
    keys: { p256dh: string; auth: string };
    user_agent: string;
    created_at: string;
  }>;
}

const SYNCED_PUSH_KEY = 'agribook_push_synced';

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (!isWebPushSupported()) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function resolveVapidPublicKey(explicitKey?: string): Promise<string> {
  const fromArg = explicitKey?.trim();
  if (fromArg) return fromArg;

  const fromEnv = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();
  if (fromEnv) return fromEnv;

  const statusRes = await apiClient.get<{ data: PushStatusResponse }>('/notifications/push/status');
  return statusRes.data.data.vapid_public_key?.trim() ?? '';
}

export async function subscribeBrowserAndSync(
  userId: string,
  vapidKeyOverride?: string
): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const publicKey = await resolveVapidPublicKey(vapidKeyOverride);
  if (!publicKey) {
    return false;
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    });
  }

  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) {
    return false;
  }

  const cacheSignature = `${userId}:${json.endpoint}`;
  if (typeof window !== 'undefined' && window.sessionStorage.getItem(SYNCED_PUSH_KEY) === cacheSignature) {
    return true;
  }

  await apiClient.post('/notifications/push/subscribe', {
    endpoint: json.endpoint,
    keys: { p256dh, auth }
  });

  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(SYNCED_PUSH_KEY, cacheSignature);
  }
  return true;
}

export async function requestPermissionAndSubscribePush(
  userId: string,
  vapidKeyOverride?: string
): Promise<{ permission: NotificationPermission | 'unsupported'; subscribed: boolean }> {
  if (!isWebPushSupported()) {
    return { permission: 'unsupported', subscribed: false };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    return { permission, subscribed: false };
  }

  const subscribed = await subscribeBrowserAndSync(userId, vapidKeyOverride);
  return { permission, subscribed };
}

export async function fetchPushStatus(): Promise<PushStatusResponse> {
  const res = await apiClient.get<{ data: PushStatusResponse }>('/notifications/push/status');
  return res.data.data;
}

export async function updatePushPreference(enabled: boolean): Promise<{
  push_reminders_enabled: boolean;
  consecutive_ignored_count: number;
  paused_for_inactivity: boolean;
}> {
  const res = await apiClient.patch<{
    data: {
      push_reminders_enabled: boolean;
      consecutive_ignored_count: number;
      paused_for_inactivity: boolean;
    };
  }>('/notifications/push/preferences', { enabled });
  return res.data.data;
}

export async function sendTestPush(): Promise<{
  sent: number;
  failed: number;
  removed_stale: number;
}> {
  const res = await apiClient.post<{
    data: { sent: number; failed: number; removed_stale: number };
  }>('/notifications/push/test');
  return res.data.data;
}

export async function reportPushInteraction(): Promise<void> {
  await apiClient.post('/notifications/push/interaction').catch(() => undefined);
}
