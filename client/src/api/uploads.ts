import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export type UploadPhotoKind = 'bill' | 'receipt' | 'crop' | 'general';

export async function uploadCompressedPhoto(
  dataUrl: string,
  kind: UploadPhotoKind = 'general',
  options: { requireOnline?: boolean; headers?: Record<string, string> } = {}
): Promise<string> {
  if (!options.requireOnline && typeof navigator !== 'undefined' && !navigator.onLine) {
    return dataUrl;
  }

  try {
    const res = await apiClient.post<ApiEnvelope<{ url: string }>>(
      '/uploads',
      {
        data_url: dataUrl,
        kind
      },
      options.headers ? { headers: options.headers } : undefined
    );
    return res.data.data.url;
  } catch (err) {
    if (!options.requireOnline) {
      return dataUrl;
    }
    throw err;
  }
}
