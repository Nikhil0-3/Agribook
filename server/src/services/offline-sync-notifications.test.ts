import type http from 'node:http';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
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
import Sale from '../db/models/Sale.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import UserPlace from '../db/models/UserPlace.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { createApp } from '../index.js';
import { notifyOverdueReceivables } from '../jobs/overdueReceivables.job.js';
import { loginWithPin } from './auth.service.js';
import { createFarm } from './farm.service.js';
import { settlePartnership } from './ledger.service.js';
import {
  notify,
  resetWhatsAppProvider,
  sendMonthlyOwnerSummaries,
  setWhatsAppProvider,
  setWhatsAppRetryBaseMs,
  waitForWhatsAppQueue,
  type WhatsAppTemplatePayload
} from './notification.service.js';
import { recordWorkerPayment } from './worker-payment.service.js';

describe('offline idempotency, sync/state, notifications, and WhatsApp interface (real test DB)', () => {
  let server: http.Server;
  let baseUrl = '';
  let farmId = '';
  let ownerId = '';
  let partnerId = '';
  let workerId = '';
  let ownerToken = '';
  let partnerToken = '';
  let plotId = '';
  let cycleId = '';
  let partnershipId = '';
  let seedsCatId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);
    const app = createApp();
    server = app.listen(0);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    const suffix = Date.now().toString().slice(-6);
    const created = await createFarm({
      farmName: `Offline Sync Farm ${suffix}`,
      ownerName: 'Sync Owner',
      ownerPhone: `9411${suffix}`,
      district: 'Pune',
      language: 'en',
      plan: 'pro',
      pin: '1234'
    });
    farmId = created.farm.id;
    ownerId = created.owner.id;

    const [partner, worker] = await Promise.all([
      User.create({
        farm_id: farmId,
        name: 'Sync Partner',
        phone: `9422${suffix}`,
        role: 'partner'
      }),
      User.create({
        farm_id: farmId,
        name: 'Sync Worker',
        phone: `9433${suffix}`,
        role: 'worker',
        wage_type: 'daily',
        daily_rate_paise: 50_000
      })
    ]);
    partnerId = partner._id.toString();
    workerId = worker._id.toString();

    const bcrypt = (await import('bcryptjs')).default;
    const pinHash = await bcrypt.hash('1234', 10);
    await User.updateOne({ _id: partnerId }, { $set: { pin_hash: pinHash } });

    const createdSlug = (created.farm as { slug?: string }).slug ?? '';
    const ownerSession = await loginWithPin(`9411${suffix}`, '1234', createdSlug);
    ownerToken = ownerSession.token;
    const partnerSession = await loginWithPin(`9422${suffix}`, '1234', createdSlug);
    partnerToken = partnerSession.token;

    const cat = await ExpenseCategory.findOne({ farm_id: farmId }).lean();
    seedsCatId = cat!._id.toString();

    const crop = await Crop.findOne({}).lean();
    const plot = await Plot.create({ farm_id: farmId, name: 'Sync Plot', area: 20 });
    plotId = plot._id.toString();

    const plantingDate = new Date('2026-06-01T00:00:00.000Z');
    const cycle = await CropCycle.create({
      farm_id: farmId,
      plot_id: plot._id,
      crop_id: crop?._id ?? null,
      crop_name: 'Tomato',
      season_label: 'kharif2026',
      planting_date: plantingDate,
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      status: 'active',
      has_partnership: true
    });
    cycleId = cycle._id.toString();

    const partnership = await Partnership.create({
      farm_id: farmId,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Sync Partner',
      revenue_share_pct: 50,
      start_date: plantingDate,
      status: 'active'
    });
    partnershipId = partnership._id.toString();

    await SplitRule.create({
      farm_id: farmId,
      partnership_id: partnership._id,
      category_id: seedsCatId,
      bearer: 'both',
      farmer_pct: 50,
      partner_pct: 50,
      effective_from: plantingDate
    });
  });

  afterAll(async () => {
    resetWhatsAppProvider();
    if (farmId) {
      await Promise.all([
        Notification.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        WorkerPayment.deleteMany({ farm_id: farmId }),
        SplitRule.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        UserPlace.deleteMany({ user_id: ownerId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  });

  it('returns 201 on first create and 200 with identical expense + single ledger entry on client_uuid retry', async () => {
    const clientUuid = `exp-idem-${Date.now()}`;
    const payload = {
      client_uuid: clientUuid,
      cycle_id: cycleId,
      plot_id: plotId,
      category_id: seedsCatId,
      amount_paise: 400_000,
      paid_by_user_id: ownerId,
      expense_date: '2026-07-01',
      description: 'Idempotent seeds purchase'
    };

    const firstRes = await fetch(`${baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify(payload)
    });
    expect(firstRes.status).toBe(201);
    const firstJson = (await firstRes.json()) as { data: { id: string } };

    const secondRes = await fetch(`${baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`
      },
      body: JSON.stringify(payload)
    });
    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as { data: { id: string } };

    expect(secondJson.data.id).toBe(firstJson.data.id);
    const ledgerCount = await PartnerLedger.countDocuments({
      farm_id: farmId,
      ref_id: firstJson.data.id
    });
    expect(ledgerCount).toBe(1);
  });

  it('returns delta change counts from GET /sync/state?since=', async () => {
    const beforeTs = new Date(Date.now() - 60_000).toISOString();
    const res1 = await fetch(`${baseUrl}/sync/state?since=${encodeURIComponent(beforeTs)}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(res1.status).toBe(200);
    const json1 = (await res1.json()) as {
      data: { server_time: string; counts: { expenses: number; cycles: number }; total_changed: number };
    };
    expect(json1.data.counts.expenses).toBeGreaterThanOrEqual(1);
    expect(json1.data.counts.cycles).toBeGreaterThanOrEqual(1);

    // Future timestamp returns 0 changed records
    const futureTs = new Date(Date.now() + 60_000).toISOString();
    const res2 = await fetch(`${baseUrl}/sync/state?since=${encodeURIComponent(futureTs)}`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const json2 = (await res2.json()) as { data: { total_changed: number } };
    expect(json2.data.total_changed).toBe(0);
  });

  it('dispatches notifications to DB & WhatsApp interface, logs skipped when no key, and retries twice with backoff', async () => {
    setWhatsAppRetryBaseMs(5);

    // 1. With no provider key (NoOp), settlement succeeds and WhatsApp dispatch is logged + skipped
    resetWhatsAppProvider();
    await settlePartnership(
      partnershipId,
      { amountPaise: 0, mode: 'cash', date: '2026-07-04', note: 'Pre-check no key' },
      { farmId, userId: ownerId }
    );
    const skippedNotif = await Notification.findOne({
      user_id: partnerId,
      type: 'settlement_ready'
    })
      .sort({ created_at: -1 })
      .lean();
    expect(skippedNotif).not.toBeNull();
    expect(skippedNotif?.whatsapp_status).toBe('skipped');

    // Reopen partnership status cleanly for subsequent test assertion
    await Partnership.updateOne({ _id: partnershipId }, { $set: { settled_at: null } });

    // 2. Retry twice with backoff before succeeding and recording provider message ID
    const sentTemplates: WhatsAppTemplatePayload[] = [];
    let failCount = 0;
    setWhatsAppProvider({
      name: 'gupshup',
      async sendTemplate(payload) {
        if (failCount < 2) {
          failCount += 1;
          throw new Error(`Transient 503 attempt ${failCount}`);
        }
        sentTemplates.push(payload);
        return { queued: true, messageId: `msg-gupshup-${sentTemplates.length}` };
      }
    });

    const retriedNotif = await notify(ownerId, {
      farmId,
      type: 'monthly_summary',
      title: 'Monthly summary ready',
      body: 'Template check',
      link: '/'
    });
    await waitForWhatsAppQueue();

    const reloadedRetried = await Notification.findById(retriedNotif.id).lean();
    expect(reloadedRetried?.whatsapp_status).toBe('sent');
    expect(reloadedRetried?.whatsapp_attempts).toBe(3);
    expect(reloadedRetried?.whatsapp_message_id).toBe('msg-gupshup-1');
    expect(reloadedRetried?.whatsapp_template).toBe('monthly_summary');
    expect(sentTemplates).toHaveLength(1);

    // 3. Switch to clean immediate mock and test wage_paid + settlement_ready + monthly_summary
    setWhatsAppProvider({
      name: 'msg91',
      async sendTemplate(payload) {
        sentTemplates.push(payload);
        return { queued: true, messageId: `wa-${sentTemplates.length}` };
      }
    });

    // Worker payment notification
    await recordWorkerPayment(
      {
        worker_id: workerId,
        type: 'advance',
        amount_paise: 50_000,
        mode: 'cash',
        payment_date: '2026-07-02'
      },
      { farmId, userId: ownerId, role: 'owner' }
    );
    await waitForWhatsAppQueue();
    const workerNotif = await Notification.findOne({
      user_id: workerId,
      type: 'wage_payment_recorded'
    }).lean();
    expect(workerNotif).not.toBeNull();
    expect(workerNotif?.whatsapp_template).toBe('wage_paid');
    expect(workerNotif?.whatsapp_status).toBe('sent');
    expect(workerNotif?.whatsapp_message_id).toMatch(/^wa-/);

    // Settlement ready notification to partner
    await settlePartnership(
      partnershipId,
      { amountPaise: 0, mode: 'cash', date: '2026-07-05', note: 'Settled' },
      { farmId, userId: ownerId }
    );
    await waitForWhatsAppQueue();
    const settleNotif = await Notification.findOne({
      user_id: partnerId,
      type: 'settlement_ready'
    })
      .sort({ created_at: -1 })
      .lean();
    expect(settleNotif).not.toBeNull();
    expect(settleNotif?.whatsapp_template).toBe('settlement_ready');
    expect(settleNotif?.whatsapp_status).toBe('sent');

    // Monthly summary job dispatch
    const monthlyRes = await sendMonthlyOwnerSummaries('2026-07');
    await waitForWhatsAppQueue();
    expect(monthlyRes.farms_notified).toBeGreaterThanOrEqual(1);
    resetWhatsAppProvider();

    // Partner reads notifications via HTTP and marks read
    const pNotifRes = await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    expect(pNotifRes.status).toBe(200);
    const pNotifJson = (await pNotifRes.json()) as {
      data: { items: Array<{ id: string }>; unread_count: number };
    };
    expect(pNotifJson.data.unread_count).toBeGreaterThanOrEqual(1);

    const markAllRes = await fetch(`${baseUrl}/notifications/read-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    expect(markAllRes.status).toBe(200);
    const markAllJson = (await markAllRes.json()) as { data: { unread_count: number } };
    expect(markAllJson.data.unread_count).toBe(0);

    // Overdue receivable 15+ days triggers notification once
    await Sale.create({
      farm_id: farmId,
      cycle_id: cycleId,
      sale_date: new Date('2026-06-01T00:00:00.000Z'),
      buyer_name: 'Delayed Buyer',
      quantity: 100,
      unit: 'kg',
      rate_paise: 5000,
      gross_paise: 500_000,
      deductions_total_paise: 0,
      net_paise: 500_000,
      payment_status: 'unpaid',
      status: 'posted'
    });

    const overdueRes1 = await notifyOverdueReceivables(new Date('2026-06-25T00:00:00.000Z'));
    expect(overdueRes1.notified_count).toBeGreaterThanOrEqual(1);

    const overdueNotif = await Notification.findOne({
      user_id: ownerId,
      type: 'receivable_overdue_15d'
    }).lean();
    expect(overdueNotif).not.toBeNull();
  });
});
