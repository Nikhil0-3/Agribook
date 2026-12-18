import axios from 'axios';
import type { Request } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  ensureCommoditiesSeeded,
  normalizeCommodityToken,
  resolveCanonicalCommodity,
  upsertDiscoveredCommodities
} from '../db/commoditiesCatalog.js';
import { findMaharashtraCoords, haversineDistanceKm } from '../db/maharashtraPlaces.js';
import CommodityMaster, {
  COMMODITY_CATEGORIES,
  type CommodityCategory
} from '../db/models/CommodityMaster.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import MandiPriceMonthly from '../db/models/MandiPriceMonthly.js';
import MarketSyncRun from '../db/models/MarketSyncRun.js';
import PriceForecast from '../db/models/PriceForecast.js';
import Sale from '../db/models/Sale.js';
import UserPlace from '../db/models/UserPlace.js';
import { MIN_FORECAST_HISTORY_DAYS } from '../jobs/forecastRefresh.job.js';
import { getScope } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { convertRateToPerQuintalPaise } from './sale.service.js';

const DEFAULT_MANDI_API_BASE = 'https://api.data.gov.in';
const DEFAULT_RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';
const DEFAULT_AGMARKNET_FALLBACK_URL = 'http://164.100.61.198/SearchCmmMkt.aspx';
const MAX_PAGES_STATE = 200;
const PAGE_LIMIT = 1000;
const SYNC_RUN_BUDGET_MS = 5 * 60 * 1000;
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 10 : 2000;
const MAX_RETRIES = 3;
const COOLDOWN_MS = 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export type MandiSyncSource = 'data.gov.in' | 'data.gov.in-via-proxy' | 'agmarknet' | 'none';

export interface FarmSyncSummary {
  farm_id: string;
  skipped: boolean;
  cooldown_active: boolean;
  cooldown_remaining_seconds: number;
  source: MandiSyncSource;
  pages_fetched: number;
  distinct_commodities: number;
  distinct_markets: number;
  commodities_synced: string[];
  rows_upserted: number;
  duration_ms: number;
  fetched_at: string;
  last_sync_at: string | null;
  budget_used: number;
  budget_limit: number;
  status: 'succeeded' | 'no_data_from_source' | 'skipped';
  upstream_status: number | null;
  upstream_body_snippet: string;
}

export interface GlobalMandiSyncSummary {
  run_id: string | null;
  skipped: boolean;
  cooldown_active: boolean;
  cooldown_remaining_seconds: number;
  source: MandiSyncSource;
  states: string[];
  pages_fetched: number;
  rows_upserted: number;
  distinct_commodities: number;
  distinct_markets: number;
  commodities_synced: string[];
  duration_ms: number;
  fetched_at: string;
  last_sync_at: string | null;
  budget_used: number;
  budget_limit: number;
  status: 'succeeded' | 'no_data_from_source' | 'skipped';
  upstream_status: number | null;
  upstream_body_snippet: string;
}

export interface CachedMarketSnapshot {
  arrival_date: Date | null;
  fetched_at: Date | null;
  last_sync_at: string | null;
  budget_used: number;
  budget_limit: number;
  total_rows: number;
  items: Array<{
    id: string;
    commodity: string;
    commodity_key: string;
    market: string;
    district: string;
    state: string;
    arrival_date: Date;
    min_paise: number;
    max_paise: number;
    modal_paise: number;
    unit: string;
    fetched_at: Date;
  }>;
}

export class MarketSyncBudgetExhaustedError extends Error {
  public readonly statusCode = 429;
  public readonly code = 'SYNC_BUDGET_EXHAUSTED';
  public readonly budgetUsed: number;
  public readonly budgetLimit: number;
  public readonly cached: CachedMarketSnapshot;

  constructor(budgetUsed: number, budgetLimit: number, cached: CachedMarketSnapshot) {
    super("Today's price refresh limit is used up. Showing saved prices.");
    this.name = 'MarketSyncBudgetExhaustedError';
    this.budgetUsed = budgetUsed;
    this.budgetLimit = budgetLimit;
    this.cached = cached;
    Object.setPrototypeOf(this, MarketSyncBudgetExhaustedError.prototype);
  }
}

export function getDailySyncBudgetLimit(): number {
  const raw = process.env.MARKET_DAILY_SYNC_BUDGET;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return Math.floor(parsed);
    }
  }
  return env.MARKET_DAILY_SYNC_BUDGET;
}

function getTodayIstStart(): Date {
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const ymd = istNow.toISOString().slice(0, 10);
  return new Date(`${ymd}T00:00:00.000+05:30`);
}

export async function getTodaySyncBudgetUsage(): Promise<{ used: number; limit: number }> {
  const [used, limit] = await Promise.all([
    MarketSyncRun.countDocuments({ started_at: { $gte: getTodayIstStart() } }),
    Promise.resolve(getDailySyncBudgetLimit())
  ]);
  return { used, limit };
}

export async function getLatestSucceededSyncAt(): Promise<string | null> {
  const row = await MarketSyncRun.findOne({ status: 'succeeded' })
    .sort({ finished_at: -1, started_at: -1 })
    .select('finished_at started_at')
    .lean();
  const dt = row?.finished_at ?? row?.started_at ?? null;
  return dt ? dt.toISOString() : null;
}

export async function getCachedMarketSnapshot(
  budgetUsed: number,
  budgetLimit: number,
  limit = 50
): Promise<CachedMarketSnapshot> {
  const [latestDoc, lastSyncAt] = await Promise.all([
    MandiPrice.findOne().sort({ arrival_date: -1 }).select('arrival_date fetched_at').lean(),
    getLatestSucceededSyncAt()
  ]);

  if (!latestDoc) {
    return {
      arrival_date: null,
      fetched_at: null,
      last_sync_at: lastSyncAt,
      budget_used: budgetUsed,
      budget_limit: budgetLimit,
      total_rows: 0,
      items: []
    };
  }

  const [rows, totalRows] = await Promise.all([
    MandiPrice.find({ arrival_date: latestDoc.arrival_date })
      .sort({ modal_paise: -1, market: 1 })
      .limit(limit)
      .lean(),
    MandiPrice.countDocuments({ arrival_date: latestDoc.arrival_date })
  ]);

  return {
    arrival_date: latestDoc.arrival_date,
    fetched_at: latestDoc.fetched_at,
    last_sync_at: lastSyncAt,
    budget_used: budgetUsed,
    budget_limit: budgetLimit,
    total_rows: totalRows,
    items: rows.map((r) => ({
      id: r._id.toString(),
      commodity: r.commodity,
      commodity_key: r.commodity_key,
      market: r.market,
      district: r.district,
      state: r.state,
      arrival_date: r.arrival_date,
      min_paise: r.min_paise,
      max_paise: r.max_paise,
      modal_paise: r.modal_paise,
      unit: r.unit,
      fetched_at: r.fetched_at
    }))
  };
}

let globalCooldownCache: { at: number; summary: GlobalMandiSyncSummary } | null = null;
let inFlightGlobalSync: Promise<GlobalMandiSyncSummary> | null = null;

export function resetMandiSyncCooldown(): void {
  globalCooldownCache = null;
}

export function isMarketConfigured(): boolean {
  return Boolean(getMandiProxyUrl() || getMandiApiKey());
}

export function assertMarketConfigured(): void {
  if (!isMarketConfigured()) {
    throw new AppError(
      503,
      'MARKET_NOT_CONFIGURED',
      'Market prices are not configured because MANDI_API_KEY / APMC_API_KEY is missing'
    );
  }
}

function getMandiProxyUrl(): string {
  return (process.env.MANDI_PROXY_URL ?? env.MANDI_PROXY_URL ?? '').trim().replace(/\/+$/, '');
}

function getMandiApiBase(): string {
  const raw = (process.env.MANDI_API_BASE ?? env.MANDI_API_BASE ?? '').trim();
  return (raw || DEFAULT_MANDI_API_BASE).replace(/\/+$/, '');
}

function getMandiApiKey(): string {
  const mandiKey = (process.env.MANDI_API_KEY ?? env.MANDI_API_KEY ?? '').trim();
  if (mandiKey) return mandiKey;
  return (process.env.APMC_API_KEY ?? env.APMC_API_KEY ?? '').trim();
}

function getMandiResourceId(): string {
  const mandiRes = (process.env.MANDI_RESOURCE_ID ?? env.MANDI_RESOURCE_ID ?? '').trim();
  if (mandiRes) return mandiRes;
  return (process.env.APMC_RESOURCE_ID ?? env.APMC_RESOURCE_ID ?? '').trim() || DEFAULT_RESOURCE_ID;
}

function getAgmarknetFallbackUrl(): string {
  const raw = (process.env.AGMARKNET_API_BASE ?? env.AGMARKNET_API_BASE ?? '').trim();
  return raw || DEFAULT_AGMARKNET_FALLBACK_URL;
}

export interface DataGovMandiUrlFilters {
  state?: string;
  district?: string;
  market?: string;
  commodity?: string;
  variety?: string;
  grade?: string;
}

function buildFilterQueryPairs(filters?: DataGovMandiUrlFilters): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const f = filters ?? {};
  if (f.state?.trim()) {
    pairs.push(['filters[state.keyword]', f.state.trim()]);
  }
  const nonStateFilters = ['district', 'market', 'commodity', 'variety', 'grade'] as const;
  for (const key of nonStateFilters) {
    const value = f[key]?.trim();
    if (value) {
      pairs.push([`filters[${key}]`, value]);
    }
  }
  return pairs;
}

/**
 * Builds the data.gov.in resource request URL.
 * Note: data.gov.in requires the `.keyword` suffix ONLY on `filters[state.keyword]`;
 * all other filters (district, market, commodity, variety, grade) must omit `.keyword`.
 */
export function buildDataGovMandiUrl(options: {
  baseUrl?: string;
  resourceId?: string;
  apiKey: string;
  limit?: number;
  offset?: number;
  filters?: DataGovMandiUrlFilters;
}): string {
  const base = (options.baseUrl ?? getMandiApiBase()).replace(/\/+$/, '');
  const resourceId = (options.resourceId ?? getMandiResourceId()).trim();
  const queryPairs: Array<[string, string]> = [
    ['api-key', options.apiKey],
    ['format', 'json'],
    ['limit', String(options.limit ?? PAGE_LIMIT)],
    ['offset', String(options.offset ?? 0)],
    ...buildFilterQueryPairs(options.filters)
  ];

  const qs = queryPairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${base}/resource/${encodeURIComponent(resourceId)}?${qs}`;
}

/**
 * Builds the Vercel Mumbai proxy URL without attaching any API key
 * (the proxy injects MANDI_API_KEY server-side on Vercel).
 */
export function buildMandiProxyUrl(options: {
  proxyUrl?: string;
  limit?: number;
  offset?: number;
  filters?: DataGovMandiUrlFilters;
}): string {
  const base = (options.proxyUrl ?? getMandiProxyUrl()).trim().replace(/\/+$/, '');
  const queryPairs: Array<[string, string]> = [
    ['limit', String(options.limit ?? PAGE_LIMIT)],
    ['offset', String(options.offset ?? 0)],
    ...buildFilterQueryPairs(options.filters)
  ];

  const qs = queryPairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${base}?${qs}`;
}

export function redactMandiSecrets(rawText: string, explicitKey?: string): string {
  let redacted = rawText.replace(/([?&]api-key=)[^&\s]*/gi, '$1[REDACTED]');
  const secrets = [
    explicitKey,
    process.env.MANDI_API_KEY,
    env.MANDI_API_KEY,
    process.env.APMC_API_KEY,
    env.APMC_API_KEY
  ]
    .map((s) => (s ?? '').trim())
    .filter((s) => s.length >= 4);

  for (const secret of secrets) {
    redacted = redacted.split(secret).join('[REDACTED]');
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret) {
      redacted = redacted.split(encoded).join('[REDACTED]');
    }
  }
  return redacted;
}

