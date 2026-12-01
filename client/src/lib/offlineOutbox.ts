import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type OutboxMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type OutboxStatus = 'pending' | 'needs_attention';

export interface OutboxEntry {
  id: string;
  method: OutboxMethod;
  url: string;
  body: Record<string, unknown> | null;
  client_uuid: string;
  createdAt: string;
  attempts: number;
  status: OutboxStatus;
  lastError: string | null;
  errorCode: string | null;
  fieldErrors?: Record<string, string>;
  serverConflict?: Record<string, unknown> | null;
  nextRetryAt: number;
}

interface KrishiOfflineDB extends DBSchema {
  outbox: {
    key: string;
    value: OutboxEntry;
    indexes: { 'by-created': string };
  };
}

let dbPromise: Promise<IDBPDatabase<KrishiOfflineDB>> | null = null;

function getDb(): Promise<IDBPDatabase<KrishiOfflineDB>> {
  if (!dbPromise) {
    dbPromise = openDB<KrishiOfflineDB>('krishios-offline', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('outbox')) {
          const store = db.createObjectStore('outbox', { keyPath: 'id' });
          store.createIndex('by-created', 'createdAt');
        }
      }
    });
  }
  return dbPromise;
}

export async function enqueueOutboxItem(input: {
  method: OutboxMethod;
  url: string;
  body: Record<string, unknown> | null;
  client_uuid: string;
}): Promise<OutboxEntry> {
  const db = await getDb();
  const existingAll = await db.getAllFromIndex('outbox', 'by-created');
  const duplicate = existingAll.find(
    (item) => item.client_uuid === input.client_uuid && item.url === input.url && item.method === input.method
  );
  if (duplicate) {
    return duplicate;
  }

  const entry: OutboxEntry = {
    id: crypto.randomUUID(),
    method: input.method,
    url: input.url,
    body: input.body,
    client_uuid: input.client_uuid,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: 'pending',
    lastError: null,
    errorCode: null,
    fieldErrors: {},
    serverConflict: null,
    nextRetryAt: 0
  };
  await db.put('outbox', entry);
  return entry;
}

export async function listOutboxItems(): Promise<OutboxEntry[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  const rows = await db.getAllFromIndex('outbox', 'by-created');
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateOutboxItem(entry: OutboxEntry): Promise<void> {
  const db = await getDb();
  await db.put('outbox', entry);
}

export async function removeOutboxItem(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('outbox', id);
}

export async function clearOutbox(): Promise<void> {
  const db = await getDb();
  await db.clear('outbox');
}
