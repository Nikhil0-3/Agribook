import cron from 'node-cron';
import { logger } from '../config/logger.js';
import { notifyExpiredPendingSettlements } from '../services/ledger.service.js';
import { expireStaleRequests } from '../services/request.service.js';

let scheduledTask: cron.ScheduledTask | null = null;

export function startExpireRequestsJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule('0 * * * *', async () => {
    try {
      const [result, settlementReminders] = await Promise.all([
        expireStaleRequests(),
        notifyExpiredPendingSettlements()
      ]);
      if (result.expired_count > 0) {
        logger.info({ expired_count: result.expired_count }, 'Expired stale change requests');
      }
      if (settlementReminders.notified_count > 0) {
        logger.info(
          { notified_count: settlementReminders.notified_count },
          'Notified owners for 7-day unconfirmed pending settlements'
        );
      }
    } catch (err) {
      logger.error({ err }, 'Failed running expireStaleRequests cron job');
    }
  });

  return scheduledTask;
}

export function stopExpireRequestsJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
