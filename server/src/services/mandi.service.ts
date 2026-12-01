import axios from 'axios';
import type { Request } from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import Sale from '../db/models/Sale.js';
import { getScope } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { convertRateToPerQuintalPaise } from './sale.service.js';

const DEFAULT_RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';
const MAX_PAGES_PER_COMMODITY = 10;
const PAGE_LIMIT = 1000;
const RETRY_DELAY_MS = 2000;
const MAX_RETRIES = 3;
const COOLDOWN_MS = 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const WATCHLIST_COMMODITIES = ['Tomato', 'Onion', 'Soybean'] as const;

export interface FarmSyncSummary {
  farm_id: string;
  skipped: boolean;
  cooldown_active: boolean;
  commodities_synced: string[];
  rows_upserted: number;
  duration_ms: number;
  fetched_at: string;
}

const refreshCooldownCache = new Map<string, { at: number; summary: FarmSyncSummary }>();

export function isMarketConfigured(): boolean {
  return Boolean((process.env.APMC_API_KEY ?? env.APMC_API_KEY)?.trim());
}

export function assertMarketConfigured(): void {
  if (!isMarketConfigured()) {
    throw new AppError(
      503,
      'MARKET_NOT_CONFIGURED',
      'Market prices are not configured because APMC_API_KEY is missing'
    );
  }
}

function getApmcApiKey(): string {
  return (process.env.APMC_API_KEY ?? env.APMC_API_KEY ?? '').trim();
}

function getApmcBaseUrl(): string {
  const resId =
    (process.env.APMC_RESOURCE_ID ?? env.APMC_RESOURCE_ID ?? '').trim() || DEFAULT_RESOURCE_ID;
  return `https://api.data.gov.in/resource/${resId}`;
}

export function parseApmcArrivalDate(rawDate: unknown): Date | null {
  const s = typeof rawDate === 'string' ? rawDate.trim() : '';
  if (!s) return null;

  // Observed live format: DD/MM/YYYY (e.g. "27/11/2026")
  const ddmmyyyy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (ddmmyyyy) {
    const day = Number(ddmmyyyy[1]);
    const month = Number(ddmmyyyy[2]);
    const year = Number(ddmmyyyy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    }
  }

  const yyyymmdd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (yyyymmdd) {
    const year = Number(yyyymmdd[1]);
    const month = Number(yyyymmdd[2]);
    const day = Number(yyyymmdd[3]);
    return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 0, 0, 0, 0)
  );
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

/**
 * Maps a raw data.gov.in APMC record using the observed lowercase keys
 * (`state`, `district`, `market`, `commodity`, `variety`, `grade`, `arrival_date`,
 * `min_price`, `max_price`, `modal_price`) with fallbacks for PascalCase/XML names.
 */
