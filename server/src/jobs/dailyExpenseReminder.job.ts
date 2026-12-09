import cron from 'node-cron';
import { logger } from '../config/logger.js';
import { sendDailyExpenseReminders } from '../services/push.service.js';

export const DAILY_EXPENSE_REMINDER_CRON = '0 19 * * *';
export const DAILY_EXPENSE_REMINDER_TIMEZONE = 'Asia/Kolkata';

let scheduledTask: cron.ScheduledTask | null = null;

export async function runDailyExpenseReminderJob(now = new Date()) {
  return sendDailyExpenseReminders(now);
}

export function startDailyExpenseReminderJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    DAILY_EXPENSE_REMINDER_CRON,
    async () => {
      try {
        const res = await runDailyExpenseReminderJob();
        logger.info(res, 'Daily 19:00 IST expense reminder push job completed');
      } catch (err) {
        logger.error({ err }, 'Failed running daily expense reminder push job');
      }
    },
    { timezone: DAILY_EXPENSE_REMINDER_TIMEZONE }
  );

  return scheduledTask;
}

export function stopDailyExpenseReminderJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