export const redactMandiUrl = redactMandiSecrets;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getTodayUtcMidnight(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function parseApmcArrivalDate(rawDate: unknown): Date | null {
  const s = typeof rawDate === 'string' ? rawDate.trim() : '';
  if (!s) return null;

  const ddmmyyyy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (ddmmyyyy) {
    const day = Number(ddmmyyyy[1]);
    const month = Number(ddmmyyyy[2]);
    const year = Number(ddmmyyyy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const utc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
      if (
        utc.getUTCFullYear() === year &&
        utc.getUTCMonth() === month - 1 &&
        utc.getUTCDate() === day
      ) {
        return utc;
      }
    }
    return null;
  }

  const yyyymmdd = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (yyyymmdd) {
    const year = Number(yyyymmdd[1]);
    const month = Number(yyyymmdd[2]);
    const day = Number(yyyymmdd[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const utc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
      if (
        utc.getUTCFullYear() === year &&
        utc.getUTCMonth() === month - 1 &&
        utc.getUTCDate() === day
      ) {
        return utc;
      }
    }
    return null;
  }

  return null;
}

function rupeesToPaise(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

function pickField(raw: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
      return raw[key];
    }
  }
  return undefined;
}

type MasterLookupDoc = {
  canonical_key: string;
  canonical_name: string;
  names?: { en?: string; mr?: string; hi?: string } | null;
  category: CommodityCategory;
  aliases?: string[];
};

/**
 * Maps a raw data.gov.in APMC record, keeping the raw source string on `commodity`
 * while normalizing `commodity_key` via the commodities master / normalizer.
 */
export function mapApmcRecord(
  raw: Record<string, unknown>,
  fetchedAt: Date,
  runtimeMasters?: ReadonlyArray<MasterLookupDoc>
) {
  const commodity = String(pickField(raw, ['commodity', 'Commodity']) ?? '').trim();
  const market = String(pickField(raw, ['market', 'Market']) ?? '').trim();
  const arrivalDate = parseApmcArrivalDate(pickField(raw, ['arrival_date', 'Arrival_Date']));

  if (!commodity || !market || !arrivalDate) {
    return null;
  }

  const resolved = resolveCanonicalCommodity(commodity, runtimeMasters);

  return {
    commodity,
    commodity_key: resolved.canonical_key,
    market,
    district: String(pickField(raw, ['district', 'District']) ?? '').trim(),
    state: String(pickField(raw, ['state', 'State']) ?? '').trim(),
    variety: String(pickField(raw, ['variety', 'Variety']) ?? '').trim(),
    grade: String(pickField(raw, ['grade', 'Grade']) ?? '').trim(),
    arrival_date: arrivalDate,
    min_paise: rupeesToPaise(pickField(raw, ['min_price', 'Min_x0020_Price'])),
    max_paise: rupeesToPaise(pickField(raw, ['max_price', 'Max_x0020_Price'])),
    modal_paise: rupeesToPaise(pickField(raw, ['modal_price', 'Modal_x0020_Price'])),
    unit: 'quintal',
    fetched_at: fetchedAt
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildBodySnippet(payload: unknown, apiKey?: string): string {
  if (payload === undefined || payload === null) return '';
  let text: string;
  if (typeof payload === 'string') {
    text = payload;
  } else {
    try {
      text = JSON.stringify(payload);
    } catch {
      text = String(payload);
    }
  }
  return redactMandiSecrets(text, apiKey).slice(0, 200);
}

interface ApmcPagePayload {
  total?: number;
  count?: number;
  records?: Array<Record<string, unknown>>;
}

interface UpstreamPageFetchResult {
  data: ApmcPagePayload | null;
  httpStatus: number | null;
  bodySnippet: string;
  failedOrNon200: boolean;
}

export async function fetchDataGovMandiPage(options: {
  apiKey: string;
  limit?: number;
  offset?: number;
  filters?: DataGovMandiUrlFilters;
  deadlineMs?: number;
}): Promise<UpstreamPageFetchResult> {
  const proxyUrl = getMandiProxyUrl();
  const viaProxy = proxyUrl.length > 0;
  const sourceTag: 'data.gov.in' | 'data.gov.in-via-proxy' = viaProxy
    ? 'data.gov.in-via-proxy'
    : 'data.gov.in';
  const url = viaProxy
    ? buildMandiProxyUrl({
        proxyUrl,
        limit: options.limit ?? PAGE_LIMIT,
        offset: options.offset ?? 0,
        filters: options.filters
      })
    : buildDataGovMandiUrl({
        apiKey: options.apiKey,
        limit: options.limit ?? PAGE_LIMIT,
        offset: options.offset ?? 0,
        filters: options.filters
      });
  const redactedUrl = redactMandiUrl(url, viaProxy ? undefined : options.apiKey);
  const deadlineMs = options.deadlineMs ?? Date.now() + SYNC_RUN_BUDGET_MS;
  let attempt = 0;

  while (true) {
    try {
      const response = await axios.get<ApmcPagePayload>(url, {
        timeout: 20_000
      });
      const httpStatus = typeof response?.status === 'number' ? response.status : 200;
      const bodySnippet = buildBodySnippet(response?.data, options.apiKey);

      if (httpStatus === 403) {
        logger.error(
          {
            source: sourceTag,
            url: redactedUrl,
            state: options.filters?.state ?? null,
            offset: options.offset ?? 0,
            upstream_status: 403,
            upstream_body_snippet: bodySnippet
          },
          'data.gov.in rejected the API key'
        );
        return { data: null, httpStatus: 403, bodySnippet, failedOrNon200: true };
      }

      if (httpStatus < 200 || httpStatus >= 300) {
        const shouldRetry = httpStatus === 429 || httpStatus >= 500;
        if (shouldRetry && attempt < MAX_RETRIES && Date.now() + RETRY_DELAY_MS < deadlineMs) {
          attempt += 1;
          logger.warn(
            {
              source: sourceTag,
              url: redactedUrl,
              upstream_status: httpStatus,
              upstream_body_snippet: bodySnippet,
              attempt
            },
            'data.gov.in returned transient error status, retrying after backoff'
          );
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        logger.error(
          {
            source: sourceTag,
            url: redactedUrl,
            state: options.filters?.state ?? null,
            offset: options.offset ?? 0,
            upstream_status: httpStatus,
            upstream_body_snippet: bodySnippet
          },
          'data.gov.in returned non-200 status'
        );
        return { data: null, httpStatus, bodySnippet, failedOrNon200: true };
      }

      const recordsCount = Array.isArray(response?.data?.records) ? response.data.records.length : 0;

      logger.info(
        {
          source: sourceTag,
          url: redactedUrl,
          state: options.filters?.state ?? null,
          offset: options.offset ?? 0,
          upstream_status: httpStatus,
          upstream_body_snippet: bodySnippet,
          records_count: recordsCount
        },
        viaProxy ? 'data.gov.in proxy upstream response' : 'data.gov.in upstream response'
      );

      return { data: response.data, httpStatus, bodySnippet, failedOrNon200: false };
    } catch (err) {
      const httpStatus = axios.isAxiosError(err) ? (err.response?.status ?? null) : null;
      const bodySnippet = axios.isAxiosError(err)
        ? buildBodySnippet(err.response?.data ?? err.message, options.apiKey)
        : buildBodySnippet(err instanceof Error ? err.message : String(err), options.apiKey);
      const safeErr = redactMandiSecrets(
        err instanceof Error ? err.message : String(err),
        options.apiKey
      );

      if (httpStatus === 403) {
        logger.error(
          {
            source: sourceTag,
            url: redactedUrl,
            state: options.filters?.state ?? null,
            offset: options.offset ?? 0,
            upstream_status: 403,
            upstream_body_snippet: bodySnippet
          },
          'data.gov.in rejected the API key'
        );
        return { data: null, httpStatus: 403, bodySnippet, failedOrNon200: true };
      }

      const shouldRetry =
        httpStatus === 429 || (httpStatus !== null && httpStatus >= 500) || httpStatus === null;

      if (shouldRetry && attempt < MAX_RETRIES && Date.now() + RETRY_DELAY_MS < deadlineMs) {
        attempt += 1;
        logger.warn(
          {
            source: sourceTag,
            url: redactedUrl,
            upstream_status: httpStatus,
            upstream_body_snippet: bodySnippet,
            attempt
          },
          'data.gov.in transient error, retrying after backoff'
        );
        await sleep(RETRY_DELAY_MS);
        continue;
      }

      logger.error(
        {
          source: sourceTag,
          url: redactedUrl,
          state: options.filters?.state ?? null,
          offset: options.offset ?? 0,
          upstream_status: httpStatus,
          upstream_body_snippet: bodySnippet,
          err: safeErr
        },
        'data.gov.in request failed'
      );
      return { data: null, httpStatus, bodySnippet, failedOrNon200: true };
    }
  }
}

async function fetchAgmarknetFallback(options: {
  state?: string;
  apiKey: string;
}): Promise<UpstreamPageFetchResult> {
  const fallbackUrl = getAgmarknetFallbackUrl();
  const redactedUrl = redactMandiUrl(fallbackUrl, options.apiKey);
  try {
    const response = await axios.get<ApmcPagePayload>(fallbackUrl, {
      params: options.state?.trim() ? { state: options.state.trim() } : undefined,
      timeout: 5_000
    });
    const httpStatus = typeof response?.status === 'number' ? response.status : 200;
    const bodySnippet = buildBodySnippet(response?.data, options.apiKey);
    if (httpStatus < 200 || httpStatus >= 300) {
      logger.warn(
        {
          source: 'agmarknet',
          url: redactedUrl,
          state: options.state ?? null,
          upstream_status: httpStatus,
          upstream_body_snippet: bodySnippet
        },
        'Agmarknet fallback returned non-200 status'
      );
      return { data: null, httpStatus, bodySnippet, failedOrNon200: true };
    }
    const records = Array.isArray(response?.data?.records) ? response.data.records : [];
    logger.info(
      {
        source: 'agmarknet',
        url: redactedUrl,
        state: options.state ?? null,
        upstream_status: httpStatus,
        upstream_body_snippet: bodySnippet,
        records_count: records.length
      },
      'Agmarknet fallback upstream response'
    );
    return { data: response.data, httpStatus, bodySnippet, failedOrNon200: false };
  } catch (err) {
    const httpStatus = axios.isAxiosError(err) ? (err.response?.status ?? null) : null;
    const bodySnippet = axios.isAxiosError(err)
      ? buildBodySnippet(err.response?.data ?? err.message, options.apiKey)
      : buildBodySnippet(err instanceof Error ? err.message : String(err), options.apiKey);
    const safeErr = redactMandiSecrets(
      err instanceof Error ? err.message : String(err),
      options.apiKey
    );
    logger.warn(
      {
        source: 'agmarknet',
        url: redactedUrl,
        state: options.state ?? null,
        upstream_status: httpStatus,
        upstream_body_snippet: bodySnippet,
        err: safeErr
      },
      'Agmarknet fallback request failed'
    );
    return { data: null, httpStatus, bodySnippet, failedOrNon200: true };
  }
}

export async function syncStateFromApmc(filters: {
  state?: string;
  deadlineMs?: number;
}): Promise<{
  source: MandiSyncSource;
  pages_fetched: number;
  upserted: number;
  distinct_commodities: number;
  distinct_markets: number;
  commodities: string[];
  fetched_at: Date;
  upstream_status: number | null;
  upstream_body_snippet: string;
}> {
  assertMarketConfigured();
  await ensureCommoditiesSeeded();
  const runtimeMasters = await CommodityMaster.find({ is_active: true })
    .select('canonical_key canonical_name names category aliases')
    .lean();

  const apiKey = getMandiApiKey();
  const viaProxy = getMandiProxyUrl().length > 0;
  const deadlineMs = filters.deadlineMs ?? Date.now() + SYNC_RUN_BUDGET_MS;
  const fetchedAt = new Date();
  let offset = 0;
  let pagesFetched = 0;
  let upserted = 0;
  let upstreamStatus: number | null = null;
  let upstreamBodySnippet = '';
  let sourceUsed: MandiSyncSource = viaProxy ? 'data.gov.in-via-proxy' : 'data.gov.in';
  let primaryFailedOrNon200 = false;

  const commodityKeys = new Set<string>();
  const rawCommodities = new Set<string>();
  const markets = new Set<string>();

  const upsertRecordsBatch = async (records: Array<Record<string, unknown>>) => {
    const ops = [];
    for (const raw of records) {
      const mapped = mapApmcRecord(raw, fetchedAt, runtimeMasters);
      if (!mapped) continue;
      commodityKeys.add(mapped.commodity_key);
      rawCommodities.add(mapped.commodity);
      markets.add(mapped.market);
      ops.push({
        updateOne: {
          filter: {
            commodity_key: mapped.commodity_key,
            market: mapped.market,
            arrival_date: mapped.arrival_date
          },
          update: { $set: mapped },
          upsert: true
        }
      });
    }

    if (ops.length > 0) {
      const bulkRes = await MandiPrice.collection.bulkWrite(ops, { ordered: false });
      upserted += (bulkRes.upsertedCount ?? 0) + (bulkRes.modifiedCount ?? 0);
    }
  };

  while (pagesFetched < MAX_PAGES_STATE) {
    if (Date.now() >= deadlineMs) {
      logger.warn(
        {
          source: 'data.gov.in',
          state: filters.state ?? null,
          pages_fetched: pagesFetched,
          rows_upserted: upserted
        },
        'Mandi sync 5-minute time budget reached; stopping pagination'
      );
      break;
    }

    const fetchRes = await fetchDataGovMandiPage({
      apiKey,
      limit: PAGE_LIMIT,
      offset,
      filters: filters.state?.trim() ? { state: filters.state.trim() } : undefined,
      deadlineMs
    });

    if (
      upstreamStatus === null ||
      (upstreamStatus >= 200 &&
        upstreamStatus < 300 &&
        (fetchRes.httpStatus === null || fetchRes.httpStatus >= 400))
    ) {
      upstreamStatus = fetchRes.httpStatus;
      upstreamBodySnippet = fetchRes.bodySnippet;
    }

    if (fetchRes.failedOrNon200) {
      if (pagesFetched === 0) {
        primaryFailedOrNon200 = true;
      }
      break;
    }

    const data = fetchRes.data;
    if (!data || !Array.isArray(data.records) || data.records.length === 0) {
      break;
    }

    pagesFetched += 1;
    await upsertRecordsBatch(data.records);

    offset += PAGE_LIMIT;
    if (data.records.length < PAGE_LIMIT) {
      break;
    }
  }

  // Fallback to Agmarknet ONLY when data.gov.in returned non-200 or threw.
  if (primaryFailedOrNon200 && upserted === 0) {
    const fallbackRes = await fetchAgmarknetFallback({
      state: filters.state,
      apiKey
    });
    if (!fallbackRes.failedOrNon200 && Array.isArray(fallbackRes.data?.records)) {
      sourceUsed = 'agmarknet';
      upstreamStatus = fallbackRes.httpStatus;
      upstreamBodySnippet = fallbackRes.bodySnippet;
      if (fallbackRes.data.records.length > 0) {
        pagesFetched += 1;
        await upsertRecordsBatch(fallbackRes.data.records);
      }
    }
  }

  await upsertDiscoveredCommodities(Array.from(rawCommodities));

  return {
    source: upserted > 0 ? sourceUsed : primaryFailedOrNon200 ? 'none' : sourceUsed,
    pages_fetched: pagesFetched,
    upserted,
    distinct_commodities: commodityKeys.size,
    distinct_markets: markets.size,
    commodities: Array.from(commodityKeys).sort(),
    fetched_at: fetchedAt,
    upstream_status: upstreamStatus,
    upstream_body_snippet: upstreamBodySnippet
  };
}

async function resolveDistinctActiveStates(explicitStates?: string[]): Promise<string[]> {
  const candidates =
    explicitStates && explicitStates.length > 0
      ? explicitStates
      : (
          await Farm.find({ is_active: true })
            .select('state')
            .lean()
        ).map((f) => (typeof f.state === 'string' ? f.state : ''));

  const seen = new Set<string>();
  const uniqueStates: string[] = [];
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueStates.push(trimmed);
  }
  return uniqueStates.length > 0 ? uniqueStates : ['Maharashtra'];
}

export async function syncGlobalMandiPrices(
  options: {
    states?: string[];
    force?: boolean;
    enforceCooldown60s?: boolean;
    enforceDailyBudget?: boolean;
  } = {}
): Promise<GlobalMandiSyncSummary> {
  assertMarketConfigured();
  const startedAt = Date.now();
  const budget = await getTodaySyncBudgetUsage();

  if (options.enforceDailyBudget && budget.used >= budget.limit) {
    const cached = await getCachedMarketSnapshot(budget.used, budget.limit);
    throw new MarketSyncBudgetExhaustedError(budget.used, budget.limit, cached);
  }

  if (options.enforceCooldown60s) {
    if (globalCooldownCache && Date.now() - globalCooldownCache.at < COOLDOWN_MS) {
      const remainingMs = Math.max(0, COOLDOWN_MS - (Date.now() - globalCooldownCache.at));
      return {
        ...globalCooldownCache.summary,
        cooldown_active: true,
        cooldown_remaining_seconds: Math.max(1, Math.ceil(remainingMs / 1000)),
        budget_used: budget.used,
        budget_limit: budget.limit
      };
    }
    if (inFlightGlobalSync) {
      const runningSummary = await inFlightGlobalSync;
      return {
        ...runningSummary,
        cooldown_active: true,
        cooldown_remaining_seconds: Math.round(COOLDOWN_MS / 1000)
      };
    }
  }

  if (inFlightGlobalSync) {
    return inFlightGlobalSync;
  }

  if (!options.force) {
    const sixHoursAgo = new Date(Date.now() - SIX_HOURS_MS);
    const recentRun = await MarketSyncRun.findOne({
      status: 'succeeded',
      finished_at: { $gte: sixHoursAgo }
    })
      .sort({ finished_at: -1 })
      .lean();
    if (recentRun) {
      const lastSyncIso = recentRun.finished_at
        ? recentRun.finished_at.toISOString()
        : new Date().toISOString();
      const summary: GlobalMandiSyncSummary = {
        run_id: recentRun._id.toString(),
        skipped: true,
        cooldown_active: false,
        cooldown_remaining_seconds: 0,
        source: 'none',
        states: recentRun.states ?? [],
        pages_fetched: 0,
        rows_upserted: 0,
        distinct_commodities: 0,
        distinct_markets: 0,
        commodities_synced: [],
        duration_ms: Date.now() - startedAt,
        fetched_at: lastSyncIso,
        last_sync_at: lastSyncIso,
        budget_used: budget.used,
        budget_limit: budget.limit,
        status: 'skipped',
        upstream_status: recentRun.upstream_status ?? null,
        upstream_body_snippet: recentRun.upstream_body_snippet ?? ''
      };
      logger.info(summary, 'Global mandi sync skipped (completed within last 6 hours)');
      return summary;
    }
  }

  const runPromise = (async (): Promise<GlobalMandiSyncSummary> => {
    const states = await resolveDistinctActiveStates(options.states);
    const deadlineMs = startedAt + SYNC_RUN_BUDGET_MS;
    const runDoc = await MarketSyncRun.create({
      started_at: new Date(startedAt),
      states,
      status: 'running'
    });

    try {
      let totalPages = 0;
      let totalUpserted = 0;
      const commoditySet = new Set<string>();
      let totalMarkets = 0;
      let lastFetchedAt = new Date();
      let upstreamStatus: number | null = null;
      let upstreamBodySnippet = '';
      let primarySource: MandiSyncSource = 'none';

      for (const state of states) {
        if (Date.now() >= deadlineMs) {
          logger.warn({ states, pages_fetched: totalPages }, 'Mandi sync 5-minute run budget exhausted');
          break;
        }
        const res = await syncStateFromApmc({ state, deadlineMs });
        totalPages += res.pages_fetched;
        totalUpserted += res.upserted;
        totalMarkets += res.distinct_markets;
        if (res.upserted > 0 && res.source !== 'none') {
          primarySource = res.source;
        } else if (primarySource === 'none') {
          primarySource = res.source;
        }
        for (const c of res.commodities) {
          commoditySet.add(c);
        }
        lastFetchedAt = res.fetched_at;
        if (
          upstreamStatus === null ||
          (upstreamStatus >= 200 &&
            upstreamStatus < 300 &&
            (res.upstream_status === null || res.upstream_status >= 400))
        ) {
          upstreamStatus = res.upstream_status;
          upstreamBodySnippet = res.upstream_body_snippet;
        }
      }

      const finishedAt = new Date();
      const durationMs = finishedAt.getTime() - startedAt;
      const outcomeStatus: 'succeeded' | 'no_data_from_source' =
        totalUpserted > 0 ? 'succeeded' : 'no_data_from_source';

      await MarketSyncRun.updateOne(
        { _id: runDoc._id },
        {
          $set: {
            finished_at: finishedAt,
            pages_fetched: totalPages,
            rows_upserted: totalUpserted,
            distinct_commodities: commoditySet.size,
            distinct_markets: totalMarkets,
            duration_ms: durationMs,
            status: outcomeStatus,
            upstream_status: upstreamStatus,
            upstream_body_snippet: upstreamBodySnippet,
            error: ''
          }
        }
      );

      // Do not advance last_sync_at when 0 rows were upserted.
      const lastSyncAtIso =
        totalUpserted > 0 ? finishedAt.toISOString() : await getLatestSucceededSyncAt();

      const usedAfter = budget.used + 1;
      const summary: GlobalMandiSyncSummary = {
        run_id: runDoc._id.toString(),
        skipped: false,
        cooldown_active: false,
        cooldown_remaining_seconds: Math.round(COOLDOWN_MS / 1000),
        source: primarySource,
        states,
        pages_fetched: totalPages,
        rows_upserted: totalUpserted,
        distinct_commodities: commoditySet.size,
        distinct_markets: totalMarkets,
        commodities_synced: Array.from(commoditySet).sort(),
        duration_ms: durationMs,
        fetched_at: lastFetchedAt.toISOString(),
        last_sync_at: lastSyncAtIso,
        budget_used: usedAfter,
        budget_limit: budget.limit,
        status: outcomeStatus,
        upstream_status: upstreamStatus,
        upstream_body_snippet: upstreamBodySnippet
      };

      globalCooldownCache = { at: Date.now(), summary };

      const logPayload = {
        run_id: summary.run_id,
        source: summary.source,
        status: summary.status,
        states: summary.states,
        pages_fetched: summary.pages_fetched,
        rows_upserted: summary.rows_upserted,
        distinct_commodities: summary.distinct_commodities,
        distinct_markets: summary.distinct_markets,
        duration_ms: summary.duration_ms,
        budget_used: summary.budget_used,
        budget_limit: summary.budget_limit,
        upstream_status: summary.upstream_status,
        upstream_body_snippet: summary.upstream_body_snippet
      };
      if (outcomeStatus === 'no_data_from_source') {
        logger.warn(logPayload, 'Global mandi sync returned zero rows from source');
      } else {
        logger.info(logPayload, 'Global mandi sync completed');
      }

      return summary;
    } catch (err) {
      const finishedAt = new Date();
      const rawMessage = err instanceof Error ? err.message : String(err);
      const message = redactMandiSecrets(rawMessage);
      await MarketSyncRun.updateOne(
        { _id: runDoc._id },
        {
          $set: {
            finished_at: finishedAt,
            duration_ms: finishedAt.getTime() - startedAt,
            status: 'failed',
            error: message
          }
        }
      );
      throw err;
    }
  })();

  inFlightGlobalSync = runPromise;
  try {
    return await runPromise;
  } finally {
    if (inFlightGlobalSync === runPromise) {
      inFlightGlobalSync = null;
    }
  }
}

export async function listMarketSyncRuns(limit = 20) {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit) || 20));
  const rows = await MarketSyncRun.find()
    .sort({ started_at: -1 })
    .limit(safeLimit)
    .lean();

  return rows.map((row) => ({
    id: row._id.toString(),
    started_at: row.started_at,
    finished_at: row.finished_at,
    states: row.states,
    pages_fetched: row.pages_fetched,
    rows_upserted: row.rows_upserted,
    distinct_commodities: row.distinct_commodities,
    distinct_markets: row.distinct_markets,
    duration_ms: row.duration_ms,
    status: row.status,
    upstream_status: row.upstream_status ?? null,
    upstream_body_snippet: row.upstream_body_snippet ?? '',
    error: row.error
  }));
}

