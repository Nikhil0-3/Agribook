import axios from 'axios';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import { _resetNominatimRateLimitForTests } from '../db/nominatimClient.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import UserPlace from '../db/models/UserPlace.js';
import Village from '../db/models/Village.js';
import WeatherCache from '../db/models/WeatherCache.js';
import {
  backfillTalukaCentrePlaceSources,
  computeWeatherAdvisories,
  createUserPlace,
  deleteUserPlace,
  ensureDefaultPlaceForUser,
  getWeatherAdvisories,
  getWeatherCurrent,
  getWeatherForecast,
  parseNasaPowerPayload,
  roundCoord,
  searchPlaces,
  setDefaultUserPlace
} from './weather.service.js';

describe('weather, NASA POWER fill values, advisories, PHI & places (real test DB)', () => {
  const tag = `wx-test-${Date.now()}`;
  let farmId = '';
  let ownerId = '';
  let cycleId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Weather Farm ${tag}`,
      village: 'Niphad',
      district: 'Nashik',
      state: 'Maharashtra'
    });
    farmId = farm._id.toString();

    const owner = await User.create({
      farm_id: farm._id,
      name: 'Weather Owner',
      phone: `91400${Date.now().toString().slice(-5)}`,
      role: 'owner',
      language: 'mr'
    });
    ownerId = owner._id.toString();

    const [plot, cat] = await Promise.all([
      Plot.create({ farm_id: farm._id, name: `Plot ${tag}`, area: 10 }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Pesticide ${tag}`,
        local_name: 'कीटकनाशक',
        group: 'protection'
      })
    ]);

    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      planting_date: new Date('2026-09-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-12-01T00:00:00.000Z'),
      status: 'active'
    });
    cycleId = cycle._id.toString();

    // Log a spray 2 days ago (Tomato PHI = 7 days -> harvest blocked)
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    twoDaysAgo.setUTCHours(0, 0, 0, 0);
    await Expense.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      plot_id: plot._id,
      category_id: cat._id,
      description: 'Insecticide spray',
      amount_paise: 15_000,
      paid_by_user_id: owner._id,
      expense_date: twoDaysAgo,
      status: 'posted'
    });
  });

  afterAll(async () => {
    await WeatherCache.deleteMany({ lat_round: roundCoord(20.0756), lng_round: roundCoord(74.1095) });
    if (ownerId) await UserPlace.deleteMany({ user_id: ownerId });
    if (farmId) {
      await Promise.all([
        Expense.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteMany({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('treats NASA POWER -999 fill_value as null and parses YYYYMMDD dates cleanly', () => {
    const parsed = parseNasaPowerPayload({
      header: { fill_value: -999.0 },
      properties: {
        parameter: {
          T2M: { '20261125': 25.4, '20261126': -999.0 },
          T2M_MAX: { '20261125': 33.1, '20261126': -999.0 },
          T2M_MIN: { '20261125': 17.2, '20261126': -999.0 },
          PRECTOTCORR: { '20261125': 0, '20261126': -999.0 },
          RH2M: { '20261125': 68, '20261126': -999.0 },
          WS2M: { '20261125': 5.0, '20261126': -999.0 }
        }
      }
    });

    expect(parsed.length).toBe(2);
    expect(parsed[0]?.date).toBe('2026-11-25');
    expect(parsed[0]?.wind_kmh).toBe(18);
    expect(parsed[1]?.t2m).toBeNull();
    expect(parsed[1]?.t2m_max).toBeNull();
    expect(parsed[1]?.rain_mm).toBeNull();
    expect(parsed[1]?.wind_kmh).toBeNull();
  });

  it('computes rain, humidity/fungal, heat, and wind advisories in English and Marathi', () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const days = [
      {
        date: new Date().toISOString().slice(0, 10),
        min_temp: 20,
        max_temp: 39,
        mean_temp: 26,
        rain_mm: 0,
        rain_chance_pct: 10,
        humidity: 88,
        wind_kmh: 18,
        condition: 'Clear',
        icon: '01d',
        source: 'nasa' as const
      },
      {
        date: tomorrow,
        min_temp: 21,
        max_temp: 28,
        mean_temp: 24,
        rain_mm: 14.5,
        rain_chance_pct: 80,
        humidity: 90,
        wind_kmh: 12,
        condition: 'Rain',
        icon: '10d',
        source: 'nasa' as const
      }
    ];

    const enAdvisories = computeWeatherAdvisories({ forecastDays: days, language: 'en' });
    expect(enAdvisories.some((a) => a.code === 'HEAVY_RAIN_NO_SPRAY' && /do not spray/i.test(a.statement))).toBe(true);
    expect(enAdvisories.some((a) => a.code === 'HIGH_HUMIDITY_FUNGAL')).toBe(true);
    expect(enAdvisories.some((a) => a.code === 'HEAT_STRESS')).toBe(true);
    expect(enAdvisories.some((a) => a.code === 'HIGH_WIND_DRIFT')).toBe(true);

    const mrAdvisories = computeWeatherAdvisories({ forecastDays: days, language: 'mr' });
    expect(mrAdvisories.some((a) => a.code === 'HEAVY_RAIN_NO_SPRAY' && /फवारणी करू नका/.test(a.statement))).toBe(true);
  });

  it('auto-seeds default place, enforces single default, falls back search when key absent, and evaluates PHI spray rule', async () => {
    const seeded = await ensureDefaultPlaceForUser(ownerId, farmId);
    expect(seeded.length).toBe(1);
    expect(seeded[0]?.label).toBe('Niphad');
    expect(seeded[0]?.is_default).toBe(true);

    const second = await createUserPlace(ownerId, farmId, {
      label: 'Baramati',
      lat: 18.1517,
      lng: 74.5764
    });
    expect(second.is_default).toBe(false);

    await setDefaultUserPlace(ownerId, second.id);
    const listAfterDefault = await ensureDefaultPlaceForUser(ownerId, farmId);
    const defaults = listAfterDefault.filter((p) => p.is_default);
    expect(defaults.length).toBe(1);
    expect(defaults[0]?.id).toBe(second.id);

    // Pre-populate NASA cache for Baramati so forecast returns cleanly without network flake
    const istToday = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await WeatherCache.updateOne(
      {
        lat_round: roundCoord(18.1517),
        lng_round: roundCoord(74.5764),
        source: 'nasa',
        date: istToday
      },
      {
        $set: {
          payload: {
            points: [
              {
                date: istToday,
                t2m: 24,
                t2m_max: 31,
                t2m_min: 18,
                rain_mm: 0,
                rh2m: 60,
                ws2m_ms: 2.5,
                wind_kmh: 9
              }
            ]
          },
          fetched_at: new Date()
        }
      },
      { upsert: true }
    );

    const prevKey = process.env.WEATHER_API_KEY;
    process.env.WEATHER_API_KEY = '';
    try {
      const currentNoKey = await getWeatherCurrent(ownerId, farmId, second.id);
      expect(currentNoKey.weather_api_enabled).toBe(false);
      expect(currentNoKey.current).toBeNull();

      const forecastNoKey = await getWeatherForecast(ownerId, farmId, second.id, 7);
      expect(forecastNoKey.forecast.length).toBeGreaterThanOrEqual(1);

      const fallbackSearch = await searchPlaces('Nashik');
      expect(fallbackSearch.some((p) => p.name === 'Nashik')).toBe(true);

      const advWithPhi = await getWeatherAdvisories({
        userId: ownerId,
        farmId,
        placeId: second.id,
        cycleId
      });
      expect(advWithPhi.advisories.some((a) => a.code === 'SPRAY_PHI_BLOCKED')).toBe(true);
    } finally {
      process.env.WEATHER_API_KEY = prevKey;
      await WeatherCache.deleteMany({
        lat_round: roundCoord(18.1517),
        lng_round: roundCoord(74.5764)
      });
    }

    await deleteUserPlace(ownerId, second.id);
    const afterDelete = await ensureDefaultPlaceForUser(ownerId, farmId);
    expect(afterDelete.some((p) => p.is_default)).toBe(true);
  });

  it('searches local villages in English and Devanagari with taluka centre fallback when uncoordinated', async () => {
    await Village.insertMany([
      {
        lgd_code: 999557463,
        name: 'Sawargaon Ghule',
        name_local: 'सावरगाव घुले',
        aliases: ['sawargaon ghule'],
        district: 'Ahilyanagar',
        subdistrict: 'Sangamner',
        state: 'Maharashtra',
        pincode: '422605',
        lat: null,
        lng: null,
        source: 'lgd'
      },
      {
        lgd_code: 999557001,
        name: 'Ghulewadi',
        name_local: 'घुलेवाडी',
        aliases: ['ghulewadi'],
        district: 'Ahilyanagar',
        subdistrict: 'Sangamner',
        state: 'Maharashtra',
        pincode: '422608',
        lat: 19.6031,
        lng: 74.19356,
        source: 'lgd+geonames'
      }
    ]);

    // Simulate offline / no-Nominatim-match so LGD taluka fallback path is exercised deterministically
    const axiosSpy = vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });
    try {
      const enHits = await searchPlaces('Sawargaon Ghule');
      expect(enHits[0]?.name).toBe('Sawargaon Ghule (approx, taluka centre)');
      expect(enHits[0]?.district).toBe('Ahilyanagar');
      expect(enHits[0]?.lat).toBeCloseTo(19.6031, 2);

      const mrHits = await searchPlaces('सावरगाव घुले');
      expect(mrHits[0]?.name).toBe('Sawargaon Ghule (approx, taluka centre)');

      const geoHits = await searchPlaces('Ghulewadi');
      expect(geoHits[0]?.name).toBe('Ghulewadi');
      expect(geoHits[0]?.source).toBe('lgd');
    } finally {
      axiosSpy.mockRestore();
      await Village.deleteMany({
        $or: [
          { lgd_code: { $in: [999557463, 999557001] } },
          { source: 'nominatim' }
        ]
      });
    }
  });

  it('pins field location as default alongside LGD entry and rate-limits + caches Nominatim lookups', async () => {
    const uniqueSuffix = Date.now();
    await Village.insertMany([
      {
        lgd_code: 999557901,
        name: 'PinTest Village',
        name_local: 'पिन चाचणी',
        aliases: ['pintest village'],
        district: 'Ahilyanagar',
        subdistrict: 'Sangamner',
        state: 'Maharashtra',
        pincode: '422605',
        lat: null,
        lng: null,
        source: 'lgd'
      },
      {
        lgd_code: 999557902,
        name: 'TalukaAnchor',
        aliases: ['talukaanchor'],
        district: 'Ahilyanagar',
        subdistrict: 'Sangamner',
        state: 'Maharashtra',
        pincode: '422605',
        lat: 19.44144,
        lng: 74.33432,
        source: 'lgd+geonames'
      }
    ]);

    const prevKey = process.env.WEATHER_API_KEY;
    process.env.WEATHER_API_KEY = '';
    const seededBeforePin = await ensureDefaultPlaceForUser(ownerId, farmId);
    expect(seededBeforePin.filter((p) => p.is_default).length).toBe(1);

    const pinnedPlace = await createUserPlace(ownerId, farmId, {
      label: `PinTest Village Field ${uniqueSuffix}`,
      lat: 19.3859,
      lng: 74.1412,
      source: 'pinned',
      accuracy_m: 12,
      is_default: true
    });

    // Assert single-default invariant across all places for the user
    const placesAfterPin = await UserPlace.find({ user_id: ownerId }).lean();
    expect(placesAfterPin.length).toBeGreaterThanOrEqual(2);
    expect(placesAfterPin.filter((p) => p.is_default).length).toBe(1);
    expect(placesAfterPin.find((p) => p.is_default)?._id.toString()).toBe(pinnedPlace.id);

    // Verify legacy taluka-centre backfill normalises 'manual' -> 'lgd_taluka_centre'
    const legacyPlace = await UserPlace.create({
      user_id: ownerId,
      label: `LegacyVillage (approx, taluka centre) ${uniqueSuffix}`,
      lat: 19.44144,
      lng: 74.33432,
      source: 'manual',
      is_default: false,
      sort_order: 99
    });
    await backfillTalukaCentrePlaceSources();
    const backfilled = await UserPlace.findById(legacyPlace._id).lean();
    expect(backfilled?.source).toBe('lgd_taluka_centre');
    await UserPlace.deleteOne({ _id: legacyPlace._id });

    const callTimestamps: number[] = [];
    const seenUserAgents: string[] = [];
    const axiosSpy = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
      if (typeof url === 'string' && url.includes('nominatim.openstreetmap.org')) {
        callTimestamps.push(Date.now());
        const headers = (config?.headers ?? {}) as Record<string, unknown>;
        seenUserAgents.push(String(headers['User-Agent'] ?? ''));
        const q = String((config?.params as Record<string, unknown> | undefined)?.q ?? '');
        if (q.toLowerCase().includes('pintest')) {
          return {
            data: [
              {
                lat: '19.3859052',
                lon: '74.1412313',
                name: 'PinTest Village',
                address: {
                  village: 'PinTest Village',
                  state_district: 'Ahilyanagar',
                  subdistrict: 'Sangamner',
                  state: 'Maharashtra',
                  postcode: '422620'
                }
              }
            ]
          };
        }
        return {
          data: [
            {
              lat: '19.419571',
              lon: '74.1780212',
              name: 'VarudiPatharTest',
              address: {
                village: 'VarudiPatharTest',
                state_district: 'Ahilyanagar',
                subdistrict: 'Sangamner',
                state: 'Maharashtra',
                postcode: '422620'
              }
            }
          ]
        };
      }
      return { data: {} };
    });

    try {
      expect(pinnedPlace.source).toBe('pinned');
      expect(pinnedPlace.accuracy_m).toBe(12);
      expect(pinnedPlace.is_default).toBe(true);

      const weather = await getWeatherCurrent(ownerId, farmId);
      expect(weather.place.lat).toBeCloseTo(19.3859, 4);
      expect(weather.place.lng).toBeCloseTo(74.1412, 4);
      expect(weather.place.source).toBe('pinned');

      _resetNominatimRateLimitForTests();
      const firstHits = await searchPlaces('PinTest Village', ownerId);
      expect(firstHits.some((h) => h.source === 'pinned')).toBe(true);
      expect(firstHits.some((h) => h.source === 'nominatim')).toBe(true);
      expect(firstHits.some((h) => h.source === 'lgd_taluka_centre')).toBe(true);

      // Second uncached Nominatim query enforces >= 1000ms spacing
      await searchPlaces(`VarudiPatharTest ${uniqueSuffix}`, ownerId);
      expect(callTimestamps.length).toBe(2);
      expect(seenUserAgents.every((ua) => ua.includes('KrishiOS/2.0'))).toBe(true);
      const spacingMs = (callTimestamps[1] ?? 0) - (callTimestamps[0] ?? 0);
      expect(spacingMs).toBeGreaterThanOrEqual(950);

      // Repeat search for PinTest Village must hit `villages` cache with zero extra HTTP calls
      const cachedHits = await searchPlaces('PinTest Village', ownerId);
      expect(cachedHits.some((h) => h.source === 'nominatim')).toBe(true);
      expect(callTimestamps.length).toBe(2);
    } finally {
      axiosSpy.mockRestore();
      process.env.WEATHER_API_KEY = prevKey;
      await deleteUserPlace(ownerId, pinnedPlace.id);
      await WeatherCache.deleteMany({
        lat_round: roundCoord(19.3859),
        lng_round: roundCoord(74.1412)
      });
      await Village.deleteMany({
        $or: [
          { lgd_code: { $in: [999557901, 999557902] } },
          { source: 'nominatim', name: { $in: ['PinTest Village', 'VarudiPatharTest'] } }
        ]
      });
    }
  });
});
