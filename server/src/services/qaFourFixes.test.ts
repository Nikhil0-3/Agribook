import type http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import StatementVerification from '../db/models/StatementVerification.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { createApp } from '../index.js';

describe('QA verification: public verify, partner worker-advance isolation, duplicate expense warning', () => {
  const tag = Date.now().toString();
  let server: http.Server;
  let baseUrl = '';
  let farmId = '';
  let ownerId = '';
  let workerId = '';
  let advanceId = '';
  let cycleId = '';
  let categoryId = '';
  const validHash = `a${'b123'.repeat(15)}abc`.slice(0, 64);

  beforeAll(async () => {
    const dbCfg = getTestDbConfig();
    assertTestDbName(dbCfg.dbName);
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(dbCfg.uri, { dbName: dbCfg.dbName });
    }

    const pinHash = await bcrypt.hash('4829', 10);
    const farm = await Farm.create({
      name: `QA Guard Farm ${tag}`,
      slug: `qa-guard-${tag}`,
      plan: 'pro',
      area_unit: 'acre',
      village: 'Narayangaon',
      district: 'Pune',
      language: 'en'
    });
    farmId = farm._id.toString();

    const ownerPhone = `9751${tag.slice(-6)}`;
    const partnerPhone = `9752${tag.slice(-6)}`;
    const workerPhone = `9753${tag.slice(-6)}`;

    const [owner, partner, worker] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'QA Owner',
        phone: ownerPhone,
        role: 'owner',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farm._id,
        name: 'QA Partner',
        phone: partnerPhone,
        role: 'partner',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farm._id,
        name: 'Ganesh Worker',
        phone: workerPhone,
        role: 'worker',
        pin_hash: pinHash,
        is_active: true
      })
    ]);
    ownerId = owner._id.toString();
    workerId = worker._id.toString();

    const [plot, cat] = await Promise.all([
      Plot.create({ farm_id: farm._id, name: 'East Plot', area: 2, area_unit: 'acre' }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: 'Fertilizer',
        names: { en: 'Fertilizer', mr: 'खते', hi: 'उर्वरक' },
        group: 'nutrition',
        is_active: true
      })
    ]);
    categoryId = cat._id.toString();

    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'Kharif 2026',
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      has_partnership: true,
      status: 'active'
    });
    cycleId = cycle._id.toString();

    await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'QA Partner',
      revenue_share_pct: 50,
      status: 'active'
    });

    const [advance] = await Promise.all([
      WorkerPayment.create({
        farm_id: farm._id,
        worker_id: worker._id,
        type: 'advance',
        amount_paise: 250_000,
        mode: 'cash',
        payment_date: new Date('2026-08-01T00:00:00.000Z'),
        notes: 'Private worker advance',
        paid_by_user_id: owner._id,
        client_uuid: `qa-adv-${tag}`
      }),
      Expense.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        category_id: cat._id,
        amount_paise: 150_000,
        paid_by_user_id: owner._id,
        expense_date: new Date('2026-08-10T00:00:00.000Z'),
        description: 'Basal urea bags',
        status: 'posted',
        client_uuid: `qa-exp-${tag}`
      }),
      StatementVerification.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        report_type: 'bank_income',
        head_hash: validHash,
        farm_name: farm.name,
        crop_name: 'Tomato',
        entry_count: 1,
        issued_at: new Date()
      })
    ]);
    advanceId = advance._id.toString();

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}/api/v1`;
        resolve(s);
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const oid = new mongoose.Types.ObjectId(farmId);
    await Promise.all([
      StatementVerification.deleteMany({ farm_id: oid }),
      WorkerPayment.deleteMany({ farm_id: oid }),
      Expense.deleteMany({ farm_id: oid }),
      Partnership.deleteMany({ farm_id: oid }),
      CropCycle.deleteMany({ farm_id: oid }),
      ExpenseCategory.deleteMany({ farm_id: oid }),
      Plot.deleteMany({ farm_id: oid }),
      User.deleteMany({ farm_id: oid }),
      Farm.deleteMany({ _id: oid })
    ]);
  });

  async function login(phone: string): Promise<string> {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, pin: '4829' })
    });
    return ((await res.json()) as { data: { token: string } }).data.token;
  }

  it('serves /verify/:hash and /reports/verify/:hash while logged out (200 valid, 404 bad)', async () => {
    for (const path of [`/verify/${validHash}`, `/reports/verify/${validHash}`]) {
      const okRes = await fetch(`${baseUrl}${path}`);
      expect(okRes.status).toBe(200);
      const okJson = (await okRes.json()) as {
        data: { verified: boolean; status: string; farm_name: string };
      };
      expect(okJson.data.verified).toBe(true);
      expect(okJson.data.status).toBe('Statement verified');
      expect(okJson.data.farm_name).toBe(`QA Guard Farm ${tag}`);
    }

    for (const badPath of [`/verify/${'0'.repeat(64)}`, `/reports/verify/${'0'.repeat(64)}`]) {
      const badRes = await fetch(`${baseUrl}${badPath}`);
      expect(badRes.status).toBe(404);
      const badJson = (await badRes.json()) as { error: { code: string; message: string } };
      expect(badJson.error.code).toBe('VERIFICATION_NOT_FOUND');
      expect(badJson.error.message).toContain('not found');
    }
  });

  it('allows partner to read crop expenses while blocking worker advances and payments with 403', async () => {
    const partnerToken = await login(`9752${tag.slice(-6)}`);

    const expRes = await fetch(`${baseUrl}/expenses`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    expect(expRes.status).toBe(200);
    const expJson = (await expRes.json()) as { data: Array<{ description: string }> };
    expect(expJson.data.some((e) => e.description === 'Basal urea bags')).toBe(true);

    const blockedEndpoints = [
      '/payments?type=advance',
      `/payments/${advanceId}`,
      '/workers',
      `/workers/${workerId}`,
      `/workers/${workerId}/ledger`,
      `/workers/${workerId}/statement`,
      `/reports/worker/${workerId}`
    ];
    for (const endpoint of blockedEndpoints) {
      const blocked = await fetch(`${baseUrl}${endpoint}`, {
        headers: { Authorization: `Bearer ${partnerToken}` }
      });
      expect(blocked.status).toBe(403);
    }
  });

  it('checks duplicates across amount, category, date and description without blocking identical second save', async () => {
    const ownerToken = await login(`9751${tag.slice(-6)}`);

    // Identical 4-tuple -> duplicate: true
    const matchRes = await fetch(
      `${baseUrl}/expenses/check-duplicate?cycle_id=${cycleId}&category_id=${categoryId}&amount_paise=150000&expense_date=2026-08-10&description=${encodeURIComponent('Basal urea bags')}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(matchRes.status).toBe(200);
    const matchJson = (await matchRes.json()) as { data: { duplicate: boolean; matches: Array<{ id: string }> } };
    expect(matchJson.data.duplicate).toBe(true);
    expect(matchJson.data.matches).toHaveLength(1);

    // Different description -> duplicate: false
    const diffDescRes = await fetch(
      `${baseUrl}/expenses/check-duplicate?cycle_id=${cycleId}&category_id=${categoryId}&amount_paise=150000&expense_date=2026-08-10&description=${encodeURIComponent('Drip tubing')}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } }
    );
    expect(diffDescRes.status).toBe(200);
    const diffDescJson = (await diffDescRes.json()) as { data: { duplicate: boolean } };
    expect(diffDescJson.data.duplicate).toBe(false);

    // Saving identical expense still succeeds (201) and surfaces duplicate_warning
    const saveRes = await fetch(`${baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        client_uuid: `qa-dup-save-${tag}`,
        cycle_id: cycleId,
        category_id: categoryId,
        amount_paise: 150_000,
        paid_by_user_id: ownerId,
        paid_from: 'cash',
        expense_date: '2026-08-10',
        description: 'Basal urea bags'
      })
    });
    expect(saveRes.status).toBe(201);
    const saveJson = (await saveRes.json()) as {
      data: { id: string; duplicate_warning?: { count: number; message: string } };
    };
    expect(saveJson.data.duplicate_warning?.count).toBe(1);
    expect(saveJson.data.duplicate_warning?.message).toContain('Possible duplicate');
    expect(await Expense.countDocuments({ farm_id: farmId, amount_paise: 150_000 })).toBe(2);
  });
});
