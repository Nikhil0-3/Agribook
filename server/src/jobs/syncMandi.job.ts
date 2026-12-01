import cron from 'node-cron';
import { logger } from '../config/logger.js';
import Farm from '../db/models/Farm.js';
import { isMarketConfigured, syncFarmMandiPrices } from '../services/mandi.service.js';

let scheduledTask: cron.ScheduledTask | null = null;

export async function runMandiSyncAllFarms(): Promise<void> {
  if (!isMarketConfigured()) {
    return;
  }

  const farms = await Farm.find({ is_active: true }).select('_id').lean();
  for (const farm of farms) {
    try {
      await syncFarmMandiPrices(farm._id.toString(), { force: false });
    } catch (err) {
      logger.error(
        { farm_id: farm._id.toString(), err: err instanceof Error ? err.message : String(err) },
        'Failed syncing mandi prices for farm'
      );
    }
  }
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
