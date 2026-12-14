import { apiClient } from '../api/client';

const PROTECTED_UPLOAD_RE =
  /\/(?:api\/v1\/)?uploads\/[a-zA-Z0-9_-]+\/(?:bill|receipt|crop|general)\/[a-zA-Z0-9._-]+(?:[?#].*)?$/i;

/**
 * Resolve stored upload/photo URLs against the configured API base.
 * - Absolute URLs (`http://` / `https://`, `data:`, `blob:`) are returned unchanged.
 * - Relative URLs (`/api/v1/uploads/...` or `/uploads/...`) are resolved against `apiBase`
 *   without ever prepending `apiBase`'s path prefix twice.
 */
export function resolveUploadMediaUrl(
  rawSrc: string,
  apiBase = apiClient.defaults.baseURL || '/api/v1'
): string {
  const trimmed = rawSrc.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const cleanSrc = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleanBase = (apiBase || '/api/v1').trim().replace(/\/+$/, '');

  if (/^https?:\/\//i.test(cleanBase)) {
    try {
      const parsed = new URL(cleanBase);
      const basePath = parsed.pathname.replace(/\/+$/, '');
      if (basePath && (cleanSrc === basePath || cleanSrc.startsWith(`${basePath}/`))) {
        return `${parsed.origin}${cleanSrc}`;
      }
      return `${parsed.origin}${basePath}${cleanSrc}`;
    } catch {
      return cleanSrc;
    }
  }

  if (cleanBase && (cleanSrc === cleanBase || cleanSrc.startsWith(`${cleanBase}/`))) {
    return cleanSrc;
  }
  return `${cleanBase}${cleanSrc}`;
}

export function resolveAuthImageFetchTarget(
  rawSrc: string,
  apiBase = apiClient.defaults.baseURL || '/api/v1'
): { resolvedUrl: string; useAuthFetch: boolean } {
  const resolvedUrl = resolveUploadMediaUrl(rawSrc, apiBase);
  if (!resolvedUrl) return { resolvedUrl: '', useAuthFetch: false };
  if (resolvedUrl.startsWith('data:') || resolvedUrl.startsWith('blob:')) {
    return { resolvedUrl, useAuthFetch: false };
  }

  if (/^https?:\/\//i.test(resolvedUrl)) {
    try {
      const parsed = new URL(resolvedUrl);
      const isApiOrigin = /^https?:\/\//i.test(apiBase)
        ? parsed.origin === new URL(apiBase).origin
        : typeof window !== 'undefined' && parsed.origin === window.location.origin;
      return {
        resolvedUrl,
        useAuthFetch: isApiOrigin && PROTECTED_UPLOAD_RE.test(parsed.pathname)
      };
    } catch {
      return { resolvedUrl, useAuthFetch: false };
    }
  }

  return {
    resolvedUrl,
    useAuthFetch: PROTECTED_UPLOAD_RE.test(resolvedUrl)
  };
}
