import type http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../config/env.js';
import Attendance from '../db/models/Attendance.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import SprayLog from '../db/models/SprayLog.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { createApp } from '../index.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';

function parseZipFilenames(zipBuf: Buffer): string[] {
  const names: string[] = [];
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    names.push(zipBuf.subarray(nameStart, nameStart + nameLen).toString('utf8'));
    offset = nameStart + nameLen + extraLen + compSize;
  }
  return names;
}

describe('owner-only farm data export ZIP', () => {
  let server: http.Server;
  let baseUrl = '';
  let farmId = '';
  let ownerId = '';
  let partnerId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const suffix = Date.now().toString();
    const farm = await Farm.create({ name: `Export Farm ${suffix}`, slug: `export-${suffix}`, plan: 'starter' });
    farmId = farm._id.toString();

    const [owner, partner, worker, cat, plot] = await Promise.all([
      User.create({ farm_id: farm._id, name: 'Export Owner', phone: `9555${suffix.slice(-6)}`, role: 'owner' }),
      User.create({ farm_id: farm._id, name: 'Export Partner', phone: `9666${suffix.slice(-6)}`, role: 'partner' }),
      User.create({ farm_id: farm._id, name: 'Export Worker', phone: `9777${suffix.slice(-6)}`, role: 'worker' }),
      ExpenseCategory.create({ farm_id: farm._id, name: 'Seeds', group: 'seeds' }),
      Plot.create({ farm_id: farm._id, name: 'Plot 1', area: 2 })
    ]);
    ownerId = owner._id.toString();
    partnerId = partner._id.toString();

    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      expected_harvest_date: new Date('2026-12-30T00:00:00.000Z')
    });
    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Export Partner',
      revenue_share_pct: 50
    });

    await Promise.all([
      Expense.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        category_id: cat._id,
        amount_paise: 100_000,
        paid_by_user_id: owner._id,
        expense_date: new Date('2026-12-01T00:00:00.000Z')
      }),
      Sale.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        sale_date: new Date('2026-12-05T00:00:00.000Z'),
        buyer_name: 'APMC Buyer',
        quantity: 100,
        gross_paise: 300_000,
        net_paise: 300_000
      }),
      Attendance.create({
        farm_id: farm._id,
        worker_id: worker._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        work_date: new Date('2026-12-02T00:00:00.000Z'),
        wage_type: 'daily',
        wage_paise: 40_000
      }),
      WorkerPayment.create({
        farm_id: farm._id,
        worker_id: worker._id,
        type: 'advance',
        amount_paise: 20_000,
        payment_date: new Date('2026-12-03T00:00:00.000Z'),
        paid_by_user_id: owner._id
      }),
      PartnerLedger.create({
        farm_id: farm._id,
        partnership_id: partnership._id,
        cycle_id: cycle._id,
        entry_date: new Date('2026-12-01T00:00:00.000Z'),
        type: 'expense_share',
        debit_paise: 50_000,
        credit_paise: 0
      }),
      SprayLog.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        applied_on: new Date('2026-12-01T00:00:00.000Z'),
        chemical_name: 'Mancozeb',
        phi_days: 7,
        safe_harvest_date: new Date('2026-12-08T00:00:00.000Z')
      })
    ]);
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        SprayLog.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        WorkerPayment.deleteMany({ farm_id: farmId }),
        Attendance.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('allows owner to export JSON and CSV zips, rejects non-owners, and records export audit counts', async () => {
    const ownerToken = jwt.sign(
      { id: ownerId, phone: '9555000001', role: 'owner' },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const partnerToken = jwt.sign(
      { id: partnerId, phone: '9666000001', role: 'partner' },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const partnerRes = await fetch(`${baseUrl}/farms/current/export?format=json`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    expect(partnerRes.status).toBe(403);

    const jsonRes = await fetch(`${baseUrl}/farms/current/export?format=json`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('content-type')).toContain('application/zip');
    const jsonZip = Buffer.from(await jsonRes.arrayBuffer());
    expect(jsonZip.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(parseZipFilenames(jsonZip)).toEqual([
      'expenses.json',
      'sales.json',
      'attendance.json',
      'worker_payments.json',
      'ledger_entries.json',
      'sprays.json',
      'cycles.json',
      'audit.json'
    ]);

    const csvRes = await fetch(`${baseUrl}/farms/current/export?format=csv`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(csvRes.status).toBe(200);
    const csvZip = Buffer.from(await csvRes.arrayBuffer());
    expect(parseZipFilenames(csvZip)).toEqual([
      'expenses.csv',
      'sales.csv',
      'attendance.csv',
      'worker_payments.csv',
      'ledger_entries.csv',
      'sprays.csv',
      'cycles.csv',
      'audit.json'
    ]);

    const audit = await AuditLog.findOne({ farm_id: farmId, action: 'EXPORT_FARM_DATA' })
      .sort({ created_at: -1 })
      .lean();
    expect(audit).toBeTruthy();
    expect(audit?.after).toMatchObject({
      format: 'csv',
      total_records: 8,
      counts: {
        expenses: 1,
        sales: 1,
        attendance: 1,
        worker_payments: 1,
        ledger_entries: 1,
        sprays: 1,
        cycles: 1,
        audit: 1
      }
    });
  });
});
