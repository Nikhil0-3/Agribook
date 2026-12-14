import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { resolveAuthImageFetchTarget } from '../../lib/mediaUrl';

export interface AuthImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
}

/**
 * Renders farm-scoped upload URLs via authenticated apiClient blob fetch
 * so Bearer JWT headers are sent under strict CSP (`img-src 'self' data: blob:`).
 * Relative URLs are resolved against the API base without double-prefixing;
 * external `http(s)://` URLs are passed through unchanged.
 */
export function AuthImage({ src, alt, ...rest }: AuthImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    const target = resolveAuthImageFetchTarget(src);
    return target.useAuthFetch ? '' : target.resolvedUrl;
  });

  useEffect(() => {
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
