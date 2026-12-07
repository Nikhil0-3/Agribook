import axios from 'axios';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  computeNetPaise,
  computeRoadDistanceKm,
  computeTransportPaise,
  getMarketCommodityDetail,
  getMarketTrend,
  listMarketMandis,
  listMarketSyncRuns,
  mapApmcRecord,
  parseApmcArrivalDate,
  parseRadiusKmParam,
  resetMandiSyncCooldown,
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
      local_name: 'टोमॅटो',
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

    const getSpy = vi.spyOn(axios, 'get').mockImplementation(async (_url, config) => {
      const params = (config as { params?: Record<string, unknown> } | undefined)?.params ?? {};
      if (params.offset === 0) {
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
});
