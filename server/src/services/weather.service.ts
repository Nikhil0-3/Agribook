import axios from 'axios';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { MAHARASHTRA_PLACES, resolveMaharashtraCoords } from '../db/maharashtraPlaces.js';
import { lookupNominatimVillage } from '../db/nominatimClient.js';
import { normalizeGazetteerName, searchLocalVillages } from '../db/villageGazetteer.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';
import UserPlace, { type UserPlaceSource } from '../db/models/UserPlace.js';
import Village from '../db/models/Village.js';
import WeatherCache from '../db/models/WeatherCache.js';
import { AppError } from '../utils/errors.js';
import { getActivePhiWindowForCycle } from './spray.service.js';

const NASA_POWER_URL = 'https://power.larc.nasa.gov/api/temporal/daily/point';
const OWM_BASE_URL = 'https://api.openweathermap.org/data/2.5';
const OWM_GEO_URL = 'https://api.openweathermap.org/geo/1.0/direct';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface NasaDailyPoint {
  date: string; // YYYY-MM-DD
  t2m: number | null;
  t2m_max: number | null;
  t2m_min: number | null;
  rain_mm: number | null;
  rh2m: number | null;
  ws2m_ms: number | null;
  wind_kmh: number | null;
}

export interface ForecastDailyItem {
  date: string;
  min_temp: number | null;
  max_temp: number | null;
  mean_temp: number | null;
  rain_mm: number | null;
  rain_chance_pct: number | null;
  humidity: number | null;
  wind_kmh: number | null;
  condition: string;
  icon: string;
  source: 'openweather' | 'nasa';
}

export interface CurrentWeatherData {
  temp: number;
  feels_like: number;
  humidity: number;
  wind_kmh: number;
  rain_chance_pct: number;
  condition: string;
  description: string;
  icon: string;
}

export interface WeatherAdvisoryItem {
  code: string;
  severity: 'info' | 'warning' | 'critical';
  statement: string;
  action: string;
  date?: string;
}

export function isWeatherApiConfigured(): boolean {
  return Boolean((process.env.WEATHER_API_KEY ?? env.WEATHER_API_KEY)?.trim());
}

function getWeatherApiKey(): string {
  return (process.env.WEATHER_API_KEY ?? env.WEATHER_API_KEY ?? '').trim();
}

export function roundCoord(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function getLocalIstYmd(date = new Date()): string {
  // Format in Asia/Kolkata local standard time (UTC+5:30)
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function ymdToCompact(ymd: string): string {
  return ymd.replace(/-/g, '');
}

function compactToYmd(compact: string): string {
  if (/^\d{8}$/.test(compact)) {
    return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  }
  return compact;
}

function sanitizeNasaVal(raw: unknown, fillValue: number): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  if (Math.abs(num - fillValue) < 0.001 || num <= -990) return null;
  return Math.round(num * 10) / 10;
}

export function parseNasaPowerPayload(rawData: {
  header?: { fill_value?: number };
  properties?: { parameter?: Record<string, Record<string, number>> };
}): NasaDailyPoint[] {
  const fillValue = rawData.header?.fill_value ?? -999;
  const params = rawData.properties?.parameter ?? {};
  const t2mMap = params.T2M ?? {};
  const maxMap = params.T2M_MAX ?? {};
  const minMap = params.T2M_MIN ?? {};
  const rainMap = params.PRECTOTCORR ?? {};
  const rhMap = params.RH2M ?? {};
  const wsMap = params.WS2M ?? {};

  const dateKeys = Array.from(
    new Set([
      ...Object.keys(t2mMap),
      ...Object.keys(maxMap),
      ...Object.keys(minMap),
      ...Object.keys(rainMap),
      ...Object.keys(rhMap),
      ...Object.keys(wsMap)
    ])
  ).sort();

  return dateKeys.map((dk) => {
    const wsMs = sanitizeNasaVal(wsMap[dk], fillValue);
    return {
      date: compactToYmd(dk),
      t2m: sanitizeNasaVal(t2mMap[dk], fillValue),
      t2m_max: sanitizeNasaVal(maxMap[dk], fillValue),
      t2m_min: sanitizeNasaVal(minMap[dk], fillValue),
      rain_mm: sanitizeNasaVal(rainMap[dk], fillValue),
      rh2m: sanitizeNasaVal(rhMap[dk], fillValue),
      ws2m_ms: wsMs,
      wind_kmh: wsMs !== null ? Math.round(wsMs * 3.6 * 10) / 10 : null
    };
  });
}

async function fetchNasaDailyCached(lat: number, lng: number): Promise<{
  points: NasaDailyPoint[];
  fetched_at: Date;
  stale: boolean;
}> {
  const latRound = roundCoord(lat);
  const lngRound = roundCoord(lng);
  const todayYmd = getLocalIstYmd();
  const sixHoursAgo = new Date(Date.now() - CACHE_TTL_MS);

  const fresh = await WeatherCache.findOne({
    lat_round: latRound,
    lng_round: lngRound,
    source: 'nasa',
    date: todayYmd,
    fetched_at: { $gte: sixHoursAgo }
  }).lean();

  if (fresh && Array.isArray((fresh.payload as { points?: unknown }).points)) {
    return {
      points: (fresh.payload as { points: NasaDailyPoint[] }).points,
      fetched_at: fresh.fetched_at,
      stale: false
    };
  }

  // Last 7 days + 3-day buffer = 10-day window
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 9 * 24 * 60 * 60 * 1000);
  const startStr = ymdToCompact(getLocalIstYmd(startDate));
  const endStr = ymdToCompact(todayYmd);

  try {
    const resp = await axios.get<{
      header?: { fill_value?: number };
      properties?: { parameter?: Record<string, Record<string, number>> };
    }>(NASA_POWER_URL, {
      params: {
        parameters: 'T2M,T2M_MAX,T2M_MIN,PRECTOTCORR,RH2M,WS2M',
        community: 'AG',
        longitude: lngRound,
        latitude: latRound,
        start: startStr,
        end: endStr,
        format: 'JSON'
      },
      timeout: 15_000
    });

    const points = parseNasaPowerPayload(resp.data);
    const now = new Date();
    await WeatherCache.updateOne(
      { lat_round: latRound, lng_round: lngRound, source: 'nasa', date: todayYmd },
      { $set: { payload: { points }, fetched_at: now } },
      { upsert: true }
    );

    return { points, fetched_at: now, stale: false };
  } catch (err) {
    logger.warn(
      { latRound, lngRound, err: err instanceof Error ? err.message : String(err) },
      'NASA POWER request failed, checking stale cache'
    );

    const staleCache = await WeatherCache.findOne({
      lat_round: latRound,
      lng_round: lngRound,
      source: 'nasa'
    })
      .sort({ fetched_at: -1 })
      .lean();

    if (staleCache && Array.isArray((staleCache.payload as { points?: unknown }).points)) {
      return {
        points: (staleCache.payload as { points: NasaDailyPoint[] }).points,
        fetched_at: staleCache.fetched_at,
        stale: true
      };
    }

    return { points: [], fetched_at: new Date(), stale: true };
  }
}

