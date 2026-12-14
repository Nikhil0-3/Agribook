import { create } from 'zustand';
import { listOutboxItems, removeQueuedPhoto, type OutboxEntry } from '../lib/offlineOutbox';

const LAST_SYNC_KEY = 'krishios_last_sync_at';
const FAILED_PHOTO_UPLOADS_KEY = 'agribook_failed_photo_uploads_v1';

export interface FailedPhotoUpload {
  expenseId: string;
  clientUuid?: string;
  cycleId?: string;
  photoQueueId: string;
  error: string;
  failedAt: string;
}

function readLastSync(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

function readFailedPhotoUploads(): Record<string, FailedPhotoUpload> {
  try {
    const raw = localStorage.getItem(FAILED_PHOTO_UPLOADS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};

    // Never persist base64 dataUrls in localStorage; keep only IndexedDB-backed entries
    const sanitized: Record<string, FailedPhotoUpload> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const row = val as Record<string, unknown>;
      if (typeof row.photoQueueId === 'string' && row.photoQueueId) {
        sanitized[key] = {
          expenseId: typeof row.expenseId === 'string' ? row.expenseId : key,
          clientUuid: typeof row.clientUuid === 'string' ? row.clientUuid : undefined,
          cycleId: typeof row.cycleId === 'string' ? row.cycleId : undefined,
          photoQueueId: row.photoQueueId,
          error: typeof row.error === 'string' ? row.error : '',
          failedAt: typeof row.failedAt === 'string' ? row.failedAt : ''
        };
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

function writeFailedPhotoUploads(map: Record<string, FailedPhotoUpload>): void {
  try {
    localStorage.setItem(FAILED_PHOTO_UPLOADS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

interface OfflineStoreState {
  isOnline: boolean;
  outboxItems: OutboxEntry[];
  pendingCount: number;
  attentionCount: number;
  isSyncing: boolean;
  lastSyncAt: string | null;
  failedPhotoUploads: Record<string, FailedPhotoUpload>;
  setIsOnline: (online: boolean) => void;
  setIsSyncing: (syncing: boolean) => void;
  setLastSyncAt: (ts: string) => void;
  setFailedPhotoUpload: (entry: FailedPhotoUpload) => void;
  clearFailedPhotoUpload: (expenseId: string, clientUuid?: string) => void;
  refreshOutbox: () => Promise<OutboxEntry[]>;
}

export const useOfflineStore = create<OfflineStoreState>((set) => ({
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  outboxItems: [],
  pendingCount: 0,
  attentionCount: 0,
  isSyncing: false,
  lastSyncAt: typeof window !== 'undefined' ? readLastSync() : null,
  failedPhotoUploads: typeof window !== 'undefined' ? readFailedPhotoUploads() : {},
  setIsOnline: (isOnline) => set({ isOnline }),
  setIsSyncing: (isSyncing) => set({ isSyncing }),
  setLastSyncAt: (ts) => {
    try {
      localStorage.setItem(LAST_SYNC_KEY, ts);
    } catch {
      // Ignore storage quota errors
    }
    set({ lastSyncAt: ts });
  },
  setFailedPhotoUpload: (entry) =>
    set((state) => {
      const next = { ...state.failedPhotoUploads, [entry.expenseId]: entry };
      writeFailedPhotoUploads(next);
      return { failedPhotoUploads: next };
    }),
  clearFailedPhotoUpload: (expenseId, clientUuid) =>
    set((state) => {
      const next = { ...state.failedPhotoUploads };
      const removedIds: string[] = [];
      if (next[expenseId]?.photoQueueId) {
        removedIds.push(next[expenseId]!.photoQueueId);
      }
      delete next[expenseId];
      if (clientUuid) {
        for (const [key, val] of Object.entries(next)) {
          if (val.clientUuid === clientUuid) {
            if (val.photoQueueId) removedIds.push(val.photoQueueId);
            delete next[key];
          }
        }
      }
      writeFailedPhotoUploads(next);
      for (const qId of removedIds) {
        void removeQueuedPhoto(qId);
      }
      return { failedPhotoUploads: next };
    }),
  refreshOutbox: async () => {
    const items = await listOutboxItems();
    const pendingCount = items.filter((i) => i.status === 'pending').length;
    const attentionCount = items.filter((i) => i.status === 'needs_attention').length;
    set({
      outboxItems: items,
      pendingCount,
      attentionCount
    });
    return items;
  }
}));
