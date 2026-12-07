import cron from 'node-cron';
import { logger } from '../config/logger.js';
import { pruneMandiPricesAndRollup } from '../services/mandi.service.js';

let scheduledTask: cron.ScheduledTask | null = null;

export async function runMandiRetentionJob(options: { retentionDays?: number; now?: Date } = {}) {
  return pruneMandiPricesAndRollup(options);
}

export function startMandiRetentionJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    '45 8 * * *',
    async () => {
      try {
        await runMandiRetentionJob();
      } catch (err) {
        logger.error({ err }, 'Failed running mandi retention cron job');
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  return scheduledTask;
}

export function stopMandiRetentionJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