export async function syncFarmMandiPrices(
  farmId: string,
  options: {
    force?: boolean;
    enforceCooldown60s?: boolean;
    enforceDailyBudget?: boolean;
    mode?: 'live' | 'manual';
    actorUserId?: string | null;
  } = {}
): Promise<FarmSyncSummary> {
  const globalSummary = await syncGlobalMandiPrices({
    force: options.force,
    enforceCooldown60s: options.enforceCooldown60s,
    enforceDailyBudget: options.enforceDailyBudget
  });

  const summary: FarmSyncSummary = {
    farm_id: farmId,
    skipped: globalSummary.skipped,
    cooldown_active: globalSummary.cooldown_active,
    cooldown_remaining_seconds: globalSummary.cooldown_remaining_seconds,
    source: globalSummary.source,
    pages_fetched: globalSummary.pages_fetched,
    distinct_commodities: globalSummary.distinct_commodities,
    distinct_markets: globalSummary.distinct_markets,
    commodities_synced: globalSummary.commodities_synced,
    rows_upserted: globalSummary.rows_upserted,
    duration_ms: globalSummary.duration_ms,
    fetched_at: globalSummary.fetched_at,
    last_sync_at: globalSummary.last_sync_at,
    budget_used: globalSummary.budget_used,
    budget_limit: globalSummary.budget_limit,
    status: globalSummary.status,
    upstream_status: globalSummary.upstream_status,
    upstream_body_snippet: globalSummary.upstream_body_snippet
  };

  if (!summary.skipped && !summary.cooldown_active) {
    await recordAudit({
      farmId,
      userId: options.actorUserId ?? null,
      action: 'SYNC_MANDI_FARM',
      entity: 'mandi_prices',
      entityId: globalSummary.run_id ?? farmId,
      after: {
        run_id: globalSummary.run_id,
        mode: options.mode ?? 'manual',
        source: summary.source,
        status: summary.status,
        pages_fetched: summary.pages_fetched,
        rows_upserted: summary.rows_upserted,
        distinct_commodities: summary.distinct_commodities,
        distinct_markets: summary.distinct_markets,
        duration_ms: summary.duration_ms,
        budget_used: summary.budget_used,
        budget_limit: summary.budget_limit,
        upstream_status: summary.upstream_status,
        upstream_body_snippet: summary.upstream_body_snippet
      },
      source: options.actorUserId ? 'farmer' : 'system'
    });
  }

  return summary;
}

