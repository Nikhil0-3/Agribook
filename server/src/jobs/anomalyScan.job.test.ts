import http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAnomaly from '../db/models/ExpenseAnomaly.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { createApp } from '../index.js';
import { isSupportedJob } from '../services/jobRun.service.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import {
  computeIqrPerAcreBounds,
  computeQuartile,
  evaluateIqrAnomaly,
  MIN_CLOSED_CYCLES_FOR_ANOMALY,
  runAnomalyScanJob
} from './anomalyScan.job.js';

describe('Expense anomaly detection (IQR math, nightly anomaly-scan job & dismissal)', () => {
  const tag = `anomaly-${Date.now()}`;
  let server: http.Server | null = null;
  let baseUrl = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected server port');
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await mongoose.disconnect();
  });

  it('registers anomaly-scan in SUPPORTED_JOBS and computes exact pure IQR bounds', () => {
    expect(MIN_CLOSED_CYCLES_FOR_ANOMALY).toBe(6);
    expect(isSupportedJob('anomaly-scan')).toBe(true);

    expect(computeQuartile([100, 200, 300, 400], 0.25)).toBe(175);
    expect(computeQuartile([100, 200, 300, 400], 0.75)).toBe(325);

    const bounds = computeIqrPerAcreBounds([
      190_000,
      200_000,
      205_000,
      210_000,
      215_000,
      220_000,
      225_000,
      240_000
    ]);
    expect(bounds.q1PerAcre).toBeGreaterThan(0);
    expect(bounds.q3PerAcre).toBeGreaterThan(bounds.q1PerAcre);

    // For a 2-acre cycle, normal amount stays unflagged, high and low outliers flag cleanly
    const normalEval = evaluateIqrAnomaly(430_000, 2, bounds);
    expect(normalEval.isAnomaly).toBe(false);

    const highEval = evaluateIqrAnomaly(1_200_000, 2, bounds);
    expect(highEval.isAnomaly).toBe(true);
    expect(highEval.direction).toBe('high');
    expect(highEval.reason).toContain('Q3 + 1.5 * IQR');

    const lowEval = evaluateIqrAnomaly(50_000, 2, bounds);
    expect(lowEval.isAnomaly).toBe(true);
    expect(lowEval.direction).toBe('low');
    expect(lowEval.reason).toContain('Q1 - 1.5 * IQR');
  });

  it('stays completely silent when fewer than 6 closed cycles exist (3 closed + open cycles)', async () => {
    const slug = `small-${tag}`;
    const farm = await Farm.create({
      name: `Small History Farm ${tag}`,
      slug,
      area_unit: 'acre',
      language: 'en'
    });
    const pinHash = await bcrypt.hash('4829', 4);
    const phone = `95100${Date.now().toString().slice(-5)}`;
    const owner = await User.create({
      farm_id: farm._id,
      name: 'Small Farm Owner',
      phone,
      pin_hash: pinHash,
      role: 'owner'
    });
    farm.set('owner_user_id', owner._id);
    await farm.save();

    const crop = await Crop.create({
      name: `Soybean-${tag}`,
      default_mode: 'batch',
      sale_unit: 'kg'
    });
    const category = await ExpenseCategory.create({
      farm_id: farm._id,
      name: `Seeds-${tag}`,
      group: 'seeds',
      default_bearer: 'farmer',
      default_farmer_pct: 100,
      default_partner_pct: 0
    });
    const plot = await Plot.create({
      farm_id: farm._id,
      name: 'Plot Small',
      area: 1,
      area_unit: 'acre'
    });

    // 3 closed cycles + 3 active cycles (< 6 closed cycles mandatory threshold)
    const cycleStatuses: Array<'settled' | 'active'> = [
      'settled',
      'settled',
      'settled',
      'active',
      'active',
      'active'
    ];
    for (let i = 0; i < cycleStatuses.length; i += 1) {
      const cycle = await CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: crop.name,
        area: 1,
        status: cycleStatuses[i],
        planting_date: new Date('2025-06-01T00:00:00.000Z')
      });
      await Expense.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        category_id: category._id,
        description: i === 2 ? 'Huge Spike' : `Normal ${i + 1}`,
        amount_paise: i === 2 ? 5_000_000 : 100_000,
        paid_by_user_id: owner._id,
        expense_date: new Date('2025-07-01T00:00:00.000Z'),
        status: 'posted'
      });
    }

    const scanResult = await runAnomalyScanJob();
    const farmAnomalies = await ExpenseAnomaly.find({ farm_id: farm._id }).lean();
    expect(farmAnomalies).toHaveLength(0);
    expect(scanResult.flagged.filter((f) => f.farm_id === farm._id.toString())).toHaveLength(0);

    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, pin: '4829', farmSlug: slug })
    });
    const loginJson = (await loginRes.json()) as { data: { token: string } };

    const [listRes, dashRes] = await Promise.all([
      fetch(`${baseUrl}/expenses?limit=50`, {
        headers: { Authorization: `Bearer ${loginJson.data.token}` }
      }),
      fetch(`${baseUrl}/dashboard`, {
        headers: { Authorization: `Bearer ${loginJson.data.token}` }
      })
    ]);
    const listJson = (await listRes.json()) as { data: Array<{ anomaly: unknown }> };
    const dashJson = (await dashRes.json()) as {
      data: { attention: { unusual_expenses_count: number } };
    };

    expect(listJson.data.length).toBe(6);
    expect(listJson.data.every((item) => item.anomaly === null)).toBe(true);
    expect(dashJson.data.attention.unusual_expenses_count).toBe(0);
  });

  it('flags outlier in 8 closed cycles, keeps saves non-blocking, updates dashboard, and permanently preserves dismissals', async () => {
    const slug = `eight-${tag}`;
    const farm = await Farm.create({
      name: `Eight Cycles Farm ${tag}`,
      slug,
      area_unit: 'acre',
      language: 'en',
      settings: { expense_approval_threshold_paise: 100_000_000 }
    });
    const pinHash = await bcrypt.hash('4829', 4);
    const phoneSuffix = Date.now().toString().slice(-5);
    const ownerPhone = `95200${phoneSuffix}`;
    const partnerPhone = `95300${phoneSuffix}`;
    const [owner, partner] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Owner Anomaly',
        phone: ownerPhone,
        pin_hash: pinHash,
        role: 'owner'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Partner Anomaly',
        phone: partnerPhone,
        pin_hash: pinHash,
        role: 'partner'
      })
    ]);
    farm.set('owner_user_id', owner._id);
    await farm.save();

    const crop = await Crop.create({
      name: `Onion-${tag}`,
      default_mode: 'batch',
      sale_unit: 'kg'
    });
    const category = await ExpenseCategory.create({
      farm_id: farm._id,
      name: `Fertilizer-${tag}`,
      group: 'seeds',
      default_bearer: 'farmer',
      default_farmer_pct: 100,
      default_partner_pct: 0
    });
    const oneAcrePlot = await Plot.create({
      farm_id: farm._id,
      name: 'Plot 1 Acre',
      area: 1,
      area_unit: 'acre'
    });
    const twoAcrePlot = await Plot.create({
      farm_id: farm._id,
      name: 'Plot 2 Acre',
      area: 2,
      area_unit: 'acre'
    });

    // 7 normal closed cycles + 1 outlier closed cycle = 8 closed cycles
    const normalPerAcreAmounts = [
      195_000,
      200_000,
      205_000,
      210_000,
      215_000,
      220_000,
      225_000
    ];
    let normalExpenseId = '';
    let closedOutlierId = '';

    for (let i = 0; i < 8; i += 1) {
      const useTwoAcres = i % 2 === 1;
      const plot = useTwoAcres ? twoAcrePlot : oneAcrePlot;
      const acres = useTwoAcres ? 2 : 1;
      const cycle = await CropCycle.create({
        farm_id: farm._id,
        plot_id: plot._id,
        crop_id: crop._id,
        crop_name: crop.name,
        area: acres,
        status: 'settled',
        planting_date: new Date('2025-01-01T00:00:00.000Z')
      });
      const isOutlier = i === 7;
      const amountPaise = isOutlier ? 2_500_000 * acres : normalPerAcreAmounts[i]! * acres;
      const exp = await Expense.create({
        farm_id: farm._id,
        cycle_id: cycle._id,
        plot_id: plot._id,
        category_id: category._id,
        description: isOutlier ? 'Outlier Fertilizer Spike' : `Normal Cycle ${i + 1}`,
        amount_paise: amountPaise,
        paid_by_user_id: owner._id,
        expense_date: new Date('2025-02-01T00:00:00.000Z'),
        status: 'posted'
      });
      if (i === 0) normalExpenseId = exp._id.toString();
      if (isOutlier) closedOutlierId = exp._id.toString();
    }

    // Active cycle: posting a huge expense must save immediately (never blocked) and wait for nightly scan
    const activeCycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: oneAcrePlot._id,
      crop_id: crop._id,
      crop_name: crop.name,
      area: 1,
      status: 'active',
      planting_date: new Date('2026-06-01T00:00:00.000Z')
    });

    const ownerLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerPhone, pin: '4829', farmSlug: slug })
    });
    const ownerToken = ((await ownerLoginRes.json()) as { data: { token: string } }).data.token;

    const createExpRes = await fetch(`${baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        cycle_id: activeCycle._id.toString(),
        category_id: category._id.toString(),
        description: 'Unusual Drip Kit Bundle',
        amount_paise: 1_500_000,
        paid_by_user_id: owner._id.toString(),
        expense_date: '2026-06-15'
      })
    });
    expect(createExpRes.status).toBe(201);
    const createdExp = (await createExpRes.json()) as { data: { id: string } };
    const activeOutlierId = createdExp.data.id;

    // Before nightly job runs, zero flags exist (never flagged on request)
    expect(await ExpenseAnomaly.countDocuments({ farm_id: farm._id })).toBe(0);

    // Run nightly anomaly-scan job
    const jobOutput = await runAnomalyScanJob();
    const farmFlagged = jobOutput.flagged.filter((f) => f.farm_id === farm._id.toString());
    const flaggedIds = farmFlagged.map((f) => f.expense_id);

    expect(flaggedIds).toContain(closedOutlierId);
    expect(flaggedIds).toContain(activeOutlierId);
    expect(flaggedIds).not.toContain(normalExpenseId);

    // Verify GET /expenses, GET /expenses/:id and GET /dashboard reflect stored flags
    const [listRes, detailRes, dashRes] = await Promise.all([
      fetch(`${baseUrl}/expenses?limit=50`, {
        headers: { Authorization: `Bearer ${ownerToken}` }
      }),
      fetch(`${baseUrl}/expenses/${activeOutlierId}`, {
        headers: { Authorization: `Bearer ${ownerToken}` }
      }),
      fetch(`${baseUrl}/dashboard`, {
        headers: { Authorization: `Bearer ${ownerToken}` }
      })
    ]);
    const listJson = (await listRes.json()) as {
      data: Array<{ id: string; anomaly: { expected_range_paise: { min: number; max: number } } | null }>;
    };
    const detailJson = (await detailRes.json()) as {
      data: { id: string; anomaly: { expected_range_paise: { min: number; max: number } } | null };
    };
    const dashJson = (await dashRes.json()) as {
      data: { attention: { unusual_expenses_count: number } };
    };

    const normalRow = listJson.data.find((e) => e.id === normalExpenseId);
    const flaggedRow = listJson.data.find((e) => e.id === activeOutlierId);
    expect(normalRow?.anomaly).toBeNull();
    expect(flaggedRow?.anomaly).not.toBeNull();
    expect(detailJson.data.anomaly).not.toBeNull();
    expect(dashJson.data.attention.unusual_expenses_count).toBe(2);

    // Partner cannot dismiss
    const partnerLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: partnerPhone, pin: '4829', farmSlug: slug })
    });
    const partnerToken = ((await partnerLoginRes.json()) as { data: { token: string } }).data.token;
    const forbiddenDismiss = await fetch(`${baseUrl}/expenses/${activeOutlierId}/anomaly/dismiss`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${partnerToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ reason: 'Trying as partner' })
    });
    expect(forbiddenDismiss.status).toBe(403);

    // Empty reason rejected
    const invalidDismiss = await fetch(`${baseUrl}/expenses/${activeOutlierId}/anomaly/dismiss`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ reason: '   ' })
    });
    expect(invalidDismiss.status).toBe(400);

    // Owner dismisses with reason -> writes DISMISS_EXPENSE_ANOMALY audit row
    const dismissRes = await fetch(`${baseUrl}/expenses/${activeOutlierId}/anomaly/dismiss`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ reason: 'Included next-season NPK stock purchase' })
    });
    expect(dismissRes.status).toBe(200);
    const dismissJson = (await dismissRes.json()) as {
      data: { status: string; dismissal_reason: string };
    };
    expect(dismissJson.data.status).toBe('dismissed');
    expect(dismissJson.data.dismissal_reason).toBe('Included next-season NPK stock purchase');

    const auditRow = await AuditLog.findOne({
      farm_id: farm._id,
      action: 'DISMISS_EXPENSE_ANOMALY',
      entity: 'expense_anomalies'
    })
      .sort({ created_at: -1 })
      .lean();
    expect(auditRow).not.toBeNull();
    expect((auditRow?.after as Record<string, unknown>)?.dismissal_reason).toBe(
      'Included next-season NPK stock purchase'
    );

    // Re-running anomaly-scan never re-flags the dismissed expense
    const secondScan = await runAnomalyScanJob();
    const secondFlaggedIds = secondScan.flagged
      .filter((f) => f.farm_id === farm._id.toString())
      .map((f) => f.expense_id);
    expect(secondFlaggedIds).not.toContain(activeOutlierId);
    expect(secondFlaggedIds).toContain(closedOutlierId);

    const afterDashRes = await fetch(`${baseUrl}/dashboard`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    const afterDashJson = (await afterDashRes.json()) as {
      data: { attention: { unusual_expenses_count: number } };
    };
    expect(afterDashJson.data.attention.unusual_expenses_count).toBe(1);
    expect(partner).toBeDefined();
  });
});