async function fetchOpenWeatherCurrentCached(lat: number, lng: number): Promise<{
  current: CurrentWeatherData | null;
  fetched_at: Date | null;
  stale: boolean;
}> {
  if (!isWeatherApiConfigured()) {
    return { current: null, fetched_at: null, stale: false };
  }

  const latRound = roundCoord(lat);
  const lngRound = roundCoord(lng);
  const cacheDateKey = `current:${getLocalIstYmd()}`;
  const sixHoursAgo = new Date(Date.now() - CACHE_TTL_MS);

  const fresh = await WeatherCache.findOne({
    lat_round: latRound,
    lng_round: lngRound,
    source: 'openweather',
    date: cacheDateKey,
    fetched_at: { $gte: sixHoursAgo }
  }).lean();

  if (fresh?.payload) {
    return {
      current: fresh.payload as CurrentWeatherData,
      fetched_at: fresh.fetched_at,
      stale: false
    };
  }

  try {
    const resp = await axios.get<{
      main: { temp: number; feels_like: number; humidity: number };
      wind: { speed: number };
      weather: Array<{ main: string; description: string; icon: string }>;
      rain?: { '1h'?: number; '3h'?: number };
    }>(`${OWM_BASE_URL}/weather`, {
      params: {
        lat: latRound,
        lon: lngRound,
        appid: getWeatherApiKey(),
        units: 'metric'
      },
      timeout: 12_000
    });

    const w = resp.data.weather[0];
    const cond = w?.main ?? 'Clear';
    const current: CurrentWeatherData = {
      temp: Math.round(resp.data.main.temp * 10) / 10,
      feels_like: Math.round(resp.data.main.feels_like * 10) / 10,
      humidity: Math.round(resp.data.main.humidity),
      wind_kmh: Math.round(resp.data.wind.speed * 3.6 * 10) / 10,
      rain_chance_pct: resp.data.rain ? 80 : cond.toLowerCase().includes('rain') ? 75 : 10,
      condition: cond,
      description: w?.description ?? cond,
      icon: w?.icon ?? '01d'
    };

    const now = new Date();
    await WeatherCache.updateOne(
      { lat_round: latRound, lng_round: lngRound, source: 'openweather', date: cacheDateKey },
      { $set: { payload: current, fetched_at: now } },
      { upsert: true }
    );

    return { current, fetched_at: now, stale: false };
  } catch (err) {
    logger.warn(
      { latRound, lngRound, err: err instanceof Error ? err.message : String(err) },
      'OpenWeather current request failed, checking stale cache'
    );

    const staleCache = await WeatherCache.findOne({
      lat_round: latRound,
      lng_round: lngRound,
      source: 'openweather',
      date: { $regex: /^current:/ }
    })
      .sort({ fetched_at: -1 })
      .lean();

    if (staleCache?.payload) {
      return {
        current: staleCache.payload as CurrentWeatherData,
        fetched_at: staleCache.fetched_at,
        stale: true
      };
    }

    return { current: null, fetched_at: null, stale: true };
  }
}