async function resolveCommodityMasterAndKey(rawInput: string) {
  await ensureCommoditiesSeeded();
  const masters = await CommodityMaster.find({ is_active: true })
    .select('canonical_key canonical_name names category aliases')
    .lean();
  const resolved = resolveCanonicalCommodity(rawInput, masters);
  const master = masters.find((m) => m.canonical_key === resolved.canonical_key) ?? null;
  return {
    canonical_key: resolved.canonical_key,
    canonical_name: master?.canonical_name ?? resolved.canonical_name,
    names: master?.names
      ? {
          en: master.names.en || master.canonical_name,
          mr: master.names.mr || '',
          hi: master.names.hi || ''
        }
      : resolved.names,
    category: master?.category ?? resolved.category,
    aliases: master?.aliases ?? []
  };
}

export const DEFAULT_MANDI_TRANSPORT_PAISE_PER_QTL_KM = 300;
export const DEFAULT_ROAD_DISTANCE_FACTOR = 1.3;

export function parseRadiusKmParam(radiusParam?: string | number | null): number | null {
  if (radiusParam === undefined || radiusParam === null || String(radiusParam).trim() === '') {
    return 150;
  }
  const str = String(radiusParam).trim().toLowerCase();
  if (str === 'all' || str === '0') {
    return null;
  }
  const num = Number(str);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 150;
}

export function computeRoadDistanceKm(
  straightLineKm: number | null,
  roadDistanceFactor: number
): number | null {
  if (straightLineKm === null || !Number.isFinite(straightLineKm) || straightLineKm < 0) {
    return null;
  }
  const factor = Number.isFinite(roadDistanceFactor) && roadDistanceFactor >= 1 ? roadDistanceFactor : 1;
  return Math.round(straightLineKm * factor * 10) / 10;
}

export function computeTransportPaise(
  distanceKm: number | null,
  ratePaisePerQtlKm: number
): number | null {
  if (distanceKm === null || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return null;
  }
  return Math.round(distanceKm * Math.max(0, Math.round(ratePaisePerQtlKm)));
}

export function computeNetPaise(modalPaise: number, transportPaise: number | null): number {
  return transportPaise !== null ? modalPaise - transportPaise : modalPaise;
}

async function resolveFarmMarketSettings(farmId: string | null): Promise<{
  transportRatePaisePerQtlKm: number;
  roadDistanceFactor: number;
}> {
  if (!farmId) {
    return {
      transportRatePaisePerQtlKm: DEFAULT_MANDI_TRANSPORT_PAISE_PER_QTL_KM,
      roadDistanceFactor: DEFAULT_ROAD_DISTANCE_FACTOR
    };
  }
  const farm = await Farm.findById(farmId)
    .select('settings.mandi_transport_paise_per_qtl_km settings.road_distance_factor')
    .lean();
  const rate = farm?.settings?.mandi_transport_paise_per_qtl_km;
  const factor = farm?.settings?.road_distance_factor;
  return {
    transportRatePaisePerQtlKm:
      typeof rate === 'number' && Number.isFinite(rate) && rate >= 0
        ? Math.round(rate)
        : DEFAULT_MANDI_TRANSPORT_PAISE_PER_QTL_KM,
    roadDistanceFactor:
      typeof factor === 'number' && Number.isFinite(factor) && factor >= 1 && factor <= 5
        ? Number(factor)
        : DEFAULT_ROAD_DISTANCE_FACTOR
  };
}

async function resolveFarmReferenceCoords(
  farmId: string | null
): Promise<{ lat: number; lng: number } | null> {
  if (!farmId) return null;
  const farm = await Farm.findById(farmId).select('owner_user_id village district').lean();
  if (!farm) return null;

  if (farm.owner_user_id) {
    const defaultPlace = await UserPlace.findOne({
      user_id: farm.owner_user_id,
      is_default: true
    })
      .select('lat lng')
      .lean();
    if (defaultPlace) {
      return { lat: defaultPlace.lat, lng: defaultPlace.lng };
    }
  }

  const coords = findMaharashtraCoords(farm.village, farm.district);
  return coords ? { lat: coords.lat, lng: coords.lng } : null;
}

function extractMarketTown(marketName: string): string {
  return marketName
    .replace(/^apmc\s+/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[-,/].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeDistanceFromFarm(
  farmCoords: { lat: number; lng: number } | null,
  market: string,
  district: string
): number | null {
  if (!farmCoords) return null;
  const town = extractMarketTown(market);
  const targetCoords = findMaharashtraCoords(town, district);
  if (!targetCoords) return null;
  return haversineDistanceKm(farmCoords.lat, farmCoords.lng, targetCoords.lat, targetCoords.lng);
}

async function getLatestMarketTimestamps(filter: Record<string, unknown> = {}) {
  const latest = await MandiPrice.findOne(filter)
    .sort({ arrival_date: -1, fetched_at: -1 })
    .select('arrival_date fetched_at')
    .lean();
  return {
    arrival_date: latest?.arrival_date ?? null,
    fetched_at: latest?.fetched_at ?? null
  };
}

export async function searchMarketCommodities(params: {
  farmId: string | null;
  q?: string;
  category?: string;
  district?: string;
  date?: string;
}) {
  assertMarketConfigured();
  await ensureCommoditiesSeeded();

  const q = params.q?.trim() ?? '';
  const category = params.category?.trim().toLowerCase() ?? '';
  const district = params.district?.trim() ?? '';
  const dateStr = params.date?.trim() ?? '';

  const masterFilter: Record<string, unknown> = { is_active: true };
  if (category && COMMODITY_CATEGORIES.includes(category as CommodityCategory)) {
    masterFilter.category = category;
  }
  if (q) {
    const escaped = escapeRegex(q);
    const norm = normalizeCommodityToken(q);
    const normEscaped = norm ? escapeRegex(norm) : escaped;
    const pattern = new RegExp(escaped, 'i');
    const normPattern = new RegExp(normEscaped, 'i');
    masterFilter.$or = [
      { canonical_name: pattern },
      { canonical_key: normPattern },
      { 'names.en': pattern },
      { 'names.mr': pattern },
      { 'names.hi': pattern },
      { aliases: pattern },
      { aliases: normPattern }
    ];
  }

  const masters = await CommodityMaster.find(masterFilter)
    .sort({ canonical_name: 1 })
    .lean();

  let matchedKeys = masters.map((m) => m.canonical_key);

  if (matchedKeys.length === 0 && q && !category) {
    const rawRegex = new RegExp(escapeRegex(q), 'i');
    const distinctKeys = await MandiPrice.distinct('commodity_key', {
      $or: [{ commodity: rawRegex }, { commodity_key: rawRegex }]
    });
    matchedKeys = distinctKeys.map((k) => String(k));
  }

  if (matchedKeys.length === 0) {
    return {
      items: [],
      arrival_date: null,
      is_fallback_date: false,
      last_sync_at: await getLatestSucceededSyncAt()
    };
  }

  const baseMatch: Record<string, unknown> = {
    commodity_key: { $in: matchedKeys }
  };
  if (district) {
    baseMatch.district = new RegExp(`^${escapeRegex(district)}$`, 'i');
  }

  const todayMidnight = getTodayUtcMidnight();
  const requestedDate = dateStr ? parseDateInput(dateStr) : todayMidnight;

  // Aggregate best quote on requestedDate (if present), otherwise latest available date per commodity.
  const allRows = await MandiPrice.aggregate<{
    _id: string;
    arrival_date: Date;
    best_modal_paise: number;
    best_market: string;
    best_district: string;
    min_paise: number;
    max_paise: number;
    market_count: number;
    sample_raw: string;
  }>([
    { $match: { ...baseMatch, arrival_date: { $lte: requestedDate } } },
    { $sort: { arrival_date: -1, modal_paise: -1, market: 1 } },
    {
      $group: {
        _id: { commodity_key: '$commodity_key', arrival_date: '$arrival_date' },
        best_modal_paise: { $first: '$modal_paise' },
        best_market: { $first: '$market' },
        best_district: { $first: '$district' },
        min_paise: { $min: '$min_paise' },
        max_paise: { $max: '$max_paise' },
        market_count: { $sum: 1 },
        sample_raw: { $first: '$commodity' }
      }
    },
    { $sort: { '_id.arrival_date': -1 } },
    {
      $group: {
        _id: '$_id.commodity_key',
        arrival_date: { $first: '$_id.arrival_date' },
        best_modal_paise: { $first: '$best_modal_paise' },
        best_market: { $first: '$best_market' },
        best_district: { $first: '$best_district' },
        min_paise: { $first: '$min_paise' },
        max_paise: { $first: '$max_paise' },
        market_count: { $first: '$market_count' },
        sample_raw: { $first: '$sample_raw' }
      }
    }
  ]);

  const quoteByKey = new Map(allRows.map((r) => [r._id, r]));
  const masterByKey = new Map(masters.map((m) => [m.canonical_key, m]));

  let latestArrival: Date | null = null;
  let anyFallback = false;

  const items = matchedKeys
    .map((key) => {
      const m = masterByKey.get(key);
      const quote = quoteByKey.get(key);
      const arrivalDate = quote?.arrival_date ?? null;
      const isFallback = Boolean(
        arrivalDate && arrivalDate.getTime() < requestedDate.getTime()
      );
      if (isFallback) anyFallback = true;
      if (arrivalDate && (!latestArrival || arrivalDate > latestArrival)) {
        latestArrival = arrivalDate;
      }

      return {
        commodity_key: key,
        canonical_name: m?.canonical_name ?? quote?.sample_raw ?? key,
        names: m?.names ?? { en: m?.canonical_name ?? quote?.sample_raw ?? key, mr: '', hi: '' },
        category: m?.category ?? 'other',
        aliases: m?.aliases ?? [],
        best_modal_paise: quote?.best_modal_paise ?? null,
        best_market: quote?.best_market ?? null,
        best_district: quote?.best_district ?? null,
        min_paise: quote?.min_paise ?? null,
        max_paise: quote?.max_paise ?? null,
        market_count: quote?.market_count ?? 0,
        arrival_date: arrivalDate,
        is_fallback_date: isFallback
      };
    })
    // Hide unquoted commodities when filtering by district/date, or sort quoted first when searching generally
    .filter((item) => (!district && !dateStr ? true : item.market_count > 0))
    .sort((a, b) => {
      if (b.market_count !== a.market_count) return b.market_count - a.market_count;
      return a.canonical_name.localeCompare(b.canonical_name);
    });

  return {
    items,
    arrival_date: latestArrival,
    is_fallback_date: anyFallback,
    last_sync_at: await getLatestSucceededSyncAt()
  };
}

export interface RecentPriceCell {
  arrival_date: string;
  present: boolean;
  missing_reason?: 'no_arrivals_reported' | 'no_data';
  modal_paise: number | null;
  delta_paise: number | null;
  delta_pct: number | null;
}

export function resolveVsComparisonDate(
  rows: ReadonlyArray<{ arrival_date: string | Date; prev_arrival_date?: string | null }>
): { headerDate: string | null; isMixed: boolean; maxGapDays: number } {
  const counts = new Map<string, number>();
  let maxGapDays = 0;

  for (const row of rows) {
    const prevIso = row.prev_arrival_date?.slice(0, 10) ?? null;
    if (!prevIso) continue;
    counts.set(prevIso, (counts.get(prevIso) ?? 0) + 1);

    const currIso =
      row.arrival_date instanceof Date
        ? row.arrival_date.toISOString().slice(0, 10)
        : String(row.arrival_date).slice(0, 10);
    const currMs = Date.parse(`${currIso}T00:00:00Z`);
    const prevMs = Date.parse(`${prevIso}T00:00:00Z`);
    if (Number.isFinite(currMs) && Number.isFinite(prevMs) && currMs > prevMs) {
      const gap = Math.round((currMs - prevMs) / (24 * 60 * 60 * 1000));
      if (gap > maxGapDays) maxGapDays = gap;
    }
  }

  if (counts.size === 0) {
    return { headerDate: null, isMixed: false, maxGapDays: 0 };
  }

  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]));
  return {
    headerDate: sorted[0]![0],
    isMixed: counts.size > 1,
    maxGapDays
  };
}

