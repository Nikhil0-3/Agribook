import cron from 'node-cron';
import { logger } from '../config/logger.js';
import MandiPrice from '../db/models/MandiPrice.js';
import PriceForecast from '../db/models/PriceForecast.js';

export const MIN_FORECAST_HISTORY_DAYS = 60;
export const FORECAST_HORIZON_DAYS = 7;

export type ForecastConfidence = 'low' | 'medium';

export interface DailyModalPoint {
  arrival_date: Date;
  modal_paise: number;
}

export interface ComputedForecastDay {
  target_date: Date;
  predicted_modal_paise: number;
  lower_paise: number;
  upper_paise: number;
  confidence: ForecastConfidence;
  computed_at: Date;
}

export interface SeriesForecastResult {
  confidence: ForecastConfidence;
  days_of_history: number;
  ma7_paise: number;
  ma28_paise: number;
  slope_paise_per_day: number;
  last_arrival_date: Date;
  days: ComputedForecastDay[];
}

export interface ForecastRefreshJobSummary {
  pairs_scanned: number;
  pairs_forecasted: number;
  pairs_insufficient_data: number;
  forecasts_upserted: number;
  stale_removed: number;
  computed_at: string;
}

/** Compute linear-interpolated percentile (p in [0, 1]) on sorted numbers. */
export function computePercentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0] ?? 0;
  const clamped = Math.max(0, Math.min(1, p));
  const pos = clamped * (sortedValues.length - 1);
  const lowerIdx = Math.floor(pos);
  const upperIdx = Math.ceil(pos);
  const lowerVal = sortedValues[lowerIdx] ?? 0;
  if (lowerIdx === upperIdx) return lowerVal;
  const upperVal = sortedValues[upperIdx] ?? lowerVal;
  return lowerVal + (upperVal - lowerVal) * (pos - lowerIdx);
}

/** Fit OLS linear slope over ordered values with x = 0..n-1. */
export function computeLinearSlope(values: number[]): { slope: number; mean: number } {
  const n = values.length;
  if (n === 0) return { slope: 0, mean: 0 };
  const mean = values.reduce((sum, v) => sum + v, 0) / n;
  if (n === 1) return { slope: 0, mean };

  const xMean = (n - 1) / 2;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - xMean;
    const dy = (values[i] ?? mean) - mean;
    num += dx * dy;
    den += dx * dx;
  }
  const slope = den > 0 ? num / den : 0;
  return { slope, mean };
}

/** Compute sample standard deviation of daily percentage returns over recent observations. */
export function computeDailyReturnStdDev(prices: number[]): number {
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i += 1) {
    const prev = prices[i - 1] ?? 0;
    const curr = prices[i] ?? 0;
    if (prev > 0 && Number.isFinite(curr)) {
      returns.push((curr - prev) / prev);
    }
  }
  if (returns.length < 2) return 0;
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance =
    returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance);
}

/**
 * Pure TypeScript forecast from chronological daily observations:
 * - Requires at least 60 distinct arrival_dates; returns null below 60.
 * - Computes 7-day MA, 28-day MA (as reported inputs), and 28-point OLS linear slope.
 * - Extrapolates from the LAST OBSERVED modal price + slope * day (never clamped flat).
 * - Sanity guard: if day 7 would exceed 1.6x last observed price, caps horizon to 3 days with 'low' confidence.
 * - Symmetric band per day using +-1.5 * stdDev(daily returns over last 60 days), capped 5%-25%.
 */
export function computeSevenDayForecast(
  orderedSeries: DailyModalPoint[],
  computedAt = new Date()
): SeriesForecastResult | null {
  if (orderedSeries.length < MIN_FORECAST_HISTORY_DAYS) {
    return null;
  }

  const daysOfHistory = orderedSeries.length;
  const last7Values = orderedSeries.slice(-7).map((p) => p.modal_paise);
  const last28Values = orderedSeries.slice(-28).map((p) => p.modal_paise);
  const last60Prices = orderedSeries.slice(-60).map((p) => p.modal_paise);

  const ma7 = last7Values.reduce((sum, v) => sum + v, 0) / last7Values.length;
  const { slope, mean: ma28 } = computeLinearSlope(last28Values);

  const lastObs = orderedSeries[orderedSeries.length - 1]!;
  const lastArrivalDate = lastObs.arrival_date;
  const lastObservedModal = lastObs.modal_paise;

  // Symmetric percentage band: +-1.5 * std dev of daily returns over last 60 days, capped [5%, 25%]
  const dailyReturnStd = computeDailyReturnStdDev(last60Prices);
  const bandPct = Math.min(0.25, Math.max(0.05, 1.5 * dailyReturnStd));

  // Sanity guard: cap horizon to 3 days and lower confidence when day 7 exceeds 1.6x last price
  const extrapolatedDay7 = lastObservedModal + slope * FORECAST_HORIZON_DAYS;
  const exceedsSanityGuard =
    lastObservedModal > 0 && extrapolatedDay7 > 1.6 * lastObservedModal;
  const horizonDays = exceedsSanityGuard ? 3 : FORECAST_HORIZON_DAYS;
  const confidence: ForecastConfidence = exceedsSanityGuard
    ? 'low'
    : daysOfHistory >= 80
      ? 'medium'
      : 'low';

  const days: ComputedForecastDay[] = [];

  for (let offset = 1; offset <= horizonDays; offset += 1) {
    const predictedModalPaise = Math.max(0, Math.round(lastObservedModal + slope * offset));
    const halfBandPaise = Math.max(1, Math.round(predictedModalPaise * bandPct));
    const lowerPaise = Math.max(0, predictedModalPaise - halfBandPaise);
    const upperPaise = predictedModalPaise + halfBandPaise;

    const targetDate = new Date(
      Date.UTC(
        lastArrivalDate.getUTCFullYear(),
        lastArrivalDate.getUTCMonth(),
        lastArrivalDate.getUTCDate() + offset,
        0,
        0,
        0,
        0
      )
    );
    days.push({
      target_date: targetDate,
      predicted_modal_paise: predictedModalPaise,
      lower_paise: lowerPaise,
      upper_paise: upperPaise,
      confidence,
      computed_at: computedAt
    });
  }

  return {
    confidence,
    days_of_history: daysOfHistory,
    ma7_paise: Math.round(ma7),
    ma28_paise: Math.round(ma28),
    slope_paise_per_day: Math.round(slope * 100) / 100,
    last_arrival_date: lastArrivalDate,
    days
  };
}

