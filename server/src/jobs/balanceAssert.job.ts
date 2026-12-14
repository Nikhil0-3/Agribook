import cron from 'node-cron';
import { logger } from '../config/logger.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import User from '../db/models/User.js';
import { formatRupeesFromPaise } from '../services/ledger.service.js';
import { notify } from '../services/notification.service.js';

export interface BalanceMismatchRecord {
  farm_id: string;
  partnership_id: string;
  partner_name: string;
  expected_paise: number;
  actual_paise: number;
  owner_notified: boolean;
}

export interface BalanceAssertResult {
  checked_partnerships: number;
  matched_count: number;
  mismatch_count: number;
  mismatches: BalanceMismatchRecord[];
}

const BALANCE_ASSERT_BATCH_SIZE = 200;

export async function runBalanceAssertJob(): Promise<BalanceAssertResult> {
  const ownerByFarm = new Map<string, string | null>();
  const mismatches: BalanceMismatchRecord[] = [];
  let checkedPartnerships = 0;
  let matchedCount = 0;
  let lastId: unknown = null;

  for (;;) {
    const queryFilter = lastId ? { _id: { $gt: lastId } } : {};
    const partnerships = await Partnership.find(queryFilter)
      .sort({ _id: 1 })
      .limit(BALANCE_ASSERT_BATCH_SIZE)
      .select('_id farm_id partner_name balance_paise')
      .lean();

    if (partnerships.length === 0) {
      break;
    }

    lastId = partnerships[partnerships.length - 1]!._id;
    checkedPartnerships += partnerships.length;

    const batchIds = partnerships.map((p) => p._id);
    const ledgerSums = await PartnerLedger.aggregate<{
      _id: { toString(): string };
      credit_paise: number;
      debit_paise: number;
    }>([
      { $match: { partnership_id: { $in: batchIds }, status: { $ne: 'void' } } },
      {
        $group: {
          _id: '$partnership_id',
          credit_paise: { $sum: '$credit_paise' },
          debit_paise: { $sum: '$debit_paise' }
        }
      }
    ]);

    const sumByPartnership = new Map(
      ledgerSums.map((row) => [row._id.toString(), (row.credit_paise ?? 0) - (row.debit_paise ?? 0)])
    );

    const uncachedFarmIds = Array.from(
      new Set(
        partnerships
          .map((p) => p.farm_id.toString())
          .filter((fid) => !ownerByFarm.has(fid))
      )
    );

    if (uncachedFarmIds.length > 0) {
      const farms = await Farm.find({ _id: { $in: uncachedFarmIds } })
        .select('_id owner_user_id')
        .lean();
      for (const f of farms) {
        ownerByFarm.set(
          f._id.toString(),
          f.owner_user_id ? f.owner_user_id.toString() : null
        );
      }

      const missingOwnerFarmIds = uncachedFarmIds.filter((fid) => !ownerByFarm.get(fid));
      if (missingOwnerFarmIds.length > 0) {
        const owners = await User.find({
          farm_id: { $in: missingOwnerFarmIds },
          role: 'owner',
          is_active: true
        })
          .select('_id farm_id')
          .lean();
        for (const o of owners) {
          if (o.farm_id && !ownerByFarm.get(o.farm_id.toString())) {
            ownerByFarm.set(o.farm_id.toString(), o._id.toString());
          }
        }
      }

      for (const fid of uncachedFarmIds) {
        if (!ownerByFarm.has(fid)) {
          ownerByFarm.set(fid, null);
        }
      }
    }

    for (const p of partnerships) {
      const partnershipId = p._id.toString();
      const farmId = p.farm_id.toString();
      const expected = sumByPartnership.get(partnershipId) ?? 0;
      const actual = Number.isFinite(p.balance_paise) ? Number(p.balance_paise) : 0;

      if (expected === actual) {
        matchedCount += 1;
        continue;
      }

      logger.error(
        {
          farm_id: farmId,
          partnership_id: partnershipId,
          expected,
          actual
        },
        'Partnership ledger balance assertion mismatch'
      );

      const ownerUserId = ownerByFarm.get(farmId) ?? null;
      let ownerNotified = false;
      if (ownerUserId) {
        await notify(ownerUserId, {
          farmId,
          type: 'balance_mismatch',
          title: 'Partner ledger balance mismatch',
          body: `Integrity check for ${p.partner_name} found stored balance ${formatRupeesFromPaise(actual)} (${actual} paise) vs ledger total ${formatRupeesFromPaise(expected)} (${expected} paise).`,
          link: `/partnerships/${partnershipId}/statement`
        });
        ownerNotified = true;
      }

      mismatches.push({
        farm_id: farmId,
        partnership_id: partnershipId,
        partner_name: p.partner_name,
        expected_paise: expected,
        actual_paise: actual,
        owner_notified: ownerNotified
      });
    }

    if (partnerships.length < BALANCE_ASSERT_BATCH_SIZE) {
      break;
    }
  }

  return {
    checked_partnerships: checkedPartnerships,
    matched_count: matchedCount,
    mismatch_count: mismatches.length,
    mismatches
  };
}

let scheduledTask: cron.ScheduledTask | null = null;

export function startBalanceAssertJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    '0 2 * * *',
    async () => {
      try {
        await runBalanceAssertJob();
      } catch (err) {
        logger.error({ err }, 'Failed running daily balance-assert job');
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  return scheduledTask;
}

export function stopBalanceAssertJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
