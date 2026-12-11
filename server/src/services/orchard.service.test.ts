import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { backfillOrchardCropYears } from '../db/migrate-orchard-years.js';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { GLOBAL_EXPENSE_CATEGORIES } from '../db/templates.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import { cropYearDateRange } from '../utils/cropYear.js';
import { getCapabilitiesForRole } from '../utils/permissions.js';
import { getCycleYears, getOrchardSummary } from './cycle.service.js';
import { createExpense, reverseExpense, updateExpense } from './expense.service.js';
import { generateAllOrchardsPdfBuffer, generateOrchardPdfBuffer } from './pdf.service.js';
import { renderAllOrchardsPrintHtml, renderOrchardPrintHtml } from './printView.service.js';
import { allOrchardsReport, orchardReport } from './report.service.js';
import { createSaleWithLedger } from './sale.service.js';

function makeReq(params: { farmId: string; userId: string }): Request {
  return {
    ip: '127.0.0.1',
    get: () => 'vitest',
    scope: {
      userId: params.userId,
      farmId: params.farmId,
      role: 'owner',
      capabilities: getCapabilitiesForRole('owner'),
      partnerIds: [],
      partnershipIds: [],
      cycleIds: [],
      workerId: null,
      impersonatedBy: null
    }
  } as unknown as Request;
}