async function fetchOpenWeatherForecastCached(lat: number, lng: number): Promise<{
  days: ForecastDailyItem[];
  fetched_at: Date | null;
  stale: boolean;
}> {
  if (!isWeatherApiConfigured()) {
    return { days: [], fetched_at: null, stale: false };
  }

  const latRound = roundCoord(lat);
  const lngRound = roundCoord(lng);
  const cacheDateKey = `forecast:${getLocalIstYmd()}`;
  const sixHoursAgo = new Date(Date.now() - CACHE_TTL_MS);

  const fresh = await WeatherCache.findOne({
    lat_round: latRound,
    lng_round: lngRound,
    source: 'openweather',
    date: cacheDateKey,
    fetched_at: { $gte: sixHoursAgo }
  }).lean();

  if (fresh && Array.isArray((fresh.payload as { days?: unknown }).days)) {
    return {
      days: (fresh.payload as { days: ForecastDailyItem[] }).days,
      fetched_at: fresh.fetched_at,
      stale: false
    };
  }

  try {
    const resp = await axios.get<{
      list: Array<{
        dt: number;
        dt_txt: string;
        main: { temp: number; temp_min: number; temp_max: number; humidity: number };
        wind: { speed: number };
        pop?: number;
        rain?: { '3h'?: number };
        weather: Array<{ main: string; icon: string }>;
      }>;
    }>(`${OWM_BASE_URL}/forecast`, {
      params: {
        lat: latRound,
        lon: lngRound,
        appid: getWeatherApiKey(),
        units: 'metric'
      },
      timeout: 12_000
    });

    const buckets = new Map<
      string,
      {
        temps: number[];
        mins: number[];
        maxs: number[];
        rainMm: number;
        popMax: number;
        humidities: number[];
        windMax: number;
        conditions: string[];
        icons: string[];
      }
    >();

    for (const step of resp.data.list ?? []) {
      const dateKey = step.dt_txt.slice(0, 10);
      const b = buckets.get(dateKey) ?? {
        temps: [],
        mins: [],
        maxs: [],
        rainMm: 0,
        popMax: 0,
        humidities: [],
        windMax: 0,
        conditions: [],
        icons: []
      };
      b.temps.push(step.main.temp);
      b.mins.push(step.main.temp_min);
      b.maxs.push(step.main.temp_max);
      b.rainMm += step.rain?.['3h'] ?? 0;
      b.popMax = Math.max(b.popMax, Math.round((step.pop ?? 0) * 100));
      b.humidities.push(step.main.humidity);
      b.windMax = Math.max(b.windMax, step.wind.speed * 3.6);
      if (step.weather[0]?.main) b.conditions.push(step.weather[0].main);
      if (step.weather[0]?.icon) b.icons.push(step.weather[0].icon);
      buckets.set(dateKey, b);
    }

    const days: ForecastDailyItem[] = Array.from(buckets.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, b]) => {
        const mean = b.temps.reduce((s, v) => s + v, 0) / Math.max(1, b.temps.length);
        const humAvg =
          b.humidities.reduce((s, v) => s + v, 0) / Math.max(1, b.humidities.length);
        return {
          date,
          min_temp: Math.round(Math.min(...b.mins) * 10) / 10,
          max_temp: Math.round(Math.max(...b.maxs) * 10) / 10,
          mean_temp: Math.round(mean * 10) / 10,
          rain_mm: Math.round(b.rainMm * 10) / 10,
          rain_chance_pct: b.popMax,
          humidity: Math.round(humAvg),
          wind_kmh: Math.round(b.windMax * 10) / 10,
          condition: b.conditions[Math.floor(b.conditions.length / 2)] ?? 'Clear',
          icon: b.icons[Math.floor(b.icons.length / 2)] ?? '01d',
          source: 'openweather'
        };
      });

    const now = new Date();
    await WeatherCache.updateOne(
      { lat_round: latRound, lng_round: lngRound, source: 'openweather', date: cacheDateKey },
      { $set: { payload: { days }, fetched_at: now } },
      { upsert: true }
    );

    return { days, fetched_at: now, stale: false };
  } catch (err) {
    logger.warn(
      { latRound, lngRound, err: err instanceof Error ? err.message : String(err) },
      'OpenWeather forecast request failed, checking stale cache'
    );

    const staleCache = await WeatherCache.findOne({
      lat_round: latRound,
      lng_round: lngRound,
      source: 'openweather',
      date: { $regex: /^forecast:/ }
    })
      .sort({ fetched_at: -1 })
      .lean();

    if (staleCache && Array.isArray((staleCache.payload as { days?: unknown }).days)) {
      return {
        days: (staleCache.payload as { days: ForecastDailyItem[] }).days,
        fetched_at: staleCache.fetched_at,
        stale: true
      };
    }

    return { days: [], fetched_at: null, stale: true };
  }
}

export function normalizePlaceSource(rawSource?: string | null, label?: string | null): UserPlaceSource {
  const s = (rawSource ?? '').trim().toLowerCase();
  if (s === 'pinned') return 'pinned';
  if (s === 'lgd_taluka_centre' || s.includes('taluka')) return 'lgd_taluka_centre';
  if (label && /taluka\s+cent(?:re|er)/i.test(label) && s !== 'nominatim' && s !== 'openweather') {
    return 'lgd_taluka_centre';
  }
  if (s === 'lgd' || s === 'geonames' || s === 'lgd+geonames' || s.startsWith('lgd')) return 'lgd';
  if (s === 'nominatim') return 'nominatim';
  if (s === 'openweather') return 'openweather';
  return 'manual';
}

export async function backfillTalukaCentrePlaceSources(): Promise<{
  checked: number;
  updated_sources: number;
  deduped_defaults: number;
}> {
  const centroidAgg = await Village.aggregate<{ lat: number; lng: number }>([
    {
      $match: {
        source: { $ne: 'nominatim' },
        subdistrict: { $nin: ['', null] },
        lat: { $ne: null },
        lng: { $ne: null }
      }
    },
    {
      $group: {
        _id: { district: { $toLower: '$district' }, subdistrict: { $toLower: '$subdistrict' } },
        lat: { $avg: '$lat' },
        lng: { $avg: '$lng' }
      }
    }
  ]);

  const centroidKeys = new Set<string>();
  const addKey = (lat: number, lng: number) => {
    centroidKeys.add(`${lat.toFixed(4)},${lng.toFixed(4)}`);
  };
  for (const c of centroidAgg) {
    if (Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
      addKey(Number(c.lat.toFixed(5)), Number(c.lng.toFixed(5)));
    }
  }
  for (const p of MAHARASHTRA_PLACES) {
    addKey(p.lat, p.lng);
  }

  const allPlaces = await UserPlace.find({}).sort({ is_default: -1, sort_order: 1, created_at: 1 });
  let updatedSources = 0;
  let dedupedDefaults = 0;

  const seenDefaultUsers = new Set<string>();
  for (const doc of allPlaces) {
    let dirty = false;
    const coordKey = `${Number(doc.lat).toFixed(4)},${Number(doc.lng).toFixed(4)}`;
    const hasTalukaLabel = /taluka\s+cent(?:re|er)/i.test(doc.label);
    const isCentroidMatch = centroidKeys.has(coordKey);

    if (doc.source !== 'pinned') {
      if (hasTalukaLabel || isCentroidMatch) {
        if (doc.source !== 'lgd_taluka_centre') {
          doc.source = 'lgd_taluka_centre';
          dirty = true;
          updatedSources += 1;
        }
      } else {
        const norm = normalizePlaceSource(doc.source, doc.label);
        if (doc.source !== norm) {
          doc.source = norm;
          dirty = true;
          updatedSources += 1;
        }
      }
    }

    const uid = String(doc.user_id);
    if (doc.is_default) {
      if (seenDefaultUsers.has(uid)) {
        doc.is_default = false;
        dirty = true;
        dedupedDefaults += 1;
      } else {
        seenDefaultUsers.add(uid);
      }
    }

    if (dirty) {
      await doc.save();
    }
  }

  return {
    checked: allPlaces.length,
    updated_sources: updatedSources,
    deduped_defaults: dedupedDefaults
  };
}

