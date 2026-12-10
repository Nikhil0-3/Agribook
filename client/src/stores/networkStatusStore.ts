import type { AxiosInstance } from 'axios';
import { create } from 'zustand';

export const WAKING_THRESHOLD_MS = 3000;

interface PendingRequestEntry {
  timerId: number | null;
}

const activeRequests = new Map<number, PendingRequestEntry>();
let nextReqId = 1;

export interface NetworkStatusState {
  pendingCount: number;
  wakingCount: number;
  isServerWaking: boolean;
}

export const useNetworkStatusStore = create<NetworkStatusState>(() => ({
  pendingCount: 0,
  wakingCount: 0,
  isServerWaking: false
}));

function syncNetworkStatus(): void {
  let wakingCount = 0;
  for (const entry of activeRequests.values()) {
    if (entry.timerId === null) {
      wakingCount += 1;
    }
  }
  useNetworkStatusStore.setState({
    pendingCount: activeRequests.size,
    wakingCount,
    isServerWaking: wakingCount > 0
  });
}

export function startTrackedRequest(): number {
  const id = nextReqId++;
  let timerId: number | null = null;
  if (typeof window !== 'undefined') {
    timerId = window.setTimeout(() => {
      const current = activeRequests.get(id);
      if (!current) return;
      current.timerId = null;
      syncNetworkStatus();
    }, WAKING_THRESHOLD_MS);
  }
  activeRequests.set(id, { timerId });
  syncNetworkStatus();
  return id;
}

export function finishTrackedRequest(id?: number): void {
  if (typeof id !== 'number') return;
  const entry = activeRequests.get(id);
  if (!entry) return;
  if (entry.timerId !== null && typeof window !== 'undefined') {
    window.clearTimeout(entry.timerId);
  }
  activeRequests.delete(id);
  syncNetworkStatus();
}

export function attachRequestTracker(instance: AxiosInstance): void {
  instance.interceptors.request.use((config) => {
    const reqMeta = config as typeof config & { _networkTrackId?: number };
    if (typeof reqMeta._networkTrackId !== 'number') {
      reqMeta._networkTrackId = startTrackedRequest();
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => {
      const reqMeta = response.config as typeof response.config & { _networkTrackId?: number };
      finishTrackedRequest(reqMeta?._networkTrackId);
      return response;
    },
    (error: unknown) => {
      if (error && typeof error === 'object' && 'config' in error) {
        const cfg = (error as { config?: { _networkTrackId?: number } }).config;
        finishTrackedRequest(cfg?._networkTrackId);
      }
      return Promise.reject(error);
    }
  );
}