export async function runForecastRefreshJob(
  now = new Date()
): Promise<ForecastRefreshJobSummary> {
  const rows = await MandiPrice.find({ modal_paise: { $gt: 0 } })
    .select('commodity_key market arrival_date modal_paise')
    .sort({ arrival_date: 1 })
    .lean();

  const pairSeries = new Map<
    string,
    { commodityKey: string; market: string; pointsByDay: Map<string, DailyModalPoint> }
  >();

  for (const row of rows) {
    const commodityKey = String(row.commodity_key ?? '').trim();
    const market = String(row.market ?? '').trim();
    if (!commodityKey || !market || !row.arrival_date) continue;

    const d = new Date(row.arrival_date);
    const dayKey = d.toISOString().slice(0, 10);
    const utcDay = new Date(`${dayKey}T00:00:00.000Z`);
    const pairKey = `${commodityKey}\u0000${market}`;

    let bucket = pairSeries.get(pairKey);
    if (!bucket) {
      bucket = { commodityKey, market, pointsByDay: new Map() };
      pairSeries.set(pairKey, bucket);
    }
    bucket.pointsByDay.set(dayKey, {
      arrival_date: utcDay,
      modal_paise: Number(row.modal_paise)
    });
  }

  let pairsForecasted = 0;
  let pairsInsufficientData = 0;
  const activeKeySet = new Set<string>();
  const ops: Array<Parameters<typeof PriceForecast.collection.bulkWrite>[0][number]> = [];

  for (const bucket of pairSeries.values()) {
    const ordered = Array.from(bucket.pointsByDay.values()).sort(
      (a, b) => a.arrival_date.getTime() - b.arrival_date.getTime()
    );
    const result = computeSevenDayForecast(ordered, now);
    if (!result) {
      pairsInsufficientData += 1;
      continue;
    }

    pairsForecasted += 1;
    for (const day of result.days) {
      activeKeySet.add(
        `${bucket.commodityKey}\u0000${bucket.market}\u0000${day.target_date.toISOString().slice(0, 10)}`
      );
      ops.push({
        updateOne: {
          filter: {
            commodity_key: bucket.commodityKey,
            market: bucket.market,
            target_date: day.target_date
          },
          update: {
            $set: {
              predicted_modal_paise: day.predicted_modal_paise,
              lower_paise: day.lower_paise,
              upper_paise: day.upper_paise,
              confidence: day.confidence,
              days_of_history: result.days_of_history,
              ma7_paise: result.ma7_paise,
              ma28_paise: result.ma28_paise,
              slope_paise_per_day: result.slope_paise_per_day,
              last_arrival_date: result.last_arrival_date,
              computed_at: day.computed_at,
              updated_at: now
            },
            $setOnInsert: {
              created_at: now
            }
          },
          upsert: true
        }
      });
    }
  }

  if (ops.length > 0) {
    await PriceForecast.collection.bulkWrite(ops, { ordered: false });
  }

  const existingForecasts = await PriceForecast.find({})
    .select('_id commodity_key market target_date')
    .lean();
  const staleIds = existingForecasts
    .filter((row) => {
      const k = `${row.commodity_key}\u0000${row.market}\u0000${new Date(row.target_date).toISOString().slice(0, 10)}`;
      return !activeKeySet.has(k);
    })
    .map((row) => row._id);

  if (staleIds.length > 0) {
    await PriceForecast.deleteMany({ _id: { $in: staleIds } });
  }

  logger.info(
    {
      pairs_scanned: pairSeries.size,
      pairs_forecasted: pairsForecasted,
      pairs_insufficient_data: pairsInsufficientData,
      forecasts_upserted: ops.length,
      stale_removed: staleIds.length
    },
    'Completed mandi 7-day forecast refresh job'
  );

  return {
    pairs_scanned: pairSeries.size,
    pairs_forecasted: pairsForecasted,
    pairs_insufficient_data: pairsInsufficientData,
    forecasts_upserted: ops.length,
    stale_removed: staleIds.length,
    computed_at: now.toISOString()
  };
}

let scheduledTask: cron.ScheduledTask | null = null;

// Daily at 08:45 IST (15 minutes after mandi-sync at 08:30 IST)
export const FORECAST_REFRESH_CRON = '45 8 * * *';

export function startForecastRefreshJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    FORECAST_REFRESH_CRON,
    async () => {
      try {
        await runForecastRefreshJob();
      } catch (err) {
        logger.error({ err }, 'Failed running daily forecast-refresh job');
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  return scheduledTask;
}

export function stopForecastRefreshJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
