import axios from 'axios';
import { APP_NAME, APP_SUPPORT_EMAIL } from '../config/brand.js';
import { logger } from '../config/logger.js';
import Village from './models/Village.js';
import { normalizeGazetteerName, type VillageSearchHit } from './villageGazetteer.js';

const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const NOMINATIM_USER_AGENT = `${APP_NAME}/2.0 (Farm Accounting; ${APP_SUPPORT_EMAIL})`;
const NOMINATIM_MIN_INTERVAL_MS = 1050;

interface NominatimAddress {
  village?: string;
  hamlet?: string;
  suburb?: string;
  town?: string;
  city?: string;
  county?: string;
  state_district?: string;
  subdistrict?: string;
  state?: string;
  postcode?: string;
  country_code?: string;
}

interface NominatimSearchRow {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
}

// Strict 1 req/sec serializer across the server process per OSM Nominatim usage policy.
let nominatimQueue: Promise<void> = Promise.resolve();
let lastNominatimCallAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function scheduleNominatimRequest<T>(task: () => Promise<T>): Promise<T> {
  const previous = nominatimQueue;
  let release!: () => void;
  nominatimQueue = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    const now = Date.now();
    const waitMs =
      lastNominatimCallAt > 0
        ? Math.max(0, NOMINATIM_MIN_INTERVAL_MS - (now - lastNominatimCallAt))
        : 0;
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    const startedAt = Date.now();
    const intervalSinceLastMs = lastNominatimCallAt > 0 ? startedAt - lastNominatimCallAt : null;
    lastNominatimCallAt = startedAt;
    logger.info(
      { interval_since_last_ms: intervalSinceLastMs },
      'Executing rate-limited Nominatim lookup'
    );
    return await task();
  } finally {
    release();
  }
}

export function _resetNominatimRateLimitForTests(): void {
  lastNominatimCallAt = 0;
}

function buildSearchQuery(rawQuery: string, hintDistrict?: string): string {
  const trimmed = rawQuery.trim();
  const lower = trimmed.toLowerCase();
  if (lower.includes('india')) return trimmed;
  if (lower.includes('maharashtra')) return `${trimmed}, India`;
  if (hintDistrict && !lower.includes(hintDistrict.toLowerCase())) {
    return `${trimmed}, ${hintDistrict}, Maharashtra, India`;
  }
  return `${trimmed}, Maharashtra, India`;
}

function hydrateCachedNominatimDoc(doc: {
  _id: unknown;
  name: string;
  names?: { en?: string; mr?: string; hi?: string } | null;
  district?: string;
  subdistrict?: string;
  state?: string;
  pincode?: string;
  lat?: number | null;
  lng?: number | null;
}): VillageSearchHit | null {
  if (
    typeof doc.lat !== 'number' ||
    !Number.isFinite(doc.lat) ||
    typeof doc.lng !== 'number' ||
    !Number.isFinite(doc.lng)
  ) {
    return null;
  }

  return {
    id: String(doc._id),
    lgd_code: null,
    name: doc.name,
    exact_name: doc.name,
    names: {
      en: doc.names?.en ?? doc.name,
      mr: doc.names?.mr ?? '',
      hi: doc.names?.hi ?? ''
    },
    district: doc.district ?? '',
    subdistrict: doc.subdistrict ?? '',
    state: doc.state ?? 'Maharashtra',
    pincode: doc.pincode ?? '',
    country: 'IN',
    lat: doc.lat,
    lng: doc.lng,
    source: 'nominatim',
    approx: false
  };
}

/**
 * Look up a village via OpenStreetMap Nominatim with DB caching in `villages`
 * and strict <= 1 request/second rate limiting. Returns null on misses or errors
 * so the caller falls through to the taluka centre fallback.
 */
export async function lookupNominatimVillage(
  query: string,
  hintDistrict?: string
): Promise<VillageSearchHit | null> {
  const normQuery = normalizeGazetteerName(query);
  if (normQuery.length < 3) return null;

  const existing = await Village.findOne({
    source: 'nominatim',
    aliases: normQuery
  }).lean();

  if (existing) {
    logger.info({ q: normQuery, cached: true }, 'Nominatim village cache hit');
    return hydrateCachedNominatimDoc(existing);
  }

  return scheduleNominatimRequest(async () => {
    // Re-check DB inside lock in case a concurrent caller already populated this query.
    const cachedAgain = await Village.findOne({
      source: 'nominatim',
      aliases: normQuery
    }).lean();
    if (cachedAgain) {
      logger.info({ q: normQuery, cached: true }, 'Nominatim village cache hit');
      return hydrateCachedNominatimDoc(cachedAgain);
    }

    const searchQuery = buildSearchQuery(query, hintDistrict);
    const searchQueryNorm = normalizeGazetteerName(searchQuery);

    try {
      const resp = await axios.get<NominatimSearchRow[]>(NOMINATIM_SEARCH_URL, {
        params: {
          q: searchQuery,
          format: 'jsonv2',
          addressdetails: 1,
          limit: 3,
          countrycodes: 'in'
        },
        headers: {
          'User-Agent': NOMINATIM_USER_AGENT,
          'Accept-Language': 'en'
        },
        timeout: 8000
      });

      const rows = Array.isArray(resp.data) ? resp.data : [];
      const best =
        rows.find((r) => {
          const st = r.address?.state?.toLowerCase() ?? '';
          return st.includes('maharashtra') && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon));
        }) ??
        rows.find((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)));

      if (!best) {
        logger.info({ q: normQuery, search_query: searchQuery, hit: false }, 'Nominatim returned no match');
        await Village.create({
          name: query.trim(),
          names: { en: query.trim(), mr: '', hi: '' },
          aliases: Array.from(new Set([normQuery, searchQueryNorm].filter(Boolean))),
          district: hintDistrict ?? '',
          subdistrict: '',
          state: 'Maharashtra',
          pincode: '',
          lat: null,
          lng: null,
          source: 'nominatim'
        });
        return null;
      }

      const lat = Number(best.lat);
      const lng = Number(best.lon);
      const addr = best.address ?? {};
      const resolvedName =
        addr.village ??
        addr.hamlet ??
        addr.town ??
        addr.suburb ??
        addr.city ??
        (best.name?.trim() || query.trim());
      const district = (addr.state_district ?? addr.county ?? hintDistrict ?? '').replace(/\s+District$/i, '').trim();
      const subdistrict = (addr.subdistrict ?? '').replace(/\s+Taluka$/i, '').trim();
      const state = addr.state ?? 'Maharashtra';
      const pincode = addr.postcode ?? '';

      const aliasSet = Array.from(
        new Set(
          [normQuery, searchQueryNorm, normalizeGazetteerName(resolvedName), query.trim().toLowerCase()].filter(Boolean)
        )
      );

      const saved = await Village.create({
        name: resolvedName,
        names: { en: resolvedName, mr: '', hi: '' },
        aliases: aliasSet,
        district,
        subdistrict,
        state,
        pincode,
        lat,
        lng,
        source: 'nominatim'
      });

      logger.info(
        {
          q: normQuery,
          search_query: searchQuery,
          resolved_name: resolvedName,
          lat,
          lng,
          hit: true
        },
        'Nominatim village geocoded and cached'
      );

      return hydrateCachedNominatimDoc(saved.toObject());
    } catch (err) {
      logger.warn(
        {
          q: normQuery,
          search_query: searchQuery,
          err: err instanceof Error ? err.message : String(err)
        },
        'Nominatim lookup failed, falling back'
      );
      return null;
    }
  });
}
