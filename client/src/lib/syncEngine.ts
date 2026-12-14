import axios from 'axios';
import type { QueryClient } from '@tanstack/react-query';
import { apiClient } from '../api/client';
import { uploadCompressedPhotoBlob, type UploadPhotoKind } from '../api/uploads';
import {
  extractQueuedPhotoId,
  getQueuedPhoto,
  listOutboxItems,
  removeOutboxItem,
  removeQueuedPhoto,
  updateOutboxItem,
  type OutboxEntry
} from './offlineOutbox';
import { useOfflineStore } from '../stores/offlineStore';

export const OUTBOX_WARN_THRESHOLD = 50;

const PHOTO_FIELDS: Array<{ field: string; kind: UploadPhotoKind }> = [
  { field: 'bill_photo_url', kind: 'bill' },
  { field: 'receipt_url', kind: 'receipt' },
  { field: 'photo_url', kind: 'general' },
  { field: 'crop_photo_url', kind: 'crop' }
];

interface DeferredPhotoFailure {
  photoQueueId: string;
  error: string;
}

async function resolveQueuedPhotoFields(
  body: Record<string, unknown> | null,
  allowDeferExpensePhoto = false
): Promise<{
  nextBody: Record<string, unknown> | null;
  changed: boolean;
  uploadedQueueIds: string[];
  deferredExpensePhoto: DeferredPhotoFailure | null;
}> {
  if (!body || typeof body !== 'object') {
    return {
      nextBody: body,
      changed: false,
      uploadedQueueIds: [],
      deferredExpensePhoto: null
    };
  }
  let changed = false;
  const uploadedQueueIds: string[] = [];
  let deferredExpensePhoto: DeferredPhotoFailure | null = null;
  const copy: Record<string, unknown> = { ...body };

  for (const { field, kind } of PHOTO_FIELDS) {
    const val = copy[field];
    const queueIdFromField = typeof val === 'string' ? extractQueuedPhotoId(val) : null;
    const queueId =
      field === 'bill_photo_url' && typeof copy.bill_photo_id === 'string' && copy.bill_photo_id
        ? copy.bill_photo_id
        : queueIdFromField;

    if (!queueId) continue;

    const queued = await getQueuedPhoto(queueId);
    if (!queued) {
      copy[field] = '';
      if (field === 'bill_photo_url') {
        copy.bill_photo_key = '';
        delete copy.bill_photo_id;
      }
      changed = true;
      continue;
    }

    try {
      const uploaded = await uploadCompressedPhotoBlob(queued.blob, kind, {
        requireOnline: true,
        headers: { 'X-Sync-Replay': '1' }
      });
      copy[field] = uploaded.url;
      if (field === 'bill_photo_url') {
        copy.bill_photo_key = uploaded.key;
        delete copy.bill_photo_id;
      }
      uploadedQueueIds.push(queueId);
      changed = true;
    } catch (err) {
      if (allowDeferExpensePhoto && field === 'bill_photo_url') {
        const reason = err instanceof Error ? err.message : 'Photo upload failed';
        deferredExpensePhoto = { photoQueueId: queueId, error: reason };
        copy.bill_photo_url = '';
        copy.bill_photo_key = '';
        delete copy.bill_photo_id;
        continue;
      }
      throw err;
    }
  }
  return { nextBody: copy, changed, uploadedQueueIds, deferredExpensePhoto };
}

const SYNC_INTERVAL_MS = 60_000;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 300_000;

export interface SyncStateResponse {
  server_time: string;
  since: string | null;
  counts: {
    cycles: number;
    expenses: number;
    sales: number;
    attendance: number;
    worker_payments: number;
    partnerships: number;
    requests: number;
    notifications: number;
  };
  total_changed: number;
}