export async function ensureDefaultPlaceForUser(userId: string, farmId: string | null) {
  const existing = await UserPlace.find({ user_id: userId })
    .sort({ is_default: -1, sort_order: 1, created_at: 1 })
    .lean();

  if (existing.length > 0) {
    const staleIds: string[] = [];
    const normalized = existing.map((p) => {
      const nextSource = normalizePlaceSource(p.source, p.label);
      if (p.source !== nextSource) {
        staleIds.push(p._id.toString());
        void UserPlace.updateOne({ _id: p._id }, { $set: { source: nextSource } }).catch((err) => {
          logger.warn(
            {
              err,
              userId,
              place_id: p._id.toString(),
              previous_source: p.source,
              next_source: nextSource
            },
            'Failed to update UserPlace source during normalization'
          );
        });
      }
      return { ...p, source: nextSource, id: p._id.toString() };
    });
    return normalized;
  }

  const farm = farmId
    ? await Farm.findById(farmId).select('village taluka district name').lean()
    : null;

  if (farm?.village) {
    const villageHits = await searchLocalVillages(farm.village, {
      districtHint: farm.district,
      limit: 1
    });
    if (villageHits[0]) {
      const created = await UserPlace.create({
        user_id: userId,
        label: villageHits[0].name,
        lat: villageHits[0].lat,
        lng: villageHits[0].lng,
        source: normalizePlaceSource(villageHits[0].source, villageHits[0].name),
        accuracy_m: null,
        is_default: true,
        sort_order: 0
      });
      return [{ ...created.toObject(), id: created._id.toString() }];
    }
  }

  const resolved = resolveMaharashtraCoords(farm?.village || farm?.taluka, farm?.district);

  const created = await UserPlace.create({
    user_id: userId,
    label: resolved.label,
    lat: resolved.lat,
    lng: resolved.lng,
    source: 'lgd_taluka_centre',
    accuracy_m: null,
    is_default: true,
    sort_order: 0
  });

  return [{ ...created.toObject(), id: created._id.toString() }];
}

export async function resolvePlaceForUser(userId: string, farmId: string | null, placeId?: string) {
  const places = await ensureDefaultPlaceForUser(userId, farmId);
  if (placeId) {
    const found = places.find((p) => p.id === placeId);
    if (!found) {
      throw new AppError(404, 'NOT_FOUND', 'Saved place not found');
    }
    return found;
  }
  return places.find((p) => p.is_default) ?? places.find((p) => p.source === 'pinned') ?? places[0]!;
}

export async function getWeatherCurrent(userId: string, farmId: string | null, placeId?: string) {
  const place = await resolvePlaceForUser(userId, farmId, placeId);
  const owm = await fetchOpenWeatherCurrentCached(place.lat, place.lng);
  const nasa = await fetchNasaDailyCached(place.lat, place.lng);

  return {
    place: {
      id: place.id,
      label: place.label,
      lat: place.lat,
      lng: place.lng,
      source: place.source ?? 'manual',
      accuracy_m: place.accuracy_m ?? null,
      is_default: place.is_default
    },
    weather_api_enabled: isWeatherApiConfigured(),
    current: owm.current,
    latest_nasa: nasa.points[nasa.points.length - 1] ?? null,
    as_of: owm.fetched_at ?? nasa.fetched_at,
    stale: owm.stale || nasa.stale
  };
}

export async function getWeatherForecast(
  userId: string,
  farmId: string | null,
  placeId?: string,
  days = 7
) {
  const place = await resolvePlaceForUser(userId, farmId, placeId);
  const [nasa, owm] = await Promise.all([
    fetchNasaDailyCached(place.lat, place.lng),
    fetchOpenWeatherForecastCached(place.lat, place.lng)
  ]);

  const nasaForecastDays: ForecastDailyItem[] = nasa.points.slice(-days).map((pt) => ({
    date: pt.date,
    min_temp: pt.t2m_min,
    max_temp: pt.t2m_max,
    mean_temp: pt.t2m,
    rain_mm: pt.rain_mm,
    rain_chance_pct: pt.rain_mm !== null ? (pt.rain_mm >= 2 ? 70 : pt.rain_mm > 0 ? 35 : 5) : null,
    humidity: pt.rh2m !== null ? Math.round(pt.rh2m) : null,
    wind_kmh: pt.wind_kmh,
    condition:
      pt.rain_mm !== null && pt.rain_mm >= 5
        ? 'Rain'
        : pt.t2m_max !== null && pt.t2m_max >= 36
          ? 'Hot'
          : 'Clear',
    icon: pt.rain_mm !== null && pt.rain_mm >= 5 ? '10d' : '01d',
    source: 'nasa'
  }));

  const combined = owm.days.length > 0 ? owm.days.slice(0, days) : nasaForecastDays;
  const userDoc = await User.findById(userId).select('language').lean();
  const advisories = computeWeatherAdvisories({
    forecastDays: combined,
    nasaPoints: nasa.points,
    language: (userDoc?.language as 'mr' | 'hi' | 'en') ?? 'en'
  });

  return {
    place: { id: place.id, label: place.label, lat: place.lat, lng: place.lng, is_default: place.is_default },
    weather_api_enabled: isWeatherApiConfigured(),
    forecast: combined,
    nasa_daily: nasa.points,
    advisories,
    as_of: owm.fetched_at ?? nasa.fetched_at,
    stale: owm.stale || nasa.stale
  };
}