export interface RecentMarketPriceEntry extends RecentPriceCell {
  market: string | null;
  district: string | null;
  min_paise: number | null;
  max_paise: number | null;
  sample_count: number;
  prev_arrival_date: string | null;
}

function buildRecentDateSlots(endDate: Date, days: number): Date[] {
  const slots: Date[] = [];
  for (let i = 0; i < days; i += 1) {
    slots.push(
      new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate() - i))
    );
  }
  return slots;
}

function computePriceDelta(currentModal: number, prevModal: number | null) {
  if (prevModal === null) {
    return { delta_paise: null, delta_pct: null };
  }
  const deltaPaise = currentModal - prevModal;
  const deltaPct = prevModal > 0 ? Math.round((deltaPaise / prevModal) * 1000) / 10 : null;
  return { delta_paise: deltaPaise, delta_pct: deltaPct };
}

async function fetchPreviousBeforeDateByMarket(
  commodityKey: string,
  markets: string[],
  beforeDate: Date
): Promise<Map<string, { modal_paise: number; arrival_date: Date }>> {
  const map = new Map<string, { modal_paise: number; arrival_date: Date }>();
  if (markets.length === 0) return map;

  const agg = await MandiPrice.aggregate<{
    _id: string;
    modal_paise: number;
    arrival_date: Date;
  }>([
    {
      $match: {
        commodity_key: commodityKey,
        market: { $in: markets },
        arrival_date: { $lt: beforeDate }
      }
    },
    { $sort: { arrival_date: -1 } },
    {
      $group: {
        _id: '$market',
        modal_paise: { $first: '$modal_paise' },
        arrival_date: { $first: '$arrival_date' }
      }
    }
  ]);

  for (const row of agg) {
    map.set(row._id, { modal_paise: row.modal_paise, arrival_date: row.arrival_date });
  }
  return map;
}

/**
 * Returns one entry per calendar date in the last N days from local DB only.
 * Never invents missing dates and never triggers external API calls.
 */
export async function getRecentMarketPrices(params: {
  farmId: string | null;
  commodity: string;
  market?: string;
  days?: number;
}) {
  const days = Math.min(30, Math.max(1, Math.floor(params.days ?? 3) || 3));
  const resolved = await resolveCommodityMasterAndKey(params.commodity);
  const marketFilter = params.market?.trim() ?? '';

  const todayMidnight = getTodayUtcMidnight();
  const slots = buildRecentDateSlots(todayMidnight, days);
  const windowStart = slots[slots.length - 1]!;

  const queryFilter: Record<string, unknown> = {
    commodity_key: resolved.canonical_key,
    arrival_date: { $gte: windowStart, $lte: todayMidnight }
  };
  if (marketFilter) {
    queryFilter.market = new RegExp(`^${escapeRegex(marketFilter)}$`, 'i');
  }

  const [windowRows, farmCoords, lastSyncAt, overallBounds] = await Promise.all([
    MandiPrice.find(queryFilter).sort({ arrival_date: -1, modal_paise: -1, market: 1 }).lean(),
    marketFilter ? Promise.resolve(null) : resolveFarmReferenceCoords(params.farmId),
    getLatestSucceededSyncAt(),
    MandiPrice.aggregate<{ _id: null; min_date: Date; max_date: Date }>([
      {
        $match: marketFilter
          ? {
              commodity_key: resolved.canonical_key,
              market: new RegExp(`^${escapeRegex(marketFilter)}$`, 'i')
            }
          : { commodity_key: resolved.canonical_key }
      },
      {
        $group: {
          _id: null,
          min_date: { $min: '$arrival_date' },
          max_date: { $max: '$arrival_date' }
        }
      }
    ])
  ]);

  const rowsByDate = new Map<string, typeof windowRows>();
  const rowsByMarketDesc = new Map<string, typeof windowRows>();

  for (const row of windowRows) {
    const dk = row.arrival_date.toISOString().slice(0, 10);
    const list = rowsByDate.get(dk);
    if (list) list.push(row);
    else rowsByDate.set(dk, [row]);

    const mList = rowsByMarketDesc.get(row.market);
    if (mList) mList.push(row);
    else rowsByMarketDesc.set(row.market, [row]);
  }

  // Choose consistent benchmark market when no explicit market filter is provided
  let primaryMarket: string | null = marketFilter || null;
  if (!primaryMarket && windowRows.length > 0) {
    const newestDk = windowRows[0]!.arrival_date.toISOString().slice(0, 10);
    const newestDayRows = rowsByDate.get(newestDk) ?? windowRows;
    if (farmCoords) {
      const scored = newestDayRows
        .map((r) => ({
          row: r,
          dist: computeDistanceFromFarm(farmCoords, r.market, r.district) ?? Infinity
        }))
        .sort((a, b) => a.dist - b.dist || b.row.modal_paise - a.row.modal_paise);
      primaryMarket = scored[0]?.row.market ?? null;
    } else {
      primaryMarket = newestDayRows[0]?.market ?? null;
    }
  }

  // Pick one representative row per slot so we only query prior history for those markets
  const chosenByDate = new Map<string, (typeof windowRows)[number]>();
  const selectedMarkets = new Set<string>();

  for (const slot of slots) {
    const dk = slot.toISOString().slice(0, 10);
    const dayRows = rowsByDate.get(dk);
    if (!dayRows || dayRows.length === 0) continue;
    const chosen =
      (primaryMarket ? dayRows.find((r) => r.market === primaryMarket) : undefined) ?? dayRows[0]!;
    chosenByDate.set(dk, chosen);
    selectedMarkets.add(chosen.market);
  }

  const prevBeforeWindowMap = await fetchPreviousBeforeDateByMarket(
    resolved.canonical_key,
    Array.from(selectedMarkets),
    windowStart
  );

  const overallBound = overallBounds[0] ?? null;

  const entries: RecentMarketPriceEntry[] = slots.map((slot) => {
    const dk = slot.toISOString().slice(0, 10);
    const dayRows = rowsByDate.get(dk) ?? [];
    const chosen = chosenByDate.get(dk);
    if (!chosen) {
      const hasRowsEitherSide = Boolean(
        overallBound &&
          (overallBound.min_date.getTime() < slot.getTime() ||
            overallBound.max_date.getTime() > slot.getTime())
      );
      return {
        arrival_date: dk,
        present: false,
        missing_reason: hasRowsEitherSide ? 'no_arrivals_reported' : 'no_data',
        market: primaryMarket,
        district: null,
        modal_paise: null,
        min_paise: null,
        max_paise: null,
        sample_count: 0,
        delta_paise: null,
        delta_pct: null,
        prev_arrival_date: null
      };
    }

    const marketHistory = rowsByMarketDesc.get(chosen.market) ?? [];
    const earlierInWindow = marketHistory.find(
      (r) => r.arrival_date.getTime() < slot.getTime()
    );
    const prevRow = earlierInWindow
      ? { modal_paise: earlierInWindow.modal_paise, arrival_date: earlierInWindow.arrival_date }
      : (prevBeforeWindowMap.get(chosen.market) ?? null);
    const delta = computePriceDelta(chosen.modal_paise, prevRow ? prevRow.modal_paise : null);

    return {
      arrival_date: dk,
      present: true,
      market: chosen.market,
      district: chosen.district || '',
      modal_paise: chosen.modal_paise,
      min_paise: chosen.min_paise,
      max_paise: chosen.max_paise,
      sample_count: dayRows.length,
      delta_paise: delta.delta_paise,
      delta_pct: delta.delta_pct,
      prev_arrival_date: prevRow ? prevRow.arrival_date.toISOString().slice(0, 10) : null
    };
  });

  return {
    commodity: {
      commodity_key: resolved.canonical_key,
      canonical_name: resolved.canonical_name,
      names: resolved.names
    },
    market: marketFilter || primaryMarket,
    days,
    last_sync_at: lastSyncAt,
    entries
  };
}

