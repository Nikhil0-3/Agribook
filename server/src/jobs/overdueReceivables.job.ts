import cron from 'node-cron';
import { logger } from '../config/logger.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import { notify } from '../services/notification.service.js';

const OVERDUE_DAYS = 15;

export async function notifyOverdueReceivables(now = new Date()) {
  const cutoff = new Date(now.getTime() - OVERDUE_DAYS * 86_400_000);
  const overdueSales = await Sale.find({
    status: { $ne: 'void' },
    payment_status: { $ne: 'paid' },
    sale_date: { $lte: cutoff }
  })
    .select('_id farm_id buyer_name net_paise sale_date')
    .lean();

  let notifiedCount = 0;

  for (const sale of overdueSales) {
    const link = `/receivables?sale_id=${sale._id.toString()}`;
    const alreadyNotified = await Notification.findOne({
      farm_id: sale.farm_id,
      type: 'receivable_overdue_15d',
      link
    })
      .select('_id')
      .lean();
    if (alreadyNotified) continue;

    const [farm, receiptAgg] = await Promise.all([
      Farm.findById(sale.farm_id).select('owner_user_id is_active').lean(),
      Receipt.aggregate<{ total: number }>([
        {
          $match: {
            farm_id: sale.farm_id,
            sale_id: sale._id,
            status: { $ne: 'void' }
          }
        },
        { $group: { _id: null, total: { $sum: '$amount_paise' } } }
      ])
    ]);

    if (!farm || !farm.is_active || !farm.owner_user_id) continue;
    const received = receiptAgg[0]?.total ?? 0;
    const outstanding = sale.net_paise - received;
    if (outstanding <= 0) continue;

    const rupeesStr = Math.round(outstanding / 100).toLocaleString('en-IN');
    const buyer = sale.buyer_name?.trim() || 'Buyer';

    await notify(farm.owner_user_id.toString(), {
      farmId: sale.farm_id.toString(),
      type: 'receivable_overdue_15d',
      title: `Overdue receivable (${buyer})`,
      body: `Rs ${rupeesStr} from ${buyer} is overdue by 15+ days.`,
      link
    });
    notifiedCount += 1;
  }

  return { notified_count: notifiedCount };
}

let scheduledTask: cron.ScheduledTask | null = null;

export function startOverdueReceivablesJob(): cron.ScheduledTask {
  if (scheduledTask) return scheduledTask;
  scheduledTask = cron.schedule(
    '15 9 * * *',
    async () => {
      try {
        const res = await notifyOverdueReceivables();
        if (res.notified_count > 0) {
          logger.info(res, 'Dispatched 15-day overdue receivable notifications');
        }
      } catch (err) {
        logger.error({ err }, 'Failed running overdue receivables notification job');
      }
    },
    { timezone: 'Asia/Kolkata' }
  );
  return scheduledTask;
}

export function stopOverdueReceivablesJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
