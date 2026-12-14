import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type OutboxMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type OutboxStatus = 'pending' | 'needs_attention';

export const MAX_QUEUED_PHOTOS = 10;
export const MAX_QUEUED_PHOTO_BYTES = 3 * 1024 * 1024;
export const QUEUED_PHOTO_PREFIX = 'queued-photo://';

export class PhotoQueueLimitError extends Error {
  readonly code = 'PHOTO_QUEUE_LIMIT_EXCEEDED';
  constructor(message = 'Sync your pending entries before adding more photos') {
    super(message);
    this.name = 'PhotoQueueLimitError';
  }
}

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

export interface QueuedPhotoEntry {
  id: string;
  blob: Blob;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
}

interface KrishiOfflineDB extends DBSchema {
  outbox: {
    key: string;
    value: OutboxEntry;
    indexes: { 'by-created': string };
  };
  photo_queue: {
    key: string;
    value: QueuedPhotoEntry;
    indexes: { 'by-created': string };
  };
}

let dbPromise: Promise<IDBPDatabase<KrishiOfflineDB>> | null = null;

function getDb(): Promise<IDBPDatabase<KrishiOfflineDB>> {
  if (!dbPromise) {
    dbPromise = openDB<KrishiOfflineDB>('krishios-offline', 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('outbox')) {
          const store = db.createObjectStore('outbox', { keyPath: 'id' });
          store.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('photo_queue')) {
          const photoStore = db.createObjectStore('photo_queue', { keyPath: 'id' });
          photoStore.createIndex('by-created', 'createdAt');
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

export async function listQueuedPhotos(): Promise<QueuedPhotoEntry[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  const rows = await db.getAllFromIndex('photo_queue', 'by-created');
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function enqueueQueuedPhoto(
  blob: Blob,
  id: string = crypto.randomUUID()
): Promise<QueuedPhotoEntry> {
  const db = await getDb();
  const existing = await db.getAllFromIndex('photo_queue', 'by-created');
  const existingSame = existing.find((item) => item.id === id);
  const otherItems = existingSame ? existing.filter((item) => item.id !== id) : existing;
  const usedBytes = otherItems.reduce((sum, item) => sum + (item.sizeBytes || item.blob.size || 0), 0);

  if (otherItems.length >= MAX_QUEUED_PHOTOS || usedBytes + blob.size > MAX_QUEUED_PHOTO_BYTES) {
    throw new PhotoQueueLimitError();
  }

  const entry: QueuedPhotoEntry = {
    id,
    blob,
    sizeBytes: blob.size,
    mimeType: blob.type || 'image/jpeg',
    createdAt: existingSame?.createdAt ?? new Date().toISOString()
  };
  await db.put('photo_queue', entry);
  return entry;
}

export async function getQueuedPhoto(id: string): Promise<QueuedPhotoEntry | null> {
  if (!id || typeof indexedDB === 'undefined') return null;
  const db = await getDb();
  return (await db.get('photo_queue', id)) ?? null;
}

export async function removeQueuedPhoto(id: string): Promise<void> {
  if (!id || typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.delete('photo_queue', id);
}

export async function clearPhotoQueue(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.clear('photo_queue');
}

export function toQueuedPhotoUri(photoQueueId: string): string {
  return `${QUEUED_PHOTO_PREFIX}${photoQueueId}`;
}

export function extractQueuedPhotoId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith(QUEUED_PHOTO_PREFIX)) return null;
  return trimmed.slice(QUEUED_PHOTO_PREFIX.length) || null;
}