export async function getMarketCommodityDetail(params: {
  farmId: string | null;
  key: string;
  district?: string;
  date?: string;
  days?: number;
  radius_km?: string | number | null;
}) {
  assertMarketConfigured();
  const days = Math.min(90, Math.max(1, params.days ?? 30));
  const radiusKm = parseRadiusKmParam(params.radius_km);
  const resolved = await resolveCommodityMasterAndKey(params.key);
  const district = params.district?.trim() ?? '';

  const baseFilter: Record<string, unknown> = { commodity_key: resolved.canonical_key };
  if (district) {
    baseFilter.district = new RegExp(`^${escapeRegex(district)}$`, 'i');
  }

  const todayMidnight = getTodayUtcMidnight();
  const requestedDate = params.date?.trim() ? parseDateInput(params.date.trim()) : todayMidnight;

  let latestRow = await MandiPrice.findOne({ ...baseFilter, arrival_date: requestedDate })
    .sort({ arrival_date: -1 })
    .select('arrival_date fetched_at')
    .lean();

  let isFallbackDate = false;
  if (!latestRow) {
    latestRow = await MandiPrice.findOne({ ...baseFilter, arrival_date: { $lte: requestedDate } })
      .sort({ arrival_date: -1 })
      .select('arrival_date fetched_at')
      .lean();
    if (!latestRow) {
      latestRow = await MandiPrice.findOne(baseFilter)
        .sort({ arrival_date: -1 })
        .select('arrival_date fetched_at')
        .lean();
    }
    if (latestRow && latestRow.arrival_date.getTime() < requestedDate.getTime()) {
      isFallbackDate = true;
    }
  }

  const targetDate = latestRow?.arrival_date ?? null;
  const [farmCoords, farmMarketSettings] = await Promise.all([
    resolveFarmReferenceCoords(params.farmId),
    resolveFarmMarketSettings(params.farmId)
  ]);
  const { transportRatePaisePerQtlKm, roadDistanceFactor } = farmMarketSettings;

  const mandiRows = targetDate
    ? await MandiPrice.find({ ...baseFilter, arrival_date: targetDate })
        .sort({ modal_paise: -1, market: 1 })
        .lean()
    : [];

  // Previous available arrival date prices per market
  const prevMap = new Map<string, { modal_paise: number; arrival_date: Date }>();
  if (targetDate && mandiRows.length > 0) {
    const prevAgg = await MandiPrice.aggregate<{
      _id: string;
      modal_paise: number;
      arrival_date: Date;
    }>([
      {
        $match: {
          commodity_key: resolved.canonical_key,
          market: { $in: mandiRows.map((r) => r.market) },
          arrival_date: { $lt: targetDate }
        }
      },
      { $sort: { arrival_date: -1 } },
      {
        $group: {
          _id: '$market',
          modal_paise: { $first: '$modal_paise' },
          arrival_date: { $first: '$arrival_date' }
        }
      }
    ]);
    for (const p of prevAgg) {
      prevMap.set(p._id, { modal_paise: p.modal_paise, arrival_date: p.arrival_date });
    }
  }

  const enriched = mandiRows.map((r) => {
    const prevInfo = prevMap.get(r.market) ?? null;
    const prevPaise = prevInfo ? prevInfo.modal_paise : null;
    const changePaise = prevPaise !== null ? r.modal_paise - prevPaise : 0;
    const distanceKm = computeDistanceFromFarm(farmCoords, r.market, r.district);
    const roadDistanceKm = computeRoadDistanceKm(distanceKm, roadDistanceFactor);
    const transportPaise = computeTransportPaise(roadDistanceKm, transportRatePaisePerQtlKm);
    const netPaise = computeNetPaise(r.modal_paise, transportPaise);
    return {
      id: r._id.toString(),
      commodity: r.commodity,
      commodity_key: r.commodity_key,
      market: r.market,
      district: r.district,
      state: r.state,
      variety: r.variety,
      grade: r.grade,
      arrival_date: r.arrival_date,
      min_paise: r.min_paise,
      max_paise: r.max_paise,
      modal_paise: r.modal_paise,
      prev_modal_paise: prevPaise,
      prev_arrival_date: prevInfo ? prevInfo.arrival_date.toISOString().slice(0, 10) : null,
      change_paise: changePaise,
      unit: r.unit,
      fetched_at: r.fetched_at,
      distance_km: distanceKm,
      road_distance_km: roadDistanceKm,
      transport_paise: transportPaise,
      net_paise: netPaise,
      is_best_price: false
    };
  });

  const withinRadius =
    radiusKm !== null && farmCoords
      ? enriched.filter((item) => item.distance_km !== null && item.distance_km <= radiusKm)
      : enriched;

  withinRadius.sort(
    (a, b) =>
      b.net_paise - a.net_paise ||
      b.modal_paise - a.modal_paise ||
      a.market.localeCompare(b.market)
  );

  const mandis = withinRadius.map((item, index) => ({
    ...item,
    is_best_price: index === 0 && item.net_paise > 0
  }));

  // 30-day state modal price trend (daily average across mandis)
  const sinceDate = new Date(
    Date.UTC(
      todayMidnight.getUTCFullYear(),
      todayMidnight.getUTCMonth(),
      todayMidnight.getUTCDate() - days
    )
  );

  const stateTrendRows = await MandiPrice.aggregate<{
    _id: Date;
    modal_paise: number;
    min_paise: number;
    max_paise: number;
    market_count: number;
  }>([
    {
      $match: {
        commodity_key: resolved.canonical_key,
        arrival_date: { $gte: sinceDate }
      }
    },
    {
      $group: {
        _id: '$arrival_date',
        modal_paise: { $avg: '$modal_paise' },
        min_paise: { $min: '$min_paise' },
        max_paise: { $max: '$max_paise' },
        market_count: { $sum: 1 }
      }
    },
    { $sort: { _id: 1 } }
  ]);

  const [farmRealisedPaisePerQuintal, lastSyncAt] = await Promise.all([
    computeFarmRealisedPrice(params.farmId, resolved.canonical_key),
    getLatestSucceededSyncAt()
  ]);

  // Attach 3-day recent history per mandi row in one batched read
  const recentSlots = buildRecentDateSlots(todayMidnight, 3);
  const recentDates = recentSlots.map((d) => d.toISOString().slice(0, 10));
  const recentWindowStart = recentSlots[recentSlots.length - 1]!;
  const detailMarketNames = mandis.map((m) => m.market);

  const [recentWindowRows, priorBeforeWindowMap, marketDateBoundsRows] =
    detailMarketNames.length > 0
      ? await Promise.all([
          MandiPrice.find({
            commodity_key: resolved.canonical_key,
            market: { $in: detailMarketNames },
            arrival_date: { $gte: recentWindowStart, $lte: todayMidnight }
          })
            .sort({ arrival_date: -1 })
            .lean(),
          fetchPreviousBeforeDateByMarket(
            resolved.canonical_key,
            detailMarketNames,
            recentWindowStart
          ),
          MandiPrice.aggregate<{ _id: string; min_date: Date; max_date: Date; count: number }>([
            {
              $match: {
                commodity_key: resolved.canonical_key,
                market: { $in: detailMarketNames }
              }
            },
            {
              $group: {
                _id: '$market',
                min_date: { $min: '$arrival_date' },
                max_date: { $max: '$arrival_date' },
                count: { $sum: 1 }
              }
            }
          ])
        ])
      : [[], new Map<string, { modal_paise: number; arrival_date: Date }>(), []];

  const marketBoundsByMarket = new Map(
    marketDateBoundsRows.map((b) => [b._id, b])
  );

  const recentByMarketDesc = new Map<string, typeof recentWindowRows>();
  const recentCellByMarketDate = new Map<string, (typeof recentWindowRows)[number]>();
  for (const row of recentWindowRows) {
    const dk = row.arrival_date.toISOString().slice(0, 10);
    recentCellByMarketDate.set(`${row.market}::${dk}`, row);
    const list = recentByMarketDesc.get(row.market);
    if (list) list.push(row);
    else recentByMarketDesc.set(row.market, [row]);
  }

  const mandisWithHistory = mandis.map((item) => {
    const histDesc = recentByMarketDesc.get(item.market) ?? [];
    const priorFallback = priorBeforeWindowMap.get(item.market) ?? null;
    const marketBounds = marketBoundsByMarket.get(item.market) ?? null;

    const recent_days: RecentPriceCell[] = recentSlots.map((slot, idx) => {
      const dk = recentDates[idx]!;
      const row = recentCellByMarketDate.get(`${item.market}::${dk}`);
      if (!row) {
        const hasRowsEitherSide = Boolean(
          marketBounds &&
            (marketBounds.min_date.getTime() < slot.getTime() ||
              marketBounds.max_date.getTime() > slot.getTime())
        );
        return {
          arrival_date: dk,
          present: false,
          missing_reason: hasRowsEitherSide ? 'no_arrivals_reported' : 'no_data',
          modal_paise: null,
          delta_paise: null,
          delta_pct: null
        };
      }
      const prevInWindow = histDesc.find((h) => h.arrival_date.getTime() < slot.getTime());
      const prevModal = prevInWindow
        ? prevInWindow.modal_paise
        : (priorFallback?.modal_paise ?? null);
      const delta = computePriceDelta(row.modal_paise, prevModal);
      return {
        arrival_date: dk,
        present: true,
        modal_paise: row.modal_paise,
        delta_paise: delta.delta_paise,
        delta_pct: delta.delta_pct
      };
    });

    return {
      ...item,
      recent_days
    };
  });

  return {
    commodity: {
      commodity_key: resolved.canonical_key,
      canonical_name: resolved.canonical_name,
      names: resolved.names,
      category: resolved.category,
      aliases: resolved.aliases
    },
    arrival_date: targetDate,
    fetched_at: latestRow?.fetched_at ?? null,
    last_sync_at: lastSyncAt,
    is_fallback_date: isFallbackDate,
    days,
    radius_km: radiusKm,
    transport_rate_paise_per_qtl_km: transportRatePaisePerQtlKm,
    road_distance_factor: roadDistanceFactor,
    total_mandis_all_radii: enriched.length,
    farm_realised_paise_per_quintal: farmRealisedPaisePerQuintal,
    recent_dates: recentDates,
    mandis: mandisWithHistory,
    trend: stateTrendRows.map((r) => ({
      arrival_date: r._id,
      modal_paise: Math.round(r.modal_paise),
      min_paise: Math.round(r.min_paise),
      max_paise: Math.round(r.max_paise),
      market_count: r.market_count
    }))
  };
}

export async function listMarketMandis(params: {
  farmId: string | null;
  district?: string;
  q?: string;
}) {
  assertMarketConfigured();
  const district = params.district?.trim() ?? '';
  const q = params.q?.trim() ?? '';

  const match: Record<string, unknown> = {};
  if (district) {
    match.district = new RegExp(`^${escapeRegex(district)}$`, 'i');
  }
  if (q) {
    const regex = new RegExp(escapeRegex(q), 'i');
    match.$or = [{ market: regex }, { district: regex }];
  }

  const [rows, farmCoords, farmMarketSettings] = await Promise.all([
    MandiPrice.aggregate<{
      _id: string;
      district: string;
      state: string;
      latest_arrival_date: Date;
      commodity_keys: string[];
    }>([
      ...(Object.keys(match).length > 0 ? [{ $match: match }] : []),
      { $sort: { arrival_date: -1 } },
      {
        $group: {
          _id: '$market',
          district: { $first: '$district' },
          state: { $first: '$state' },
          latest_arrival_date: { $max: '$arrival_date' },
          commodity_keys: { $addToSet: '$commodity_key' }
        }
      }
    ]),
    resolveFarmReferenceCoords(params.farmId),
    resolveFarmMarketSettings(params.farmId)
  ]);

  const items = rows
    .map((r) => {
      const distanceKm = computeDistanceFromFarm(farmCoords, r._id, r.district);
      const roadDistanceKm = computeRoadDistanceKm(
        distanceKm,
        farmMarketSettings.roadDistanceFactor
      );
      return {
        market: r._id,
        district: r.district,
        state: r.state,
        commodity_count: r.commodity_keys.length,
        latest_arrival_date: r.latest_arrival_date,
        distance_km: distanceKm,
        road_distance_km: roadDistanceKm
      };
    })
    .sort((a, b) => {
      if (a.distance_km !== null && b.distance_km !== null && a.distance_km !== b.distance_km) {
        return a.distance_km - b.distance_km;
      }
      if (a.distance_km !== null && b.distance_km === null) return -1;
      if (a.distance_km === null && b.distance_km !== null) return 1;
      return a.market.localeCompare(b.market);
    });

  return { items };
}

export async function listCommoditiesMaster(filters: { category?: string; q?: string }) {
  await ensureCommoditiesSeeded();
  const query: Record<string, unknown> = {};
  if (
    filters.category &&
    COMMODITY_CATEGORIES.includes(filters.category.trim().toLowerCase() as CommodityCategory)
  ) {
    query.category = filters.category.trim().toLowerCase();
  }
  if (filters.q?.trim()) {
    const regex = new RegExp(escapeRegex(filters.q.trim()), 'i');
    query.$or = [
      { canonical_name: regex },
      { 'names.en': regex },
      { 'names.mr': regex },
      { 'names.hi': regex },
      { aliases: regex }
    ];
  }
  return CommodityMaster.find(query).sort({ canonical_name: 1 }).lean();
}

const updateCommodityMasterSchema = z.object({
  canonical_name: z.string().trim().min(1).optional(),
  names: z
    .object({
      en: z.string().trim().optional().default(''),
      mr: z.string().trim().optional().default(''),
      hi: z.string().trim().optional().default('')
    })
    .optional(),
  category: z.enum(COMMODITY_CATEGORIES).optional(),
  aliases: z.array(z.string().trim().min(1)).optional(),
  is_active: z.boolean().optional()
});

export async function updateCommodityMaster(key: string, rawBody: unknown) {
  await ensureCommoditiesSeeded();
  const patch = updateCommodityMasterSchema.parse(rawBody);
  const updated = await CommodityMaster.findOneAndUpdate(
    { canonical_key: key.trim().toLowerCase() },
    { $set: patch },
    { new: true }
  ).lean();
  if (!updated) {
    throw new AppError(404, 'NOT_FOUND', 'Commodity not found');
  }
  return updated;
}