export function computeWeatherAdvisories(params: {
  forecastDays: ForecastDailyItem[];
  nasaPoints?: NasaDailyPoint[];
  language?: 'mr' | 'hi' | 'en';
}): WeatherAdvisoryItem[] {
  const lang = params.language === 'mr' || params.language === 'hi' ? params.language : 'en';
  const advisories: WeatherAdvisoryItem[] = [];

  const todayYmd = getLocalIstYmd();
  const tomorrowDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const tomorrowYmd = getLocalIstYmd(tomorrowDate);

  const tomorrowForecast =
    params.forecastDays.find((d) => d.date === tomorrowYmd) ??
    params.forecastDays[1] ??
    params.forecastDays[0];
  const latestNasa = params.nasaPoints?.[params.nasaPoints.length - 1];

  const rainTomorrow = tomorrowForecast?.rain_mm ?? latestNasa?.rain_mm ?? null;
  if (rainTomorrow !== null && rainTomorrow >= 10) {
    advisories.push({
      code: 'HEAVY_RAIN_NO_SPRAY',
      severity: 'critical',
      date: tomorrowForecast?.date ?? tomorrowYmd,
      statement:
        lang === 'mr'
          ? 'उद्या जोरदार पावसाची शक्यता आहे — फवारणी करू नका, निचरा तपासा.'
          : lang === 'hi'
            ? 'कल भारी बारिश की संभावना है — छिड़काव न करें, जल निकासी जांचें।'
            : 'Heavy rain expected - do not spray, check drainage.',
      action:
        lang === 'mr'
          ? 'फवारणी पुढे ढकला आणि शेतातील पाण्याचा निचरा मार्ग मोकळा ठेवा.'
          : lang === 'hi'
            ? 'छिड़काव टालें और खेत की जल निकासी की नालियां साफ रखें।'
            : 'Cancel spraying tomorrow and clear field drainage channels.'
    });
  }

  // Humidity >= 85% with mean temp between 20 and 30
  const checkDays = [...params.forecastDays];
  if (latestNasa && !checkDays.some((d) => d.date === latestNasa.date)) {
    checkDays.push({
      date: latestNasa.date,
      min_temp: latestNasa.t2m_min,
      max_temp: latestNasa.t2m_max,
      mean_temp: latestNasa.t2m,
      rain_mm: latestNasa.rain_mm,
      rain_chance_pct: null,
      humidity: latestNasa.rh2m,
      wind_kmh: latestNasa.wind_kmh,
      condition: 'Clear',
      icon: '01d',
      source: 'nasa'
    });
  }

  const fungalDay = checkDays.find(
    (d) =>
      d.humidity !== null &&
      d.humidity >= 85 &&
      d.mean_temp !== null &&
      d.mean_temp >= 20 &&
      d.mean_temp <= 30
  );
  if (fungalDay) {
    advisories.push({
      code: 'HIGH_HUMIDITY_FUNGAL',
      severity: 'warning',
      date: fungalDay.date,
      statement:
        lang === 'mr'
          ? 'जास्त आर्द्रता — बुरशीजन्य रोगाचा धोका, पिकाची तपासणी करा.'
          : lang === 'hi'
            ? 'अधिक नमी — फफूंद रोग का खतरा, फसल की जांच करें।'
            : 'High humidity - fungal disease risk, inspect the crop.',
      action:
        lang === 'mr'
          ? 'पानांवर बुरशी किंवा डागांची लक्षणे तपासा आणि गरज असल्यास प्रतिबंधात्मक उपाय करा.'
          : lang === 'hi'
            ? 'निचली पत्तियों पर फफूंद के धब्बे जांचें और हवा का बहाव बनाए रखें।'
            : 'Check lower leaves for fungal spots and ensure good airflow.'
    });
  }

  const heatDay = checkDays.find((d) => d.max_temp !== null && d.max_temp >= 38);
  if (heatDay) {
    advisories.push({
      code: 'HEAT_STRESS',
      severity: 'warning',
      date: heatDay.date,
      statement:
        lang === 'mr'
          ? 'उष्णतेचा ताण — सकाळी लवकर सिंचन करा, दुपारी शेतात काम टाळा.'
          : lang === 'hi'
            ? 'गर्मी का तनाव — सुबह जल्दी सिंचाई करें, दोपहर में खेत का काम टालें।'
            : 'Heat stress - irrigate early morning, avoid midday field work.',
      action:
        lang === 'mr'
          ? 'सकाळी ८ वाजेपूर्वी किंवा संध्याकाळी पाणी द्या.'
          : lang === 'hi'
            ? 'सुबह 8 बजे से पहले सिंचाई करें और मजदूरों को दोपहर की धूप से बचाएं।'
            : 'Schedule irrigation before 8 AM and protect workers from midday sun.'
    });
  }

  const windyDay = checkDays.find((d) => d.wind_kmh !== null && d.wind_kmh >= 15);
  if (windyDay) {
    advisories.push({
      code: 'HIGH_WIND_DRIFT',
      severity: 'warning',
      date: windyDay.date ?? todayYmd,
      statement:
        lang === 'mr'
          ? 'वारा जास्त आहे — फवारणी वाहून जाईल, फवारणी पुढे ढकला.'
          : lang === 'hi'
            ? 'तेज हवा है — छिड़काव बह सकता है, छिड़काव टालें।'
            : 'Windy - spraying will drift, postpone.',
      action:
        lang === 'mr'
          ? 'वारा शांत होईपर्यंत कीटकनाशक किंवा तणनाशक फवारणी थांबवा.'
          : lang === 'hi'
            ? 'हवा 15 किमी/घंटा से कम होने तक कीटनाशक छिड़काव रोकें।'
            : 'Hold pesticide spraying until wind speed drops below 15 km/h.'
    });
  }

  return advisories;
}

