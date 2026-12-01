import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import Attendance from '../db/models/Attendance.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import { approveAttendanceBatch, markAttendance } from './attendance.service.js';
import { getLedger } from './ledger.service.js';

describe('Attendance Approval End-to-End & Farm Scoping', () => {
  const tag = `att-scope-${Date.now()}`;
  let farmAId = '';
  let farmBId = '';
  let ownerAId = '';
  let workerAId = '';
  let cycleAId = '';
  let cycleBId = '';
  let partnershipAId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const [farmA, farmB] = await Promise.all([
      Farm.create({ name: `Att Scope Farm A ${tag}`, settings: { day_hours: 8 } }),
      Farm.create({ name: `Att Scope Farm B ${tag}`, settings: { day_hours: 8 } })
    ]);
    farmAId = farmA._id.toString();
    farmBId = farmB._id.toString();

    const [ownerA, partnerA, workerA] = await Promise.all([
      User.create({
        farm_id: farmA._id,
        name: 'Owner A',
        phone: `97111${Date.now().toString().slice(-5)}`,
        role: 'owner'
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Partner A',
        phone: `97222${Date.now().toString().slice(-5)}`,
        role: 'partner'
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Worker A',
        phone: `97333${Date.now().toString().slice(-5)}`,
        role: 'worker',
        wage_type: 'daily',
        daily_rate_paise: 45_000
      })
    ]);
    ownerAId = ownerA._id.toString();
    workerAId = workerA._id.toString();

    const [catA, plotA, plotB] = await Promise.all([
      ExpenseCategory.create({
        farm_id: farmA._id,
        name: 'Daily Labour',
        group: 'labour',
        default_bearer: 'partner',
        default_farmer_pct: 0,
        default_partner_pct: 100,
        is_labour: true
      }),
      Plot.create({ farm_id: farmA._id, name: `Plot A ${tag}`, area: 2 }),
      Plot.create({ farm_id: farmB._id, name: `Plot B ${tag}`, area: 2 })
    ]);

    const start = new Date('2026-06-01T00:00:00.000Z');
    const [cycleA, cycleB] = await Promise.all([
      CropCycle.create({
        farm_id: farmA._id,
        plot_id: plotA._id,
        crop_name: 'Tomato',
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
        has_partnership: true,
        status: 'active'
      }),
      CropCycle.create({
        farm_id: farmB._id,
        plot_id: plotB._id,
        crop_name: 'Onion',
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
        has_partnership: false,
        status: 'active'
      })
    ]);
    cycleAId = cycleA._id.toString();
    cycleBId = cycleB._id.toString();

    const partnership = await Partnership.create({
      farm_id: farmA._id,
      cycle_id: cycleA._id,
      partner_user_id: partnerA._id,
      partner_name: 'Partner A',
      revenue_share_pct: 50,
      start_date: start,
      status: 'active'
    });
    partnershipAId = partnership._id.toString();

    await SplitRule.create({
      farm_id: farmA._id,
      partnership_id: partnership._id,
      category_id: catA._id,
      bearer: 'partner',
      farmer_pct: 0,
      partner_pct: 100,
      effective_from: start
    });
  });

  afterAll(async () => {
    const farmIds = [farmAId, farmBId].filter(Boolean);
    if (farmIds.length > 0) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: { $in: farmIds } }),
        PartnerLedger.deleteMany({ farm_id: { $in: farmIds } }),
        ExpenseAllocation.deleteMany({ farm_id: { $in: farmIds } }),
        Expense.deleteMany({ farm_id: { $in: farmIds } }),
        Attendance.deleteMany({ farm_id: { $in: farmIds } }),
        SplitRule.deleteMany({ farm_id: { $in: farmIds } }),
        Partnership.deleteMany({ farm_id: { $in: farmIds } }),
        CropCycle.deleteMany({ farm_id: { $in: farmIds } }),
        Plot.deleteMany({ farm_id: { $in: farmIds } }),
        ExpenseCategory.deleteMany({ farm_id: { $in: farmIds } }),
        User.deleteMany({ farm_id: { $in: farmIds } }),
        Farm.deleteMany({ _id: { $in: farmIds } })
      ]);
    }
    await mongoose.disconnect();
  });

  it('approves same-farm attendance end to end and posts labour expense + partner ledger', async () => {
    const actor = { farmId: farmAId, userId: ownerAId, role: 'owner' as const };
    const m1 = await markAttendance(
      { worker_id: workerAId, cycle_id: cycleAId, work_date: '2026-06-10', day_fraction: 1 },
      actor
    );
    const m2 = await markAttendance(
      { worker_id: workerAId, cycle_id: cycleAId, work_date: '2026-06-11', day_fraction: 1 },
      actor
    );

    const approved = await approveAttendanceBatch(
      {
        attendanceIds: [m1.row.id, m2.row.id],
        paidByUserId: ownerAId,
        expenseDate: '2026-06-11'
      },
      actor
    );

    expect(approved.approved_count).toBe(2);
    expect(approved.total_wage_paise).toBe(90_000);
    expect(approved.expense).toBeTruthy();

    const ledger = await getLedger(partnershipAId, { farmId: farmAId });
    expect(ledger.balance_paise).toBe(-90_000);
  });

  it('rejects attendance batch when its cycle_id belongs to a different farm', async () => {
    const actor = { farmId: farmAId, userId: ownerAId, role: 'owner' as const };
    const tamperedAtt = await Attendance.create({
      farm_id: farmAId,
      worker_id: workerAId,
      cycle_id: cycleBId,
      plot_id: new mongoose.Types.ObjectId(),
      work_date: new Date('2026-06-12T00:00:00.000Z'),
      day_fraction: 1,
      wage_type: 'daily',
      rate_paise: 45_000,
      wage_paise: 45_000,
      overtime_paise: 0,
      status: 'draft',
      created_by: ownerAId
    });

    await expect(
      approveAttendanceBatch({ attendanceIds: [tamperedAtt._id.toString()] }, actor)
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND', message: 'Crop cycle not found' });
  });
});
