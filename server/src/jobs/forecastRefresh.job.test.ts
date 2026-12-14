import http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import CommodityMaster from '../db/models/CommodityMaster.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import PriceForecast from '../db/models/PriceForecast.js';
import User from '../db/models/User.js';
import { createApp } from '../index.js';
import { isSupportedJob } from '../services/jobRun.service.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import {
  computeDailyReturnStdDev,
  computeLinearSlope,
  computePercentile,
  computeSevenDayForecast,
  FORECAST_REFRESH_CRON,
  MIN_FORECAST_HISTORY_DAYS,
  runForecastRefreshJob
} from './forecastRefresh.job.js';

function makeUtcDate(baseIso: string, dayOffset: number): Date {
  const base = new Date(`${baseIso}T00:00:00.000Z`);
  return new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + dayOffset, 0, 0, 0, 0)
  );
}

describe('Mandi 7-day price forecast (algorithm, nightly forecast-refresh job & API)', () => {
  const tag = `fcst-${Date.now()}`;
  let server: http.Server | null = null;
  let baseUrl = '';
  let token = '';

  const longCommodityKey = `tomato-${tag}`;
  const longMarket = `Pune-${tag}`;
  const shortCommodityKey = `onion-${tag}`;
  const shortMarket = `Nashik-${tag}`;
  const lazyCommodityKey = `potato-${tag}`;
  const lazyMarket = `Satara-${tag}`;

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Forecast Farm ${tag}`,
      slug: `fcst-${tag}`,
      area_unit: 'acre',
      language: 'en'
    });
    const pinHash = await bcrypt.hash('4829', 4);
    const phone = `95600${Date.now().toString().slice(-5)}`;
    const owner = await User.create({
      farm_id: farm._id,
      name: 'Forecast Owner',
      phone,
      pin_hash: pinHash,
      role: 'owner'
    });
    farm.set('owner_user_id', owner._id);
    await farm.save();

    await CommodityMaster.create([
      {
        canonical_key: longCommodityKey,
        canonical_name: 'Tomato Forecast',
        names: { en: 'Tomato Forecast', mr: 'टोमॅटो', hi: 'टमाटर' },
        category: 'vegetable',
        aliases: [],
        is_active: true
      },
      {
        canonical_key: shortCommodityKey,
        canonical_name: 'Onion Short',
        names: { en: 'Onion Short', mr: 'कांदा', hi: 'प्याज' },
        category: 'vegetable',
        aliases: [],
        is_active: true
      },
      {
        canonical_key: lazyCommodityKey,
        canonical_name: 'Potato Uncomputed',
        names: { en: 'Potato Uncomputed', mr: 'बटाटा', hi: 'आलू' },
        category: 'vegetable',
        aliases: [],
        is_active: true
      }
    ]);

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected server port');
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, pin: '4829', farmSlug: `fcst-${tag}` })
    });
    token = ((await loginRes.json()) as { data: { token: string } }).data.token;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await mongoose.disconnect();
  });

  it('registers forecast-refresh after mandi-sync and computes exact bounded linear-trend MA forecasts', () => {
    expect(isSupportedJob('forecast-refresh')).toBe(true);
    expect(FORECAST_REFRESH_CRON).toBe('45 8 * * *');
    expect(MIN_FORECAST_HISTORY_DAYS).toBe(60);

    expect(computePercentile([100, 200, 300, 400, 500], 0.1)).toBeCloseTo(140, 4);
    expect(computePercentile([100, 200, 300, 400, 500], 0.9)).toBeCloseTo(460, 4);

    const { slope, mean } = computeLinearSlope([100, 120, 140, 160]);
    expect(slope).toBeCloseTo(20, 6);
    expect(mean).toBeCloseTo(130, 6);

    // Mandatory guard: 59 points must return null
    const points59 = Array.from({ length: 59 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-01', i),
      modal_paise: 200_000 + i * 1000
    }));
    expect(computeSevenDayForecast(points59)).toBeNull();

    // 65 points -> low confidence
    const points65 = Array.from({ length: 65 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-01', i),
      modal_paise: 200_000 + i * 1000
    }));
    const lowRes = computeSevenDayForecast(points65);
    expect(lowRes?.confidence).toBe('low');
    expect(lowRes?.days).toHaveLength(7);

    // 90 points -> medium confidence, extrapolates from last observed price with symmetric band
    const points90 = Array.from({ length: 90 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-01', i),
      modal_paise: 180_000 + i * 1500 + ((i % 5) - 2) * 3000
    }));
    const medRes = computeSevenDayForecast(points90);
    expect(medRes?.confidence).toBe('medium');
    expect(medRes?.days_of_history).toBe(90);
    expect(medRes?.days).toHaveLength(7);
    for (const day of medRes?.days ?? []) {
      expect(day.lower_paise).toBeLessThan(day.predicted_modal_paise);
      expect(day.upper_paise).toBeGreaterThan(day.predicted_modal_paise);
      expect(day.predicted_modal_paise - day.lower_paise).toBe(
        day.upper_paise - day.predicted_modal_paise
      );
    }

    // Extreme trend (> 1.6x last price at day 7) -> sanity guard caps horizon at 3 days and marks confidence 'low'
    const pointsExtreme = Array.from({ length: 90 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-01', i),
      modal_paise: i < 76 ? 10_000 : i < 89 ? 300_000 : 40_000
    }));
    const guarded = computeSevenDayForecast(pointsExtreme);
    expect(guarded?.days).toHaveLength(3);
    expect(guarded?.confidence).toBe('low');
    expect(computeDailyReturnStdDev([100_000, 110_000, 105_000])).toBeGreaterThan(0);
  });

  it('never emits all seven identical predictions when history has a non-zero trend', () => {
    const trending90 = Array.from({ length: 90 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-10', i),
      modal_paise: 195_000 + i * 1100 + ((i % 5) - 2) * 3000
    }));
    const res = computeSevenDayForecast(trending90);
    expect(res).not.toBeNull();
    expect(res!.days).toHaveLength(7);
    const distinctPredictions = new Set(res!.days.map((d) => d.predicted_modal_paise));
    expect(distinctPredictions.size).toBeGreaterThan(1);
    expect(distinctPredictions.size).toBe(7);
  });

  it('moves day 7 away from day 1 in the exact direction of a non-zero slope (positive and negative)', () => {
    const upward90 = Array.from({ length: 90 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-10', i),
      modal_paise: 190_000 + i * 1200 + (i % 3) * 1000
    }));
    const upRes = computeSevenDayForecast(upward90);
    expect(upRes).not.toBeNull();
    expect(upRes!.slope_paise_per_day).toBeGreaterThan(0);
    expect(upRes!.days[6]!.predicted_modal_paise).toBeGreaterThan(
      upRes!.days[0]!.predicted_modal_paise
    );

    const downward90 = Array.from({ length: 90 }, (_, i) => ({
      arrival_date: makeUtcDate('2026-09-10', i),
      modal_paise: 320_000 - i * 1200 + (i % 3) * 1000
    }));
    const downRes = computeSevenDayForecast(downward90);
    expect(downRes).not.toBeNull();
    expect(downRes!.slope_paise_per_day).toBeLessThan(0);
    expect(downRes!.days[6]!.predicted_modal_paise).toBeLessThan(
      downRes!.days[0]!.predicted_modal_paise
    );
  });

  it('persists 7 PriceForecast docs for a 90-day series, leaves 20-day series empty, and never computes on GET /market/forecast', async () => {
    const docs90 = Array.from({ length: 90 }, (_, i) => ({
      commodity: 'Tomato Forecast',
      commodity_key: longCommodityKey,
      market: longMarket,
      district: 'Pune',
      state: 'Maharashtra',
      arrival_date: makeUtcDate('2026-09-01', i),
      min_paise: 170_000 + i * 1000,
      max_paise: 220_000 + i * 1000,
      modal_paise: 190_000 + i * 1200 + (i % 4) * 2500,
      unit: 'quintal'
    }));

    const docs20 = Array.from({ length: 20 }, (_, i) => ({
      commodity: 'Onion Short',
      commodity_key: shortCommodityKey,
      market: shortMarket,
      district: 'Nashik',
      state: 'Maharashtra',
      arrival_date: makeUtcDate('2026-11-10', i),
      min_paise: 140_000,
      max_paise: 180_000,
      modal_paise: 160_000 + i * 500,
      unit: 'quintal'
    }));

    await MandiPrice.insertMany([...docs90, ...docs20]);

    const summary = await runForecastRefreshJob();
    expect(summary.pairs_forecasted).toBeGreaterThanOrEqual(1);
    expect(summary.pairs_insufficient_data).toBeGreaterThanOrEqual(1);

    const [longForecastDocs, shortForecastDocs] = await Promise.all([
      PriceForecast.find({ commodity_key: longCommodityKey, market: longMarket })
        .sort({ target_date: 1 })
        .lean(),
      PriceForecast.find({ commodity_key: shortCommodityKey, market: shortMarket }).lean()
    ]);

    expect(longForecastDocs).toHaveLength(7);
    expect(longForecastDocs[0]?.confidence).toBe('medium');
    expect(longForecastDocs[0]?.days_of_history).toBe(90);
    expect(shortForecastDocs).toHaveLength(0);

    // Seed 65 days for potato WITHOUT running the job: API must still report insufficient_data (never computes on request)
    const docs65Lazy = Array.from({ length: 65 }, (_, i) => ({
      commodity: 'Potato Uncomputed',
      commodity_key: lazyCommodityKey,
      market: lazyMarket,
      district: 'Satara',
      state: 'Maharashtra',
      arrival_date: makeUtcDate('2026-09-20', i),
      min_paise: 120_000,
      max_paise: 160_000,
      modal_paise: 140_000 + i * 500,
      unit: 'quintal'
    }));
    await MandiPrice.insertMany(docs65Lazy);

    const [okRes, shortRes, lazyRes] = await Promise.all([
      fetch(
        `${baseUrl}/market/forecast?commodity=${encodeURIComponent(longCommodityKey)}&market=${encodeURIComponent(longMarket)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      ),
      fetch(
        `${baseUrl}/market/forecast?commodity=${encodeURIComponent(shortCommodityKey)}&market=${encodeURIComponent(shortMarket)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      ),
      fetch(
        `${baseUrl}/market/forecast?commodity=${encodeURIComponent(lazyCommodityKey)}&market=${encodeURIComponent(lazyMarket)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      )
    ]);

    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      data: {
        status: string;
        days_of_history: number;
        confidence: string;
        forecast: Array<{ predicted_modal_paise: number; lower_paise: number; upper_paise: number }>;
      };
    };
    expect(okJson.data.status).toBe('ok');
    expect(okJson.data.days_of_history).toBe(90);
    expect(okJson.data.confidence).toBe('medium');
    expect(okJson.data.forecast).toHaveLength(7);

    expect(shortRes.status).toBe(200);
    const shortJson = (await shortRes.json()) as {
      data: { status: string; confidence: string; days_of_history: number; forecast: unknown[] };
    };
    expect(shortJson.data.status).toBe('insufficient_data');
    expect(shortJson.data.confidence).toBe('insufficient_data');
    expect(shortJson.data.days_of_history).toBe(20);
    expect(shortJson.data.forecast).toHaveLength(0);

    // Confirms request did NOT trigger calculation on 65-day lazy series
    const lazyJson = (await lazyRes.json()) as {
      data: { status: string; days_of_history: number; forecast: unknown[] };
    };
    expect(lazyJson.data.status).toBe('insufficient_data');
    expect(lazyJson.data.days_of_history).toBe(65);
    expect(lazyJson.data.forecast).toHaveLength(0);
    expect(
      await PriceForecast.countDocuments({ commodity_key: lazyCommodityKey, market: lazyMarket })
    ).toBe(0);
  });
});