export async function getWeatherAdvisories(params: {
  userId: string;
  farmId: string | null;
  placeId?: string;
  cycleId?: string;
}) {
  const forecastData = await getWeatherForecast(params.userId, params.farmId, params.placeId, 7);
  const userDoc = await User.findById(params.userId).select('language').lean();
  const lang = userDoc?.language === 'mr' || userDoc?.language === 'hi' ? userDoc.language : 'en';
  const advisories = [...forecastData.advisories];

  if (params.cycleId && params.farmId && mongoose.Types.ObjectId.isValid(params.cycleId)) {
    const cycle = await CropCycle.findOne({
      _id: params.cycleId,
      farm_id: params.farmId
    })
      .select('crop_name')
      .lean();

    if (cycle) {
      const phi = await getActivePhiWindowForCycle(params.farmId, cycle._id.toString());
      if (phi) {
        advisories.unshift({
          code: 'SPRAY_PHI_BLOCKED',
          severity: 'critical',
          date: phi.safe_harvest_date,
          statement:
            lang === 'mr'
              ? `${phi.applied_on} रोजी ${phi.chemical_name} फवारणी केली आहे (${phi.phi_days} दिवस प्रतीक्षा कालावधी) — ${phi.safe_harvest_date} पर्यंत काढणी करू नका.`
              : lang === 'hi'
                ? `${phi.applied_on} को ${phi.chemical_name} का छिड़काव किया गया (${phi.phi_days} दिन प्रतीक्षा अवधि) — ${phi.safe_harvest_date} तक कटाई न करें।`
                : `${phi.chemical_name} sprayed on ${phi.applied_on} (${phi.phi_days}-day pre-harvest interval) - harvest is blocked until ${phi.safe_harvest_date}.`,
          action:
            lang === 'mr'
              ? `${phi.safe_harvest_date} नंतरच ${cycle.crop_name} पिकाची काढणी करा.`
              : lang === 'hi'
                ? `${phi.safe_harvest_date} के बाद ही ${cycle.crop_name} की कटाई करें।`
                : `Delay harvesting ${cycle.crop_name} until ${phi.safe_harvest_date}.`
        });
      }
    }
  }

  return {
    place: forecastData.place,
    weather_api_enabled: forecastData.weather_api_enabled,
    advisories,
    as_of: forecastData.as_of,
    stale: forecastData.stale
  };
}

export async function listUserPlaces(userId: string, farmId: string | null) {
  return ensureDefaultPlaceForUser(userId, farmId);
}

export interface SerializedUserPlace {
  id: string;
  user_id: unknown;
  label: string;
  lat: number;
  lng: number;
  source: UserPlaceSource;
  accuracy_m: number | null;
  is_default: boolean;
  sort_order: number;
  created_at?: Date;
  updated_at?: Date;
}

function serializeUserPlaceDoc(raw: Record<string, unknown>): SerializedUserPlace {
  const label = String(raw.label ?? '');
  const idVal = raw._id ? String(raw._id) : String(raw.id ?? '');
  return {
    id: idVal,
    user_id: raw.user_id,
    label,
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    source: normalizePlaceSource(typeof raw.source === 'string' ? raw.source : undefined, label),
    accuracy_m: typeof raw.accuracy_m === 'number' ? raw.accuracy_m : null,
    is_default: Boolean(raw.is_default),
    sort_order: typeof raw.sort_order === 'number' ? raw.sort_order : 0,
    created_at: raw.created_at instanceof Date ? raw.created_at : undefined,
    updated_at: raw.updated_at instanceof Date ? raw.updated_at : undefined
  };
}

export async function createUserPlace(
  userId: string,
  farmId: string | null,
  input: {
    label: string;
    lat: number;
    lng: number;
    source?: string;
    accuracy_m?: number | null;
    is_default?: boolean;
  }
): Promise<SerializedUserPlace> {
  await ensureDefaultPlaceForUser(userId, farmId);
  const cleanSource = normalizePlaceSource(input.source, input.label);
  const session = await mongoose.startSession();
  const holder: { place?: SerializedUserPlace } = {};
  try {
    await session.withTransaction(async () => {
      const existing = await UserPlace.find({ user_id: userId }).session(session);
      const hasDefault = existing.some((p) => p.is_default);
      const makeDefault = input.is_default ?? (cleanSource === 'pinned' || !hasDefault);
      if (makeDefault) {
        await UserPlace.updateMany(
          { user_id: userId, is_default: true },
          { $set: { is_default: false } },
          { session }
        );
      }
      const [place] = await UserPlace.create(
        [
          {
            user_id: userId,
            label: input.label.trim(),
            lat: input.lat,
            lng: input.lng,
            source: cleanSource,
            accuracy_m: input.accuracy_m ?? null,
            is_default: makeDefault,
            sort_order: existing.length
          }
        ],
        { session }
      );
      if (!place) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Failed to save place');
      }
      holder.place = serializeUserPlaceDoc(place.toObject() as unknown as Record<string, unknown>);
    });
  } finally {
    await session.endSession();
  }
  if (!holder.place) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Failed to save place');
  }
  return holder.place;
}

