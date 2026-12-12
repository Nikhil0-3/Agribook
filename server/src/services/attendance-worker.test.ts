import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import Attendance from '../db/models/Attendance.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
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
import WorkerPayment from '../db/models/WorkerPayment.js';
import {
  approveAttendanceBatch,
  computeWorkerWage,
  markAttendance
} from './attendance.service.js';
import { getLedger } from './ledger.service.js';
import { recordWorkerPayment } from './worker-payment.service.js';
import { getWorkerBalance, getWorkerLedger } from './worker.service.js';

describe('attendance, labour expense chain, and worker ledger (real test DB)', () => {
  const tag = `labour-test-${Date.now()}`;
  let farmId = '';
  let farmerId = '';
  let dailyWorkerId = '';
  let hourlyWorkerId = '';
  let cycleId = '';
  let settledCycleId = '';
  let partnershipId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Labour Farm ${tag}`,
      area_unit: 'guntha',
      language: 'mr',
      settings: {
        day_hours: 8,
        overtime_multiplier: 1.5,
        labour_advance_limit_paise: 0,
        transport_as_deduction: true
      }
    });
    farmId = farm._id.toString();

    const [farmer, partner, dailyWorker, hourlyWorker] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Farmer',
        phone: `91111${Date.now().toString().slice(-5)}`,
        role: 'owner'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Partner Ram',
        phone: `92222${Date.now().toString().slice(-5)}`,
        role: 'partner'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Suresh Daily',
        phone: `93333${Date.now().toString().slice(-5)}`,
        role: 'worker',
        wage_type: 'daily',
        daily_rate_paise: 40_000 // Rs 400
      }),
      User.create({
        farm_id: farm._id,
        name: 'Mahesh Hourly',
        phone: `94444${Date.now().toString().slice(-5)}`,
        role: 'worker',
        wage_type: 'hourly',
        hourly_rate_paise: 5_000 // Rs 50/hr
      })
    ]);

    farmerId = farmer._id.toString();
    dailyWorkerId = dailyWorker._id.toString();
    hourlyWorkerId = hourlyWorker._id.toString();

    farm.set('owner_user_id', farmer._id);
    await farm.save();

    await ExpenseCategory.create({
      farm_id: farm._id,
      name: 'Daily Labour',
      group: 'labour',
      default_bearer: 'partner',
      default_farmer_pct: 0,
      default_partner_pct: 100,
      is_labour: true
    });

    const crop = await Crop.create({
      name: `Tomato-${tag}`,
      names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
      default_mode: 'batch',
      sale_unit: 'kg'
    });
    const plot = await Plot.create({
      farm_id: farm._id,
      name: `Plot ${tag}`,
      area: 40
    });

    const start = new Date('2026-06-01T00:00:00.000Z');
    const [cycle, settledCycle] = await Promise.all([
      CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: 'Tomato',
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
        has_partnership: true,
        status: 'active'
      }),
      CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: 'Cucumber',
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-08-01T00:00:00.000Z'),
        has_partnership: false,
        status: 'settled'
      })
    ]);

    cycleId = cycle._id.toString();
    settledCycleId = settledCycle._id.toString();

    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Partner Ram',
      revenue_share_pct: 50,
      start_date: start,
      status: 'active'
    });
    partnershipId = partnership._id.toString();

    const cat = await ExpenseCategory.findOne({ farm_id: farm._id, name: 'Daily Labour' });
    await SplitRule.create({
      farm_id: farm._id,
      partnership_id: partnership._id,
      category_id: cat!._id,
      bearer: 'partner',
      farmer_pct: 0,
      partner_pct: 100,
      effective_from: start
    });
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        WorkerPayment.deleteMany({ farm_id: farmId }),
        Attendance.deleteMany({ farm_id: farmId }),
        SplitRule.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        Crop.deleteMany({ name: `Tomato-${tag}` }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('computes daily, half-day, and hourly wages accurately', () => {
    const halfDay = computeWorkerWage({
      wageType: 'daily',
      dailyRatePaise: 40_000,
      hourlyRatePaise: 0,
      pieceRatePaise: 0,
      dayFraction: 0.5,
      hoursWorked: 0,
      pieces: 0,
      explicitOvertimeHours: 0,
      farmDayHours: 8,
      overtimeMultiplier: 1.5
    });
    expect(halfDay.wage_paise).toBe(20_000); // Rs 200

    const hourly = computeWorkerWage({
      wageType: 'hourly',
      dailyRatePaise: 0,
      hourlyRatePaise: 5_000,
      pieceRatePaise: 0,
      dayFraction: 1,
      hoursWorked: 6.5,
      pieces: 0,
      explicitOvertimeHours: 0,
      farmDayHours: 8,
      overtimeMultiplier: 1.5
    });
    expect(hourly.wage_paise).toBe(32_500); // Rs 325
  });

  it('marks 20 days, posts one Rs 8,000 labour expense split 100% to partner, tracks advances & full settlement, and blocks duplicates/settled cycles', async () => {
    const actor = { farmId, userId: farmerId, role: 'owner' };

    // Settled cycle returns 409
    await expect(
      markAttendance(
        { worker_id: dailyWorkerId, cycle_id: settledCycleId, work_date: '2026-06-05' },
        actor
      )
    ).rejects.toMatchObject({ statusCode: 409 });

    // Advance of Rs 2,000 before work -> negative balance / advance outstanding
    await recordWorkerPayment(
      {
        worker_id: dailyWorkerId,
        type: 'advance',
        amount_paise: 200_000,
        mode: 'cash',
        payment_date: '2026-06-01',
        notes: 'Advance before planting'
      },
      actor
    );

    const balAfterAdv = await getWorkerBalance(farmId, dailyWorkerId);
    expect(balAfterAdv.balance_paise).toBe(-200_000);
    expect(balAfterAdv.advances_outstanding_paise).toBe(200_000);

    // Mark 20 days at Rs 400
    const attIds: string[] = [];
    for (let day = 1; day <= 20; day++) {
      const dateStr = `2026-06-${String(day).padStart(2, '0')}`;
      const marked = await markAttendance(
        {
          worker_id: dailyWorkerId,
          cycle_id: cycleId,
          work_date: dateStr,
          day_fraction: 1,
          employer_type: 'farmer'
        },
        actor
      );
      expect(marked.row.wage_paise).toBe(40_000);
      attIds.push(marked.row.id);
    }

    // Duplicate same worker + day + cycle returns 409
    await expect(
      markAttendance(
        { worker_id: dailyWorkerId, cycle_id: cycleId, work_date: '2026-06-01' },
        actor
      )
    ).rejects.toMatchObject({ statusCode: 409 });

    // Hourly check via DB mark (6.5h at Rs 50 = Rs 325)
    const hourlyMarked = await markAttendance(
      {
        worker_id: hourlyWorkerId,
        cycle_id: cycleId,
        work_date: '2026-06-25',
        wage_type: 'hourly',
        hours_worked: 6.5
      },
      actor
    );
    expect(hourlyMarked.row.wage_paise).toBe(32_500);

    // Approve all 20 daily rows -> posts ONE labour expense of Rs 8,000 split 100% to partner
    const approved = await approveAttendanceBatch(
      {
        attendanceIds: attIds,
        paidByUserId: farmerId,
        expenseDate: '2026-06-20'
      },
      actor
    );
    expect(approved.total_wage_paise).toBe(800_000);
    expect(approved.expense).toBeTruthy();
    const expId = (approved.expense as { id: string }).id;

    const allocs = await ExpenseAllocation.find({ expense_id: expId }).lean();
    const partnerAlloc = allocs.find((a) => a.party_type === 'partner');
    expect(partnerAlloc?.share_pct).toBe(100);
    expect(partnerAlloc?.amount_paise).toBe(800_000);

    const partnerLedger = await getLedger(partnershipId, { farmId });
    expect(partnerLedger.balance_paise).toBe(-800_000);

    // Worker balance after 8,000 wages minus 2,000 advance = Rs 6,000 (600,000 paise)
    const balBeforePay = await getWorkerBalance(farmId, dailyWorkerId);
    expect(balBeforePay.wages_earned_paise).toBe(800_000);
    expect(balBeforePay.payments_made_paise).toBe(200_000);
    expect(balBeforePay.balance_paise).toBe(600_000);

    // Exceeding settlement limit fails 400
    await expect(
      recordWorkerPayment(
        {
          worker_id: dailyWorkerId,
          type: 'settlement',
          amount_paise: 700_000,
          mode: 'cash',
          payment_date: '2026-06-22'
        },
        actor
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    // Pay remaining full Rs 6,000 -> balance becomes 0
    await recordWorkerPayment(
      {
        worker_id: dailyWorkerId,
        type: 'settlement',
        amount_paise: 600_000,
        mode: 'upi',
        payment_date: '2026-06-22',
        covers_from: '2026-06-01',
        covers_to: '2026-06-20'
      },
      actor
    );

    const finalLedger = await getWorkerLedger(farmId, dailyWorkerId);
    expect(finalLedger.balance_paise).toBe(0);
    expect(finalLedger.advances_outstanding_paise).toBe(0);
    expect(finalLedger.days_by_cycle[0]?.days).toBe(20);
  });
});
