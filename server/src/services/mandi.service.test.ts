import type http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createApp } from '../index.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import MandiPriceMonthly from '../db/models/MandiPriceMonthly.js';
import MarketSyncRun from '../db/models/MarketSyncRun.js';
import Notification from '../db/models/Notification.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { runMandiRetentionJob } from '../jobs/mandiRetention.job.js';
import { runMandiSyncAllFarms } from '../jobs/syncMandi.job.js';
import {
  assertMarketConfigured,
  buildDataGovMandiUrl,
  buildMandiProxyUrl,
  computeNetPaise,
  computeRoadDistanceKm,
  computeTransportPaise,
  getMarketCommodityDetail,
  getLatestSucceededSyncAt,
  getMarketTrend,
  getRecentMarketPrices,
  getTodayIstYmd,
  listMarketMandis,
  listMarketSyncRuns,
  mapApmcRecord,
  parseApmcArrivalDate,
  parseRadiusKmParam,
  redactMandiUrl,
  resetMandiSyncCooldown,
  resolveVsComparisonDate,
  searchMarketCommodities,
  syncFarmMandiPrices
} from './mandi.service.js';

describe('mandi service mapper, upserts, trend, and config guard (real test DB)', () => {
  const tag = `mandi-test-${Date.now()}`;
  const testMarket = `Pune Mandi ${tag}`;
  const testCommodity = `TomatoTest-${tag}`;
  const testKey = testCommodity.toLowerCase();
  let farmId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Mandi Farm ${tag}`,
      district: 'Pune',
      state: 'Maharashtra'
    });
    farmId = farm._id.toString();

    const owner = await User.create({
      farm_id: farm._id,
      name: 'Mandi Owner',
      phone: `91600${Date.now().toString().slice(-5)}`,
      role: 'owner'
    });
    const plot = await Plot.create({ farm_id: farm._id, name: `Plot ${tag}`, area: 10 });
    const crop = await Crop.create({
      name: `Crop-${tag}`,
      names: { en: testCommodity, mr: 'टोमॅटो', hi: 'टमाटर' },
      default_mode: 'batch',
      sale_unit: 'kg'
    });
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: testCommodity,
      mode: 'batch',
      planting_date: new Date('2026-09-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-12-01T00:00:00.000Z'),
      status: 'active'
    });

    await Sale.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      plot_id: plot._id,
      sale_date: new Date('2026-11-20T00:00:00.000Z'),
      buyer_name: 'Buyer',
      quantity: 500,
      unit: 'kg',
      rate_paise: 3000, // Rs 30/kg -> Rs 3,000/qtl = 300,000 paise/qtl
      gross_paise: 1_500_000,
      deductions_total_paise: 0,
      net_paise: 1_500_000,
      received_by_user_id: owner._id,
      status: 'posted'
    });
  });

  afterAll(async () => {
    await MandiPrice.deleteMany({ commodity_key: testKey });
    if (farmId) {
      await Promise.all([
        Sale.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteMany({ _id: farmId }),
        Crop.deleteMany({ name: `Crop-${tag}` })
      ]);
    }
    await mongoose.disconnect();
  });

  it('parses observed DD/MM/YYYY arrival_date and converts rupees to integer paise with fallbacks', () => {
    const dt = parseApmcArrivalDate('27/11/2026');
    expect(dt?.toISOString()).toBe('2026-11-27T00:00:00.000Z');

    const now = new Date();
    const mappedObserved = mapApmcRecord(
      {
        state: 'Maharashtra',
        district: 'Pune',
        market: 'Pune',
        commodity: 'Tomato',
        variety: 'Hybrid',
        grade: 'FAQ',
        arrival_date: '27/11/2026',
        min_price: 1800,
        max_price: 2600,
        modal_price: 2200
      },
      now
    );
    expect(mappedObserved?.min_paise).toBe(180_000);
    expect(mappedObserved?.max_paise).toBe(260_000);
    expect(mappedObserved?.modal_paise).toBe(220_000);

    const mappedFallback = mapApmcRecord(
      {
        State: 'Maharashtra',
        District: 'Nashik',
        Market: 'Lasalgaon',
        Commodity: 'Onion',
        Arrival_Date: '2026-11-26',
        Min_x0020_Price: '1500',
        Max_x0020_Price: '2100',
        Modal_x0020_Price: '1900'
      },
      now
    );
    expect(mappedFallback?.commodity_key).toBe('onion');
    expect(mappedFallback?.modal_paise).toBe(190_000);
    expect(mappedFallback?.arrival_date.toISOString()).toBe('2026-11-26T00:00:00.000Z');

    const m1 = mapApmcRecord(
      { market: 'APMC Mumbai', commodity: 'Mango(Raw-Ripe)', arrival_date: '01/12/2026', modal_price: 5500 },
      now
    );
    const m2 = mapApmcRecord(
      { market: 'APMC Pune', commodity: 'MANGO', arrival_date: '01/12/2026', modal_price: 6000 },
      now
    );
    const m3 = mapApmcRecord(
      { market: 'APMC Nashik', commodity: 'Mango', arrival_date: '01/12/2026', modal_price: 5800 },
      now
    );
    expect(m1?.commodity).toBe('Mango(Raw-Ripe)');
    expect(m1?.commodity_key).toBe('mango');
    expect(m2?.commodity_key).toBe('mango');
    expect(m3?.commodity_key).toBe('mango');
  });

  it('throws 503 MARKET_NOT_CONFIGURED when APMC_API_KEY is missing', () => {
    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = '';
    try {
      expect(() => assertMarketConfigured()).toThrow(/APMC_API_KEY is missing/i);
    } finally {
      process.env.APMC_API_KEY = prevKey;
    }
  });

  it('upserts without duplicates and returns 30-day trend with farm realised price', async () => {
    const ops = [];
    for (let i = 0; i < 25; i += 1) {
      const d = new Date(Date.UTC(2026, 10, 1 + i));
      ops.push({
        updateOne: {
          filter: { commodity_key: testKey, market: testMarket, arrival_date: d },
          update: {
            $set: {
              commodity: testCommodity,
              commodity_key: testKey,
              market: testMarket,
              district: 'Pune',
              state: 'Maharashtra',
              arrival_date: d,
              min_paise: 180_000 + i * 1000,
              max_paise: 260_000 + i * 1000,
              modal_paise: 220_000 + i * 1000,
              fetched_at: new Date()
            }
          },
          upsert: true
        }
      });
    }

    await MandiPrice.collection.bulkWrite(ops);
    // Repeat the exact upsert to prove zero duplicates
    await MandiPrice.collection.bulkWrite(ops);

    const count = await MandiPrice.countDocuments({ commodity_key: testKey, market: testMarket });
    expect(count).toBe(25);

    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';
    try {
      const trend = await getMarketTrend({
        farmId,
        commodity: testCommodity,
        market: testMarket,
        days: 30
      });
      expect(trend.points.length).toBe(25);
      expect(trend.farm_realised_paise_per_quintal).toBe(300_000);
      expect(trend.arrival_date).toBeTruthy();
      expect(trend.fetched_at).toBeTruthy();
    } finally {
      process.env.APMC_API_KEY = prevKey;
    }
  });

  it('searches commodities in English and Marathi aliases and returns commodity mandis with distance', async () => {
    const today = new Date();
    const todayMidnight = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    await MandiPrice.collection.bulkWrite([
      {
        updateOne: {
          filter: { commodity_key: 'brinjal', market: `APMC Nashik ${tag}`, arrival_date: todayMidnight },
          update: {
            $set: {
              commodity: 'Brinjal',
              commodity_key: 'brinjal',
              market: `APMC Nashik ${tag}`,
              district: 'Nashik',
              state: 'Maharashtra',
              arrival_date: todayMidnight,
              min_paise: 120_000,
              max_paise: 200_000,
              modal_paise: 160_000,
              unit: 'quintal',
              fetched_at: new Date()
            }
          },
          upsert: true
        }
      },
      {
        updateOne: {
          filter: { commodity_key: 'rice', market: `APMC Baramati ${tag}`, arrival_date: todayMidnight },
          update: {
            $set: {
              commodity: 'Paddy(Common)',
              commodity_key: 'rice',
              market: `APMC Baramati ${tag}`,
              district: 'Pune',
              state: 'Maharashtra',
              arrival_date: todayMidnight,
              min_paise: 210_000,
              max_paise: 250_000,
              modal_paise: 230_000,
              unit: 'quintal',
              fetched_at: new Date()
            }
          },
          upsert: true
        }
      }
    ]);

    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';
    try {
      const enSearch = await searchMarketCommodities({ farmId, q: 'brinjal' });
      expect(enSearch.items.some((i) => i.commodity_key === 'brinjal' && i.market_count >= 1)).toBe(true);

      const mrSearch = await searchMarketCommodities({ farmId, q: 'पोहे' });
      expect(mrSearch.items.some((i) => i.commodity_key === 'rice' && i.market_count >= 1)).toBe(true);

      const detail = await getMarketCommodityDetail({
        farmId,
        key: 'brinjal',
        days: 30,
        radius_km: 'all'
      });
      expect(detail.commodity.commodity_key).toBe('brinjal');
      expect(detail.mandis.length).toBeGreaterThanOrEqual(1);
      expect(typeof detail.mandis[0]?.distance_km).toBe('number');
      expect(detail.trend.length).toBeGreaterThanOrEqual(1);

      const mandis = await listMarketMandis({ farmId, q: 'Nashik' });
      expect(mandis.items.some((m) => m.market.includes('Nashik'))).toBe(true);
    } finally {
      process.env.APMC_API_KEY = prevKey;
      await MandiPrice.deleteMany({ market: { $in: [`APMC Nashik ${tag}`, `APMC Baramati ${tag}`] } });
    }
  });

  it('computes net_paise after road distance transport, sorts by net_paise descending, and applies radius_km filter', async () => {
    expect(computeRoadDistanceKm(139.8, 1.3)).toBe(181.7);
    expect(computeRoadDistanceKm(null, 1.3)).toBeNull();
    expect(computeTransportPaise(551.8, 300)).toBe(165_540);
    expect(computeTransportPaise(null, 300)).toBeNull();
    expect(computeNetPaise(207_500, 215_190)).toBe(-7_690);
    expect(parseRadiusKmParam(undefined)).toBe(150);
    expect(parseRadiusKmParam('all')).toBeNull();

    const today = new Date();
    const todayMidnight = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    await MandiPrice.collection.bulkWrite([
      {
        updateOne: {
          filter: { commodity_key: 'onion', market: `APMC Baramati ${tag}`, arrival_date: todayMidnight },
          update: {
            $set: {
              commodity: 'Onion',
              commodity_key: 'onion',
              market: `APMC Baramati ${tag}`,
              district: 'Pune',
              state: 'Maharashtra',
              arrival_date: todayMidnight,
              min_paise: 150_000,
              max_paise: 210_000,
              modal_paise: 190_000,
              unit: 'quintal',
              fetched_at: new Date()
            }
          },
          upsert: true
        }
      },
      {
        updateOne: {
          filter: { commodity_key: 'onion', market: `APMC Nagpur ${tag}`, arrival_date: todayMidnight },
          update: {
            $set: {
              commodity: 'Onion',
              commodity_key: 'onion',
              market: `APMC Nagpur ${tag}`,
              district: 'Nagpur',
              state: 'Maharashtra',
              arrival_date: todayMidnight,
              min_paise: 180_000,
              max_paise: 240_000,
              modal_paise: 210_000,
              unit: 'quintal',
              fetched_at: new Date()
            }
          },
          upsert: true
        }
      }
    ]);

    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';
    try {
      const default150 = await getMarketCommodityDetail({ farmId, key: 'onion', days: 30 });
      expect(default150.radius_km).toBe(150);
      expect(default150.transport_rate_paise_per_qtl_km).toBe(300);
      expect(default150.road_distance_factor).toBe(1.3);
      expect(default150.mandis.some((m) => m.market.includes('Baramati'))).toBe(true);
      expect(default150.mandis.some((m) => m.market.includes('Nagpur'))).toBe(false);

      const widenedAll = await getMarketCommodityDetail({
        farmId,
        key: 'onion',
        days: 30,
        radius_km: 'all'
      });
      expect(widenedAll.radius_km).toBeNull();
      const baramatiRow = widenedAll.mandis.find((m) => m.market === `APMC Baramati ${tag}`);
      const nagpurRow = widenedAll.mandis.find((m) => m.market === `APMC Nagpur ${tag}`);
      expect(baramatiRow).toBeDefined();
      expect(nagpurRow).toBeDefined();
      expect(baramatiRow!.road_distance_km).toBe(
        computeRoadDistanceKm(baramatiRow!.distance_km, 1.3)
      );
      expect(baramatiRow!.transport_paise).toBe(
        computeTransportPaise(baramatiRow!.road_distance_km, 300)
      );
      expect(baramatiRow!.net_paise).toBeGreaterThan(nagpurRow!.net_paise);
      expect(widenedAll.mandis[0]?.market).toBe(`APMC Baramati ${tag}`);
      expect(widenedAll.mandis[0]?.is_best_price).toBe(true);
      expect(nagpurRow!.is_best_price).toBe(false);

      // Update farm road_distance_factor to 1.0 and confirm transport drops & net increases
      await Farm.updateOne({ _id: farmId }, { $set: { 'settings.road_distance_factor': 1.0 } });
      const factorOne = await getMarketCommodityDetail({
        farmId,
        key: 'onion',
        days: 30,
        radius_km: 'all'
      });
      const nagpurFactorOne = factorOne.mandis.find((m) => m.market === `APMC Nagpur ${tag}`);
      expect(factorOne.road_distance_factor).toBe(1.0);
      expect(nagpurFactorOne!.road_distance_km).toBe(nagpurFactorOne!.distance_km);
      expect(nagpurFactorOne!.net_paise).toBeGreaterThan(nagpurRow!.net_paise);
    } finally {
      await Farm.updateOne({ _id: farmId }, { $set: { 'settings.road_distance_factor': 1.3 } });
      process.env.APMC_API_KEY = prevKey;
      await MandiPrice.deleteMany({ market: { $in: [`APMC Baramati ${tag}`, `APMC Nagpur ${tag}`] } });
    }
  });

  it('syncs each state once regardless of farm count, records market_sync_runs, and shares 60s cooldown across farms', async () => {
    const farm2 = await Farm.create({ name: `Mandi Farm 2 ${tag}`, district: 'Nashik', state: 'Maharashtra' });
    const farm3 = await Farm.create({ name: `Mandi Farm 3 ${tag}`, district: 'Satara', state: 'Maharashtra' });

    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';
    resetMandiSyncCooldown();

    const getSpy = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      const params = (config as { params?: Record<string, unknown> } | undefined)?.params ?? {};
      const parsedOffset =
        typeof url === 'string'
          ? new URL(url, 'https://api.data.gov.in').searchParams.get('offset')
          : null;
      const offsetVal = parsedOffset !== null ? Number(parsedOffset) : Number(params.offset ?? 0);
      if (offsetVal === 0) {
        return {
          data: {
            total: 2,
            count: 2,
            records: [
              {
                state: 'Maharashtra',
                district: 'Pune',
                market: `APMC Global1 ${tag}`,
                commodity: 'Tomato',
                arrival_date: '05/12/2026',
                min_price: 1500,
                max_price: 2100,
                modal_price: 1800
              },
              {
                state: 'Maharashtra',
                district: 'Nashik',
                market: `APMC Global2 ${tag}`,
                commodity: 'Onion',
                arrival_date: '05/12/2026',
                min_price: 1200,
                max_price: 1900,
                modal_price: 1600
              }
            ]
          }
        };
      }
      return { data: { total: 2, count: 0, records: [] } };
    });

    try {
      const summary = await runMandiSyncAllFarms({ force: true });
      expect(summary.farms_processed).toBeGreaterThanOrEqual(3);
      expect(summary.states).toEqual(['Maharashtra']);
      expect(summary.pages_fetched).toBe(1);
      expect(summary.rows_upserted).toBe(2);
      expect(getSpy).toHaveBeenCalledTimes(1);

      const runs = await listMarketSyncRuns(20);
      expect(runs.length).toBeGreaterThanOrEqual(1);
      expect(runs[0]?.status).toBe('succeeded');
      expect(runs[0]?.rows_upserted).toBe(2);
      expect(runs[0]?.pages_fetched).toBe(1);

      const refresh2 = await syncFarmMandiPrices(farm2._id.toString(), {
        force: true,
        enforceCooldown60s: true
      });
      const refresh3 = await syncFarmMandiPrices(farm3._id.toString(), {
        force: true,
        enforceCooldown60s: true
      });
      expect(refresh2.cooldown_active).toBe(true);
      expect(refresh3.cooldown_active).toBe(true);
      expect(getSpy).toHaveBeenCalledTimes(1);
    } finally {
      getSpy.mockRestore();
      resetMandiSyncCooldown();
      process.env.APMC_API_KEY = prevKey;
      await Promise.all([
        MandiPrice.deleteMany({ market: { $in: [`APMC Global1 ${tag}`, `APMC Global2 ${tag}`] } }),
        MarketSyncRun.deleteMany({}),
        Farm.deleteMany({ _id: { $in: [farm2._id, farm3._id] } })
      ]);
    }
  });

  it('prunes 120-day-old mandi_prices into mandi_price_monthly, serves trend from aggregate, and defines retention/index specs', async () => {
    const oldMarket = `APMC Retention ${tag}`;
    const oldCommodity = `RetainOnion-${tag}`;
    const oldKey = oldCommodity.toLowerCase();
    const now = new Date();
    const d120 = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 120, 0, 0, 0, 0)
    );
    const expectedMonth = d120.toISOString().slice(0, 7);

    await MandiPrice.create({
      commodity: oldCommodity,
      commodity_key: oldKey,
      market: oldMarket,
      district: 'Nashik',
      state: 'Maharashtra',
      arrival_date: d120,
      min_paise: 110_000,
      max_paise: 190_000,
      modal_paise: 150_000,
      unit: 'quintal',
      fetched_at: new Date()
    });

    const beforeCount = await MandiPrice.countDocuments({ commodity_key: oldKey, market: oldMarket });
    expect(beforeCount).toBe(1);

    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';
    try {
      const retentionRes = await runMandiRetentionJob({ retentionDays: 90, now });
      expect(retentionRes.rows_deleted).toBeGreaterThanOrEqual(1);
      expect(retentionRes.rows_aggregated).toBeGreaterThanOrEqual(1);

      const afterCount = await MandiPrice.countDocuments({ commodity_key: oldKey, market: oldMarket });
      expect(afterCount).toBe(0);

      const monthlyDoc = await MandiPriceMonthly.findOne({
        commodity_key: oldKey,
        market: oldMarket,
        month: expectedMonth
      }).lean();
      expect(monthlyDoc).toBeTruthy();
      expect(monthlyDoc?.sample_count).toBe(1);
      expect(monthlyDoc?.modal_paise).toBe(150_000);

      const trend = await getMarketTrend({
        farmId,
        commodity: oldCommodity,
        market: oldMarket,
        days: 150
      });
      expect(trend.points.length).toBeGreaterThanOrEqual(1);
      expect(trend.points[0]?.modal_paise).toBe(150_000);
      expect(trend.points[0]?.source).toBe('monthly_aggregate');

      // Assert index and TTL definitions
      const mandiIndexes = MandiPrice.schema.indexes();
      expect(
        mandiIndexes.some(
          ([fields]) =>
            fields.commodity_key === 1 && fields.district === 1 && fields.arrival_date === -1
        )
      ).toBe(true);

      const notifTtl = Notification.schema
        .indexes()
        .find(([fields, opts]) => fields.created_at === 1 && typeof opts?.expireAfterSeconds === 'number');
      expect(notifTtl?.[1]?.expireAfterSeconds).toBe(90 * 24 * 60 * 60);

      const auditTtl = AuditLog.schema
        .indexes()
        .find(([fields, opts]) => fields.created_at === 1 && typeof opts?.expireAfterSeconds === 'number');
      expect(auditTtl?.[1]?.expireAfterSeconds).toBe(730 * 24 * 60 * 60);
    } finally {
      process.env.APMC_API_KEY = prevKey;
      await Promise.all([
        MandiPrice.deleteMany({ commodity_key: oldKey }),
        MandiPriceMonthly.deleteMany({ commodity_key: oldKey })
      ]);
    }
  });

  it('serves last 3 days from local DB with explicit gap rows and deltas (no API call)', async () => {
    const recentCommodity = `RecentTomato-${tag}`;
    const recentKey = recentCommodity.toLowerCase();
    const m1 = `Lasalgaon-${tag}`;
    const now = new Date();
    const day0 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const day2 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2));

    // Confirm unique index on (commodity_key, market, arrival_date)
    const uniqueIdx = MandiPrice.schema
      .indexes()
      .find(
        ([fields, opts]) =>
          fields.commodity_key === 1 &&
          fields.market === 1 &&
          fields.arrival_date === 1 &&
          opts?.unique === true
      );
    expect(uniqueIdx).toBeTruthy();

    await MandiPrice.create([
      {
        commodity: recentCommodity,
        commodity_key: recentKey,
        market: m1,
        district: 'Nashik',
        state: 'Maharashtra',
        arrival_date: day0,
        min_paise: 150_000,
        max_paise: 250_000,
        modal_paise: 220_000,
        fetched_at: new Date()
      },
      {
        commodity: recentCommodity,
        commodity_key: recentKey,
        market: m1,
        district: 'Nashik',
        state: 'Maharashtra',
        arrival_date: day2,
        min_paise: 140_000,
        max_paise: 220_000,
        modal_paise: 200_000,
        fetched_at: new Date()
      }
    ]);

    const spy = vi.spyOn(axios, 'get');
    const prevKey = process.env.APMC_API_KEY;
    delete process.env.APMC_API_KEY; // Local DB endpoint works even without APMC key
    try {
      const res = await getRecentMarketPrices({
        farmId,
        commodity: recentCommodity,
        market: m1,
        days: 3
      });

      expect(spy).not.toHaveBeenCalled();
      expect(res.entries).toHaveLength(3);
      // Entry 0 (today): present, delta compares across the gap day against day-2
      expect(res.entries[0]?.present).toBe(true);
      expect(res.entries[0]?.modal_paise).toBe(220_000);
      expect(res.entries[0]?.delta_paise).toBe(20_000);
      expect(res.entries[0]?.delta_pct).toBe(10);
      expect(res.entries[0]?.prev_arrival_date).toBe(day2.toISOString().slice(0, 10));

      // Entry 1 (yesterday): gap day, never filled/interpolated
      expect(res.entries[1]?.present).toBe(false);
      expect(res.entries[1]?.modal_paise).toBeNull();
      expect(res.entries[1]?.delta_paise).toBeNull();

      // Entry 2 (2 days ago): present, no earlier day -> null delta
      expect(res.entries[2]?.present).toBe(true);
      expect(res.entries[2]?.modal_paise).toBe(200_000);
      expect(res.entries[2]?.delta_paise).toBeNull();

      process.env.APMC_API_KEY = 'test-key-present';
      const detail = await getMarketCommodityDetail({
        farmId,
        key: recentCommodity,
        radius_km: 'all'
      });
      expect(detail.recent_dates).toHaveLength(3);
      expect(detail.mandis[0]?.recent_days).toHaveLength(3);
      expect(detail.mandis[0]?.recent_days?.[1]?.present).toBe(false);
    } finally {
      spy.mockRestore();
      process.env.APMC_API_KEY = prevKey;
      await MandiPrice.deleteMany({ commodity_key: recentKey });
    }
  });

  it('enforces live mode (bypasses 6h skip, keeps 60s cooldown), daily budget 429 with cached data, and partner 403', async () => {
    const app = createApp();
    const server: http.Server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;

    const ownerUser = await User.findOne({ farm_id: farmId, role: 'owner' }).lean();
    const partnerUser = await User.create({
      farm_id: farmId,
      name: 'Mandi Partner',
      phone: `91700${Date.now().toString().slice(-5)}`,
      role: 'partner'
    });
    const ownerToken = jwt.sign(
      {
        id: ownerUser!._id.toString(),
        phone: ownerUser!.phone,
        farm_id: farmId,
        role: 'owner'
      },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const partnerToken = jwt.sign(
      {
        id: partnerUser._id.toString(),
        phone: partnerUser.phone,
        farm_id: farmId,
        role: 'partner'
      },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const prevKey = process.env.APMC_API_KEY;
    const prevBudget = process.env.MARKET_DAILY_SYNC_BUDGET;
    process.env.APMC_API_KEY = 'test-key-present';

    const syncTagCommodity = `BudgetTomato-${tag}`;
    const syncTagKey = syncTagCommodity.toLowerCase();
    const mockGet = vi.spyOn(axios, 'get').mockResolvedValue({
      data: {
        total: 1,
        records: [
          {
            state: 'Maharashtra',
            district: 'Nashik',
            market: `Nashik-${tag}`,
            commodity: syncTagCommodity,
            arrival_date: '08/12/2026',
            min_price: '1600',
            max_price: '2400',
            modal_price: '2100'
          }
        ]
      }
    });

    try {
      await MarketSyncRun.deleteMany({ started_at: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } });
      resetMandiSyncCooldown();

      // Partner must get 403
      const partnerRes = await fetch(`${baseUrl}/market/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${partnerToken}` },
        body: JSON.stringify({ mode: 'live' })
      });
      expect(partnerRes.status).toBe(403);

      // Budget = 1: first live refresh succeeds, second returns 429 with cached data
      process.env.MARKET_DAILY_SYNC_BUDGET = '1';

      // Even if a succeeded run existed within 6h, wait — budget is 1, so we start with 0 today
      const firstLiveRes = await fetch(`${baseUrl}/market/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ mode: 'live' })
      });
      expect(firstLiveRes.status).toBe(200);
      const firstJson = (await firstLiveRes.json()) as {
        data: { rows_upserted: number; cooldown_active: boolean; budget_used: number; budget_limit: number };
      };
      expect(firstJson.data.cooldown_active).toBe(false);
      expect(firstJson.data.rows_upserted).toBeGreaterThanOrEqual(1);
      expect(firstJson.data.budget_used).toBe(1);
      expect(firstJson.data.budget_limit).toBe(1);

      const secondBudgetRes = await fetch(`${baseUrl}/market/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ mode: 'live' })
      });
      expect(secondBudgetRes.status).toBe(429);
      const budgetJson = (await secondBudgetRes.json()) as {
        error: { code: string; message: string };
        data: { items: Array<{ commodity_key: string }> };
      };
      expect(budgetJson.error.code).toBe('SYNC_BUDGET_EXHAUSTED');
      expect(budgetJson.error.message).toBe(
        "Today's price refresh limit is used up. Showing saved prices."
      );
      expect(Array.isArray(budgetJson.data.items)).toBe(true);
      expect(budgetJson.data.items.length).toBeGreaterThan(0);

      // Now raise budget to allow live + cooldown check without extra API call
      process.env.MARKET_DAILY_SYNC_BUDGET = '200';
      const callsBeforeCooldown = mockGet.mock.calls.length;
      const cooldownRes = await fetch(`${baseUrl}/market/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ mode: 'live' })
      });
      expect(cooldownRes.status).toBe(200);
      const cooldownJson = (await cooldownRes.json()) as {
        data: { cooldown_active: boolean; cooldown_remaining_seconds: number };
      };
      expect(cooldownJson.data.cooldown_active).toBe(true);
      expect(cooldownJson.data.cooldown_remaining_seconds).toBeGreaterThan(0);
      expect(mockGet.mock.calls.length).toBe(callsBeforeCooldown);
    } finally {
      mockGet.mockRestore();
      process.env.APMC_API_KEY = prevKey;
      process.env.MARKET_DAILY_SYNC_BUDGET = prevBudget;
      resetMandiSyncCooldown();
      await Promise.all([
        MandiPrice.deleteMany({ commodity_key: syncTagKey }),
        User.deleteMany({ _id: partnerUser._id }),
        MarketSyncRun.deleteMany({ started_at: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } })
      ]);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reports no_data_from_source with upstream HTTP status/snippet and does not advance last_sync_at on zero-row sync', async () => {
    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';
    const zeroTagCommodity = `ZeroSyncTomato-${tag}`;
    const zeroTagKey = zeroTagCommodity.toLowerCase();

    const longMessage = 'X'.repeat(240);
    const infoSpy = vi.spyOn(logger, 'info');
    const warnSpy = vi.spyOn(logger, 'warn');
    const getSpy = vi
      .spyOn(axios, 'get')
      .mockResolvedValueOnce({
        status: 200,
        data: {
          total: 1,
          count: 1,
          records: [
            {
              state: 'Maharashtra',
              district: 'Nashik',
              market: `APMC Initial ${tag}`,
              commodity: zeroTagCommodity,
              arrival_date: '07/12/2026',
              min_price: 1000,
              max_price: 1500,
              modal_price: 1200
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          total: 0,
          count: 0,
          records: [],
          message: `No fresh records: ${longMessage}`
        }
      });

    try {
      await MarketSyncRun.deleteMany({});
      resetMandiSyncCooldown();

      const firstRun = await syncFarmMandiPrices(farmId, {
        force: true,
        enforceCooldown60s: false,
        mode: 'live'
      });
      expect(firstRun.status).toBe('succeeded');
      expect(firstRun.rows_upserted).toBe(1);
      expect(firstRun.upstream_status).toBe(200);
      expect(firstRun.upstream_body_snippet.length).toBeLessThanOrEqual(200);
      expect(firstRun.last_sync_at).toBeTruthy();

      const initialLastSyncAt = firstRun.last_sync_at;

      const zeroRun = await syncFarmMandiPrices(farmId, {
        force: true,
        enforceCooldown60s: false,
        mode: 'live'
      });
      expect(zeroRun.status).toBe('no_data_from_source');
      expect(zeroRun.pages_fetched).toBe(0);
      expect(zeroRun.rows_upserted).toBe(0);
      expect(zeroRun.upstream_status).toBe(200);
      expect(zeroRun.upstream_body_snippet).toContain('No fresh records');
      expect(zeroRun.upstream_body_snippet.length).toBeLessThanOrEqual(200);
      // Zero-row sync must NOT advance last_sync_at
      expect(zeroRun.last_sync_at).toBe(initialLastSyncAt);
      expect(await getLatestSucceededSyncAt()).toBe(initialLastSyncAt);

      // Verify upstream HTTP status and <=200-char body snippet were logged on sync
      expect(
        infoSpy.mock.calls.some(
          ([payload]) =>
            typeof payload === 'object' &&
            payload !== null &&
            'upstream_status' in payload &&
            (payload as { upstream_status?: number }).upstream_status === 200 &&
            typeof (payload as { upstream_body_snippet?: string }).upstream_body_snippet === 'string' &&
            ((payload as { upstream_body_snippet?: string }).upstream_body_snippet?.length ?? 0) <= 200
        )
      ).toBe(true);
      expect(
        warnSpy.mock.calls.some(
          ([payload]) =>
            typeof payload === 'object' &&
            payload !== null &&
            (payload as { status?: string }).status === 'no_data_from_source'
        )
      ).toBe(true);

      const runs = await listMarketSyncRuns(5);
      expect(runs[0]?.status).toBe('no_data_from_source');
      expect(runs[0]?.rows_upserted).toBe(0);
      expect(runs[0]?.upstream_status).toBe(200);
      expect(runs[0]?.upstream_body_snippet).toContain('No fresh records');
      // 200 with 0 records must NOT trigger Agmarknet fallback (2 total calls: initial + zero-row)
      expect(getSpy).toHaveBeenCalledTimes(2);
    } finally {
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      getSpy.mockRestore();
      resetMandiSyncCooldown();
      process.env.APMC_API_KEY = prevKey;
      await Promise.all([
        MandiPrice.deleteMany({ commodity_key: zeroTagKey }),
        MarketSyncRun.deleteMany({})
      ]);
    }
  });

  it('uses data.gov.in primary with filters[state.keyword], explicit dd/mm/yyyy parse, integer paise mapping, redacts API key, and handles 403/fallback', async () => {
    const prevMandiBase = process.env.MANDI_API_BASE;
    const prevMandiKey = process.env.MANDI_API_KEY;
    const prevMandiRes = process.env.MANDI_RESOURCE_ID;
    const prevAgmarknetBase = process.env.AGMARKNET_API_BASE;

    const secretKey = 'fixture-secret-mandi-key-987654';
    process.env.MANDI_API_BASE = 'https://api.data.gov.in';
    process.env.MANDI_API_KEY = secretKey;
    process.env.MANDI_RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';
    process.env.AGMARKNET_API_BASE = 'http://164.100.61.198/SearchCmmMkt.aspx';

    const recordedFixture = [
      {
        state: 'Maharashtra',
        district: 'Chattrapati Sambhajinagar',
        market: `APMC Vaijpur ${tag}`,
        commodity: `FixtureWheat-${tag}`,
        variety: 'Other',
        grade: 'FAQ',
        arrival_date: '16/12/2026',
        min_price: 2700,
        max_price: 3260,
        modal_price: 2880
      },
      {
        state: 'Maharashtra',
        district: 'Chandrapur',
        market: `APMC Sindevahi ${tag}`,
        commodity: `FixturePaddy-${tag}`,
        variety: 'Common',
        grade: 'FAQ',
        arrival_date: '15/12/2026',
        min_price: '2600',
        max_price: '2650.5',
        modal_price: '2625.25'
      },
      {
        state: 'Maharashtra',
        district: 'Pune',
        market: `APMC Pune ${tag}`,
        commodity: `FixtureTomato-${tag}`,
        variety: 'Hybrid',
        grade: 'Local',
        arrival_date: '31/12/2026',
        min_price: 1500,
        max_price: 2300,
        modal_price: 1900
      }
    ];

    // Verify URL construction: state uses filters[state.keyword]; other filters have no .keyword suffix
    const constructedUrl = buildDataGovMandiUrl({
      apiKey: secretKey,
      limit: 1000,
      offset: 0,
      filters: {
        state: 'Maharashtra',
        district: 'Pune',
        market: 'APMC Pune',
        commodity: 'Tomato',
        variety: 'Hybrid',
        grade: 'FAQ'
      }
    });
    expect(constructedUrl).toContain(
      'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070'
    );
    expect(constructedUrl).toContain('format=json');
    expect(constructedUrl).toContain('limit=1000');
    expect(constructedUrl).toContain('offset=0');
    expect(constructedUrl).toContain('filters[state.keyword]=Maharashtra');
    expect(constructedUrl).not.toContain('filters[state]=');
    expect(constructedUrl).toContain('filters[district]=Pune');
    expect(constructedUrl).toContain('filters[market]=APMC%20Pune');
    expect(constructedUrl).toContain('filters[commodity]=Tomato');
    expect(constructedUrl).toContain('filters[variety]=Hybrid');
    expect(constructedUrl).toContain('filters[grade]=FAQ');

    // Verify URL redaction hides secret key
    const redacted = redactMandiUrl(constructedUrl, secretKey);
    expect(redacted).not.toContain(secretKey);
    expect(redacted).toContain('api-key=[REDACTED]');

    // Verify explicit dd/mm/yyyy parse (must reject invalid calendar dates instead of rolling via Date.parse)
    expect(parseApmcArrivalDate('16/12/2026')?.toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(parseApmcArrivalDate('31/12/2026')?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(parseApmcArrivalDate('31/02/2026')).toBeNull();
    expect(parseApmcArrivalDate('16/13/2026')).toBeNull();

    const infoSpy = vi.spyOn(logger, 'info');
    const warnSpy = vi.spyOn(logger, 'warn');
    const errorSpy = vi.spyOn(logger, 'error');
    const getSpy = vi.spyOn(axios, 'get').mockResolvedValueOnce({
      status: 200,
      data: {
        total: 3,
        count: 3,
        records: recordedFixture
      }
    });

    const fixtureKeys = [
      `fixturewheat-${tag}`.toLowerCase(),
      `fixturepaddy-${tag}`.toLowerCase(),
      `fixturetomato-${tag}`.toLowerCase()
    ];
    const fallbackMarket = `APMC AgmarknetFallback ${tag}`;
    const fallbackKey = `fallbackonion-${tag}`.toLowerCase();

    try {
      await MarketSyncRun.deleteMany({});
      resetMandiSyncCooldown();

      const summary = await syncFarmMandiPrices(farmId, {
        force: true,
        enforceCooldown60s: false,
        mode: 'live'
      });

      expect(summary.status).toBe('succeeded');
      expect(summary.source).toBe('data.gov.in');
      expect(summary.rows_upserted).toBe(3);
      expect(getSpy).toHaveBeenCalledTimes(1);
      expect(String(getSpy.mock.calls[0]?.[0])).toContain('filters[state.keyword]=Maharashtra');

      const stored = await MandiPrice.find({ commodity_key: { $in: fixtureKeys } })
        .sort({ commodity_key: 1 })
        .lean();
      expect(stored).toHaveLength(3);

      const paddy = stored.find((r) => r.commodity_key === `fixturepaddy-${tag}`.toLowerCase());
      expect(paddy?.arrival_date.toISOString()).toBe('2026-12-15T00:00:00.000Z');
      expect(paddy?.min_paise).toBe(260_000);
      expect(paddy?.max_paise).toBe(265_050);
      expect(paddy?.modal_paise).toBe(262_525);
      expect(paddy?.variety).toBe('Common');
      expect(paddy?.grade).toBe('FAQ');
      expect(Number.isInteger(paddy?.modal_paise)).toBe(true);

      // 403 rejection logs explicit message, keeps key redacted, and tries Agmarknet fallback
      getSpy.mockReset();
      getSpy
        .mockResolvedValueOnce({
          status: 403,
          data: { message: `Invalid api-key ${secretKey}` }
        })
        .mockResolvedValueOnce({
          status: 200,
          data: {
            records: [
              {
                state: 'Maharashtra',
                district: 'Nashik',
                market: fallbackMarket,
                commodity: `FallbackOnion-${tag}`,
                variety: 'Red',
                grade: 'FAQ',
                arrival_date: '16/12/2026',
                min_price: 1100,
                max_price: 1500,
                modal_price: 1350
              }
            ]
          }
        });

      const fallbackSummary = await syncFarmMandiPrices(farmId, {
        force: true,
        enforceCooldown60s: false,
        mode: 'live'
      });

      expect(fallbackSummary.status).toBe('succeeded');
      expect(fallbackSummary.source).toBe('agmarknet');
      expect(fallbackSummary.rows_upserted).toBe(1);
      expect(getSpy).toHaveBeenCalledTimes(2);
      expect(String(getSpy.mock.calls[1]?.[0])).toContain('164.100.61.198');

      expect(
        errorSpy.mock.calls.some(
          ([payload, msg]) =>
            msg === 'data.gov.in rejected the API key' &&
            typeof payload === 'object' &&
            payload !== null &&
            (payload as { upstream_status?: number }).upstream_status === 403
        )
      ).toBe(true);

      // Assert API key NEVER appears in any logger call
      const allLogText = JSON.stringify([
        ...infoSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errorSpy.mock.calls
      ]);
      expect(allLogText).not.toContain(secretKey);
    } finally {
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
      getSpy.mockRestore();
      resetMandiSyncCooldown();
      process.env.MANDI_API_BASE = prevMandiBase;
      process.env.MANDI_API_KEY = prevMandiKey;
      process.env.MANDI_RESOURCE_ID = prevMandiRes;
      process.env.AGMARKNET_API_BASE = prevAgmarknetBase;
      await Promise.all([
        MandiPrice.deleteMany({ commodity_key: { $in: [...fixtureKeys, fallbackKey] } }),
        MarketSyncRun.deleteMany({})
      ]);
    }
  });

  it('builds MANDI_PROXY_URL without API key, logs source "data.gov.in-via-proxy", and verifies Mumbai proxy handler behavior', async () => {
    const prevProxyUrl = process.env.MANDI_PROXY_URL;
    const prevMandiKey = process.env.MANDI_API_KEY;
    const prevApmcKey = process.env.APMC_API_KEY;
    const prevMandiBase = process.env.MANDI_API_BASE;
    const prevMandiRes = process.env.MANDI_RESOURCE_ID;

    const secretServerKey = 'should-never-leave-server-secret-555';
    const proxyEndpoint = 'https://agribook.vercel.app/api/mandi-proxy';

    // 1. Unit test for proxy URL construction
    const builtProxyUrl = buildMandiProxyUrl({
      proxyUrl: `${proxyEndpoint}/`,
      limit: 1000,
      offset: 2000,
      filters: { state: 'Maharashtra', district: 'Pune' }
    });
    expect(builtProxyUrl).toBe(
      'https://agribook.vercel.app/api/mandi-proxy?limit=1000&offset=2000&filters[state.keyword]=Maharashtra&filters[district]=Pune'
    );
    expect(builtProxyUrl).not.toContain('api-key');

    // 2. When MANDI_PROXY_URL is set, server omits the API key even if MANDI_API_KEY is present,
    // and works even if server has zero API keys configured.
    process.env.MANDI_PROXY_URL = proxyEndpoint;
    process.env.MANDI_API_KEY = secretServerKey;
    process.env.APMC_API_KEY = secretServerKey;

    const proxyCommodity = `ProxyOnion-${tag}`;
    const proxyKey = proxyCommodity.toLowerCase();
    const infoSpy = vi.spyOn(logger, 'info');
    const getSpy = vi.spyOn(axios, 'get').mockResolvedValueOnce({
      status: 200,
      data: {
        total: 1,
        count: 1,
        records: [
          {
            state: 'Maharashtra',
            district: 'Nashik',
            market: `APMC Lasalgaon ${tag}`,
            commodity: proxyCommodity,
            variety: 'Red',
            grade: 'FAQ',
            arrival_date: '16/12/2026',
            min_price: 1700,
            max_price: 2300,
            modal_price: 2050
          }
        ]
      }
    });

    try {
      await MarketSyncRun.deleteMany({});
      resetMandiSyncCooldown();

      const summary = await syncFarmMandiPrices(farmId, {
        force: true,
        enforceCooldown60s: false,
        mode: 'live'
      });

      expect(summary.status).toBe('succeeded');
      expect(summary.source).toBe('data.gov.in-via-proxy');
      expect(summary.rows_upserted).toBe(1);
      expect(getSpy).toHaveBeenCalledTimes(1);

      const calledUrl = String(getSpy.mock.calls[0]?.[0] ?? '');
      expect(calledUrl).toContain('https://agribook.vercel.app/api/mandi-proxy?');
      expect(calledUrl).toContain('filters[state.keyword]=Maharashtra');
      expect(calledUrl).not.toContain('api-key');
      expect(calledUrl).not.toContain(secretServerKey);

      const callConfig = getSpy.mock.calls[0]?.[1] as { headers?: Record<string, string> } | undefined;
      expect(JSON.stringify(callConfig ?? {})).not.toContain(secretServerKey);

      expect(
        infoSpy.mock.calls.some(
          ([payload]) =>
            typeof payload === 'object' &&
            payload !== null &&
            (payload as { source?: string }).source === 'data.gov.in-via-proxy'
        )
      ).toBe(true);

      // Works with MANDI_API_KEY & APMC_API_KEY completely cleared when MANDI_PROXY_URL is set
      process.env.MANDI_API_KEY = '';
      process.env.APMC_API_KEY = '';
      expect(() => assertMarketConfigured()).not.toThrow();

      // 3. Test Vercel proxy function api/mandi-proxy.ts directly
      const proxyPath = pathToFileURL(path.resolve(process.cwd(), '../api/mandi-proxy.ts')).href;
      const proxyMod = (await import(/* @vite-ignore */ proxyPath)) as {
        config: { regions: string[] };
        GET: (request: Request) => Promise<Response>;
      };
      expect(proxyMod.config).toEqual({ regions: ['bom1'] });

      process.env.MANDI_API_BASE = 'https://api.data.gov.in';
      process.env.MANDI_RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';
      process.env.MANDI_API_KEY = 'vercel-env-secret-key';

      const upstreamRaw = JSON.stringify({
        total: 1,
        count: 1,
        records: [{ commodity: 'Tomato', market: 'APMC Pune', modal_price: 2100 }]
      });
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(upstreamRaw, { status: 200, headers: { 'Content-Type': 'application/json' } })
        );

      try {
        const proxyRes = await proxyMod.GET(
          new Request(
            'https://agribook.vercel.app/api/mandi-proxy?limit=50&offset=100&filters[state.keyword]=Maharashtra&api-key=evil-client-key'
          )
        );
        expect(proxyRes.status).toBe(200);
        expect(proxyRes.headers.get('cache-control')).toContain('no-store');
        expect(await proxyRes.text()).toBe(upstreamRaw);

        const upstreamCalled = String(fetchMock.mock.calls[0]?.[0] ?? '');
        expect(upstreamCalled).toContain(
          'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070?'
        );
        expect(upstreamCalled).toContain('api-key=vercel-env-secret-key');
        expect(upstreamCalled).not.toContain('evil-client-key');
        expect(upstreamCalled).toContain('limit=50');
        expect(upstreamCalled).toContain('offset=100');
        expect(upstreamCalled).toContain('filters[state.keyword]=Maharashtra');

        // Upstream non-200 maps to 502 UPSTREAM_FAILED without leaking api key
        fetchMock.mockResolvedValueOnce(
          new Response('Bad gateway vercel-env-secret-key', { status: 503 })
        );
        const failRes = await proxyMod.GET(
          new Request('https://agribook.vercel.app/api/mandi-proxy?limit=1000&offset=0')
        );
        expect(failRes.status).toBe(502);
        const failBody = (await failRes.json()) as {
          error: { code: string; message: string };
        };
        expect(failBody.error.code).toBe('UPSTREAM_FAILED');
        expect(failBody.error.message).not.toContain('vercel-env-secret-key');
      } finally {
        fetchMock.mockRestore();
      }
    } finally {
      infoSpy.mockRestore();
      getSpy.mockRestore();
      resetMandiSyncCooldown();
      process.env.MANDI_PROXY_URL = prevProxyUrl;
      process.env.MANDI_API_KEY = prevMandiKey;
      process.env.APMC_API_KEY = prevApmcKey;
      process.env.MANDI_API_BASE = prevMandiBase;
      process.env.MANDI_RESOURCE_ID = prevMandiRes;
      await Promise.all([
        MandiPrice.deleteMany({ commodity_key: proxyKey }),
        MarketSyncRun.deleteMany({})
      ]);
    }
  });

  it('shows no staleness banner when selected commodity has today rows (even if another commodity is stale)', async () => {
    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';

    const now = new Date();
    const todayMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const sevenDaysAgo = new Date(todayMidnight.getTime() - 7 * 24 * 60 * 60 * 1000);
    const twoDaysAgo = new Date(todayMidnight.getTime() - 2 * 24 * 60 * 60 * 1000);

    const freshComm = `FreshTomato-${tag}`;
    const staleComm = `StaleMango-${tag}`;
    const freshKey = freshComm.toLowerCase();
    const staleKey = staleComm.toLowerCase();
    const freshMarket = `APMC Pune ${tag}`;

    await MandiPrice.insertMany([
      {
        commodity: freshComm,
        commodity_key: freshKey,
        market: freshMarket,
        district: 'Pune',
        state: 'Maharashtra',
        arrival_date: todayMidnight,
        min_paise: 180_000,
        max_paise: 240_000,
        modal_paise: 210_000,
        unit: 'quintal',
        fetched_at: new Date()
      },
      {
        commodity: freshComm,
        commodity_key: freshKey,
        market: freshMarket,
        district: 'Pune',
        state: 'Maharashtra',
        arrival_date: twoDaysAgo,
        min_paise: 170_000,
        max_paise: 220_000,
        modal_paise: 195_000,
        unit: 'quintal',
        fetched_at: new Date()
      },
      {
        commodity: staleComm,
        commodity_key: staleKey,
        market: `APMC Ratnagiri ${tag}`,
        district: 'Ratnagiri',
        state: 'Maharashtra',
        arrival_date: sevenDaysAgo,
        min_paise: 400_000,
        max_paise: 520_000,
        modal_paise: 460_000,
        unit: 'quintal',
        fetched_at: new Date()
      }
    ]);

    try {
      const detail = await getMarketCommodityDetail({
        farmId,
        key: freshComm,
        radius_km: 'all'
      });

      expect(detail.is_fallback_date).toBe(false);
      expect(detail.arrival_date?.toISOString().slice(0, 10)).toBe(
        todayMidnight.toISOString().slice(0, 10)
      );
      expect(detail.mandis).toHaveLength(1);
      // Yesterday slot (dayIdx 1) has rows on both sides (today & 2 days ago) -> dash ("no_arrivals_reported"), not "no_data"
      expect(detail.mandis[0]?.recent_days?.[1]?.present).toBe(false);
      expect(detail.mandis[0]?.recent_days?.[1]?.missing_reason).toBe('no_arrivals_reported');
    } finally {
      process.env.APMC_API_KEY = prevKey;
      await MandiPrice.deleteMany({ commodity_key: { $in: [freshKey, staleKey] } });
    }
  });

  it('shows staleness banner with the 7-day-old date when selected commodity has no row for today', async () => {
    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';

    const now = new Date();
    const todayMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const sevenDaysAgo = new Date(todayMidnight.getTime() - 7 * 24 * 60 * 60 * 1000);
    const elevenDaysAgo = new Date(todayMidnight.getTime() - 11 * 24 * 60 * 60 * 1000);
    const staleComm = `SevenDayMango-${tag}`;
    const staleKey = staleComm.toLowerCase();

    await MandiPrice.insertMany([
      {
        commodity: staleComm,
        commodity_key: staleKey,
        market: `APMC Devgad ${tag}`,
        district: 'Sindhudurg',
        state: 'Maharashtra',
        arrival_date: sevenDaysAgo,
        min_paise: 480_000,
        max_paise: 560_000,
        modal_paise: 520_000,
        unit: 'quintal',
        fetched_at: new Date()
      },
      {
        commodity: staleComm,
        commodity_key: staleKey,
        market: `APMC Devgad ${tag}`,
        district: 'Sindhudurg',
        state: 'Maharashtra',
        arrival_date: elevenDaysAgo,
        min_paise: 450_000,
        max_paise: 540_000,
        modal_paise: 500_000,
        unit: 'quintal',
        fetched_at: new Date()
      }
    ]);

    try {
      const detail = await getMarketCommodityDetail({
        farmId,
        key: staleComm,
        radius_km: 'all'
      });

      expect(detail.is_fallback_date).toBe(true);
      expect(detail.arrival_date?.toISOString().slice(0, 10)).toBe(
        sevenDaysAgo.toISOString().slice(0, 10)
      );
      expect(detail.mandis).toHaveLength(1);
    } finally {
      process.env.APMC_API_KEY = prevKey;
      await MandiPrice.deleteMany({ commodity_key: staleKey });
    }
  });

  it('returns the actual previous available arrival_date on each row and computes the "vs <date>" comparison label', async () => {
    const prevKey = process.env.APMC_API_KEY;
    process.env.APMC_API_KEY = 'test-key-present';

    const latestDate = new Date(Date.UTC(2026, 11, 16)); // 16 Dec 2026
    const priorDate = new Date(Date.UTC(2026, 11, 9)); // 9 Dec 2026 (7-day gap > 3 days)
    const vsComm = `VsLabelMango-${tag}`;
    const vsKey = vsComm.toLowerCase();
    const vsMarket = `APMC Ratnagiri ${tag}`;

    await MandiPrice.insertMany([
      {
        commodity: vsComm,
        commodity_key: vsKey,
        market: vsMarket,
        district: 'Ratnagiri',
        state: 'Maharashtra',
        arrival_date: latestDate,
        min_paise: 490_000,
        max_paise: 570_000,
        modal_paise: 540_000,
        unit: 'quintal',
        fetched_at: new Date()
      },
      {
        commodity: vsComm,
        commodity_key: vsKey,
        market: vsMarket,
        district: 'Ratnagiri',
        state: 'Maharashtra',
        arrival_date: priorDate,
        min_paise: 450_000,
        max_paise: 530_000,
        modal_paise: 500_000,
        unit: 'quintal',
        fetched_at: new Date()
      }
    ]);

    try {
      const detail = await getMarketCommodityDetail({
        farmId,
        key: vsComm,
        date: '2026-12-16',
        radius_km: 'all'
      });

      expect(detail.mandis).toHaveLength(1);
      expect(detail.mandis[0]?.prev_arrival_date).toBe('2026-12-09');
      expect(detail.mandis[0]?.prev_modal_paise).toBe(500_000);
      expect(detail.mandis[0]?.change_paise).toBe(40_000);

      const vsInfo = resolveVsComparisonDate(detail.mandis);
      expect(vsInfo.headerDate).toBe('2026-12-09');
      expect(vsInfo.maxGapDays).toBe(7);

      const formattedVs = `vs ${new Date(`${vsInfo.headerDate}T00:00:00Z`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC'
      })}`;
      expect(formattedVs).toBe('vs 9 Dec');
    } finally {
      process.env.APMC_API_KEY = prevKey;
      await MandiPrice.deleteMany({ commodity_key: vsKey });
    }
  });

  it('serves GET /api/v1/health/market publicly with 200 ok for fresh IST rows, 503 stale for 3-day-old rows, and 503 never_synced when empty', async () => {
    const app = createApp();
    const server: http.Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as { port: number }).port;
    const endpoint = `http://127.0.0.1:${port}/api/v1/health/market`;

    // Verify IST calendar date between 00:00 and 05:30 IST (19:30 UTC is already next day in IST)
    expect(getTodayIstYmd(new Date('2026-12-18T19:30:00.000Z'))).toBe('2026-12-19');

    const todayIstStr = getTodayIstYmd();
    const todayIstUtcMidnight = new Date(`${todayIstStr}T00:00:00.000Z`);
    const threeDaysAgo = new Date(todayIstUtcMidnight.getTime() - 3 * 24 * 60 * 60 * 1000);
    const axiosGetSpy = vi.spyOn(axios, 'get');

    try {
      // Case 1: Empty collection -> 503 never_synced
      await Promise.all([MandiPrice.deleteMany({}), MarketSyncRun.deleteMany({})]);
      const emptyRes = await fetch(endpoint);
      expect(emptyRes.status).toBe(503);
      const emptyBody = (await emptyRes.json()) as { data: { status: string } };
      expect(emptyBody.data).toEqual({ status: 'never_synced' });

      // Case 2: Rows 3 days old -> 503 stale with days_old = 3
      const staleDateStr = threeDaysAgo.toISOString().slice(0, 10);
      await MandiPrice.create({
        commodity: `HealthStaleTomato-${tag}`,
        commodity_key: `healthstaletomato-${tag}`.toLowerCase(),
        market: `APMC Pune ${tag}`,
        district: 'Pune',
        state: 'Maharashtra',
        arrival_date: threeDaysAgo,
        min_paise: 150_000,
        max_paise: 210_000,
        modal_paise: 180_000,
        unit: 'quintal',
        fetched_at: new Date(Date.now() - 72 * 60 * 60 * 1000)
      });

      const staleRes = await fetch(endpoint);
      expect(staleRes.status).toBe(503);
      const staleBody = (await staleRes.json()) as {
        data: { status: string; latest_arrival_date: string; days_old: number };
      };
      expect(staleBody.data).toEqual({
        status: 'stale',
        latest_arrival_date: staleDateStr,
        days_old: 3
      });

      // Case 3: Fresh row dated today in IST -> 200 ok with latest_arrival_date, hours_since_sync, rows_last_24h
      await MandiPrice.create({
        commodity: `HealthFreshTomato-${tag}`,
        commodity_key: `healthfreshtomato-${tag}`.toLowerCase(),
        market: `APMC Pune ${tag}`,
        district: 'Pune',
        state: 'Maharashtra',
        arrival_date: todayIstUtcMidnight,
        min_paise: 200_000,
        max_paise: 260_000,
        modal_paise: 230_000,
        unit: 'quintal',
        fetched_at: new Date()
      });

      const okRes = await fetch(endpoint);
      expect(okRes.status).toBe(200);
      const okBody = (await okRes.json()) as {
        data: {
          status: string;
          latest_arrival_date: string;
          hours_since_sync: number;
          rows_last_24h: number;
        };
      };
      expect(okBody.data.status).toBe('ok');
      expect(okBody.data.latest_arrival_date).toBe(todayIstStr);
      expect(typeof okBody.data.hours_since_sync).toBe('number');
      expect(okBody.data.rows_last_24h).toBe(1);

      // Zero outbound HTTP calls from the health check
      expect(axiosGetSpy).not.toHaveBeenCalled();
    } finally {
      axiosGetSpy.mockRestore();
      await Promise.all([MandiPrice.deleteMany({}), MarketSyncRun.deleteMany({})]);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
