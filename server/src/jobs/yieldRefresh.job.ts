import cron from 'node-cron';
import { logger } from '../config/logger.js';
import Farm from '../db/models/Farm.js';
import { recomputeYieldEstimatesForFarm } from '../services/yieldEstimate.service.js';

export interface YieldRefreshJobSummary {
  farms_processed: number;
  cycles_processed: number;
  estimates_ready: number;
  estimates_insufficient: number;
  computed_at: string;
}

export async function runYieldRefreshJob(now = new Date()): Promise<YieldRefreshJobSummary> {
  const farms = await Farm.find({ is_active: true }).select('_id').lean();
  let cyclesProcessed = 0;
  let estimatesReady = 0;
  let estimatesInsufficient = 0;

  for (const farm of farms) {
    const res = await recomputeYieldEstimatesForFarm(farm._id.toString(), now);
    cyclesProcessed += res.cycles_processed;
    estimatesReady += res.estimates_ready;
    estimatesInsufficient += res.estimates_insufficient;
  }

  logger.info(
    {
      farms_processed: farms.length,
      cycles_processed: cyclesProcessed,
      estimates_ready: estimatesReady,
      estimates_insufficient: estimatesInsufficient
    },
    'Completed nightly harvest yield estimate refresh job'
  );

  return {
    farms_processed: farms.length,
    cycles_processed: cyclesProcessed,
    estimates_ready: estimatesReady,
    estimates_insufficient: estimatesInsufficient,
    computed_at: now.toISOString()
  };
}

let scheduledTask: cron.ScheduledTask | null = null;

// Daily at 02:30 IST
export const YIELD_REFRESH_CRON = '30 2 * * *';

export function startYieldRefreshJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    YIELD_REFRESH_CRON,
    async () => {
      try {
        await runYieldRefreshJob();
      } catch (err) {
        logger.error({ err }, 'Failed running nightly yield-refresh job');
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  return scheduledTask;
}

export function stopYieldRefreshJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
