import { enqueueQueuedPhoto, toQueuedPhotoUri } from '../lib/offlineOutbox';
import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export type UploadPhotoKind = 'bill' | 'receipt' | 'crop' | 'general';

export interface UploadPhotoAssetResult {
  url: string;
  key: string;
}

/**
 * Uploads a compressed Blob directly via multipart/form-data to `/uploads`
 * without ever converting it to a base64 data URL.
 */
export async function uploadCompressedPhotoBlob(
  blob: Blob,
  kind: UploadPhotoKind = 'general',
  options: { requireOnline?: boolean; headers?: Record<string, string> } = {}
): Promise<UploadPhotoAssetResult> {
  if (!options.requireOnline && typeof navigator !== 'undefined' && !navigator.onLine) {
    const queued = await enqueueQueuedPhoto(blob);
    return { url: toQueuedPhotoUri(queued.id), key: '' };
  }

  try {
    const formData = new FormData();
    formData.append('kind', kind);
    formData.append('file', blob, `${kind}-photo.jpg`);

    const res = await apiClient.post<ApiEnvelope<{ url: string; key?: string }>>(
      '/uploads',
      formData,
      {
        headers: {
          ...options.headers,
          'Content-Type': undefined
        }
      }
    );
    return {
      url: res.data.data.url,
      key: res.data.data.key ?? ''
    };
  } catch (err) {
    if (!options.requireOnline && typeof navigator !== 'undefined' && !navigator.onLine) {
      const queued = await enqueueQueuedPhoto(blob);
      return { url: toQueuedPhotoUri(queued.id), key: '' };
    }
    throw err;
  }
}

export async function uploadCompressedPhoto(
  blob: Blob,
  kind: UploadPhotoKind = 'general',
  options: { requireOnline?: boolean; headers?: Record<string, string> } = {}
): Promise<string> {
  const res = await uploadCompressedPhotoBlob(blob, kind, options);
  return res.url;
}
