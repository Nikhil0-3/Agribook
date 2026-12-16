const DEFAULT_MANDI_API_BASE = 'https://api.data.gov.in';
const DEFAULT_RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';
const UPSTREAM_TIMEOUT_MS = 10_000;

export const config = {
  regions: ['bom1']
};

const NO_CACHE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Vercel-CDN-Cache-Control': 'no-store'
};

function redactApiKey(text: string, apiKey: string): string {
  if (!apiKey) return text;
  let safe = text.split(apiKey).join('[REDACTED]');
  const encoded = encodeURIComponent(apiKey);
  if (encoded !== apiKey) {
    safe = safe.split(encoded).join('[REDACTED]');
  }
  return safe;
}

function jsonError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...NO_CACHE_HEADERS
    }
  });
}

export async function GET(request: Request): Promise<Response> {
  const apiKey = (process.env.MANDI_API_KEY ?? '').trim();
  if (!apiKey) {
    return jsonError(502, 'UPSTREAM_FAILED', 'MANDI_API_KEY is not configured on proxy');
  }

  const baseUrl =
    (process.env.MANDI_API_BASE ?? '').trim().replace(/\/+$/, '') || DEFAULT_MANDI_API_BASE;
  const resourceId = (process.env.MANDI_RESOURCE_ID ?? '').trim() || DEFAULT_RESOURCE_ID;

  const incomingUrl = new URL(request.url);
  const incomingParams = incomingUrl.searchParams;

  const rawLimit = Number(incomingParams.get('limit') ?? '1000');
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(1000, Math.floor(rawLimit)) : 1000;
  const rawOffset = Number(incomingParams.get('offset') ?? '0');
  const offset =
    Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

  const queryPairs: Array<[string, string]> = [
    ['api-key', apiKey],
    ['format', 'json'],
    ['limit', String(limit)],
    ['offset', String(offset)]
  ];

  const stateFilter = incomingParams.get('filters[state.keyword]')?.trim();
  if (stateFilter) {
    queryPairs.push(['filters[state.keyword]', stateFilter]);
  }

  const optionalFilters = [
    'filters[district]',
    'filters[market]',
    'filters[commodity]',
    'filters[variety]',
    'filters[grade]'
  ] as const;
  for (const key of optionalFilters) {
    const val = incomingParams.get(key)?.trim();
    if (val) {
      queryPairs.push([key, val]);
    }
  }

  const upstreamUrl = `${baseUrl}/resource/${encodeURIComponent(resourceId)}?${queryPairs
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')}`;

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json'
      }
    });

    const rawBody = await upstreamRes.text();
    if (!upstreamRes.ok) {
      const snippet = redactApiKey(rawBody, apiKey).slice(0, 160);
      return jsonError(
        502,
        'UPSTREAM_FAILED',
        `Upstream data.gov.in returned HTTP ${upstreamRes.status}${snippet ? `: ${snippet}` : ''}`
      );
    }

    try {
      JSON.parse(rawBody);
    } catch {
      return jsonError(502, 'UPSTREAM_FAILED', 'Upstream data.gov.in returned invalid JSON');
    }

    return new Response(rawBody, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...NO_CACHE_HEADERS
      }
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const rawMsg = isTimeout
      ? 'Upstream data.gov.in timed out after 10s'
      : err instanceof Error
        ? err.message
        : String(err);
    return jsonError(502, 'UPSTREAM_FAILED', redactApiKey(rawMsg, apiKey));
  } finally {
    clearTimeout(timeoutHandle);
  }
}