describe('Orchard multi-year accounting integration', () => {
  let farmId = '';
  let ownerId = '';
  let workerId = '';
  let plotId = '';
  let orchardCycleId = '';
  let batchCycleId = '';
  let saplingsCatId = '';
  let dripInstallCatId = '';
  let fertCatId = '';
  let labourCatId = '';

  beforeAll(async () => {
    const cfg = getTestDbConfig();
    assertTestDbName(cfg.dbName);
    await mongoose.connect(cfg.uri, { dbName: cfg.dbName });

    const farm = await Farm.create({
      name: 'Orchard Test Farm',
      village: 'Sangamner',
      district: 'Ahilyanagar',
      settings: {
        orchard_year_start_month: 4,
        expense_approval_threshold_paise: 100_000_000
      }
    });
    farmId = farm._id.toString();

    const owner = await User.create({
      farm_id: farm._id,
      name: 'Test Owner',
      phone: `99911${Date.now().toString().slice(-5)}`,
      role: 'owner',
      language: 'mr'
    });
    ownerId = owner._id.toString();
    await Farm.updateOne({ _id: farm._id }, { $set: { owner_user_id: owner._id } });

    const worker = await User.create({
      farm_id: farm._id,
      name: 'Orchard Worker',
      phone: `99922${Date.now().toString().slice(-5)}`,
      role: 'worker',
      wage_type: 'daily',
      daily_rate_paise: 50_000,
      language: 'mr'
    });
    workerId = worker._id.toString();

    const cats = await ExpenseCategory.insertMany(
      GLOBAL_EXPENSE_CATEGORIES.map((c) => ({ farm_id: farm._id, ...c, is_active: true }))
    );
    const firstCat = cats[0];
    if (!firstCat) throw new Error('Expected seeded categories');
    const firstCatId = firstCat._id ? firstCat._id.toString() : '';
    const findCat = (name: string) => {
      const found = cats.find((c) => c.name === name);
      return found?._id ? found._id.toString() : firstCatId;
    };
    saplingsCatId = findCat('Saplings');
    dripInstallCatId = findCat('Drip & Irrigation Installation');
    fertCatId = findCat('Fertiliser');
    labourCatId = findCat('Daily Labour');

    const plot = await Plot.create({
      farm_id: farm._id,
      name: 'South Mango Orchard',
      area: 2,
      area_unit: 'acre'
    });
    plotId = plot._id.toString();

    const orchard = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Mango',
      variety: 'Kesar',
      mode: 'orchard',
      planting_date: new Date('2024-06-01T00:00:00.000Z'),
      area: 2,
      status: 'active',
      has_partnership: false
    });
    orchardCycleId = orchard._id.toString();

    const batch = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2025',
      planting_date: new Date('2025-06-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2025-09-15T00:00:00.000Z'),
      area: 1,
      status: 'active',
      has_partnership: false
    });
    batchCycleId = batch._id.toString();
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        Attendance.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('computes crop_year on writes, splits establishment vs maintenance, computes cumulative & break-even, and renders Marathi PDF', async () => {
    const actor = { farmId, userId: ownerId, role: 'owner' as const };
    const req = makeReq({ farmId, userId: ownerId });

    // Year 2024 (Apr 2024 - Mar 2025): Feb 2025 belongs to 2024!
    await createExpense(
      {
        cycle_id: orchardCycleId,
        plot_id: plotId,
        category_id: saplingsCatId,
        amount_paise: 1_800_000,
        paid_by_user_id: ownerId,
        expense_date: '2024-07-10',
        description: 'Kesar mango saplings'
      },
      actor
    );
    await createExpense(
      {
        cycle_id: orchardCycleId,
        plot_id: plotId,
        category_id: dripInstallCatId,
        amount_paise: 1_400_000,
        paid_by_user_id: ownerId,
        expense_date: '2025-02-15',
        description: 'Late-season drip setup'
      },
      actor
    );

    // Year 2025 (Apr 2025 - Mar 2026)
    await createExpense(
      {
        cycle_id: orchardCycleId,
        plot_id: plotId,
        category_id: fertCatId,
        amount_paise: 2_050_000,
        paid_by_user_id: ownerId,
        expense_date: '2025-05-10',
        description: 'Basal manure'
      },
      actor
    );

    // Year 2026 (Apr 2026 - Mar 2027)
    const expEditable = await createExpense(
      {
        cycle_id: orchardCycleId,
        plot_id: plotId,
        category_id: labourCatId,
        amount_paise: 1_900_000,
        paid_by_user_id: ownerId,
        expense_date: '2025-03-20',
        description: 'Picking labour (initially misdated to 2025-03-20)'
      },
      actor
    );
    expect(expEditable.expense.crop_year).toBe(2024);

    await expect(
      updateExpense(expEditable.expense.id, { expense_date: '2026-04-22' }, actor)
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'POSTED_ENTRY_IMMUTABLE'
    });
    await reverseExpense(expEditable.expense.id, 'Misdated crop year reversal', actor, {
      reversal_date: '2025-03-20'
    });
    const correctedExp = await createExpense(
      {
        cycle_id: orchardCycleId,
        plot_id: plotId,
        category_id: labourCatId,
        amount_paise: 1_900_000,
        paid_by_user_id: ownerId,
        expense_date: '2026-04-22',
        description: 'Picking labour (corrected date to 2026-04-22)'
      },
      actor
    );
    expect(correctedExp.expense.crop_year).toBe(2026);

    await createSaleWithLedger(
      {
        cycle_id: orchardCycleId,
        plot_id: plotId,
        sale_date: '2026-04-28',
        buyer_name: 'Pune Export',
        buyer_type: 'export',
        grade: 'A',
        quantity: 4500,
        unit: 'kg',
        rate_paise: 6_500,
        deductions: [{ type: 'commission', amount_paise: 500_000, note: 'Commission' }],
        received_by_user_id: ownerId,
        payment_status: 'paid'
      },
      actor
    );

    // Legacy null-crop_year doc on batch cycle + attendance check
    const rawBatchExp = await Expense.create({
      farm_id: farmId,
      cycle_id: batchCycleId,
      plot_id: plotId,
      category_id: fertCatId,
      amount_paise: 300_000,
      paid_by_user_id: ownerId,
      expense_date: new Date('2025-07-15T00:00:00.000Z'),
      crop_year: null
    });
    const backfillRes = await backfillOrchardCropYears();
    expect(backfillRes.expenses_updated).toBeGreaterThanOrEqual(1);
    const reloadedBatch = await Expense.findById(rawBatchExp._id).lean();
    expect(reloadedBatch?.crop_year).toBe(2025);

    await Attendance.create([
      {
        farm_id: farmId,
        worker_id: workerId,
        cycle_id: orchardCycleId,
        plot_id: plotId,
        work_date: new Date('2025-02-10T00:00:00.000Z'),
        wage_type: 'daily',
        day_fraction: 1,
        rate_paise: 50_000,
        wage_paise: 50_000,
        status: 'approved'
      },
      {
        farm_id: farmId,
        worker_id: workerId,
        cycle_id: orchardCycleId,
        plot_id: plotId,
        work_date: new Date('2025-05-12T00:00:00.000Z'),
        wage_type: 'daily',
        day_fraction: 1,
        rate_paise: 50_000,
        wage_paise: 50_000,
        status: 'approved'
      }
    ]);
    const range2024 = cropYearDateRange(2024, 4);
    const att2024Count = await Attendance.countDocuments({
      farm_id: farmId,
      cycle_id: orchardCycleId,
      work_date: { $gte: range2024.start, $lt: range2024.end }
    });
    expect(att2024Count).toBe(1);

    const years = await getCycleYears(req, orchardCycleId);
    expect(years.map((y) => y.crop_year)).toEqual([2024, 2025, 2026]);
    expect(years[0]?.total_expenses_paise).toBe(3_200_000);
    expect(years[0]?.establishment_paise).toBe(3_200_000);
    expect(years[0]?.maintenance_paise).toBe(0);
    expect(years[0]?.has_harvest).toBe(false);
    expect(years[0]?.cost_per_kg_paise).toBeNull();

    expect(years[1]?.total_expenses_paise).toBe(2_050_000);
    expect(years[1]?.establishment_paise).toBe(0);
    expect(years[1]?.maintenance_paise).toBe(2_050_000);

    expect(years[2]?.total_expenses_paise).toBe(1_900_000);
    expect(years[2]?.total_revenue_paise).toBe(28_750_000);
    expect(years[2]?.harvest_kg).toBe(4500);
    expect(years[2]?.has_harvest).toBe(true);
    expect(years[2]?.cost_per_kg_paise).toBe(Math.round(1_900_000 / 4500));

    const summary = await getOrchardSummary(req, orchardCycleId);
    expect(summary.break_even_year).toBe(2026);
    expect(summary.establishment_paise).toBe(3_200_000);
    expect(summary.maintenance_paise).toBe(3_950_000);
    expect(summary.average_annual_maintenance_paise).toBe(Math.round(3_950_000 / 3));
    expect(summary.lifetime.total_expenses_paise).toBe(7_150_000);
    expect(summary.lifetime.total_revenue_paise).toBe(28_750_000);
    expect(summary.lifetime.net_paise).toBe(21_600_000);
    expect(summary.cumulative.map((c) => c.cumulative_net_paise)).toEqual([
      -3_200_000,
      -5_250_000,
      21_600_000
    ]);

    const rep = await orchardReport(req, orchardCycleId);
    const enPdf = await generateOrchardPdfBuffer(rep, 'en');
    expect(enPdf.subarray(0, 5).toString()).toBe('%PDF-');
    // PDFKit stores /Type /Page for each page (excluding /Type /Pages catalog)
    const pageMatches = enPdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
    expect(pageMatches.length).toBe(1 + summary.years.length);

    await expect(generateOrchardPdfBuffer(rep, 'mr')).rejects.toMatchObject({
      statusCode: 409,
      code: 'PDF_NOT_AVAILABLE_IN_LANGUAGE'
    });
    const mrHtml = renderOrchardPrintHtml(rep, 'mr');
    expect(mrHtml).toContain('बहुवार्षिक फळबाग अहवाल');
    expect(mrHtml).toContain('एकूण खर्च');

    const allRep = await allOrchardsReport(req);
    expect(allRep.orchards).toHaveLength(1);
    const allEnPdf = await generateAllOrchardsPdfBuffer(allRep, 'en');
    expect(allEnPdf.subarray(0, 5).toString()).toBe('%PDF-');
    const allPageMatches = allEnPdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
    expect(allPageMatches.length).toBe(1 + summary.years.length);
    const allMrHtml = renderAllOrchardsPrintHtml(allRep, 'mr');
    expect(allMrHtml).toContain('बहुवार्षिक फळबाग अहवाल');
  });
});
