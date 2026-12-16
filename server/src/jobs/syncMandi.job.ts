import cron from 'node-cron';
import Farm from '../db/models/Farm.js';
import {
  isMarketConfigured,
  syncGlobalMandiPrices,
  type MandiSyncSource
} from '../services/mandi.service.js';

let scheduledTask: cron.ScheduledTask | null = null;

export interface MandiSyncAllFarmsSummary {
  market_configured: boolean;
  run_id: string | null;
  source: MandiSyncSource;
  status: 'succeeded' | 'no_data_from_source' | 'skipped';
  upstream_status: number | null;
  upstream_body_snippet: string;
  states: string[];
  farms_processed: number;
  rows_upserted: number;
  pages_fetched: number;
  distinct_commodities: number;
  distinct_markets: number;
  duration_ms: number;
  skipped: boolean;
  skipped_count: number;
  failed_count: number;
}

export async function runMandiSyncAllFarms(options: { force?: boolean } = {}): Promise<MandiSyncAllFarmsSummary> {
  if (!isMarketConfigured()) {
    return {
      market_configured: false,
      run_id: null,
      source: 'none',
      status: 'skipped',
      upstream_status: null,
      upstream_body_snippet: '',
      states: [],
      farms_processed: 0,
      rows_upserted: 0,
      pages_fetched: 0,
      distinct_commodities: 0,
      distinct_markets: 0,
      duration_ms: 0,
      skipped: true,
      skipped_count: 0,
      failed_count: 0
    };
  }

  const [farmsCount, globalRes] = await Promise.all([
    Farm.countDocuments({ is_active: true }),
    syncGlobalMandiPrices({ force: Boolean(options.force) })
  ]);

  return {
    market_configured: true,
    run_id: globalRes.run_id,
    source: globalRes.source,
    status: globalRes.status,
    upstream_status: globalRes.upstream_status,
    upstream_body_snippet: globalRes.upstream_body_snippet,
    states: globalRes.states,
    farms_processed: farmsCount,
    rows_upserted: globalRes.rows_upserted,
    pages_fetched: globalRes.pages_fetched,
    distinct_commodities: globalRes.distinct_commodities,
    distinct_markets: globalRes.distinct_markets,
    duration_ms: globalRes.duration_ms,
    skipped: globalRes.skipped,
    skipped_count: globalRes.skipped ? 1 : 0,
    failed_count: 0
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