export async function updateUserPlace(
  userId: string,
  placeId: string,
  input: {
    label?: string;
    lat?: number;
    lng?: number;
    source?: string;
    accuracy_m?: number | null;
    is_default?: boolean;
  }
): Promise<SerializedUserPlace> {
  if (!mongoose.Types.ObjectId.isValid(placeId)) {
    throw new AppError(404, 'NOT_FOUND', 'Place not found');
  }
  const session = await mongoose.startSession();
  const holder: { place?: SerializedUserPlace } = {};
  try {
    await session.withTransaction(async () => {
      const place = await UserPlace.findOne({ _id: placeId, user_id: userId }).session(session);
      if (!place) {
        throw new AppError(404, 'NOT_FOUND', 'Place not found');
      }
      if (input.label !== undefined) place.label = input.label.trim();
      if (input.lat !== undefined) place.lat = input.lat;
      if (input.lng !== undefined) place.lng = input.lng;
      if (input.source !== undefined) {
        place.source = normalizePlaceSource(input.source, input.label ?? place.label);
      } else if (input.label !== undefined) {
        place.source = normalizePlaceSource(place.source, place.label);
      }
      if (input.accuracy_m !== undefined) place.accuracy_m = input.accuracy_m;
      if (input.is_default) {
        await UserPlace.updateMany(
          { user_id: userId, _id: { $ne: place._id }, is_default: true },
          { $set: { is_default: false } },
          { session }
        );
        place.is_default = true;
      }
      await place.save({ session });
      holder.place = serializeUserPlaceDoc(place.toObject() as unknown as Record<string, unknown>);
    });
  } finally {
    await session.endSession();
  }
  if (!holder.place) {
    throw new AppError(404, 'NOT_FOUND', 'Place not found');
  }
  return holder.place;
}

export async function setDefaultUserPlace(
  userId: string,
  placeId: string
): Promise<SerializedUserPlace> {
  if (!mongoose.Types.ObjectId.isValid(placeId)) {
    throw new AppError(404, 'NOT_FOUND', 'Place not found');
  }
  const session = await mongoose.startSession();
  const holder: { place?: SerializedUserPlace } = {};
  try {
    await session.withTransaction(async () => {
      const place = await UserPlace.findOne({ _id: placeId, user_id: userId }).session(session);
      if (!place) {
        throw new AppError(404, 'NOT_FOUND', 'Place not found');
      }
      await UserPlace.updateMany(
        { user_id: userId, _id: { $ne: place._id }, is_default: true },
        { $set: { is_default: false } },
        { session }
      );
      place.is_default = true;
      await place.save({ session });
      holder.place = serializeUserPlaceDoc(place.toObject() as unknown as Record<string, unknown>);
    });
  } finally {
    await session.endSession();
  }
  if (!holder.place) {
    throw new AppError(404, 'NOT_FOUND', 'Place not found');
  }
  return holder.place;
}

export async function deleteUserPlace(userId: string, placeId: string) {
  if (!mongoose.Types.ObjectId.isValid(placeId)) {
    throw new AppError(404, 'NOT_FOUND', 'Place not found');
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const place = await UserPlace.findOne({ _id: placeId, user_id: userId }).session(session);
      if (!place) {
        throw new AppError(404, 'NOT_FOUND', 'Place not found');
      }
      const wasDefault = place.is_default;
      await UserPlace.deleteOne({ _id: place._id }, { session });

      if (wasDefault) {
        const nextPlace = await UserPlace.findOne({ user_id: userId })
          .sort({ sort_order: 1, created_at: 1 })
          .session(session);
        if (nextPlace) {
          await UserPlace.updateMany(
            { user_id: userId, _id: { $ne: nextPlace._id }, is_default: true },
            { $set: { is_default: false } },
            { session }
          );
          nextPlace.is_default = true;
          await nextPlace.save({ session });
        }
      }
    });
  } finally {
    await session.endSession();
  }

  return { deleted: true, id: placeId };
}

export interface PlaceSearchResultItem {
  name: string;
  names: { en: string; mr: string; hi: string };
  district: string;
  subdistrict: string;
  state: string;
  pincode: string;
  country: string;
  lat: number;
  lng: number;
  source: string;
  approx: boolean;
  accuracy_m?: number | null;
}

