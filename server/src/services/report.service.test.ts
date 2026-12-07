import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { env } from '../config/env.js';
import { errorHandler } from '../middleware/errorHandler.js';
import reportsRouter from '../routes/reports.js';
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
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { getCapabilitiesForRole } from '../utils/permissions.js';
import { createExpense } from './expense.service.js';
import { recordManualLedgerTransaction } from './ledger.service.js';
import {
  formatPdfMoney,
  generateCyclePnlPdfBuffer,
  generatePartnerStatementPdfBuffer,
  generateReceivablesPdfBuffer,
  generateWorkerStatementPdfBuffer,
  splitMixedScriptRuns
} from './pdf.service.js';
import {
  renderCyclePnlPrintHtml,
  renderPartnerStatementPrintHtml,
  renderReceivablesPrintHtml,
  renderWorkerStatementPrintHtml
} from './printView.service.js';
import {
  buildWeeklyCashflow,
  cashflow,
  categorySpend,
  computeCyclePnlMetrics,
  convertQuantityToKg,
  cyclePnl,
  formatMarathiBalanceSentence,
  labourByEmployer,
  partnerStatement,
  receivablesReport,
  workerStatement
} from './report.service.js';
import { createSaleWithLedger } from './sale.service.js';

function makeReq(params: {
  farmId: string;
  userId: string;
  role: 'owner' | 'partner' | 'worker';
  cycleIds?: string[];
  partnershipIds?: string[];
}): Request {
  return {
    ip: '127.0.0.1',
    get: () => 'vitest',
    scope: {
      userId: params.userId,
      farmId: params.farmId,
      role: params.role,
      capabilities: getCapabilitiesForRole(params.role),
      partnerIds: [],
      partnershipIds: params.partnershipIds ?? [],
      cycleIds: params.cycleIds ?? [],
      workerId: params.role === 'worker' ? params.userId : null,
      impersonatedBy: null
    }
  } as unknown as Request;
}

describe('report & PDF pure helpers', () => {
  it('computes cost_per_kg_paise and null when no harvest weight is recorded', () => {
    expect(convertQuantityToKg(15, 'quintal')).toBe(1500);
    expect(convertQuantityToKg(2, 'tonne')).toBe(2000);
    expect(convertQuantityToKg(10, 'crate')).toBe(0);

    const noHarvest = computeCyclePnlMetrics({
      grossRevenuePaise: 0,
      deductionsTotalPaise: 0,
      netRevenuePaise: 0,
      totalCostPaise: 350_000,
      totalHarvestKg: 0,
      expensesCount: 2,
      salesCount: 0,
      rawGroups: [],
      rawCategories: [],
      partnership: null
    });
    expect(noHarvest.cost_per_kg_paise).toBeNull();
    expect(noHarvest.break_even_rate_paise).toBeNull();

    const withHarvest = computeCyclePnlMetrics({
      grossRevenuePaise: 2_200_000,
      deductionsTotalPaise: 200_000,
      netRevenuePaise: 2_000_000,
      totalCostPaise: 500_000,
      totalHarvestKg: 1000,
      expensesCount: 4,
      salesCount: 2,
      rawGroups: [],
      rawCategories: [],
      partnership: null
    });
    expect(withHarvest.cost_per_kg_paise).toBe(500); // Rs 5/kg
    expect(withHarvest.break_even_rate_paise).toBe(500);
    expect(withHarvest.gross_profit_paise).toBe(1_500_000);
  });

  it('splits mixed Devanagari/Latin text runs and formats Marathi money cleanly', () => {
    const runs = splitMixedScriptRuns('टोमॅटो Sale रु. 70,500');
    expect(runs.some((r) => r.deva && r.text.includes('टोमॅटो'))).toBe(true);
    expect(runs.some((r) => !r.deva && r.text.includes('70,500'))).toBe(true);
    expect(formatPdfMoney(7_050_000, 'en')).toBe('Rs 70,500');
    expect(formatPdfMoney(7_050_000, 'mr')).toBe('रु. 70,500');
    expect(formatPdfMoney(null, 'en')).toBe('-');
    expect(formatMarathiBalanceSentence('रमेश', 7_050_000)).toContain('रु. 70,500');
  });

  it('computes running position across weekly cashflow buckets', () => {
    const res = buildWeeklyCashflow([
      { date: new Date('2026-08-03T00:00:00Z'), direction: 'out', amount_paise: 100_000 },
      { date: new Date('2026-08-04T00:00:00Z'), direction: 'in', amount_paise: 300_000 },
      { date: new Date('2026-08-12T00:00:00Z'), direction: 'out', amount_paise: 50_000 }
    ]);
    expect(res.weeks).toHaveLength(2);
    expect(res.weeks[0]?.running_position_paise).toBe(200_000);
    expect(res.weeks[1]?.running_position_paise).toBe(150_000);
    expect(res.net_cashflow_paise).toBe(150_000);
  });
});

