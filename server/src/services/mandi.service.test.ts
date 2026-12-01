import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import {
  assertMarketConfigured,
  getMarketTrend,
  mapApmcRecord,
  parseApmcArrivalDate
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
});
