import type { Request } from 'express';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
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
import { getCapabilitiesForRole } from '../utils/permissions.js';
import { createExpense, voidExpense } from './expense.service.js';
import { getLedger } from './ledger.service.js';
import { deactivateRecord, voidFinancialRecord } from './voidService.js';

function makeVoidReq(params: { farmId: string; userId: string; role?: 'owner' | 'partner' }): Request {
  const role = params.role ?? 'owner';
  return {
    ip: '127.0.0.1',
    get: () => 'vitest-void',
    scope: {
      userId: params.userId,
      farmId: params.farmId,
      role,
      capabilities: getCapabilitiesForRole(role),
      partnerIds: [],
      partnershipIds: [],
      cycleIds: [],
      plotIds: [],
      workerId: null,
      impersonatedBy: null
    }
  } as unknown as Request;
}

describe('voidService & confirmed financial record voiding (real test DB)', () => {
  const tag = `void-test-${Date.now()}`;
  let farmId = '';
  let ownerId = '';
  let partnerId = '';
  let workerId = '';
  let plotId = '';
  let cycleId = '';
  let partnershipId = '';
  let seedsCatId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Void Test Farm ${tag}`,
      area_unit: 'guntha',
      language: 'en',
      settings: { expense_approval_threshold_paise: 100_000_000 }
    });
    farmId = farm._id.toString();

    const [owner, partner, worker] = await Promise.all([
      User.create({ farm_id: farm._id, name: 'Void Owner', phone: `96100${Date.now().toString().slice(-5)}`, role: 'owner' }),
      User.create({ farm_id: farm._id, name: 'Void Partner', phone: `96200${Date.now().toString().slice(-5)}`, role: 'partner' }),
      User.create({ farm_id: farm._id, name: 'Void Worker', phone: `96300${Date.now().toString().slice(-5)}`, role: 'worker' })
    ]);
    ownerId = owner._id.toString();
    partnerId = partner._id.toString();
    workerId = worker._id.toString();
    farm.set('owner_user_id', owner._id);
    await farm.save();

    const cat = await ExpenseCategory.create({
      farm_id: farm._id,
      name: `Seeds-${tag}`,
      group: 'seeds',
      default_bearer: 'both',
      default_farmer_pct: 50,
      default_partner_pct: 50
    });
    seedsCatId = cat._id.toString();

    const crop = await Crop.create({ name: `Crop-${tag}`, default_mode: 'batch', sale_unit: 'kg' });
    const plot = await Plot.create({ farm_id: farm._id, name: `Plot ${tag}`, area: 20, area_unit: 'guntha' });
    plotId = plot._id.toString();

    const plantingDate = new Date('2026-06-01T00:00:00.000Z');
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2026',
      planting_date: plantingDate,
      area: 20,
      has_partnership: true
    });
    cycleId = cycle._id.toString();

    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Void Partner',
      revenue_share_pct: 50,
      start_date: plantingDate,
      status: 'active'
    });
    partnershipId = partnership._id.toString();

    await SplitRule.create({
      farm_id: farm._id,
      partnership_id: partnership._id,
      category_id: cat._id,
      bearer: 'both',
      farmer_pct: 50,
      partner_pct: 50,
      effective_from: plantingDate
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
        SplitRule.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        Crop.deleteMany({ name: `Crop-${tag}` }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('voiding a confirmed expense restores pre-entry balance, rejects double void & settled cycle, and audits actor and reason', async () => {
    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const baseExp = await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 1_000_000,
        paid_by_user_id: partnerId,
        expense_date: '2026-06-05',
        description: 'Base confirmed entry'
      },
      actor
    );
    const ledgerBefore = await getLedger(partnershipId, { farmId });
    const preBalance = ledgerBefore.balance_paise;
    expect(preBalance).toBe(500_000);

    // Add second confirmed entry that moves partner balance from 500,000 -> 900,000
    const tempExp = await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 800_000,
        paid_by_user_id: partnerId,
        expense_date: '2026-06-06',
        description: 'Wrong duplicate bill'
      },
      actor
    );
    const ledgerAfterCreate = await getLedger(partnershipId, { farmId });
    expect(ledgerAfterCreate.balance_paise).toBe(900_000);

    // Voiding restores exact pre-entry balance and writes audit row with actor + reason
    const voidReason = 'Duplicate vendor invoice';
    const voided = await voidExpense(tempExp.expense.id, voidReason, actor);
    expect(voided.status).toBe('void');

    const ledgerAfterVoid = await getLedger(partnershipId, { farmId });
    expect(ledgerAfterVoid.balance_paise).toBe(preBalance);

    const voidAudit = await AuditLog.findOne({
      farm_id: farmId,
      action: 'VOID_EXPENSE',
      entity_id: tempExp.expense.id
    })
      .sort({ created_at: -1 })
      .lean();
    expect(voidAudit).toBeTruthy();
    expect(voidAudit?.user_id?.toString()).toBe(ownerId);
    expect((voidAudit?.after as { void_reason?: string } | null)?.void_reason).toBe(voidReason);

    // Voiding the same entry twice must fail with ALREADY_VOID (409)
    await expect(voidExpense(tempExp.expense.id, 'Second void attempt', actor)).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_VOID'
    });

    // Settling the cycle rejects voiding any entry inside it
    await CropCycle.updateOne({ _id: cycleId }, { $set: { status: 'settled' } });
    await expect(voidExpense(baseExp.expense.id, 'Attempt after settle', actor)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CYCLE_SETTLED'
    });
  });

  it('voidFinancialRecord & deactivateRecord mark status/is_active, reject repeat calls, and audit actor and reason', async () => {
    const req = makeVoidReq({ farmId, userId: ownerId, role: 'owner' });
    const payment = await WorkerPayment.create({
      farm_id: farmId,
      worker_id: workerId,
      type: 'advance',
      amount_paise: 50_000,
      mode: 'cash',
      payment_date: new Date('2026-06-10T00:00:00Z'),
      paid_by_user_id: ownerId,
      status: 'posted'
    });
    const payId = payment._id.toString();

    const voidedDoc = await voidFinancialRecord(WorkerPayment, 'worker_payment', payId, 'Entered in error', req);
    expect(voidedDoc.status).toBe('void');
    expect(voidedDoc.void_reason).toBe('Entered in error');

    const wpAudit = await AuditLog.findOne({
      farm_id: farmId,
      action: 'VOID_WORKER_PAYMENT',
      entity_id: payId
    })
      .sort({ created_at: -1 })
      .lean();
    expect(wpAudit?.user_id?.toString()).toBe(ownerId);
    expect((wpAudit?.after as { void_reason?: string } | null)?.void_reason).toBe('Entered in error');

    await expect(
      voidFinancialRecord(WorkerPayment, 'worker_payment', payId, 'Second void', req)
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_VOID'
    });

    const cat2 = await ExpenseCategory.create({
      farm_id: farmId,
      name: `DeactCat-${tag}`,
      group: 'other',
      default_bearer: 'farmer',
      default_farmer_pct: 100,
      default_partner_pct: 0,
      is_active: true
    });
    const deactivated = await deactivateRecord(
      ExpenseCategory,
      'expense_category',
      cat2._id.toString(),
      'Retired category',
      req
    );
    expect(deactivated.is_active).toBe(false);
    await expect(
      deactivateRecord(ExpenseCategory, 'expense_category', cat2._id.toString(), 'Again', req)
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_INACTIVE'
    });
  });

  it('rolls back voidFinancialRecord and voidExpense when an error is thrown mid-void, leaving ledger balance and DB unchanged', async () => {
    const req = makeVoidReq({ farmId, userId: ownerId, role: 'owner' });

    // 1) Atomic rollback inside voidFinancialRecord itself
    const pay = await WorkerPayment.create({
      farm_id: farmId,
      worker_id: workerId,
      type: 'advance',
      amount_paise: 75_000,
      mode: 'cash',
      payment_date: new Date('2026-06-11T00:00:00Z'),
      paid_by_user_id: ownerId,
      status: 'posted'
    });
    const payId = pay._id.toString();

    await expect(
      voidFinancialRecord(WorkerPayment, 'worker_payment', payId, 'Rollback check', req, {
        onAfterMark: async () => {
          throw new Error('Simulated mid-void hook failure');
        }
      })
    ).rejects.toThrow('Simulated mid-void hook failure');

    const persistedPay = await WorkerPayment.findById(payId).lean();
    expect(persistedPay?.status).toBe('posted');
    expect(persistedPay?.void_reason ?? '').toBe('');
    const voidPayAuditCount = await AuditLog.countDocuments({
      farm_id: farmId,
      action: 'VOID_WORKER_PAYMENT',
      entity_id: payId
    });
    expect(voidPayAuditCount).toBe(0);

    // 2) Atomic rollback on expense void + PartnerLedger reversal: reopen cycle cleanly and post expense
    await CropCycle.updateOne({ _id: cycleId }, { $set: { status: 'active' } });
    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const createdExp = await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 400_000,
        paid_by_user_id: partnerId,
        expense_date: '2026-06-12',
        description: 'Atomic rollback test expense'
      },
      actor
    );
    const expId = createdExp.expense.id;

    const ledgerBefore = await getLedger(partnershipId, { farmId });
    const balanceBefore = ledgerBefore.balance_paise;
    const ledgerCountBefore = await PartnerLedger.countDocuments({ partnership_id: partnershipId });
    const auditCountBefore = await AuditLog.countDocuments({
      farm_id: farmId,
      action: 'VOID_EXPENSE',
      entity_id: expId
    });

    const createSpy = vi
      .spyOn(PartnerLedger, 'create')
      .mockRejectedValueOnce(new Error('Simulated ledger reversal failure'));

    try {
      await expect(voidExpense(expId, 'Should roll back cleanly', actor)).rejects.toThrow(
        'Simulated ledger reversal failure'
      );
    } finally {
      createSpy.mockRestore();
    }

    const [expAfter, ledgerAfter, ledgerCountAfter, auditCountAfter] = await Promise.all([
      Expense.findById(expId).lean(),
      getLedger(partnershipId, { farmId }),
      PartnerLedger.countDocuments({ partnership_id: partnershipId }),
      AuditLog.countDocuments({
        farm_id: farmId,
        action: 'VOID_EXPENSE',
        entity_id: expId
      })
    ]);

    expect(expAfter?.status).toBe('posted');
    expect(expAfter?.void_reason ?? '').toBe('');
    expect(ledgerAfter.balance_paise).toBe(balanceBefore);
    expect(ledgerCountAfter).toBe(ledgerCountBefore);
    expect(auditCountAfter).toBe(auditCountBefore);
  });
});
