import axios, { type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { enqueueOutboxItem, type OutboxMethod } from '../lib/offlineOutbox';
import { useOfflineStore } from '../stores/offlineStore';
import { attachRequestTracker } from '../stores/networkStatusStore';
import { extractNormalizedError, useAuthStore } from '../stores/authStore';

const AUTH_REQUEST_TIMEOUT_MS = 90_000;

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _offline_client_uuid?: string;
}

const SKIP_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/otp/request', '/auth/otp/verify'];
const MUTATING_METHODS = new Set<string>(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseBodyRecord(rawData: unknown): Record<string, unknown> | null {
  if (!rawData) return null;
  if (typeof rawData === 'string') {
    try {
      const parsed = JSON.parse(rawData) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return typeof rawData === 'object' ? (rawData as Record<string, unknown>) : null;
}

function buildOptimisticOfflineResponse(
  config: InternalAxiosRequestConfig,
  outboxId: string,
  clientUuid: string,
  body: Record<string, unknown> | null
): AxiosResponse {
  return {
    data: {
      data: {
        ...(body ?? {}),
        id: `offline-${outboxId}`,
        client_uuid: clientUuid,
        _offline_queued: true
      }
    },
    status: 202,
    statusText: 'Accepted (Queued Offline)',
    headers: {},
    config
  };
}

function isMutatingNonAuthNonReplay(config: InternalAxiosRequestConfig): boolean {
  const method = (config.method ?? 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(method)) return false;
  const headers = config.headers as Record<string, unknown> | undefined;
  if (headers?.['X-Sync-Replay'] === '1') return false;
  const url = config.url ?? '';
  if (SKIP_REFRESH_PATHS.some((p) => url.includes(p)) || url.includes('/auth/logout') || url.includes('/uploads')) {
    return false;
  }
  return true;
}

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  headers: {
    'Content-Type': 'application/json'
  }
});

attachRequestTracker(apiClient);

apiClient.interceptors.request.use((config: RetryableRequestConfig) => {
  if ((config.url ?? '').includes('/auth') && !config.timeout) {
    config.timeout = AUTH_REQUEST_TIMEOUT_MS;
  }
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  const method = (config.method ?? 'GET').toUpperCase();
  const isEligibleOffline = isMutatingNonAuthNonReplay(config);

  if (isEligibleOffline) {
    const bodyObj = parseBodyRecord(config.data);
    let clientUuid =
      bodyObj && typeof bodyObj.client_uuid === 'string' && bodyObj.client_uuid.trim()
        ? bodyObj.client_uuid.trim()
        : config._offline_client_uuid;

    if (!clientUuid) {
      clientUuid = crypto.randomUUID();
      if (method === 'POST') {
        config.data = { ...(bodyObj ?? {}), client_uuid: clientUuid };
      }
    }
    config._offline_client_uuid = clientUuid;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const normalizedBody = parseBodyRecord(config.data);
      config.adapter = async () => {
        const entry = await enqueueOutboxItem({
          method: method as OutboxMethod,
          url: config.url ?? '/',
          body: normalizedBody,
          client_uuid: clientUuid!
        });
        await useOfflineStore.getState().refreshOutbox();
        return buildOptimisticOfflineResponse(config, entry.id, entry.client_uuid, normalizedBody);
      };
    }
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || !error.config) {
      return Promise.reject(extractNormalizedError(error));
    }

    const originalRequest = error.config as RetryableRequestConfig;
    const status = error.response?.status;
    const requestUrl = originalRequest.url ?? '';
    const isAuthCall = SKIP_REFRESH_PATHS.some((path) => requestUrl.includes(path));

    // Queue mutating request to IndexedDB when network is unreachable (no HTTP response)
    if (!error.response && isMutatingNonAuthNonReplay(originalRequest)) {
      const method = (originalRequest.method ?? 'POST').toUpperCase() as OutboxMethod;
      const bodyObj = parseBodyRecord(originalRequest.data);
      const clientUuid =
        originalRequest._offline_client_uuid ??
        (bodyObj && typeof bodyObj.client_uuid === 'string'
          ? bodyObj.client_uuid
          : crypto.randomUUID());

      const entry = await enqueueOutboxItem({
        method,
        url: requestUrl,
        body: bodyObj,
        client_uuid: clientUuid
      });
      await useOfflineStore.getState().refreshOutbox();
      return buildOptimisticOfflineResponse(
        originalRequest,
        entry.id,
        entry.client_uuid,
        bodyObj
      );
    }

    const errCode = (
      error.response?.data as { error?: { code?: string; message?: string } } | undefined
    )?.error?.code;
    const errMsg = (
      error.response?.data as { error?: { code?: string; message?: string } } | undefined
    )?.error?.message;
    if (status === 403 && errCode === 'FARM_SUSPENDED' && !isAuthCall) {
      useAuthStore
        .getState()
        .setFarmSuspendedMessage(errMsg ?? 'Your farm account has been suspended.');
    }

    if (status === 401 && !originalRequest._retry && !isAuthCall) {
      originalRequest._retry = true;
      const newToken = await useAuthStore.getState().refreshSession();
      if (newToken) {
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      }
    }

    return Promise.reject(extractNormalizedError(error));
  }
);
