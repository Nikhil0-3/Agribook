import cron from 'node-cron';
import { logger } from '../config/logger.js';
import Farm from '../db/models/Farm.js';
import { isMarketConfigured, syncFarmMandiPrices } from '../services/mandi.service.js';

let scheduledTask: cron.ScheduledTask | null = null;

export interface MandiSyncAllFarmsSummary {
  market_configured: boolean;
  farms_processed: number;
  rows_upserted: number;
  pages_fetched: number;
  skipped_count: number;
  failed_count: number;
  results: Array<{
    farm_id: string;
    skipped: boolean;
    cooldown_active: boolean;
    rows_upserted: number;
    pages_fetched?: number;
    duration_ms: number;
  }>;
}

export async function runMandiSyncAllFarms(options: { force?: boolean } = {}): Promise<MandiSyncAllFarmsSummary> {
  if (!isMarketConfigured()) {
    return {
      market_configured: false,
      farms_processed: 0,
      rows_upserted: 0,
      pages_fetched: 0,
      skipped_count: 0,
      failed_count: 0,
      results: []
    };
  }

  const farms = await Farm.find({ is_active: true }).select('_id').lean();
  const results: MandiSyncAllFarmsSummary['results'] = [];
  let rowsUpserted = 0;
  let pagesFetched = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const farm of farms) {
    try {
      const res = await syncFarmMandiPrices(farm._id.toString(), { force: Boolean(options.force) });
      results.push({
        farm_id: res.farm_id,
        skipped: res.skipped,
        cooldown_active: res.cooldown_active,
        rows_upserted: res.rows_upserted,
        pages_fetched: res.pages_fetched,
        duration_ms: res.duration_ms
      });
      rowsUpserted += res.rows_upserted;
      pagesFetched += res.pages_fetched ?? 0;
      if (res.skipped) skippedCount += 1;
    } catch (err) {
      failedCount += 1;
      logger.error(
        { farm_id: farm._id.toString(), err: err instanceof Error ? err.message : String(err) },
        'Failed syncing mandi prices for farm'
      );
    }
  }

  return {
    market_configured: true,
    farms_processed: farms.length,
    rows_upserted: rowsUpserted,
    pages_fetched: pagesFetched,
    skipped_count: skippedCount,
    failed_count: failedCount,
    results
  };
}

export function startSyncMandiJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    '30 8 * * *',
    async () => {
      await runMandiSyncAllFarms();
    },
    { timezone: 'Asia/Kolkata' }
  );

  return scheduledTask;
}

export function stopSyncMandiJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