export function mapApmcRecord(raw: Record<string, unknown>, fetchedAt: Date) {
  const commodity = String(pickField(raw, ['commodity', 'Commodity']) ?? '').trim();
  const market = String(pickField(raw, ['market', 'Market']) ?? '').trim();
  const arrivalDate = parseApmcArrivalDate(pickField(raw, ['arrival_date', 'Arrival_Date']));

  if (!commodity || !market || !arrivalDate) {
    return null;
  }

  return {
    commodity,
    commodity_key: commodity.toLowerCase(),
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

async function fetchApmcPageWithBackoff(params: Record<string, string | number>) {
  const url = getApmcBaseUrl();
  let attempt = 0;

  while (true) {
    try {
      const response = await axios.get<{
        total?: number;
        count?: number;
        records?: Array<Record<string, unknown>>;
      }>(url, {
        params,
        timeout: 15_000
      });
      return response.data;
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const shouldRetry = status === 429 || (status !== undefined && status >= 500) || !status;

      if (shouldRetry && attempt < MAX_RETRIES) {
        attempt += 1;
        logger.warn({ status, attempt }, 'APMC API transient error, retrying after 2s backoff');
        await sleep(RETRY_DELAY_MS);
        continue;
      }

      logger.error({ status, err: err instanceof Error ? err.message : String(err) }, 'APMC API request failed');
      return null;
    }
  }
}

export async function syncCommodityFromApmc(filters: {
  state?: string;
  commodity?: string;
  market?: string;
}): Promise<{ upserted: number; fetched_at: Date }> {
  assertMarketConfigured();
  const apiKey = getApmcApiKey();
  const fetchedAt = new Date();
  let offset = 0;
  let page = 0;
  let total = Infinity;
  let upserted = 0;

  while (page < MAX_PAGES_PER_COMMODITY && offset < total) {
    const params: Record<string, string | number> = {
      'api-key': apiKey,
      format: 'json',
      limit: PAGE_LIMIT,
      offset
    };
    if (filters.state?.trim()) params['filters[state]'] = filters.state.trim();
    if (filters.commodity?.trim()) params['filters[commodity]'] = filters.commodity.trim();
    if (filters.market?.trim()) params['filters[market]'] = filters.market.trim();

    const data = await fetchApmcPageWithBackoff(params);
    if (!data || !Array.isArray(data.records) || data.records.length === 0) {
      break;
    }

    total = typeof data.total === 'number' ? data.total : data.records.length;

    const ops = [];
    for (const raw of data.records) {
      const mapped = mapApmcRecord(raw, fetchedAt);
      if (!mapped) continue;
      ops.push({
        updateOne: {
          filter: {
            commodity_key: mapped.commodity_key,
            market: mapped.market,
            arrival_date: mapped.arrival_date
          },
          update: {
            $set: mapped
          },
          upsert: true
        }
      });
    }

    if (ops.length > 0) {
      const bulkRes = await MandiPrice.collection.bulkWrite(ops, { ordered: false });
      upserted += (bulkRes.upsertedCount ?? 0) + (bulkRes.modifiedCount ?? 0);
    }

    offset += data.records.length;
    page += 1;
    if (data.records.length < PAGE_LIMIT) {
      break;
    }
  }

  return { upserted, fetched_at: fetchedAt };
}

export async function syncFarmMandiPrices(
  farmId: string,
  options: { force?: boolean; enforceCooldown60s?: boolean; actorUserId?: string | null } = {}
): Promise<FarmSyncSummary> {
  assertMarketConfigured();
  const startedAt = Date.now();

  if (options.enforceCooldown60s) {
    const cached = refreshCooldownCache.get(farmId);
    if (cached && Date.now() - cached.at < COOLDOWN_MS) {
      return {
        ...cached.summary,
        cooldown_active: true
      };
    }
  }

  if (!options.force) {
    const sixHoursAgo = new Date(Date.now() - SIX_HOURS_MS);
    const recentSync = await AuditLog.findOne({
      farm_id: farmId,
      action: 'SYNC_MANDI_FARM',
      created_at: { $gte: sixHoursAgo }
    })
      .select('created_at')
      .lean();
    if (recentSync) {
      const summary: FarmSyncSummary = {
        farm_id: farmId,
        skipped: true,
        cooldown_active: false,
        commodities_synced: [],
        rows_upserted: 0,
        duration_ms: Date.now() - startedAt,
        fetched_at: recentSync.created_at ? recentSync.created_at.toISOString() : new Date().toISOString()
      };
      logger.info(summary, 'Mandi sync skipped (synced within last 6 hours)');
      return summary;
    }
  }

  const farm = await Farm.findById(farmId).select('state district').lean();
  const stateFilter = farm?.state?.trim() || 'Maharashtra';

  const activeCycleCrops = await CropCycle.distinct<string>('crop_name', {
    farm_id: farmId,
    status: { $in: ['active', 'planned', 'harvested'] }
  });

  const commodityMap = new Map<string, string>();
  for (const name of [...activeCycleCrops, ...WATCHLIST_COMMODITIES]) {
    const clean = String(name ?? '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!commodityMap.has(key)) {
      commodityMap.set(key, clean);
    }
  }

  const commodities = Array.from(commodityMap.values());
  let totalUpserted = 0;
  let lastFetchedAt = new Date();

  for (const commodity of commodities) {
    const res = await syncCommodityFromApmc({ state: stateFilter, commodity });
    totalUpserted += res.upserted;
    lastFetchedAt = res.fetched_at;
  }

  const durationMs = Date.now() - startedAt;
  const summary: FarmSyncSummary = {
    farm_id: farmId,
    skipped: false,
    cooldown_active: false,
    commodities_synced: commodities,
    rows_upserted: totalUpserted,
    duration_ms: durationMs,
    fetched_at: lastFetchedAt.toISOString()
  };

  refreshCooldownCache.set(farmId, { at: Date.now(), summary });

  await recordAudit({
    farmId,
    userId: options.actorUserId ?? null,
    action: 'SYNC_MANDI_FARM',
    entity: 'mandi_prices',
    entityId: farmId,
    after: summary,
    source: options.actorUserId ? 'farmer' : 'system'
  });

  logger.info(
    {
      farm_id: farmId,
      commodities_synced: commodities.length,
      rows_upserted: totalUpserted,
      duration_ms: durationMs
    },
    'Mandi sync completed for farm'
  );

  return summary;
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

export async function getMarketPrices(req: Request) {
  assertMarketConfigured();
  const { page, limit, skip } = parsePagination(req);

  const baseFilter: Record<string, unknown> = {};
  const rawCommodity =
    typeof req.query.commodity === 'string' ? req.query.commodity.trim() : '';
  if (rawCommodity) {
    baseFilter.commodity_key = rawCommodity.toLowerCase();
  }
  const rawDistrict =
    typeof req.query.district === 'string' ? req.query.district.trim() : '';
  if (rawDistrict) {
    baseFilter.district = new RegExp(`^${rawDistrict.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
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
      is_fallback_date: false,
      meta: buildMeta(page, limit, 0)
    };
  }

  const todayUtc = new Date();
  const todayMidnight = new Date(
    Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate())
  );
  if (!requestedDateStr && targetDate.getTime() < todayMidnight.getTime()) {
    isFallbackDate = true;
  }

  const queryFilter = { ...baseFilter, arrival_date: targetDate };
  const [rows, total] = await Promise.all([
    MandiPrice.find(queryFilter).sort({ modal_paise: -1, market: 1 }).skip(skip).limit(limit).lean(),
    MandiPrice.countDocuments(queryFilter)
  ]);

  // Look up previous arrival_date prices per (commodity_key, market) for day-over-day change
  const marketKeys = rows.map((r) => ({ commodity_key: r.commodity_key, market: r.market }));
  const prevMap = new Map<string, number>();

  if (marketKeys.length > 0) {
    const prevAgg = await MandiPrice.aggregate<{
      _id: { commodity_key: string; market: string };
      modal_paise: number;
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
          modal_paise: { $first: '$modal_paise' }
        }
      }
    ]);
    for (const p of prevAgg) {
      prevMap.set(`${p._id.commodity_key}::${p._id.market}`, p.modal_paise);
    }
  }

  let maxFetchedAt: Date | null = null;
  const items = rows.map((r) => {
    if (!maxFetchedAt || r.fetched_at > maxFetchedAt) {
      maxFetchedAt = r.fetched_at;
    }
    const prevPaise = prevMap.get(`${r.commodity_key}::${r.market}`) ?? null;
    const changePaise = prevPaise !== null ? r.modal_paise - prevPaise : 0;
    return {
      ...r,
      id: r._id.toString(),
      prev_modal_paise: prevPaise,
      change_paise: changePaise
    };
  });

  return {
    items,
    arrival_date: targetDate,
    fetched_at: maxFetchedAt,
    is_fallback_date: isFallbackDate,
    meta: buildMeta(page, limit, total)
  };
}

export async function getMarketCommodities() {
  assertMarketConfigured();
  const [agg, metaDates] = await Promise.all([
    MandiPrice.aggregate<{ _id: string; commodity: string; count: number }>([
      { $group: { _id: '$commodity_key', commodity: { $first: '$commodity' }, count: { $sum: 1 } } },
      { $sort: { commodity: 1 } }
    ]),
    getLatestMarketTimestamps()
  ]);

  return {
    items: agg.map((c) => ({
      commodity_key: c._id,
      commodity: c.commodity,
      count: c.count
    })),
    ...metaDates
  };
}

export async function getMarketDistricts(commodity?: string) {
  assertMarketConfigured();
  const filter: Record<string, unknown> = { district: { $ne: '' } };
  if (commodity?.trim()) {
    filter.commodity_key = commodity.trim().toLowerCase();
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

export async function getMarketTrend(params: {
  farmId: string | null;
  commodity: string;
  market?: string;
  days?: number;
}) {
  assertMarketConfigured();
  const days = Math.min(90, Math.max(1, params.days ?? 30));
  const commodityKey = params.commodity.trim().toLowerCase();

  let selectedMarket = params.market?.trim() || '';
  if (!selectedMarket) {
    const sample = await MandiPrice.findOne({ commodity_key: commodityKey })
      .sort({ arrival_date: -1 })
      .select('market')
      .lean();
    selectedMarket = sample?.market ?? '';
  }

  const matchFilter: Record<string, unknown> = {
    commodity_key: commodityKey,
    ...(selectedMarket ? { market: selectedMarket } : {})
  };

  const rows = await MandiPrice.find(matchFilter)
    .sort({ arrival_date: -1 })
    .limit(days)
    .lean();

  const chronological = [...rows].reverse();
  const latestRow = rows[0] ?? null;

  // Compute farm's realised average sale price per quintal for matching crop cycles
  let farmRealisedPaisePerQuintal: number | null = null;
  if (params.farmId && commodityKey) {
    const farmCycles = await CropCycle.find({
      farm_id: params.farmId,
      crop_name: new RegExp(commodityKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    })
      .select('_id')
      .lean();
    const cIds = farmCycles.map((c) => c._id);
    if (cIds.length > 0) {
      const sales = await Sale.find({
        farm_id: params.farmId,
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
        // convertRateToPerQuintalPaise(rate, unit): 100 paise/kg -> 10000 paise/qtl (100x), 100 paise/qtl -> 100, 100 paise/tonne -> 10
        const quintals =
          unitLower === 'kg' || unitLower === 'kgs' || unitLower === 'kilogram'
            ? s.quantity / 100
            : unitLower === 'tonne' || unitLower === 'ton' || unitLower === 'mt'
              ? s.quantity * 10
              : s.quantity;
        totalNetPaise += s.net_paise;
        totalQuintals += quintals;
      }
      if (totalQuintals > 0) {
        farmRealisedPaisePerQuintal = Math.round(totalNetPaise / totalQuintals);
      }
    }
  }

  return {
    commodity: latestRow?.commodity ?? params.commodity,
    commodity_key: commodityKey,
    market: selectedMarket,
    days,
    arrival_date: latestRow?.arrival_date ?? null,
    fetched_at: latestRow?.fetched_at ?? null,
    farm_realised_paise_per_quintal: farmRealisedPaisePerQuintal,
    points: chronological.map((r) => ({
      arrival_date: r.arrival_date,
      min_paise: r.min_paise,
      max_paise: r.max_paise,
      modal_paise: r.modal_paise,
      market: r.market
    }))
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

  for (const crop of cropNames) {
    const key = crop.toLowerCase();
    const districtMatch = farm?.district
      ? await MandiPrice.findOne({
          commodity_key: key,
          district: new RegExp(farm.district.trim(), 'i')
        })
          .sort({ arrival_date: -1, fetched_at: -1 })
          .lean()
      : null;

    const match =
      districtMatch ??
      (await MandiPrice.findOne({ commodity_key: key })
        .sort({ arrival_date: -1, fetched_at: -1 })
        .lean());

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

export async function clearRefreshCooldownForTest(farmId?: string): Promise<void> {
  if (farmId) refreshCooldownCache.delete(farmId);
  else refreshCooldownCache.clear();
}