async function fetchConflictingServerRecord(entry: OutboxEntry): Promise<Record<string, unknown> | null> {
  try {
    // If PATCH/PUT/POST targets /:id or has an identifiable resource URL, fetch latest server state
    const cleanUrl = entry.url.replace(/\?.*$/, '');
    const matchById = cleanUrl.match(/^\/(expenses|revenue|sales|cycles|plots|attendance|payments|requests)\/([a-f0-9]{24})/i);
    if (matchById) {
      const res = await apiClient.get<{ data: Record<string, unknown> }>(
        `/${matchById[1]}/${matchById[2]}`
      );
      return res.data.data ?? null;
    }

    // For attendance duplicate conflict (409), query worker's row for that cycle & date
    if (cleanUrl.startsWith('/attendance') && entry.body?.cycle_id && entry.body?.work_date) {
      const res = await apiClient.get<{ data: Array<Record<string, unknown>> }>('/attendance', {
        params: {
          cycle_id: entry.body.cycle_id,
          work_date: entry.body.work_date,
          worker_id: entry.body.worker_id
        }
      });
      return res.data.data?.[0] ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function deltaSync(queryClient: QueryClient): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const store = useOfflineStore.getState();
  const since = store.lastSyncAt;

  try {
    const res = await apiClient.get<{ data: SyncStateResponse }>('/sync/state', {
      params: since ? { since } : undefined
    });
    const payload = res.data.data;
    if (payload.server_time) {
      store.setLastSyncAt(payload.server_time);
    }

    if (!since || payload.total_changed > 0) {
      if (!since || payload.counts.cycles > 0) {
        void queryClient.invalidateQueries({ queryKey: ['cycles'] });
        void queryClient.invalidateQueries({ queryKey: ['plots'] });
        void queryClient.invalidateQueries({ queryKey: ['cycle'] });
      }
      if (!since || payload.counts.expenses > 0) {
        void queryClient.invalidateQueries({ queryKey: ['expenses'] });
        void queryClient.invalidateQueries({ queryKey: ['cycle'] });
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      }
      if (!since || payload.counts.sales > 0) {
        void queryClient.invalidateQueries({ queryKey: ['sales'] });
        void queryClient.invalidateQueries({ queryKey: ['receivables'] });
      }
      if (!since || payload.counts.attendance > 0 || payload.counts.worker_payments > 0) {
        void queryClient.invalidateQueries({ queryKey: ['attendance'] });
        void queryClient.invalidateQueries({ queryKey: ['workers'] });
        void queryClient.invalidateQueries({ queryKey: ['worker-payments'] });
        void queryClient.invalidateQueries({ queryKey: ['worker-app'] });
      }
      if (!since || payload.counts.requests > 0) {
        void queryClient.invalidateQueries({ queryKey: ['requests'] });
      }
      if (!since || payload.counts.notifications > 0) {
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      }
    }
  } catch {
    // Ignore transient errors during delta poll
  }
}

export async function replayOutbox(
  queryClient: QueryClient,
  options: { forceRetryIds?: string[] } = {}
): Promise<{ synced: number; failedAttention: number }> {
  const store = useOfflineStore.getState();
  if (store.isSyncing) return { synced: 0, failedAttention: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failedAttention: 0 };
  }

  store.setIsSyncing(true);
  let synced = 0;
  let failedAttention = 0;

  try {
    const allItems = await listOutboxItems();
    const forceSet = new Set(options.forceRetryIds ?? []);
    const now = Date.now();

    for (const item of allItems) {
      if (item.status === 'needs_attention' && !forceSet.has(item.id)) {
        continue;
      }
      if (!forceSet.has(item.id) && item.nextRetryAt > now) {
        continue;
      }

      try {
        const isExpenseMutation = item.url.includes('/expenses');
        const { nextBody, changed, uploadedQueueIds, deferredExpensePhoto } =
          await resolveQueuedPhotoFields(item.body, isExpenseMutation);
        if (changed && !deferredExpensePhoto) {
          await updateOutboxItem({
            ...item,
            body: nextBody
          });
        }

        const resp = await apiClient.request<{ data?: { id?: string; cycle_id?: string } }>({
          method: item.method,
          url: item.url,
          data: nextBody,
          headers: {
            'X-Sync-Replay': '1'
          }
        });

        for (const qId of uploadedQueueIds) {
          await removeQueuedPhoto(qId);
        }

        if (deferredExpensePhoto) {
          const createdId = resp.data?.data?.id || item.client_uuid;
          const cycleIdVal =
            resp.data?.data?.cycle_id ||
            (typeof nextBody?.cycle_id === 'string' ? nextBody.cycle_id : undefined);
          store.setFailedPhotoUpload({
            expenseId: createdId,
            clientUuid: item.client_uuid,
            cycleId: cycleIdVal,
            photoQueueId: deferredExpensePhoto.photoQueueId,
            error: deferredExpensePhoto.error,
            failedAt: new Date().toISOString()
          });
        }

        await removeOutboxItem(item.id);
        synced += 1;
      } catch (err) {
        if (axios.isAxiosError(err) && err.response) {
          const status = err.response.status;
          const errData = err.response.data as
            | {
                error?: {
                  code?: string;
                  message?: string;
                  fields?: Record<string, unknown>;
                };
              }
            | undefined;
          const errMsg = errData?.error?.message || `HTTP ${status}`;
          const errCode = errData?.error?.code || `HTTP_${status}`;
          const rawFields = errData?.error?.fields ?? {};
          let inlineServerRecord: Record<string, unknown> | null = null;
          if (rawFields && typeof rawFields.server_record === 'string') {
            try {
              inlineServerRecord = JSON.parse(rawFields.server_record) as Record<string, unknown>;
            } catch {
              inlineServerRecord = null;
            }
          } else if (rawFields && typeof rawFields.server_record === 'object' && rawFields.server_record !== null) {
            inlineServerRecord = rawFields.server_record as Record<string, unknown>;
          }
          const fieldErrors: Record<string, string> = {};
          for (const [k, v] of Object.entries(rawFields)) {
            if (k !== 'server_record' && typeof v === 'string') {
              fieldErrors[k] = v;
            }
          }

          const serverConflict =
            inlineServerRecord ?? (status === 409 ? await fetchConflictingServerRecord(item) : null);

          await updateOutboxItem({
            ...item,
            attempts: item.attempts + 1,
            status: 'needs_attention',
            lastError: errMsg,
            errorCode: errCode,
            fieldErrors,
            serverConflict,
            nextRetryAt: 0
          });
          failedAttention += 1;
        } else {
          // Network or timeout failure -> exponential backoff and abort remaining batch
          const nextAttempts = item.attempts + 1;
          const delayMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (nextAttempts - 1));
          await updateOutboxItem({
            ...item,
            attempts: nextAttempts,
            status: 'pending',
            lastError: err instanceof Error ? err.message : 'Network unavailable',
            nextRetryAt: Date.now() + delayMs
          });
          break;
        }
      }
    }

    await store.refreshOutbox();
    if (synced > 0) {
      await deltaSync(queryClient);
    }
  } finally {
    store.setIsSyncing(false);
  }

  return { synced, failedAttention };
}

export function startSyncLifecycle(queryClient: QueryClient): () => void {
  const store = useOfflineStore.getState();
  void store.refreshOutbox();

  const onOnline = () => {
    useOfflineStore.getState().setIsOnline(true);
    void replayOutbox(queryClient).then(() => deltaSync(queryClient));
  };
  const onOffline = () => {
    useOfflineStore.getState().setIsOnline(false);
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  const timer = window.setInterval(() => {
    const state = useOfflineStore.getState();
    if (state.isOnline && state.pendingCount > 0) {
      void replayOutbox(queryClient);
    } else if (state.isOnline) {
      void deltaSync(queryClient);
    }
  }, SYNC_INTERVAL_MS);

  if (navigator.onLine) {
    void replayOutbox(queryClient).then(() => deltaSync(queryClient));
  }

  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.clearInterval(timer);
  };
}
