import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import { getAuthContext } from './auth.service.js';
import type { ServiceActor } from './expense.service.js';
import {
  approve,
  createRequest,
  expireStaleRequests,
  reject,
  submitPartnerWrite,
  withdraw
} from './request.service.js';

describe('change requests, approvals & partner direct writes (real test DB)', () => {
  const tag = `req-test-${Date.now()}`;
  let farmId = '';
  let ownerId = '';
  let partnerId = '';
  let otherPartnerId = '';
  let activeCycleId = '';
  let autoCycleId = '';
  let settledCycleId = '';
  let categoryId = '';
  let partnerActor: ServiceActor;
  let ownerActor: ServiceActor;

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({ name: `Req Farm ${tag}` });
    farmId = farm._id.toString();

    const suffix = Date.now().toString().slice(-5);
    const [owner, partner, otherPartner] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Owner Farmer',
        phone: `91700${suffix}`,
        role: 'owner'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Partner One',
        phone: `92700${suffix}`,
        role: 'partner'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Partner Two',
        phone: `93700${suffix}`,
        role: 'partner'
      })
    ]);

    ownerId = owner._id.toString();
    partnerId = partner._id.toString();
    otherPartnerId = otherPartner._id.toString();
    farm.set('owner_user_id', owner._id);
    await farm.save();

    partnerActor = { farmId, userId: partnerId, role: 'partner' };
    ownerActor = { farmId, userId: ownerId, role: 'owner' };

    const [crop, plot, category] = await Promise.all([
      Crop.create({
        name: `Onion-${tag}`,
        names: { en: 'Onion', mr: 'कांदा', hi: 'प्याज' },
        default_mode: 'batch',
        sale_unit: 'kg'
      }),
      Plot.create({ farm_id: farm._id, name: `Plot ${tag}`, area: 15 }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Fertiliser ${tag}`,
        names: { en: 'Fertiliser', mr: 'खते', hi: 'खाद' },
        group: 'nutrition',
        default_bearer: 'both',
        default_farmer_pct: 50,
        default_partner_pct: 50
      })
    ]);
    categoryId = category._id.toString();

    const start = new Date('2026-06-01T00:00:00.000Z');
    const [activeCycle, autoCycle, settledCycle] = await Promise.all([
      CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: crop.name,
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
        status: 'active',
        has_partnership: true
      }),
      CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: `${crop.name} Auto`,
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
        status: 'active',
        has_partnership: true
      }),
      CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: `${crop.name} Settled`,
        mode: 'batch',
        planting_date: start,
        expected_harvest_date: new Date('2026-10-01T00:00:00.000Z'),
        status: 'active',
        has_partnership: true
      })
    ]);

    activeCycleId = activeCycle._id.toString();
    autoCycleId = autoCycle._id.toString();
    settledCycleId = settledCycle._id.toString();

    const [pActive, pAuto, pSettled] = await Promise.all([
      Partnership.create({
        farm_id: farm._id,
        cycle_id: activeCycle._id,
        partner_user_id: partner._id,
        partner_name: partner.name,
        revenue_share_pct: 50,
        approval_required: true,
        start_date: start
      }),
      Partnership.create({
        farm_id: farm._id,
        cycle_id: autoCycle._id,
        partner_user_id: partner._id,
        partner_name: partner.name,
        revenue_share_pct: 50,
        approval_required: false,
        start_date: start
      }),
      Partnership.create({
        farm_id: farm._id,
        cycle_id: settledCycle._id,
        partner_user_id: partner._id,
        partner_name: partner.name,
        revenue_share_pct: 50,
        approval_required: true,
        start_date: start
      })
    ]);

    await SplitRule.create([
      {
        farm_id: farm._id,
        partnership_id: pActive._id,
        category_id: category._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: start,
        reason: 'initial'
      },
      {
        farm_id: farm._id,
        partnership_id: pAuto._id,
        category_id: category._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: start,
        reason: 'initial'
      },
      {
        farm_id: farm._id,
        partnership_id: pSettled._id,
        category_id: category._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: start,
        reason: 'initial'
      }
    ]);
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        Notification.deleteMany({ farm_id: farmId }),
        ChangeRequest.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        SplitRule.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteMany({ _id: farmId }),
        Crop.deleteMany({ name: `Onion-${tag}` })
      ]);
    }
    await mongoose.disconnect();
  });

  it('validates payload on createRequest, stores pending request, notifies owner, and prevents self-approval', async () => {
    await expect(
      createRequest(partnerActor, 'expense', 'create', {
        cycle_id: activeCycleId,
        category_id: categoryId,
        amount_paise: -500,
        expense_date: '2026-06-15'
      })
    ).rejects.toThrow();

    const createdReq = await createRequest(partnerActor, 'expense', 'create', {
      cycle_id: activeCycleId,
      category_id: categoryId,
      description: 'DAP Bags',
      amount_paise: 100_000,
      paid_by_user_id: partnerId,
      expense_date: '2026-06-15'
    });

    expect(createdReq.status).toBe('pending');
    expect(createdReq.applied_at).toBeNull();

    const ownerNotif = await Notification.findOne({
      farm_id: farmId,
      user_id: ownerId,
      type: 'change_request_created'
    }).lean();
    expect(ownerNotif).toBeTruthy();

    await expect(approve(createdReq.id, partnerActor)).rejects.toThrow(/cannot approve/i);

    const ownerContext = await getAuthContext(ownerId);
    const partnerContext = await getAuthContext(partnerId);
    expect(ownerContext.pending_requests_count).toBeGreaterThanOrEqual(1);
    expect(partnerContext.pending_requests_count).toBeGreaterThanOrEqual(1);

    const approved = await approve(createdReq.id, ownerActor);
    expect(approved.request.status).toBe('approved');
    expect(approved.request.applied_at).toBeTruthy();

    const expenseDoc = await Expense.findOne({
      farm_id: farmId,
      cycle_id: activeCycleId,
      description: 'DAP Bags'
    }).lean();
    expect(expenseDoc?.amount_paise).toBe(100_000);

    const ledgerLines = await PartnerLedger.find({
      farm_id: farmId,
      ref_type: 'expense',
      ref_id: expenseDoc?._id
    }).lean();
    expect(ledgerLines.length).toBe(2);

    const partnerNotif = await Notification.findOne({
      farm_id: farmId,
      user_id: partnerId,
      type: 'change_request_approved'
    }).lean();
    expect(partnerNotif).toBeTruthy();
  });

  it('blocks approving a request once its cycle is settled', async () => {
    const reqDoc = await createRequest(partnerActor, 'expense', 'create', {
      cycle_id: settledCycleId,
      category_id: categoryId,
      description: 'Late expense',
      amount_paise: 20_000,
      paid_by_user_id: partnerId,
      expense_date: '2026-06-16'
    });

    await CropCycle.updateOne({ _id: settledCycleId }, { $set: { status: 'settled' } });

    await expect(approve(reqDoc.id, ownerActor)).rejects.toThrow(/settled/i);

    const stillPending = await ChangeRequest.findById(reqDoc.id).lean();
    expect(stillPending?.status).toBe('pending');
  });

  it('supports reject with note and requester-only withdraw', async () => {
    const req1 = await createRequest(partnerActor, 'expense', 'create', {
      cycle_id: activeCycleId,
      category_id: categoryId,
      description: 'To reject',
      amount_paise: 10_000,
      paid_by_user_id: partnerId,
      expense_date: '2026-06-17'
    });

    const rejected = await reject(req1.id, ownerActor, 'Wrong bill amount');
    expect(rejected.status).toBe('rejected');
    expect(rejected.decision_note).toBe('Wrong bill amount');

    const req2 = await createRequest(partnerActor, 'expense', 'create', {
      cycle_id: activeCycleId,
      category_id: categoryId,
      description: 'To withdraw',
      amount_paise: 15_000,
      paid_by_user_id: partnerId,
      expense_date: '2026-06-18'
    });

    await expect(
      withdraw(req2.id, { farmId, userId: otherPartnerId, role: 'partner' })
    ).rejects.toThrow(/Only the requester/i);

    const withdrawn = await withdraw(req2.id, partnerActor);
    expect(withdrawn.status).toBe('withdrawn');
  });

  it('expires pending requests older than 7 days', async () => {
    const oldReq = await createRequest(partnerActor, 'expense', 'create', {
      cycle_id: activeCycleId,
      category_id: categoryId,
      description: 'Old pending',
      amount_paise: 5_000,
      paid_by_user_id: partnerId,
      expense_date: '2026-06-10'
    });

    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await ChangeRequest.updateOne(
      { _id: oldReq.id },
      { $set: { requested_at: eightDaysAgo } }
    );

    const result = await expireStaleRequests();
    expect(result.expired_count).toBeGreaterThanOrEqual(1);

    const reloaded = await ChangeRequest.findById(oldReq.id).lean();
    expect(reloaded?.status).toBe('expired');
  });

  it('posts directly with audit source=partner when approval_required is false', async () => {
    const outcome = await submitPartnerWrite(partnerActor, 'expense', 'create', {
      cycle_id: autoCycleId,
      category_id: categoryId,
      description: 'Direct partner spray',
      amount_paise: 40_000,
      paid_by_user_id: partnerId,
      expense_date: '2026-06-20'
    });

    expect(outcome.mode).toBe('applied');
    expect(outcome.request).toBeNull();

    const expense = await Expense.findOne({
      farm_id: farmId,
      cycle_id: autoCycleId,
      description: 'Direct partner spray'
    }).lean();
    expect(expense?.amount_paise).toBe(40_000);

    const audit = await AuditLog.findOne({
      farm_id: farmId,
      entity: 'expenses',
      entity_id: expense?._id.toString(),
      source: 'partner'
    }).lean();
    expect(audit).toBeTruthy();
  });
});