describe('report aggregations, scoping, settled immutability, and Devanagari PDFs (real test DB)', () => {
  const tag = `rep-test-${Date.now()}`;
  let farmId = '';
  let farmerId = '';
  let partnerId = '';
  let workerId = '';
  let plotId = '';
  let cycleId = '';
  let otherCycleId = '';
  let partnershipId = '';
  let otherPartnershipId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `सह्याद्री फार्म ${tag}`,
      village: 'पिंपळगाव',
      district: 'नाशिक',
      area_unit: 'guntha',
      language: 'mr'
    });
    farmId = farm._id.toString();

    const [farmer, partner, otherPartner, worker] = await Promise.all([
      User.create({ farm_id: farm._id, name: 'Farmer Owner', phone: `93100${Date.now().toString().slice(-5)}`, role: 'owner' }),
      User.create({ farm_id: farm._id, name: 'Ramesh', phone: `93200${Date.now().toString().slice(-5)}`, role: 'partner' }),
      User.create({ farm_id: farm._id, name: 'Suresh', phone: `93300${Date.now().toString().slice(-5)}`, role: 'partner' }),
      User.create({
        farm_id: farm._id,
        name: 'Kisan Worker',
        phone: `93400${Date.now().toString().slice(-5)}`,
        role: 'worker',
        wage_type: 'daily',
        daily_rate_paise: 50_000
      })
    ]);
    farmerId = farmer._id.toString();
    partnerId = partner._id.toString();
    workerId = worker._id.toString();

    const [seedsCat, fertCat, pestCat, labCat, transCat] = await Promise.all([
      ExpenseCategory.create({ farm_id: farm._id, name: 'Seeds', local_name: 'बियाणे', group: 'seeds', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50 }),
      ExpenseCategory.create({ farm_id: farm._id, name: 'Fertiliser', local_name: 'खते', group: 'nutrition', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50 }),
      ExpenseCategory.create({ farm_id: farm._id, name: 'Pesticide', local_name: 'कीटकनाशक', group: 'protection', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50 }),
      ExpenseCategory.create({ farm_id: farm._id, name: 'Labour', local_name: 'मजुरी', group: 'labour', default_bearer: 'partner', default_farmer_pct: 0, default_partner_pct: 100, is_labour: true }),
      ExpenseCategory.create({ farm_id: farm._id, name: 'Transport', local_name: 'वाहतूक', group: 'transport', default_bearer: 'both', default_farmer_pct: 50, default_partner_pct: 50 })
    ]);

    const crop = await Crop.create({ name: `Tomato-${tag}`, local_name: 'टोमॅटो', default_mode: 'batch', sale_unit: 'kg' });
    const plot = await Plot.create({ farm_id: farm._id, name: 'Plot A', area: 40, area_unit: 'guntha' });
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
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      area: 40,
      has_partnership: true
    });
    cycleId = cycle._id.toString();

    const otherCycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Onion',
      mode: 'batch',
      season_label: 'rabi2026',
      planting_date: plantingDate,
      expected_harvest_date: new Date('2026-10-30T00:00:00.000Z'),
      area: 20,
      has_partnership: true
    });
    otherCycleId = otherCycle._id.toString();

    const [p1, p2] = await Promise.all([
      Partnership.create({ farm_id: farm._id, cycle_id: cycle._id, partner_user_id: partner._id, partner_name: 'Ramesh', revenue_share_pct: 50, start_date: plantingDate, status: 'active' }),
      Partnership.create({ farm_id: farm._id, cycle_id: otherCycle._id, partner_user_id: otherPartner._id, partner_name: 'Suresh', revenue_share_pct: 40, start_date: plantingDate, status: 'active' })
    ]);
    partnershipId = p1._id.toString();
    otherPartnershipId = p2._id.toString();

    await SplitRule.create([
      { farm_id: farm._id, partnership_id: p1._id, category_id: seedsCat._id, bearer: 'both', farmer_pct: 50, partner_pct: 50, effective_from: plantingDate },
      { farm_id: farm._id, partnership_id: p1._id, category_id: fertCat._id, bearer: 'both', farmer_pct: 50, partner_pct: 50, effective_from: plantingDate },
      { farm_id: farm._id, partnership_id: p1._id, category_id: pestCat._id, bearer: 'both', farmer_pct: 50, partner_pct: 50, effective_from: plantingDate },
      { farm_id: farm._id, partnership_id: p1._id, category_id: labCat._id, bearer: 'partner', farmer_pct: 0, partner_pct: 100, effective_from: plantingDate },
      { farm_id: farm._id, partnership_id: p1._id, category_id: transCat._id, bearer: 'both', farmer_pct: 50, partner_pct: 50, effective_from: plantingDate }
    ]);

    const actor = { farmId, userId: farmerId, role: 'owner' as const };
    // Exact worked example yielding Rs 70,500 closing balance for Ramesh:
    await createExpense({ cycle_id: cycleId, plot_id: plotId, category_id: seedsCat._id.toString(), amount_paise: 800_000, paid_by_user_id: farmerId, expense_date: '2026-06-01', description: 'Seeds' }, actor);
    await createExpense({ cycle_id: cycleId, plot_id: plotId, category_id: fertCat._id.toString(), amount_paise: 1_200_000, paid_by_user_id: partnerId, expense_date: '2026-06-05', description: 'Fertiliser' }, actor);
    await createExpense({ cycle_id: cycleId, plot_id: plotId, category_id: pestCat._id.toString(), amount_paise: 400_000, paid_by_user_id: farmerId, expense_date: '2026-06-10', description: 'Spray' }, actor);
    await createExpense({ cycle_id: cycleId, plot_id: plotId, category_id: labCat._id.toString(), amount_paise: 800_000, paid_by_user_id: farmerId, expense_date: '2026-06-30', description: 'Staking labour' }, actor);
    await createExpense({ cycle_id: cycleId, plot_id: plotId, category_id: labCat._id.toString(), amount_paise: 600_000, paid_by_user_id: partnerId, expense_date: '2026-07-15', description: 'Weeding labour' }, actor);
    await recordManualLedgerTransaction(partnershipId, { type: 'cash_advance', amount_paise: 2_000_000, entry_date: '2026-07-20', narration: 'Cash advance' }, actor);
    await createExpense({ cycle_id: cycleId, plot_id: plotId, category_id: transCat._id.toString(), amount_paise: 300_000, paid_by_user_id: farmerId, expense_date: '2026-08-12', description: 'Transport' }, actor);
    await createSaleWithLedger(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        sale_date: '2026-08-18',
        buyer_name: 'Pune Mandi Trader',
        buyer_type: 'trader',
        quantity: 5000,
        unit: 'kg',
        rate_paise: 4_000,
        received_by_user_id: farmerId,
        payment_status: 'unpaid'
      },
      actor
    );

    // Attendance & worker payment for workerStatement + labourByEmployer
    await Attendance.create([
      { farm_id: farm._id, worker_id: worker._id, cycle_id: cycle._id, work_date: new Date('2026-06-20'), employer_type: 'farmer', employer_user_id: farmer._id, day_fraction: 1, wage_type: 'daily', rate_paise: 50_000, wage_paise: 50_000, status: 'approved' },
      { farm_id: farm._id, worker_id: worker._id, cycle_id: cycle._id, work_date: new Date('2026-06-21'), employer_type: 'partner', employer_user_id: partner._id, day_fraction: 0.5, wage_type: 'daily', rate_paise: 50_000, wage_paise: 25_000, status: 'approved' }
    ]);
    await WorkerPayment.create({
      farm_id: farm._id,
      worker_id: worker._id,
      type: 'advance',
      amount_paise: 20_000,
      mode: 'cash',
      payment_date: new Date('2026-06-22'),
      paid_by_user_id: farmer._id,
      status: 'posted'
    });
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        Receipt.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        Attendance.deleteMany({ farm_id: farmId }),
        WorkerPayment.deleteMany({ farm_id: farmId }),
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

  it('produces worked example Rs 70,500 partner statement & valid PDFs in English and Marathi', async () => {
    const ownerReq = makeReq({ farmId, userId: farmerId, role: 'owner' });

    const stmt = await partnerStatement(ownerReq, partnershipId);
    expect(stmt.balance_paise).toBe(7_050_000);
    expect(stmt.summary_sentence).toBe('Farmer pays Ramesh Rs 70,500');
    expect(stmt.lines[stmt.lines.length - 1]?.running_balance_paise).toBe(7_050_000);

    const enPartnerPdf = await generatePartnerStatementPdfBuffer(stmt, 'en');
    expect(enPartnerPdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(enPartnerPdf.length).toBeGreaterThan(2000);

    await expect(generatePartnerStatementPdfBuffer(stmt, 'mr')).rejects.toMatchObject({
      statusCode: 409,
      code: 'PDF_NOT_AVAILABLE_IN_LANGUAGE'
    });
    const mrPartnerHtml = renderPartnerStatementPrintHtml(stmt, 'mr');
    expect(mrPartnerHtml).toContain('lang="mr"');
    expect(mrPartnerHtml).toContain('भागीदार हिशोब पत्रक');
    expect(mrPartnerHtml).toContain('रु. 70,500');

    const pnl = await cyclePnl(ownerReq, cycleId);
    expect(pnl.net_revenue_paise).toBe(20_000_000);
    expect(pnl.total_cost_paise).toBe(4_100_000);
    expect(pnl.total_harvest_kg).toBe(5000);
    expect(pnl.cost_per_kg_paise).toBe(820); // 41,000 Rs / 5,000 kg = Rs 8.20/kg
    expect(pnl.partner_split).not.toBeNull();
    expect(pnl.partner_split?.partner_name).toBe('Ramesh');

    const enCyclePdf = await generateCyclePnlPdfBuffer(pnl, 'en');
    expect(enCyclePdf.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(generateCyclePnlPdfBuffer(pnl, 'mr')).rejects.toMatchObject({
      statusCode: 409,
      code: 'PDF_NOT_AVAILABLE_IN_LANGUAGE'
    });
    const mrCycleHtml = renderCyclePnlPrintHtml(pnl, 'mr');
    expect(mrCycleHtml).toContain('पीक नफा-तोटा पत्रक');

    const wStmt = await workerStatement(ownerReq, workerId);
    expect(wStmt.total_days).toBe(1.5);
    expect(wStmt.earned_paise).toBe(75_000);
    expect(wStmt.paid_paise).toBe(20_000);
    expect(wStmt.balance_paise).toBe(55_000);
    const enWorkerPdf = await generateWorkerStatementPdfBuffer(wStmt, 'en');
    expect(enWorkerPdf.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(generateWorkerStatementPdfBuffer(wStmt, 'mr')).rejects.toMatchObject({
      statusCode: 409,
      code: 'PDF_NOT_AVAILABLE_IN_LANGUAGE'
    });
    const mrWorkerHtml = renderWorkerStatementPrintHtml(wStmt, 'mr');
    expect(mrWorkerHtml).toContain('मजूर हजेरी व मजुरी पत्रक');

    const recv = await receivablesReport(ownerReq);
    expect(recv.summary.total_outstanding_paise).toBe(20_000_000);
    const recvPdf = await generateReceivablesPdfBuffer(recv, 'en');
    expect(recvPdf.subarray(0, 5).toString()).toBe('%PDF-');
    const mrRecvHtml = renderReceivablesPrintHtml(recv, 'mr');
    expect(mrRecvHtml).toContain('येणे बाकी');

    const cf = await cashflow(ownerReq);
    expect(cf.total_outflow_paise).toBe(4_120_000); // 41,000 expenses + 200 worker advance

    const catSpend = await categorySpend(ownerReq, { season: 'kharif2026' });
    expect(catSpend.total_spend_paise).toBe(4_100_000);

    const lab = await labourByEmployer(ownerReq, cycleId);
    expect(lab.total_days).toBe(1.5);
    expect(lab.employers).toHaveLength(2);
  });

  it('enforces partner scoping and settled cycle report immutability', async () => {
    const partnerReq = makeReq({
      farmId,
      userId: partnerId,
      role: 'partner',
      cycleIds: [cycleId],
      partnershipIds: [partnershipId]
    });

    // Own statement & cycle succeed
    const ownStmt = await partnerStatement(partnerReq, partnershipId);
    expect(ownStmt.balance_paise).toBe(7_050_000);

    // Other partner's statement & cycle are hidden (404)
    await expect(partnerStatement(partnerReq, otherPartnershipId)).rejects.toThrow();
    await expect(cyclePnl(partnerReq, otherCycleId)).rejects.toThrow();

    // Settled cycle produces identical P&L numbers
    const ownerReq = makeReq({ farmId, userId: farmerId, role: 'owner' });
    const beforeSettle = await cyclePnl(ownerReq, cycleId);
    await CropCycle.updateOne({ _id: cycleId }, { $set: { status: 'settled' } });
    const afterSettle = await cyclePnl(ownerReq, cycleId);
    expect(afterSettle.net_revenue_paise).toBe(beforeSettle.net_revenue_paise);
    expect(afterSettle.total_cost_paise).toBe(beforeSettle.total_cost_paise);
    expect(afterSettle.gross_profit_paise).toBe(beforeSettle.gross_profit_paise);
    expect(afterSettle.cost_per_kg_paise).toBe(beforeSettle.cost_per_kg_paise);
    expect(afterSettle.partner_split).toEqual(beforeSettle.partner_split);
  });

  it('returns 409 PDF_NOT_AVAILABLE_IN_LANGUAGE for lang=mr PDFs and serves print-ready Marathi HTML', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/v1/reports', reportsRouter);
    app.use(errorHandler);

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected ephemeral port');
      const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/reports`;
      const token = jwt.sign(
        { id: farmerId, phone: '9990000001', role: 'owner' },
        env.JWT_SECRET,
        { expiresIn: '1h' }
      );
      const authHeaders = { Authorization: `Bearer ${token}` };

      for (const pdfPath of [
        `/partner/${partnershipId}.pdf?lang=mr`,
        `/worker/${workerId}.pdf?lang=mr`,
        `/cycle/${cycleId}.pdf?lang=mr`,
        '/receivables.pdf?lang=mr',
        `/orchard.pdf?cycle_id=${cycleId}&lang=mr`
      ]) {
        const res = await fetch(`${baseUrl}${pdfPath}`, { headers: authHeaders });
        expect(res.status).toBe(409);
        const body = (await res.json()) as {
          error: { code: string; fields: { print_url: string; print_html_url: string } };
        };
        expect(body.error.code).toBe('PDF_NOT_AVAILABLE_IN_LANGUAGE');
        expect(body.error.fields.print_url).toBeTruthy();
        expect(body.error.fields.print_html_url).toContain('/print');
      }

      const printRes = await fetch(`${baseUrl}/partner/${partnershipId}/print?lang=mr`, {
        headers: authHeaders
      });
      expect(printRes.status).toBe(200);
      expect(printRes.headers.get('content-type')).toContain('text/html');
      const html = await printRes.text();
      expect(html).toContain('भागीदार हिशोब पत्रक');
      expect(html).toContain('रु. 70,500');
      expect(html).toContain('window.print()');

      const shareRes = await fetch(`${baseUrl}/share-link`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'partner', entity_id: partnershipId, lang: 'mr' })
      });
      expect(shareRes.status).toBe(200);
      const shareData = (await shareRes.json()) as { data: { path: string } };
      expect(shareData.data.path).toContain(`/api/v1/reports/partner/${partnershipId}/print`);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
  });
});