export async function getMarketPrices(req: Request) {
  assertMarketConfigured();
  const { page, limit, skip } = parsePagination(req);

  const baseFilter: Record<string, unknown> = {};
  const rawCommodity =
    typeof req.query.commodity === 'string' ? req.query.commodity.trim() : '';
  if (rawCommodity) {
    const resolved = await resolveCommodityMasterAndKey(rawCommodity);
    baseFilter.commodity_key = resolved.canonical_key;
  }
  const rawDistrict =
    typeof req.query.district === 'string' ? req.query.district.trim() : '';
  if (rawDistrict) {
    baseFilter.district = new RegExp(`^${escapeRegex(rawDistrict)}$`, 'i');
  }
  const rawMarket =
    typeof req.query.market === 'string' ? req.query.market.trim() : '';
  if (rawMarket) {
    baseFilter.market = new RegExp(`^${escapeRegex(rawMarket)}$`, 'i');
  }

  let targetDate: Date | null = null;
  let isFallbackDate = false;
  const requestedDateStr = typeof req.query.date === 'string' ? req.query.date.trim() : '';

  if (requestedDateStr) {
    targetDate = parseDateInput(requestedDateStr);
    const exactExists = await MandiPrice.exists({ ...baseFilter, arrival_date: targetDate });
    if (!exactExists) {
      const latestDoc = await MandiPrice.findOne(baseFilter)
        .sort({ arrival_date: -1 })
        .select('arrival_date')
        .lean();
      if (latestDoc) {
        targetDate = latestDoc.arrival_date;
        isFallbackDate = true;
      }
    }
  } else {
    const latestDoc = await MandiPrice.findOne(baseFilter)
      .sort({ arrival_date: -1 })
      .select('arrival_date')
      .lean();
    targetDate = latestDoc?.arrival_date ?? null;
  }

  if (!targetDate) {
    return {
      items: [],
      arrival_date: null,
      fetched_at: null,
      last_sync_at: await getLatestSucceededSyncAt(),
      is_fallback_date: false,
      meta: buildMeta(page, limit, 0)
    };
  }

  const todayMidnight = getTodayUtcMidnight();
  if (!requestedDateStr && targetDate.getTime() < todayMidnight.getTime()) {
    isFallbackDate = true;
  }

  const queryFilter = { ...baseFilter, arrival_date: targetDate };
  const [rows, total] = await Promise.all([
    MandiPrice.find(queryFilter).sort({ modal_paise: -1, market: 1 }).skip(skip).limit(limit).lean(),
    MandiPrice.countDocuments(queryFilter)
  ]);

  const marketKeys = rows.map((r) => ({ commodity_key: r.commodity_key, market: r.market }));
  const prevMap = new Map<string, { modal_paise: number; arrival_date: Date }>();

  if (marketKeys.length > 0) {
    const prevAgg = await MandiPrice.aggregate<{
      _id: { commodity_key: string; market: string };
      modal_paise: number;
      arrival_date: Date;
    }>([
      {
        $match: {
          $or: marketKeys,
          arrival_date: { $lt: targetDate }
        }
      },
      { $sort: { arrival_date: -1 } },
      {
        $group: {
          _id: { commodity_key: '$commodity_key', market: '$market' },
          modal_paise: { $first: '$modal_paise' },
          arrival_date: { $first: '$arrival_date' }
        }
      }
    ]);
    for (const p of prevAgg) {
      prevMap.set(`${p._id.commodity_key}::${p._id.market}`, {
        modal_paise: p.modal_paise,
        arrival_date: p.arrival_date
      });
    }
  }

  let maxFetchedAt: Date | null = null;
  const items = rows.map((r) => {
    if (!maxFetchedAt || r.fetched_at > maxFetchedAt) {
      maxFetchedAt = r.fetched_at;
    }
    const prevInfo = prevMap.get(`${r.commodity_key}::${r.market}`) ?? null;
    const prevPaise = prevInfo ? prevInfo.modal_paise : null;
    const changePaise = prevPaise !== null ? r.modal_paise - prevPaise : 0;
    return {
      ...r,
      id: r._id.toString(),
      prev_modal_paise: prevPaise,
      prev_arrival_date: prevInfo ? prevInfo.arrival_date.toISOString().slice(0, 10) : null,
      change_paise: changePaise
    };
  });

  return {
    items,
    arrival_date: targetDate,
    fetched_at: maxFetchedAt,
    last_sync_at: await getLatestSucceededSyncAt(),
    is_fallback_date: isFallbackDate,
    meta: buildMeta(page, limit, total)
  };
}

export async function getMarketCommodities() {
  assertMarketConfigured();
  await ensureCommoditiesSeeded();
  const [agg, masters, metaDates] = await Promise.all([
    MandiPrice.aggregate<{ _id: string; commodity: string; count: number }>([
      { $group: { _id: '$commodity_key', commodity: { $first: '$commodity' }, count: { $sum: 1 } } },
      { $sort: { commodity: 1 } }
    ]),
    CommodityMaster.find({ is_active: true }).lean(),
    getLatestMarketTimestamps()
  ]);

  const masterByKey = new Map(masters.map((m) => [m.canonical_key, m]));

  return {
    items: agg.map((c) => {
      const m = masterByKey.get(c._id);
      return {
        commodity_key: c._id,
        commodity: m?.canonical_name ?? c.commodity,
        names: m?.names ?? { en: m?.canonical_name ?? c.commodity, mr: '', hi: '' },
        category: m?.category ?? 'other',
        count: c.count
      };
    }),
    ...metaDates
  };
}

