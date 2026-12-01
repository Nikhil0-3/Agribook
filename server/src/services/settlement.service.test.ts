import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { AppError } from '../utils/errors.js';
import { postLedgerLines, settlePartnership } from './ledger.service.js';

describe('Partnership Settlement Validation & Partial Settlement', () => {
  let farmId: mongoose.Types.ObjectId;
  let ownerId: mongoose.Types.ObjectId;
  let partnershipId: string;

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const suffix = Date.now().toString();
    const farm = await Farm.create({
      name: `Settlement Test Farm ${suffix}`,
      slug: `settle-test-${suffix}`,
      district: 'Nashik',
      is_active: true
    });
    farmId = farm._id;

    const [owner, partner] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Farmer Owner',
        phone: `9510${suffix.slice(-6)}`,
        role: 'owner',
        pin_hash: 'hash'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Test Partner',
        phone: `9520${suffix.slice(-6)}`,
        role: 'partner',
        pin_hash: 'hash'
      })
    ]);
    ownerId = owner._id;

    const plot = await Plot.create({
      farm_id: farm._id,
      name: 'Settle Plot',
      area: 1,
      area_unit: 'acre'
    });

    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2026',
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      has_partnership: true,
      status: 'active'
    });

    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Test Partner',
      revenue_share_pct: 50,
      start_date: new Date('2026-06-01T00:00:00.000Z'),
      status: 'active'
    });
    partnershipId = partnership._id.toString();

    await postLedgerLines(partnershipId, [
      {
        farm_id: farm._id,
        partnership_id: partnership._id,
        entry_date: new Date('2026-07-01T00:00:00.000Z'),
        type: 'revenue_share',
        ref_type: 'manual',
        debit_paise: 0,
        credit_paise: 169_100,
        narration: 'Initial balance 169100 paise',
        created_by: owner._id.toString()
      }
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      AuditLog.deleteMany({ farm_id: farmId }),
      Notification.deleteMany({ farm_id: farmId }),
      PartnerLedger.deleteMany({ farm_id: farmId }),
      Partnership.deleteMany({ farm_id: farmId }),
      CropCycle.deleteMany({ farm_id: farmId }),
      Plot.deleteMany({ farm_id: farmId }),
      User.deleteMany({ farm_id: farmId }),
      Farm.deleteMany({ _id: farmId })
    ]);
    await mongoose.disconnect();
  });

  it('rejects over-settlement with 400 SETTLEMENT_EXCEEDS_BALANCE, allows partial settlement, and closes on exact remaining balance', async () => {
    const actor = { farmId: farmId.toString(), userId: ownerId.toString() };

    // Balance 169100, attempt settle 200000 -> 400 SETTLEMENT_EXCEEDS_BALANCE
    let caught: unknown = null;
    try {
      await settlePartnership(
        partnershipId,
        { amountPaise: 200_000, mode: 'cash', date: '2026-08-20', note: 'Too much' },
        actor
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appErr = caught as AppError;
    expect(appErr.statusCode).toBe(400);
    expect(appErr.code).toBe('SETTLEMENT_EXCEEDS_BALANCE');
    expect(appErr.fields.max_amount_paise).toBe('169100');

    // Settle 50000 -> accepted, balance 119100, partnership still active
    const afterPartial = await settlePartnership(
      partnershipId,
      { amountPaise: 50_000, mode: 'cash', date: '2026-08-21', note: 'First installment' },
      actor
    );
    expect(afterPartial.balance_paise).toBe(119_100);
    expect(afterPartial.partnership.status).toBe('active');
    expect(afterPartial.partnership.settled_paise).toBe(50_000);

    // Settle 119100 -> balance exactly 0, status closed
    const afterFull = await settlePartnership(
      partnershipId,
      { amountPaise: 119_100, mode: 'bank', date: '2026-08-25', note: 'Final installment' },
      actor
    );
    expect(afterFull.balance_paise).toBe(0);
    expect(afterFull.partnership.status).toBe('closed');
    expect(afterFull.partnership.settled_paise).toBe(169_100);
  });
});
