import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export type UploadPhotoKind = 'bill' | 'receipt' | 'crop' | 'general';

export interface UploadPhotoAssetResult {
  url: string;
  key: string;
}

export async function uploadCompressedPhotoAsset(
  dataUrl: string,
  kind: UploadPhotoKind = 'general',
  options: { requireOnline?: boolean; headers?: Record<string, string> } = {}
): Promise<UploadPhotoAssetResult> {
  if (!options.requireOnline && typeof navigator !== 'undefined' && !navigator.onLine) {
    return { url: dataUrl, key: '' };
  }

  try {
    const res = await apiClient.post<ApiEnvelope<{ url: string; key?: string }>>(
      '/uploads',
      {
        data_url: dataUrl,
        kind
      },
      options.headers ? { headers: options.headers } : undefined
    );
    return {
      url: res.data.data.url,
      key: res.data.data.key ?? ''
    };
  } catch (err) {
    if (!options.requireOnline && typeof navigator !== 'undefined' && !navigator.onLine) {
      return { url: dataUrl, key: '' };
    }
    throw err;
  }
}

export async function uploadCompressedPhoto(
  dataUrl: string,
  kind: UploadPhotoKind = 'general',
  options: { requireOnline?: boolean; headers?: Record<string, string> } = {}
): Promise<string> {
  try {
    const res = await uploadCompressedPhotoAsset(dataUrl, kind, options);
    return res.url;
  } catch (err) {
    if (!options.requireOnline) {
      return dataUrl;
    }
    throw err;
  }
}