export async function getMarketDistricts(commodity?: string) {
  assertMarketConfigured();
  const filter: Record<string, unknown> = { district: { $ne: '' } };
  if (commodity?.trim()) {
    const resolved = await resolveCommodityMasterAndKey(commodity.trim());
    filter.commodity_key = resolved.canonical_key;
  }
  const [districts, metaDates] = await Promise.all([
    MandiPrice.distinct('district', filter),
    getLatestMarketTimestamps(filter)
  ]);

  return {
    items: districts
      .map((d) => String(d ?? '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b)),
    ...metaDates
  };
}

async function computeFarmRealisedPrice(
  farmId: string | null,
  commodityKey: string
): Promise<number | null> {
  if (!farmId || !commodityKey) return null;
  const farmCycles = await CropCycle.find({
    farm_id: farmId,
    crop_name: new RegExp(escapeRegex(commodityKey), 'i')
  })
    .select('_id')
    .lean();
  const cIds = farmCycles.map((c) => c._id);
  if (cIds.length === 0) return null;

  const sales = await Sale.find({
    farm_id: farmId,
    cycle_id: { $in: cIds },
    status: { $ne: 'void' }
  })
    .select('net_paise quantity unit')
    .lean();

  let totalNetPaise = 0;
  let totalQuintals = 0;
  for (const s of sales) {
    const unitLower = s.unit.toLowerCase();
    const conv = convertRateToPerQuintalPaise(100, unitLower);
    if (!conv.convertible || s.quantity <= 0) continue;
    const quintals =
      unitLower === 'kg' || unitLower === 'kgs' || unitLower === 'kilogram'
        ? s.quantity / 100
        : unitLower === 'tonne' || unitLower === 'ton' || unitLower === 'mt'
          ? s.quantity * 10
          : s.quantity;
    totalNetPaise += s.net_paise;
    totalQuintals += quintals;
  }
  return totalQuintals > 0 ? Math.round(totalNetPaise / totalQuintals) : null;
}

export interface MandiRetentionResult {
  cutoff_date: string;
  buckets_updated: number;
  rows_aggregated: number;
  rows_deleted: number;
}

/**
 * Aggregates raw mandi_prices older than retentionDays (default 90) into mandi_price_monthly,
 * then deletes only those already-aggregated raw rows.
 */
export async function pruneMandiPricesAndRollup(
  options: { retentionDays?: number; now?: Date } = {}
): Promise<MandiRetentionResult> {
  const retentionDays = Math.max(1, Math.round(options.retentionDays ?? 90));
  const now = options.now ?? new Date();
  const todayMid = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const cutoffDate = new Date(todayMid.getTime() - retentionDays * 86_400_000);

  const expiredRows = await MandiPrice.find({ arrival_date: { $lt: cutoffDate } })
    .select('_id commodity commodity_key district market arrival_date min_paise max_paise modal_paise')
    .lean();

  if (expiredRows.length === 0) {
    return {
      cutoff_date: cutoffDate.toISOString().slice(0, 10),
      buckets_updated: 0,
      rows_aggregated: 0,
      rows_deleted: 0
    };
  }

  interface BucketAcc {
    commodity_key: string;
    commodity: string;
    district: string;
    market: string;
    month: string;
    sumMin: number;
    sumMax: number;
    sumModal: number;
    count: number;
    ids: unknown[];
  }

  const buckets = new Map<string, BucketAcc>();
  for (const row of expiredRows) {
    const month = new Date(row.arrival_date).toISOString().slice(0, 7);
    const district = (row.district ?? '').trim();
    const market = row.market.trim();
    const key = `${row.commodity_key}::${district}::${market}::${month}`;
    let acc = buckets.get(key);
    if (!acc) {
      acc = {
        commodity_key: row.commodity_key,
        commodity: row.commodity,
        district,
        market,
        month,
        sumMin: 0,
        sumMax: 0,
        sumModal: 0,
        count: 0,
        ids: []
      };
      buckets.set(key, acc);
    }
    acc.sumMin += Number(row.min_paise ?? 0);
    acc.sumMax += Number(row.max_paise ?? 0);
    acc.sumModal += Number(row.modal_paise ?? 0);
    acc.count += 1;
    acc.ids.push(row._id);
  }

  let bucketsUpdated = 0;
  let rowsAggregated = 0;
  let rowsDeleted = 0;

  for (const acc of buckets.values()) {
    const existing = await MandiPriceMonthly.findOne({
      commodity_key: acc.commodity_key,
      district: acc.district,
      market: acc.market,
      month: acc.month
    }).lean();

    const prevCount = existing?.sample_count ?? 0;
    const totalCount = prevCount + acc.count;
    const minAvg = Math.round(((existing?.min_paise ?? 0) * prevCount + acc.sumMin) / totalCount);
    const maxAvg = Math.round(((existing?.max_paise ?? 0) * prevCount + acc.sumMax) / totalCount);
    const modalAvg = Math.round(
      ((existing?.modal_paise ?? 0) * prevCount + acc.sumModal) / totalCount
    );

    // Roll up into mandi_price_monthly BEFORE deleting the source rows
    await MandiPriceMonthly.updateOne(
      {
        commodity_key: acc.commodity_key,
        district: acc.district,
        market: acc.market,
        month: acc.month
      },
      {
        $set: {
          commodity: existing?.commodity || acc.commodity,
          min_paise: minAvg,
          max_paise: maxAvg,
          modal_paise: modalAvg,
          sample_count: totalCount
        }
      },
      { upsert: true }
    );

    const delRes = await MandiPrice.deleteMany({ _id: { $in: acc.ids } });
    bucketsUpdated += 1;
    rowsAggregated += acc.count;
    rowsDeleted += delRes.deletedCount ?? 0;
  }

  logger.info(
    {
      cutoff_date: cutoffDate.toISOString().slice(0, 10),
      buckets_updated: bucketsUpdated,
      rows_aggregated: rowsAggregated,
      rows_deleted: rowsDeleted
    },
    'Mandi price retention rollup and prune completed'
  );

  return {
    cutoff_date: cutoffDate.toISOString().slice(0, 10),
    buckets_updated: bucketsUpdated,
    rows_aggregated: rowsAggregated,
    rows_deleted: rowsDeleted
  };
}

export async function getMarketTrend(params: {
  farmId: string | null;
  commodity: string;
  market?: string;
  days?: number;
}) {
  assertMarketConfigured();
  const days = Math.min(365, Math.max(1, params.days ?? 30));
  const resolved = await resolveCommodityMasterAndKey(params.commodity);
  const commodityKey = resolved.canonical_key;

  let selectedMarket = params.market?.trim() || '';
  if (!selectedMarket) {
    const sample = await MandiPrice.findOne({ commodity_key: commodityKey })
      .sort({ arrival_date: -1 })
      .select('market')
      .lean();
    if (sample?.market) {
      selectedMarket = sample.market;
    } else {
      const monthlySample = await MandiPriceMonthly.findOne({ commodity_key: commodityKey })
        .sort({ month: -1 })
        .select('market')
        .lean();
      selectedMarket = monthlySample?.market ?? '';
    }
  }

  const now = new Date();
  const todayMid = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const windowStart = new Date(todayMid.getTime() - (days - 1) * 86_400_000);
  const windowStartMonth = windowStart.toISOString().slice(0, 7);

  const matchFilter: Record<string, unknown> = {
    commodity_key: commodityKey,
    ...(selectedMarket ? { market: selectedMarket } : {})
  };

  const [rawLatestDesc, monthlyInWindow] = await Promise.all([
    MandiPrice.find(matchFilter)
      .sort({ arrival_date: -1 })
      .limit(days)
      .lean(),
    MandiPriceMonthly.find({ ...matchFilter, month: { $gte: windowStartMonth } })
      .sort({ month: 1 })
      .lean()
  ]);

  const rawRows = [...rawLatestDesc].reverse();

  let monthlyRows = monthlyInWindow;
  if (rawRows.length === 0 && monthlyRows.length === 0) {
    const fallbackMonthly = await MandiPriceMonthly.find(matchFilter)
      .sort({ month: -1 })
      .limit(12)
      .lean();
    monthlyRows = [...fallbackMonthly].reverse();
  }

  const coveredRawMonths = new Set(
    rawRows.map((r) => `${r.market}::${new Date(r.arrival_date).toISOString().slice(0, 7)}`)
  );

  const points: Array<{
    arrival_date: Date;
    min_paise: number;
    max_paise: number;
    modal_paise: number;
    market: string;
    source: 'daily' | 'monthly_aggregate';
    month?: string;
    sample_count?: number;
  }> = [];

  for (const m of monthlyRows) {
    if (coveredRawMonths.has(`${m.market}::${m.month}`)) continue;
    points.push({
      arrival_date: new Date(`${m.month}-01T00:00:00.000Z`),
      min_paise: m.min_paise,
      max_paise: m.max_paise,
      modal_paise: m.modal_paise,
      market: m.market,
      source: 'monthly_aggregate',
      month: m.month,
      sample_count: m.sample_count
    });
  }

  for (const r of rawRows) {
    points.push({
      arrival_date: r.arrival_date,
      min_paise: r.min_paise,
      max_paise: r.max_paise,
      modal_paise: r.modal_paise,
      market: r.market,
      source: 'daily'
    });
  }

  points.sort((a, b) => a.arrival_date.getTime() - b.arrival_date.getTime());

  const latestRawRow = rawRows[rawRows.length - 1] ?? null;
  const latestMonthlyRow = monthlyRows[monthlyRows.length - 1] ?? null;
  const latestArrivalDate =
    latestRawRow?.arrival_date ??
    (latestMonthlyRow ? new Date(`${latestMonthlyRow.month}-01T00:00:00.000Z`) : null);
  const latestFetchedAt = latestRawRow?.fetched_at ?? latestMonthlyRow?.updated_at ?? null;
  const farmRealisedPaisePerQuintal = await computeFarmRealisedPrice(params.farmId, commodityKey);

  return {
    commodity: latestRawRow?.commodity ?? latestMonthlyRow?.commodity ?? resolved.canonical_name,
    commodity_key: commodityKey,
    market: selectedMarket,
    days,
    arrival_date: latestArrivalDate,
    fetched_at: latestFetchedAt,
    farm_realised_paise_per_quintal: farmRealisedPaisePerQuintal,
    points
  };
}

export async function getYourCropsToday(req: Request) {
  assertMarketConfigured();
  const scope = getScope(req);
  if (!scope.farmId) {
    return { items: [], arrival_date: null, fetched_at: null };
  }

  const [farm, cycles] = await Promise.all([
    Farm.findById(scope.farmId).select('district state').lean(),
    CropCycle.find({
      farm_id: scope.farmId,
      status: { $in: ['active', 'planned', 'harvested'] }
    })
      .select('crop_name')
      .lean()
  ]);

  const seen = new Set<string>();
  const cropNames: string[] = [];
  for (const c of cycles) {
    const clean = c.crop_name.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      cropNames.push(clean);
    }
  }

  const resolvedKeys = await Promise.all(
    cropNames.map(async (crop) => ({
      crop,
      key: (await resolveCommodityMasterAndKey(crop)).canonical_key
    }))
  );

  const uniqueKeys = Array.from(new Set(resolvedKeys.map((r) => r.key).filter(Boolean)));
  const districtRegex = farm?.district?.trim()
    ? new RegExp(escapeRegex(farm.district.trim()), 'i')
    : null;

  type PricePick = {
    _id: string;
    market: string;
    district: string;
    modal_paise: number;
    arrival_date: Date;
    fetched_at: Date;
  };

  const [districtAgg, nationalAgg] =
    uniqueKeys.length > 0
      ? await Promise.all([
          districtRegex
            ? MandiPrice.aggregate<PricePick>([
                { $match: { commodity_key: { $in: uniqueKeys }, district: districtRegex } },
                { $sort: { arrival_date: -1, fetched_at: -1 } },
                {
                  $group: {
                    _id: '$commodity_key',
                    market: { $first: '$market' },
                    district: { $first: '$district' },
                    modal_paise: { $first: '$modal_paise' },
                    arrival_date: { $first: '$arrival_date' },
                    fetched_at: { $first: '$fetched_at' }
                  }
                }
              ])
            : Promise.resolve([]),
          MandiPrice.aggregate<PricePick>([
            { $match: { commodity_key: { $in: uniqueKeys } } },
            { $sort: { arrival_date: -1, fetched_at: -1 } },
            {
              $group: {
                _id: '$commodity_key',
                market: { $first: '$market' },
                district: { $first: '$district' },
                modal_paise: { $first: '$modal_paise' },
                arrival_date: { $first: '$arrival_date' },
                fetched_at: { $first: '$fetched_at' }
              }
            }
          ])
        ])
      : [[], []];

  const districtByKey = new Map(districtAgg.map((row) => [row._id, row]));
  const nationalByKey = new Map(nationalAgg.map((row) => [row._id, row]));

  const results: Array<{
    crop_name: string;
    commodity_key: string;
    market: string | null;
    district: string | null;
    modal_paise: number | null;
    arrival_date: Date | null;
    fetched_at: Date | null;
  }> = [];

  let latestArrival: Date | null = null;
  let latestFetched: Date | null = null;

  for (const { crop, key } of resolvedKeys) {
    const match = districtByKey.get(key) ?? nationalByKey.get(key) ?? null;

    if (match) {
      if (!latestArrival || match.arrival_date > latestArrival) latestArrival = match.arrival_date;
      if (!latestFetched || match.fetched_at > latestFetched) latestFetched = match.fetched_at;
    }

    results.push({
      crop_name: crop,
      commodity_key: key,
      market: match?.market ?? null,
      district: match?.district ?? null,
      modal_paise: match?.modal_paise ?? null,
      arrival_date: match?.arrival_date ?? null,
      fetched_at: match?.fetched_at ?? null
    });
  }

  return {
    items: results,
    arrival_date: latestArrival,
    fetched_at: latestFetched
  };
}

export async function clearRefreshCooldownForTest(_farmId?: string): Promise<void> {
  globalCooldownCache = null;
}

export async function getMarketForecast(params: {
  commodity: string;
  market?: string;
}) {
  const resolved = await resolveCommodityMasterAndKey(params.commodity);
  const commodityKey = resolved.canonical_key;

  let selectedMarket = params.market?.trim() || '';
  if (!selectedMarket) {
    const bestForecast = await PriceForecast.findOne({ commodity_key: commodityKey })
      .sort({ days_of_history: -1, market: 1 })
      .select('market')
      .lean();
    if (bestForecast?.market) {
      selectedMarket = bestForecast.market;
    } else {
      const samplePrice = await MandiPrice.findOne({ commodity_key: commodityKey, modal_paise: { $gt: 0 } })
        .sort({ arrival_date: -1 })
        .select('market')
        .lean();
      selectedMarket = samplePrice?.market ?? '';
    }
  }

  const rows = selectedMarket
    ? await PriceForecast.find({ commodity_key: commodityKey, market: selectedMarket })
        .sort({ target_date: 1 })
        .limit(7)
        .lean()
    : [];

  if (rows.length === 0 || (rows[0]?.days_of_history ?? 0) < MIN_FORECAST_HISTORY_DAYS) {
    const daysOfHistory = selectedMarket
      ? await MandiPrice.countDocuments({
          commodity_key: commodityKey,
          market: selectedMarket,
          modal_paise: { $gt: 0 }
        })
      : 0;
    return {
      status: 'insufficient_data' as const,
      commodity_key: commodityKey,
      commodity: resolved.canonical_name,
      market: selectedMarket || null,
      confidence: 'insufficient_data' as const,
      days_of_history: daysOfHistory,
      min_required_days: MIN_FORECAST_HISTORY_DAYS,
      ma7_paise: null,
      ma28_paise: null,
      slope_paise_per_day: null,
      computed_at: null,
      forecast: []
    };
  }

  const head = rows[0]!;
  return {
    status: 'ok' as const,
    commodity_key: commodityKey,
    commodity: resolved.canonical_name,
    market: selectedMarket,
    confidence: head.confidence,
    days_of_history: head.days_of_history,
    min_required_days: MIN_FORECAST_HISTORY_DAYS,
    ma7_paise: head.ma7_paise,
    ma28_paise: head.ma28_paise,
    slope_paise_per_day: head.slope_paise_per_day,
    computed_at: head.computed_at.toISOString(),
    forecast: rows.map((r) => ({
      target_date: r.target_date.toISOString(),
      predicted_modal_paise: r.predicted_modal_paise,
      lower_paise: r.lower_paise,
      upper_paise: r.upper_paise,
      confidence: r.confidence,
      computed_at: r.computed_at.toISOString()
    }))
  };
}

const istYmdFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/**
 * Returns the calendar date (`YYYY-MM-DD`) in `Asia/Kolkata` (IST), never UTC,
 * avoiding false staleness between 00:00 and 05:30 IST.
 */
export function getTodayIstYmd(now: Date = new Date()): string {
  return istYmdFormatter.format(now);
}

export type MarketFreshnessResult =
  | {
      httpStatus: 200;
      payload: {
        status: 'ok';
        latest_arrival_date: string;
        hours_since_sync: number;
        rows_last_24h: number;
      };
    }
  | {
      httpStatus: 503;
      payload: {
        status: 'stale';
        latest_arrival_date: string;
        days_old: number;
      };
    }
  | {
      httpStatus: 503;
      payload: {
        status: 'never_synced';
      };
    };

export async function getMarketFreshnessStatus(
  now: Date = new Date()
): Promise<MarketFreshnessResult> {
  const newestRow = await MandiPrice.findOne()
    .sort({ arrival_date: -1, fetched_at: -1 })
    .select('arrival_date fetched_at')
    .lean();

  if (!newestRow) {
    return {
      httpStatus: 503,
      payload: { status: 'never_synced' }
    };
  }

  const todayIstYmd = getTodayIstYmd(now);
  const latestArrivalYmd = newestRow.arrival_date.toISOString().slice(0, 10);
  const todayIstMs = Date.parse(`${todayIstYmd}T00:00:00.000Z`);
  const latestArrivalMs = Date.parse(`${latestArrivalYmd}T00:00:00.000Z`);
  const daysOld = Math.max(0, Math.round((todayIstMs - latestArrivalMs) / 86_400_000));

  // Today (0) or yesterday (1) in IST is healthy; 2+ days old is stale.
  if (daysOld >= 2) {
    return {
      httpStatus: 503,
      payload: {
        status: 'stale',
        latest_arrival_date: latestArrivalYmd,
        days_old: daysOld
      }
    };
  }

  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [rowsLast24h, latestSyncRun] = await Promise.all([
    MandiPrice.countDocuments({ fetched_at: { $gte: twentyFourHoursAgo } }),
    MarketSyncRun.findOne({ status: 'succeeded' })
      .sort({ finished_at: -1 })
      .select('finished_at')
      .lean()
  ]);

  const lastSyncRef = latestSyncRun?.finished_at ?? newestRow.fetched_at;
  const hoursSinceSync = Math.max(
    0,
    Math.round(((now.getTime() - lastSyncRef.getTime()) / 3_600_000) * 10) / 10
  );

  return {
    httpStatus: 200,
    payload: {
      status: 'ok',
      latest_arrival_date: latestArrivalYmd,
      hours_since_sync: hoursSinceSync,
      rows_last_24h: rowsLast24h
    }
  };
}
