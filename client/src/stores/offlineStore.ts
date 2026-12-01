import { create } from 'zustand';
import { listOutboxItems, type OutboxEntry } from '../lib/offlineOutbox';

const LAST_SYNC_KEY = 'krishios_last_sync_at';

function readLastSync(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

interface OfflineStoreState {
  isOnline: boolean;
  outboxItems: OutboxEntry[];
  pendingCount: number;
  attentionCount: number;
  isSyncing: boolean;
  lastSyncAt: string | null;
  setIsOnline: (online: boolean) => void;
  setIsSyncing: (syncing: boolean) => void;
  setLastSyncAt: (ts: string) => void;
  refreshOutbox: () => Promise<OutboxEntry[]>;
}

export const useOfflineStore = create<OfflineStoreState>((set) => ({
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  outboxItems: [],
  pendingCount: 0,
  attentionCount: 0,
  isSyncing: false,
  lastSyncAt: typeof window !== 'undefined' ? readLastSync() : null,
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
