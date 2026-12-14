import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { resolveAuthImageFetchTarget } from '../../lib/mediaUrl';
import { extractQueuedPhotoId, getQueuedPhoto } from '../../lib/offlineOutbox';

export interface AuthImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
}

/**
 * Renders farm-scoped upload URLs via authenticated apiClient blob fetch
 * so Bearer JWT headers are sent under strict CSP (`img-src 'self' data: blob:`).
 * Also resolves IndexedDB `queued-photo://` entries cleanly via object URLs with
 * guaranteed `URL.revokeObjectURL` cleanup on unmount and src changes.
 */
export function AuthImage({ src, alt, ...rest }: AuthImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (extractQueuedPhotoId(src)) return '';
    const target = resolveAuthImageFetchTarget(src);
    return target.useAuthFetch ? '' : target.resolvedUrl;
  });

  useEffect(() => {
    const queuedId = extractQueuedPhotoId(src);
    if (queuedId) {
      let cancelled = false;
      let objectUrl = '';

      void getQueuedPhoto(queuedId)
        .then((entry) => {
          if (cancelled || !entry) return;
          objectUrl = URL.createObjectURL(entry.blob);
          setResolvedSrc(objectUrl);
        })
        .catch(() => {
          if (!cancelled) setResolvedSrc('');
        });

      return () => {
        cancelled = true;
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      };
    }

    const target = resolveAuthImageFetchTarget(src);
    if (!target.useAuthFetch) {
      setResolvedSrc(target.resolvedUrl);
      return;
    }

    let cancelled = false;
    let objectUrl = '';

    void apiClient
      .get<Blob>(target.resolvedUrl, { baseURL: '', responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(res.data);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedSrc('');
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src]);

  if (!resolvedSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`bg-sand-100 animate-pulse ${rest.className ?? ''}`}
      />
    );
  }

  return <img src={resolvedSrc} alt={alt} {...rest} />;
}
