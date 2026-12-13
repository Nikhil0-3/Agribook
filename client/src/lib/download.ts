import { apiClient } from '../api/client';

/**
 * Fetches an API file endpoint as a Blob and triggers a browser file download.
 */
export async function downloadApiBlob(
  url: string,
  fallbackFilename: string,
  params?: Record<string, string | undefined>
): Promise<string> {
  const cleanParams: Record<string, string> = {};
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value) cleanParams[key] = value;
    }
  }
  const res = await apiClient.get<Blob>(url, {
    responseType: 'blob',
    params: cleanParams
  });
  const headers = res.headers as Record<string, unknown>;
  const rawDisp = headers['content-disposition'];
  const match = typeof rawDisp === 'string' ? rawDisp.match(/filename="?([^";\n]+)"?/i) : null;
  const filename = match?.[1]?.trim() || fallbackFilename;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const objectUrl = window.URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
  }
  return filename;
}