export async function searchPlaces(query: string, userId?: string): Promise<PlaceSearchResultItem[]> {
  const q = query.trim();
  const normQ = normalizeGazetteerName(q);

  const pinnedHits: PlaceSearchResultItem[] = [];
  if (userId) {
    const pinnedPlaces = await UserPlace.find({ user_id: userId, source: 'pinned' })
      .sort({ is_default: -1, sort_order: 1, created_at: 1 })
      .lean();
    for (const p of pinnedPlaces) {
      const matches =
        !q ||
        p.label.toLowerCase().includes(q.toLowerCase()) ||
        (normQ.length > 0 && normalizeGazetteerName(p.label).includes(normQ));
      if (!matches) continue;
      pinnedHits.push({
        name: p.label,
        names: { en: p.label, mr: '', hi: '' },
        district: '',
        subdistrict: '',
        state: 'Maharashtra',
        pincode: '',
        country: 'IN',
        lat: p.lat,
        lng: p.lng,
        source: 'pinned',
        approx: false,
        accuracy_m: p.accuracy_m ?? null
      });
    }
  }

  if (!q) {
    return [
      ...pinnedHits,
      ...MAHARASHTRA_PLACES.slice(0, 12).map((p) => ({
        name: p.name,
        names: { en: p.name, mr: '', hi: '' },
        district: p.district,
        subdistrict: '',
        state: p.state,
        pincode: '',
        country: 'IN',
        lat: p.lat,
        lng: p.lng,
        source: 'manual',
        approx: false
      }))
    ];
  }

  // 1. Local village gazetteer (exact -> prefix -> fuzzy on name, names.*, aliases)
  const localHits = await searchLocalVillages(q, { limit: 10 });
  const toSearchResult = (v: (typeof localHits)[number]): PlaceSearchResultItem => ({
    name: v.name,
    names: v.names,
    district: v.district,
    subdistrict: v.subdistrict,
    state: v.state,
    pincode: v.pincode,
    country: v.country,
    lat: v.lat,
    lng: v.lng,
    source: v.source,
    approx: v.approx
  });

  const coordinatedLocalHits = localHits
    .filter((v) => !v.approx && v.source !== 'nominatim')
    .map(toSearchResult);
  const cachedNominatimHits = localHits
    .filter((v) => !v.approx && v.source === 'nominatim')
    .map(toSearchResult);
  const talukaFallbackHits = localHits.filter((v) => v.approx).map(toSearchResult);

  const exactCoordinatedHits = coordinatedLocalHits.filter(
    (h) =>
      normalizeGazetteerName(h.name) === normQ ||
      normalizeGazetteerName(h.names.mr) === normQ ||
      normalizeGazetteerName(h.names.hi) === normQ
  );
  const partialCoordinatedHits = coordinatedLocalHits.filter(
    (h) =>
      normalizeGazetteerName(h.name) !== normQ &&
      normalizeGazetteerName(h.names.mr) !== normQ &&
      normalizeGazetteerName(h.names.hi) !== normQ
  );
  const hasExactCoordinatedGazetteer = exactCoordinatedHits.length > 0;

  // 2. OpenStreetMap Nominatim (rate-limited <= 1 req/sec, cached in villages) when no exact local coord exists
  let fetchedNominatimHit: PlaceSearchResultItem | null = null;
  if (!hasExactCoordinatedGazetteer && normQ.length >= 3) {
    const exactFallback = talukaFallbackHits.find(
      (h) => normalizeGazetteerName(h.name.replace(/\s*\(approx, taluka centre\)\s*$/i, '')) === normQ
    );
    const contextHint =
      exactFallback?.subdistrict ||
      exactFallback?.district ||
      talukaFallbackHits[0]?.subdistrict ||
      talukaFallbackHits[0]?.district ||
      undefined;
    const nominatimHit = await lookupNominatimVillage(q, contextHint);
    if (nominatimHit) {
      fetchedNominatimHit = toSearchResult(nominatimHit);
    }
  }

  const nominatimResults = [...cachedNominatimHits];
  if (
    fetchedNominatimHit &&
    !nominatimResults.some(
      (n) =>
        Math.abs(n.lat - fetchedNominatimHit!.lat) < 0.0001 &&
        Math.abs(n.lng - fetchedNominatimHit!.lng) < 0.0001
    )
  ) {
    nominatimResults.unshift(fetchedNominatimHit);
  }

  const results: PlaceSearchResultItem[] = [
    ...pinnedHits,
    ...exactCoordinatedHits,
    ...nominatimResults,
    ...partialCoordinatedHits
  ];

  // 3. OpenWeatherMap geocoding for towns (if configured and local exact coords are insufficient)
  if (isWeatherApiConfigured() && (!hasExactCoordinatedGazetteer || results.length < 5)) {
    try {
      const resp = await axios.get<
        Array<{ name: string; state?: string; country?: string; lat: number; lon: number }>
      >(OWM_GEO_URL, {
        params: {
          q,
          limit: 6,
          appid: getWeatherApiKey()
        },
        timeout: 8000
      });
      if (Array.isArray(resp.data) && resp.data.length > 0) {
        const seenCoords = new Set(results.map((r) => `${r.lat.toFixed(3)},${r.lng.toFixed(3)}`));
        for (const item of resp.data) {
          const coordKey = `${item.lat.toFixed(3)},${item.lon.toFixed(3)}`;
          if (seenCoords.has(coordKey)) continue;
          seenCoords.add(coordKey);
          results.push({
            name: item.name,
            names: { en: item.name, mr: '', hi: '' },
            district: item.state ?? '',
            subdistrict: '',
            state: item.state ?? '',
            pincode: '',
            country: item.country ?? 'IN',
            lat: item.lat,
            lng: item.lon,
            source: 'openweather',
            approx: false
          });
        }
      }
    } catch (err) {
      logger.warn(
        { q, err: err instanceof Error ? err.message : String(err) },
        'OpenWeather geo search failed'
      );
    }
  }

  // 4. Keep LGD taluka centre fallback visible as a labelled alternative for comparison
  for (const fallbackHit of talukaFallbackHits) {
    results.push(fallbackHit);
  }

  if (results.length > 0) {
    return results;
  }

  // 5. Built-in Maharashtra district/taluka preset catalog fallback
  const lower = q.toLowerCase();
  return MAHARASHTRA_PLACES.filter(
    (p) => p.name.toLowerCase().includes(lower) || p.district.toLowerCase().includes(lower)
  ).map((p) => ({
    name: p.name,
    names: { en: p.name, mr: '', hi: '' },
    district: p.district,
    subdistrict: '',
    state: p.state,
    pincode: '',
    country: 'IN',
    lat: p.lat,
    lng: p.lng,
    source: 'manual',
    approx: false
  }));
}
