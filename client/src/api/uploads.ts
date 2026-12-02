import { apiClient } from './client';
import type { ApiEnvelope } from './plotsAndCycles';

export type UploadPhotoKind = 'bill' | 'receipt' | 'crop' | 'general';

export async function uploadCompressedPhoto(
  dataUrl: string,
  kind: UploadPhotoKind = 'general'
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return dataUrl;
  }

  const res = await apiClient.post<ApiEnvelope<{ url: string }>>('/uploads', {
    data_url: dataUrl,
    kind
  });
  return res.data.data.url;
}
