import crypto from 'node:crypto';
import type { Request } from 'express';
import mongoose from 'mongoose';
import { APP_SUPPORT_CONTACT_LINE } from '../config/brand.js';
import { CREDIT_PROFILE_DISCLAIMER } from '../config/creditProfile.config.js';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import StatementVerification from '../db/models/StatementVerification.js';
import User from '../db/models/User.js';
import YieldEstimate from '../db/models/YieldEstimate.js';
import { assertPartnerCycleAccess, getAggregateFarmMatch, getScope } from '../db/scope.js';
import {
  buildOrchardSummaryMetrics,
  cropYearDateRange,
  resolveCropYear,
  type OrchardSummaryMetrics
} from '../utils/cropYear.js';
import { parseReportLang, type ReportLang } from '../config/reportLabels.js';
import { AppError } from '../utils/errors.js';
import { amountToIndianWords } from '../utils/moneyToWords.js';
import { parseDateInput } from '../utils/pagination.js';
import { getCreditProfileForFarm } from './creditProfile.service.js';
import { getCycleYearsByScope } from './cycle.service.js';
import {
  formatBalanceSentence,
  formatRupeesFromPaise,
  verifyPartnerLedgerChain,
  type LedgerIntegrityReport
} from './ledger.service.js';
import { convertAreaToAcres, type AreaUnit } from './split.service.js';
import {
  serializeYieldEstimateDoc,
  type SerializedYieldEstimate
} from './yieldEstimate.service.js';

export function convertQuantityToKg(quantity: number, unit: string): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  const u = unit.trim().toLowerCase();
  if (u === 'kg' || u === 'kgs' || u === 'kilogram' || u === 'kilograms') return quantity;
  if (u === 'quintal' || u === 'qtl' || u === 'quintals') return quantity * 100;
  if (u === 'tonne' || u === 'ton' || u === 'tonnes' || u === 'tons' || u === 'mt') {
    return quantity * 1000;
  }
  return 0;
}

export function formatMarathiBalanceSentence(partnerName: string, balancePaise: number): string {
  const safe = Number.isFinite(balancePaise) ? Math.round(balancePaise) : 0;
  const formatted = formatRupeesFromPaise(safe).replace(/^Rs\s+/, 'रु. ');
  if (safe > 0) {
    return `शेतकरी ${partnerName} यांना ${formatted} देणे`;
  }
  if (safe < 0) {
    return `${partnerName} यांनी शेतकऱ्याला ${formatted} देणे`;
  }
  return `${partnerName} यांच्यासोबत हिशोब पूर्ण (रु. 0)`;
}

export function formatHindiBalanceSentence(partnerName: string, balancePaise: number): string {
  const safe = Number.isFinite(balancePaise) ? Math.round(balancePaise) : 0;
  const formatted = formatRupeesFromPaise(safe).replace(/^Rs\s+/, 'रु. ');
  if (safe > 0) {
    return `किसान को ${partnerName} को ${formatted} देना है`;
  }
  if (safe < 0) {
    return `${partnerName} को किसान को ${formatted} देना है`;
  }
  return `${partnerName} के साथ हिसाब बराबर (रु. 0)`;
}

export interface CyclePnlCategoryRow {
  category_id: string;
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
  group: string;
  total_paise: number;
  share_pct: number;
  count: number;
}

export interface CyclePnlGroupRow {
  group: string;
  total_paise: number;
  share_pct: number;
  count: number;
}

export interface CyclePnlPartnerSplit {
  partnership_id: string;
  partner_user_id: string;
  partner_name: string;
  revenue_share_pct: number;
  farmer_revenue_share_pct: number;
  partner_revenue_paise: number;
  farmer_revenue_paise: number;
  partner_expense_paise: number;
  farmer_expense_paise: number;
  partner_net_paise: number;
  farmer_net_paise: number;
}

export interface CyclePnlExpenseRow {
  id: string;
  expense_date: Date;
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
  description: string;
  amount_paise: number;
  has_bill_photo: boolean;
}

export interface CyclePnlReport {
  cycle: {
    id: string;
    crop_name: string;
    crop_names: { en?: string; mr?: string; hi?: string } | null;
    variety: string;
    season_label: string;
    mode: string;
    status: string;
    area: number;
    area_unit: string;
    plot_name: string | null;
    planting_date: Date;
    expected_harvest_date: Date | null;
    end_date: Date | null;
    has_partnership: boolean;
  };
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  gross_revenue_paise: number;
  deductions_total_paise: number;
  net_revenue_paise: number;
  total_cost_paise: number;
  gross_profit_paise: number;
  total_harvest_kg: number;
  cost_per_kg_paise: number | null;
  break_even_rate_paise: number | null;
  sales_count: number;
  expenses_count: number;
  has_expenses: boolean;
  has_sales: boolean;
  expenses_by_group: CyclePnlGroupRow[];
  expenses_by_category: CyclePnlCategoryRow[];
  expense_rows: CyclePnlExpenseRow[];
  partner_split: CyclePnlPartnerSplit | null;
  ledger_head_hash?: string | null;
  ledger_verified_count?: number;
}

export function computeCyclePnlMetrics(params: {
  grossRevenuePaise: number;
  deductionsTotalPaise: number;
  netRevenuePaise: number;
  totalCostPaise: number;
  totalHarvestKg: number;
  expensesCount: number;
  salesCount: number;
  rawGroups: Array<{ group: string; total_paise: number; count: number }>;
  rawCategories: Array<{
    category_id: string;
    category_name: string;
    names: { en?: string; mr?: string; hi?: string } | null;
    group: string;
    total_paise: number;
    count: number;
  }>;
  partnership: {
    id: string;
    partner_user_id: string;
    partner_name: string;
    revenue_share_pct: number;
    farmer_expense_paise: number;
    partner_expense_paise: number;
  } | null;
}) {
  const grossProfitPaise = params.netRevenuePaise - params.totalCostPaise;
  const roundedKg = Math.round(params.totalHarvestKg * 100) / 100;
  const costPerKgPaise =
    roundedKg > 0 ? Math.round(params.totalCostPaise / roundedKg) : null;
  const breakEvenRatePaise = costPerKgPaise;

  const expensesByGroup: CyclePnlGroupRow[] = [...params.rawGroups]
    .sort((a, b) => b.total_paise - a.total_paise)
    .map((g) => ({
      ...g,
      share_pct:
        params.totalCostPaise > 0
          ? Math.round((g.total_paise / params.totalCostPaise) * 1000) / 10
          : 0
    }));

  const expensesByCategory: CyclePnlCategoryRow[] = [...params.rawCategories]
    .sort((a, b) => b.total_paise - a.total_paise)
    .map((c) => ({
      ...c,
      share_pct:
        params.totalCostPaise > 0
          ? Math.round((c.total_paise / params.totalCostPaise) * 1000) / 10
          : 0
    }));

  let partnerSplit: CyclePnlPartnerSplit | null = null;
  if (params.partnership) {
    const revPct = params.partnership.revenue_share_pct;
    const partnerRevenue = Math.round((params.netRevenuePaise * revPct) / 100);
    const farmerRevenue = params.netRevenuePaise - partnerRevenue;
    const allocatedTotal =
      params.partnership.farmer_expense_paise + params.partnership.partner_expense_paise;
    const farmerExpense =
      allocatedTotal === params.totalCostPaise
        ? params.partnership.farmer_expense_paise
        : params.totalCostPaise - params.partnership.partner_expense_paise;

    partnerSplit = {
      partnership_id: params.partnership.id,
      partner_user_id: params.partnership.partner_user_id,
      partner_name: params.partnership.partner_name,
      revenue_share_pct: revPct,
      farmer_revenue_share_pct: Math.max(0, 100 - revPct),
      partner_revenue_paise: partnerRevenue,
      farmer_revenue_paise: farmerRevenue,
      partner_expense_paise: params.partnership.partner_expense_paise,
      farmer_expense_paise: farmerExpense,
      partner_net_paise: partnerRevenue - params.partnership.partner_expense_paise,
      farmer_net_paise: farmerRevenue - farmerExpense
    };
  }

  return {
    gross_revenue_paise: params.grossRevenuePaise,
    deductions_total_paise: params.deductionsTotalPaise,
    net_revenue_paise: params.netRevenuePaise,
    total_cost_paise: params.totalCostPaise,
    gross_profit_paise: grossProfitPaise,
    total_harvest_kg: roundedKg,
    cost_per_kg_paise: costPerKgPaise,
    break_even_rate_paise: breakEvenRatePaise,
    sales_count: params.salesCount,
    expenses_count: params.expensesCount,
    has_expenses: params.expensesCount > 0,
    has_sales: params.salesCount > 0,
    expenses_by_group: expensesByGroup,
    expenses_by_category: expensesByCategory,
    partner_split: partnerSplit
  };
}

interface CyclePnlAggDoc {
  _id: mongoose.Types.ObjectId;
  crop_name: string;
  variety: string;
  season_label: string;
  mode: string;
  status: string;
  area: number;
  planting_date: Date;
  expected_harvest_date: Date | null;
  end_date: Date | null;
  has_partnership: boolean;
  farm: Array<{ _id: mongoose.Types.ObjectId; name: string; village: string; district: string }>;
  plot: Array<{ name: string; area_unit: string }>;
  crop: Array<{ names?: { en?: string; mr?: string; hi?: string } }>;
  sales: Array<{
    quantity: number;
    unit: string;
    gross_paise: number;
    deductions_total_paise: number;
    net_paise: number;
  }>;
  expenses: Array<{
    _id: mongoose.Types.ObjectId;
    category_id: mongoose.Types.ObjectId;
    expense_date?: Date;
    description?: string;
    bill_photo_url?: string;
    bill_photo_key?: string;
    amount_paise: number;
    cat: Array<{
      _id: mongoose.Types.ObjectId;
      name: string;
      names?: { en?: string; mr?: string; hi?: string };
      group: string;
    }>;
    allocations: Array<{ party_type: 'farmer' | 'partner'; amount_paise: number }>;
  }>;
  partnerships: Array<{
    _id: mongoose.Types.ObjectId;
    partner_user_id: mongoose.Types.ObjectId;
    partner_name: string;
    revenue_share_pct: number;
    status: string;
  }>;
}

export async function cyclePnl(req: Request, cycleId: string): Promise<CyclePnlReport> {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);
  const farmMatch = getAggregateFarmMatch(req);

  const rows = await CropCycle.aggregate<CyclePnlAggDoc>([
    {
      $match: {
        ...farmMatch,
        _id: new mongoose.Types.ObjectId(cycleId)
      }
    },
    { $lookup: { from: 'farms', localField: 'farm_id', foreignField: '_id', as: 'farm' } },
    { $lookup: { from: 'plots', localField: 'plot_id', foreignField: '_id', as: 'plot' } },
    { $lookup: { from: 'crops', localField: 'crop_id', foreignField: '_id', as: 'crop' } },
    {
      $lookup: {
        from: 'sales',
        let: { cid: '$_id', fid: '$farm_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$cycle_id', '$$cid'] },
                  { $in: ['$status', ['posted', 'reversed']] }
                ]
              }
            }
          },
          {
            $project: {
              quantity: 1,
              unit: 1,
              gross_paise: 1,
              deductions_total_paise: 1,
              net_paise: 1
            }
          }
        ],
        as: 'sales'
      }
    },
    {
      $lookup: {
        from: 'expenses',
        let: { cid: '$_id', fid: '$farm_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$cycle_id', '$$cid'] },
                  { $in: ['$status', ['posted', 'reversed']] }
                ]
              }
            }
          },
          {
            $lookup: {
              from: 'expense_categories',
              localField: 'category_id',
              foreignField: '_id',
              as: 'cat'
            }
          },
          {
            $lookup: {
              from: 'expense_allocations',
              localField: '_id',
              foreignField: 'expense_id',
              as: 'allocations'
            }
          },
          {
            $sort: { expense_date: 1, created_at: 1, _id: 1 }
          },
          {
            $project: {
              category_id: 1,
              expense_date: 1,
              description: 1,
              bill_photo_url: 1,
              bill_photo_key: 1,
              amount_paise: 1,
              cat: { _id: 1, name: 1, names: 1, group: 1 },
              allocations: { party_type: 1, amount_paise: 1 }
            }
          }
        ],
        as: 'expenses'
      }
    },
    {
      $lookup: {
        from: 'partnerships',
        let: { cid: '$_id', fid: '$farm_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$cycle_id', '$$cid'] },
                  { $in: ['$status', ['draft', 'active', 'closed']] }
                ]
              }
            }
          },
          { $sort: { created_at: -1 } },
          {
            $project: {
              partner_user_id: 1,
              partner_name: 1,
              revenue_share_pct: 1,
              status: 1
            }
          }
        ],
        as: 'partnerships'
      }
    }
  ]);

  const doc = rows[0];
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }

  let grossRevenuePaise = 0;
  let deductionsTotalPaise = 0;
  let netRevenuePaise = 0;
  let totalHarvestKg = 0;
  for (const s of doc.sales) {
    grossRevenuePaise += s.gross_paise;
    deductionsTotalPaise += s.deductions_total_paise;
    netRevenuePaise += s.net_paise;
    totalHarvestKg += convertQuantityToKg(s.quantity, s.unit);
  }

  let totalCostPaise = 0;
  let farmerExpPaise = 0;
  let partnerExpPaise = 0;
  const groupMap = new Map<string, { group: string; total_paise: number; count: number }>();
  const catMap = new Map<
    string,
    {
      category_id: string;
      category_name: string;
      names: { en?: string; mr?: string; hi?: string } | null;
      group: string;
      total_paise: number;
      count: number;
    }
  >();

  const expenseRows: CyclePnlExpenseRow[] = [];

  for (const exp of doc.expenses) {
    totalCostPaise += exp.amount_paise;
    const catDoc = exp.cat[0];
    const groupKey = catDoc?.group ?? 'other';
    expenseRows.push({
      id: exp._id.toString(),
      expense_date: exp.expense_date ?? doc.planting_date,
      category_name: catDoc?.name ?? 'Other',
      names: catDoc?.names ?? { en: catDoc?.name ?? 'Other', mr: '', hi: '' },
      description: (exp.description ?? '').trim(),
      amount_paise: exp.amount_paise,
      has_bill_photo: Boolean((exp.bill_photo_url ?? '').trim() || (exp.bill_photo_key ?? '').trim())
    });
    const existingGroup = groupMap.get(groupKey) ?? { group: groupKey, total_paise: 0, count: 0 };
    existingGroup.total_paise += exp.amount_paise;
    existingGroup.count += 1;
    groupMap.set(groupKey, existingGroup);

    const catId = exp.category_id.toString();
    const existingCat = catMap.get(catId) ?? {
      category_id: catId,
      category_name: catDoc?.name ?? 'Other',
      names: catDoc?.names ?? { en: catDoc?.name ?? 'Other', mr: '', hi: '' },
      group: groupKey,
      total_paise: 0,
      count: 0
    };
    existingCat.total_paise += exp.amount_paise;
    existingCat.count += 1;
    catMap.set(catId, existingCat);

    for (const alloc of exp.allocations) {
      if (alloc.party_type === 'partner') {
        partnerExpPaise += alloc.amount_paise;
      } else {
        farmerExpPaise += alloc.amount_paise;
      }
    }
  }

  const pDoc = doc.has_partnership ? doc.partnerships[0] ?? null : null;
  const metrics = computeCyclePnlMetrics({
    grossRevenuePaise,
    deductionsTotalPaise,
    netRevenuePaise,
    totalCostPaise,
    totalHarvestKg,
    expensesCount: doc.expenses.length,
    salesCount: doc.sales.length,
    rawGroups: Array.from(groupMap.values()),
    rawCategories: Array.from(catMap.values()),
    partnership: pDoc
      ? {
          id: pDoc._id.toString(),
          partner_user_id: pDoc.partner_user_id.toString(),
          partner_name: pDoc.partner_name,
          revenue_share_pct: pDoc.revenue_share_pct,
          farmer_expense_paise: farmerExpPaise,
          partner_expense_paise: partnerExpPaise
        }
      : null
  });

  const farmDoc = doc.farm[0] ?? null;
  const plotDoc = doc.plot[0] ?? null;
  const cropDoc = doc.crop[0] ?? null;

  let ledgerHeadHash: string | null = null;
  let ledgerVerifiedCount = 0;
  if (pDoc && farmDoc) {
    const integrity = await verifyPartnerLedgerChain(pDoc._id.toString(), {
      farmId: farmDoc._id.toString()
    });
    if (
      integrity.total_entries > 0 &&
      /^[a-f0-9]{16,128}$/i.test(integrity.head_hash)
    ) {
      ledgerHeadHash = integrity.head_hash;
      ledgerVerifiedCount = integrity.verified_count;
    }
  }

  return {
    cycle: {
      id: doc._id.toString(),
      crop_name: doc.crop_name,
      crop_names: cropDoc?.names ?? { en: doc.crop_name, mr: '', hi: '' },
      variety: doc.variety ?? '',
      season_label: doc.season_label ?? '',
      mode: doc.mode ?? 'batch',
      status: doc.status ?? 'active',
      area: doc.area ?? 0,
      area_unit: plotDoc?.area_unit ?? 'guntha',
      plot_name: plotDoc?.name ?? null,
      planting_date: doc.planting_date,
      expected_harvest_date: doc.expected_harvest_date ?? null,
      end_date: doc.end_date ?? null,
      has_partnership: Boolean(doc.has_partnership)
    },
    farm: farmDoc
      ? {
          id: farmDoc._id.toString(),
          name: farmDoc.name,
          village: farmDoc.village ?? '',
          district: farmDoc.district ?? ''
        }
      : null,
    ...metrics,
    expense_rows: expenseRows,
    ledger_head_hash: ledgerHeadHash,
    ledger_verified_count: ledgerVerifiedCount
  };
}

export interface PartnerStatementReport {
  partnership: {
    id: string;
    cycle_id: string;
    partner_user_id: string;
    partner_name: string;
    partner_phone: string;
    revenue_share_pct: number;
    start_date: Date;
    end_date: Date | null;
    status: string;
    settled_at: Date | null;
    settled_paise: number;
    settlement_note: string;
    settlement_status: '' | 'pending' | 'attested' | 'disputed';
    settlement_proposed_at: Date | null;
    settlement_dispute_deadline_at: Date | null;
    settlement_dispute_reason: string;
    pending_settlement: {
      amount_paise: number;
      proposed_at: Date;
      mode: string;
      note: string;
    } | null;
    owner_attested_at: Date | null;
    owner_attested_by: string | null;
    owner_attested_method: string;
    partner_attested_at: Date | null;
    partner_attested_by: string | null;
    partner_attested_method: string;
  };
  integrity: LedgerIntegrityReport;
  farmer_name: string;
  cycle: {
    id: string;
    crop_name: string;
    season_label: string;
    status: string;
  } | null;
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  period: { from: string | null; to: string | null };
  opening_balance_paise: number;
  lines: Array<{
    id: string;
    entry_date: Date;
    type: string;
    narration: string;
    debit_paise: number;
    credit_paise: number;
    running_balance_paise: number;
    is_reversal: boolean;
    has_bill_photo?: boolean;
  }>;
  total_debit_paise: number;
  total_credit_paise: number;
  balance_paise: number;
  summary_sentence: string;
  summary_sentence_mr: string;
  summary_sentence_hi: string;
}

interface PartnerStmtAggDoc {
  _id: mongoose.Types.ObjectId;
  farm_id: mongoose.Types.ObjectId;
  cycle_id: mongoose.Types.ObjectId;
  partner_user_id: mongoose.Types.ObjectId;
  partner_name: string;
  revenue_share_pct: number;
  start_date: Date;
  end_date: Date | null;
  status: string;
  settled_at: Date | null;
  settled_paise: number;
  settlement_note: string;
  settlement_status?: '' | 'pending' | 'attested' | 'disputed';
  settlement_proposed_at?: Date | null;
  settlement_dispute_deadline_at?: Date | null;
  settlement_dispute_reason?: string;
  settlements?: Array<{
    amount_paise: number;
    mode: string;
    settled_at: Date;
    note?: string;
    settlement_status: string;
  }>;
  owner_attested_at?: Date | null;
  owner_attested_by?: mongoose.Types.ObjectId | null;
  owner_attested_method?: string;
  partner_attested_at?: Date | null;
  partner_attested_by?: mongoose.Types.ObjectId | null;
  partner_attested_method?: string;
  farm: Array<{ _id: mongoose.Types.ObjectId; name: string; village: string; district: string }>;
  cycle: Array<{ _id: mongoose.Types.ObjectId; crop_name: string; season_label: string; status: string }>;
  partner_user: Array<{ phone: string }>;
  opening: Array<{ credit: number; debit: number }>;
  lines: Array<{
    _id: mongoose.Types.ObjectId;
    entry_date: Date;
    type: string;
    ref_type?: string;
    ref_id?: mongoose.Types.ObjectId | null;
    narration: string;
    debit_paise: number;
    credit_paise: number;
    is_reversal: boolean;
    created_at?: Date;
  }>;
}

export async function partnerStatement(
  req: Request,
  partnershipId: string,
  options: { from?: string; to?: string } = {}
): Promise<PartnerStatementReport> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const matchStage: Record<string, unknown> = {
    ...farmMatch,
    _id: new mongoose.Types.ObjectId(partnershipId)
  };
  if (scope.role === 'partner') {
    matchStage.partner_user_id = new mongoose.Types.ObjectId(scope.userId);
  }

  const fromDate = options.from ? parseDateInput(options.from) : null;
  const toDate = options.to ? parseDateInput(options.to) : null;
  if (toDate) {
    toDate.setUTCHours(23, 59, 59, 999);
  }

  const lineExprs: Array<Record<string, unknown>> = [
    { $eq: ['$farm_id', '$$fid'] },
    { $eq: ['$partnership_id', '$$pid'] },
    { $ne: ['$status', 'void'] }
  ];
  if (fromDate) {
    lineExprs.push({ $gte: ['$entry_date', fromDate] });
  }
  if (toDate) {
    lineExprs.push({ $lte: ['$entry_date', toDate] });
  }

  const rows = await Partnership.aggregate<PartnerStmtAggDoc>([
    { $match: matchStage },
    { $lookup: { from: 'farms', localField: 'farm_id', foreignField: '_id', as: 'farm' } },
    { $lookup: { from: 'crop_cycles', localField: 'cycle_id', foreignField: '_id', as: 'cycle' } },
    { $lookup: { from: 'users', localField: 'partner_user_id', foreignField: '_id', as: 'partner_user' } },
    ...(fromDate
      ? [
          {
            $lookup: {
              from: 'partner_ledger',
              let: { pid: '$_id', fid: '$farm_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$farm_id', '$$fid'] },
                        { $eq: ['$partnership_id', '$$pid'] },
                        { $ne: ['$status', 'void'] },
                        { $lt: ['$entry_date', fromDate] }
                      ]
                    }
                  }
                },
                {
                  $group: {
                    _id: null,
                    credit: { $sum: '$credit_paise' },
                    debit: { $sum: '$debit_paise' }
                  }
                }
              ],
              as: 'opening'
            }
          }
        ]
      : [{ $addFields: { opening: [] } }]),
    {
      $lookup: {
        from: 'partner_ledger',
        let: { pid: '$_id', fid: '$farm_id' },
        pipeline: [
          { $match: { $expr: { $and: lineExprs } } },
          { $sort: { entry_date: 1, created_at: 1, _id: 1 } },
          {
            $project: {
              entry_date: 1,
              type: 1,
              ref_type: 1,
              ref_id: 1,
              narration: 1,
              debit_paise: 1,
              credit_paise: 1,
              is_reversal: 1,
              created_at: 1
            }
          }
        ],
        as: 'lines'
      }
    }
  ]);

  const doc = rows[0];
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const openingRow = doc.opening[0];
  const openingBalancePaise = openingRow ? openingRow.credit - openingRow.debit : 0;

  const expenseRefIds = doc.lines
    .filter((row) => row.ref_type === 'expense' && row.ref_id)
    .map((row) => row.ref_id!);
  const photoExpenses =
    expenseRefIds.length > 0
      ? await Expense.find({
          farm_id: doc.farm_id,
          _id: { $in: expenseRefIds },
          $or: [{ bill_photo_url: { $ne: '' } }, { bill_photo_key: { $ne: '' } }]
        })
          .select('_id')
          .lean()
      : [];
  const expenseIdsWithPhoto = new Set(photoExpenses.map((e) => e._id.toString()));

  let running = openingBalancePaise;
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  const lines = doc.lines.map((row) => {
    totalDebitPaise += row.debit_paise;
    totalCreditPaise += row.credit_paise;
    running += row.credit_paise - row.debit_paise;
    return {
      id: row._id.toString(),
      entry_date: row.entry_date,
      type: row.type,
      narration: row.narration,
      debit_paise: row.debit_paise,
      credit_paise: row.credit_paise,
      running_balance_paise: running,
      is_reversal: Boolean(row.is_reversal),
      has_bill_photo: Boolean(row.ref_id && expenseIdsWithPhoto.has(row.ref_id.toString()))
    };
  });

  const farmDoc = doc.farm[0] ?? null;
  const cycleDoc = doc.cycle[0] ?? null;
  const [integrity, ownerDoc] = await Promise.all([
    verifyPartnerLedgerChain(doc._id.toString(), {
      farmId: doc.farm_id.toString()
    }),
    User.findOne({ farm_id: doc.farm_id, role: 'owner', is_active: true }).select('name').lean()
  ]);

  return {
    farmer_name: ownerDoc?.name ?? farmDoc?.name ?? 'Farmer',
    partnership: {
      id: doc._id.toString(),
      cycle_id: doc.cycle_id.toString(),
      partner_user_id: doc.partner_user_id.toString(),
      partner_name: doc.partner_name,
      partner_phone: doc.partner_user[0]?.phone ?? '',
      revenue_share_pct: doc.revenue_share_pct,
      start_date: doc.start_date,
      end_date: doc.end_date ?? null,
      status: doc.status,
      settled_at: doc.settled_at ?? null,
      settled_paise: doc.settled_paise ?? 0,
      settlement_note: doc.settlement_note ?? '',
      settlement_status: doc.settlement_status ?? '',
      settlement_proposed_at: doc.settlement_proposed_at ?? null,
      settlement_dispute_deadline_at: doc.settlement_dispute_deadline_at ?? null,
      settlement_dispute_reason: doc.settlement_dispute_reason ?? '',
      pending_settlement: (() => {
        const pendingEntry = (doc.settlements ?? []).find(
          (s) => s.settlement_status === 'pending' && s.amount_paise > 0
        );
        if (!pendingEntry) return null;
        return {
          amount_paise: pendingEntry.amount_paise,
          proposed_at: doc.settlement_proposed_at ?? pendingEntry.settled_at,
          mode: pendingEntry.mode,
          note: pendingEntry.note ?? ''
        };
      })(),
      owner_attested_at: doc.owner_attested_at ?? null,
      owner_attested_by: doc.owner_attested_by ? doc.owner_attested_by.toString() : null,
      owner_attested_method: doc.owner_attested_method ?? '',
      partner_attested_at: doc.partner_attested_at ?? null,
      partner_attested_by: doc.partner_attested_by ? doc.partner_attested_by.toString() : null,
      partner_attested_method: doc.partner_attested_method ?? ''
    },
    integrity,
    cycle: cycleDoc
      ? {
          id: cycleDoc._id.toString(),
          crop_name: cycleDoc.crop_name,
          season_label: cycleDoc.season_label ?? '',
          status: cycleDoc.status ?? ''
        }
      : null,
    farm: farmDoc
      ? {
          id: farmDoc._id.toString(),
          name: farmDoc.name,
          village: farmDoc.village ?? '',
          district: farmDoc.district ?? ''
        }
      : null,
    period: {
      from: options.from ?? null,
      to: options.to ?? null
    },
    opening_balance_paise: openingBalancePaise,
    lines,
    total_debit_paise: totalDebitPaise,
    total_credit_paise: totalCreditPaise,
    balance_paise: running,
    summary_sentence: formatBalanceSentence(doc.partner_name, running),
    summary_sentence_mr: formatMarathiBalanceSentence(doc.partner_name, running),
    summary_sentence_hi: formatHindiBalanceSentence(doc.partner_name, running)
  };
}

export interface SettlementReceiptReport {
  receipt_id: string;
  partnership_id: string;
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  cycle: {
    id: string;
    crop_name: string;
    season_label: string;
  } | null;
  farmer_name: string;
  partner_name: string;
  amount_paise: number;
  amount_words: string;
  mode: string;
  settled_at: Date;
  period_from: Date | string | null;
  period_to: Date | string | null;
  note: string;
  settlement_status: '' | 'pending' | 'attested' | 'disputed';
  owner_attested_at: Date | null;
  partner_attested_at: Date | null;
  owner_attested_method: string;
  partner_attested_method: string;
  direction: 'farmer_pays_partner' | 'partner_pays_farmer';
  summary_sentence: string;
  summary_sentence_mr: string;
  summary_sentence_hi: string;
}

export async function settlementReceipt(
  req: Request,
  partnershipId: string,
  settlementId?: string,
  lang?: ReportLang
): Promise<SettlementReceiptReport> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  const scope = getScope(req);
  let resolvedLang: ReportLang;
  if (lang) {
    resolvedLang = lang;
  } else if (req.query?.lang === 'en' || req.query?.lang === 'mr' || req.query?.lang === 'hi') {
    resolvedLang = parseReportLang(req.query.lang);
  } else if (scope.userId) {
    const caller = await User.findById(scope.userId).select('language').lean();
    resolvedLang = parseReportLang(caller?.language);
  } else {
    resolvedLang = 'en';
  }
  const farmMatch = getAggregateFarmMatch(req);
  const filter: Record<string, unknown> = {
    ...farmMatch,
    _id: new mongoose.Types.ObjectId(partnershipId)
  };
  if (scope.role === 'partner') {
    filter.partner_user_id = new mongoose.Types.ObjectId(scope.userId);
  }

  const partnership = await Partnership.findOne(filter).lean();
  if (!partnership) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const [farmDoc, cycleDoc, ownerDoc] = await Promise.all([
    Farm.findById(partnership.farm_id).select('name village district owner_user_id').lean(),
    CropCycle.findById(partnership.cycle_id).select('crop_name season_label planting_date end_date').lean(),
    User.findOne({ farm_id: partnership.farm_id, role: 'owner', is_active: true })
      .select('name')
      .lean()
  ]);

  const settlementsList = partnership.settlements ?? [];
  const chosenSettlement = settlementId
    ? settlementsList.find((s) => s._id?.toString() === settlementId)
    : settlementsList[settlementsList.length - 1];

  const amountPaise = chosenSettlement
    ? chosenSettlement.amount_paise
    : partnership.settled_paise ?? 0;

  if (amountPaise <= 0 && !partnership.settled_at) {
    throw new AppError(
      404,
      'NO_SETTLEMENT',
      'No settlement payment has been recorded for this partnership yet'
    );
  }

  const direction: 'farmer_pays_partner' | 'partner_pays_farmer' =
    chosenSettlement && chosenSettlement.balance_before_paise < 0
      ? 'partner_pays_farmer'
      : (partnership.balance_paise ?? 0) < 0
        ? 'partner_pays_farmer'
        : 'farmer_pays_partner';

  const farmerName = ownerDoc?.name ?? farmDoc?.name ?? 'Farmer';
  const partnerName = partnership.partner_name;
  const settledAt = chosenSettlement?.settled_at ?? partnership.settled_at ?? new Date();
  const periodFrom = partnership.start_date ?? cycleDoc?.planting_date ?? null;
  const periodTo = settledAt ?? partnership.end_date ?? cycleDoc?.end_date ?? null;
  const settlementStatus = (chosenSettlement?.settlement_status ??
    partnership.settlement_status ??
    'pending') as '' | 'pending' | 'attested' | 'disputed';

  const signedSentenceInput = direction === 'partner_pays_farmer' ? -amountPaise : amountPaise;

  return {
    receipt_id: chosenSettlement?._id?.toString() ?? partnership._id.toString(),
    partnership_id: partnership._id.toString(),
    farm: farmDoc
      ? {
          id: farmDoc._id.toString(),
          name: farmDoc.name,
          village: farmDoc.village ?? '',
          district: farmDoc.district ?? ''
        }
      : null,
    cycle: cycleDoc
      ? {
          id: cycleDoc._id.toString(),
          crop_name: cycleDoc.crop_name,
          season_label: cycleDoc.season_label ?? ''
        }
      : null,
    farmer_name: farmerName,
    partner_name: partnerName,
    amount_paise: amountPaise,
    amount_words: amountToIndianWords(amountPaise, resolvedLang),
    mode: (chosenSettlement?.mode ?? 'cash').toUpperCase(),
    settled_at: settledAt,
    period_from: periodFrom,
    period_to: periodTo,
    note: chosenSettlement?.note ?? partnership.settlement_note ?? '',
    settlement_status: settlementStatus,
    owner_attested_at: chosenSettlement?.owner_attested_at ?? partnership.owner_attested_at ?? null,
    partner_attested_at:
      chosenSettlement?.partner_attested_at ?? partnership.partner_attested_at ?? null,
    owner_attested_method:
      chosenSettlement?.owner_attested_method || partnership.owner_attested_method || 'session',
    partner_attested_method:
      chosenSettlement?.partner_attested_method || partnership.partner_attested_method || '',
    direction,
    summary_sentence: formatBalanceSentence(partnerName, signedSentenceInput),
    summary_sentence_mr: formatMarathiBalanceSentence(partnerName, signedSentenceInput),
    summary_sentence_hi: formatHindiBalanceSentence(partnerName, signedSentenceInput)
  };
}

export interface WorkerStatementReport {
  worker: {
    id: string;
    name: string;
    phone: string;
    village: string;
    wage_type: string;
    daily_rate_paise: number;
    hourly_rate_paise: number;
    piece_rate_paise: number;
  };
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  period: { from: string | null; to: string | null };
  opening_balance_paise: number;
  total_days: number;
  total_hours: number;
  total_pieces: number;
  earned_paise: number;
  paid_paise: number;
  balance_paise: number;
  attendance_rows: Array<{
    id: string;
    work_date: Date;
    cycle_id: string;
    crop_name: string | null;
    employer_type: 'farmer' | 'partner';
    employer_name: string;
    wage_type: string;
    day_fraction: number;
    hours_worked: number;
    pieces: number;
    rate_paise: number;
    amount_paise: number;
  }>;
  payment_rows: Array<{
    id: string;
    payment_date: Date;
    type: string;
    mode: string;
    payment_ref: string;
    covers_from: Date | null;
    covers_to: Date | null;
    amount_paise: number;
    notes: string;
  }>;
}

interface WorkerStmtAggDoc {
  _id: mongoose.Types.ObjectId;
  name: string;
  phone: string;
  village: string;
  wage_type: string;
  daily_rate_paise: number;
  hourly_rate_paise: number;
  piece_rate_paise: number;
  farm: Array<{ _id: mongoose.Types.ObjectId; name: string; village: string; district: string }>;
  open_wages: Array<{ total: number }>;
  open_payments: Array<{ total: number }>;
  attendance_rows: Array<{
    _id: mongoose.Types.ObjectId;
    work_date: Date;
    cycle_id: mongoose.Types.ObjectId;
    employer_type: 'farmer' | 'partner';
    wage_type: string;
    day_fraction: number;
    hours_worked: number;
    pieces: number;
    rate_paise: number;
    wage_paise: number;
    overtime_paise: number;
    cycle: Array<{ crop_name: string }>;
    employer: Array<{ name: string }>;
  }>;
  payment_rows: Array<{
    _id: mongoose.Types.ObjectId;
    payment_date: Date;
    type: string;
    mode: string;
    payment_ref: string;
    covers_from: Date | null;
    covers_to: Date | null;
    amount_paise: number;
    notes: string;
  }>;
}

export async function workerStatement(
  req: Request,
  workerId: string,
  options: { from?: string; to?: string } = {}
): Promise<WorkerStatementReport> {
  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }
  const scope = getScope(req);
  if (scope.role === 'worker' && workerId !== scope.userId) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }
  const farmMatch = getAggregateFarmMatch(req);

  const fromDate = options.from ? parseDateInput(options.from) : null;
  const toDate = options.to ? parseDateInput(options.to) : null;
  if (toDate) {
    toDate.setUTCHours(23, 59, 59, 999);
  }

  const partnerCycleObjIds =
    scope.role === 'partner' ? scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id)) : null;

  const attExprs: Array<Record<string, unknown>> = [
    { $eq: ['$farm_id', '$$fid'] },
    { $eq: ['$worker_id', '$$wid'] },
    { $eq: ['$status', 'approved'] }
  ];
  if (partnerCycleObjIds) {
    attExprs.push({ $in: ['$cycle_id', partnerCycleObjIds] });
  }
  if (fromDate) attExprs.push({ $gte: ['$work_date', fromDate] });
  if (toDate) attExprs.push({ $lte: ['$work_date', toDate] });

  const payExprs: Array<Record<string, unknown>> = [
    { $eq: ['$farm_id', '$$fid'] },
    { $eq: ['$worker_id', '$$wid'] },
    { $ne: ['$status', 'void'] }
  ];
  if (fromDate) payExprs.push({ $gte: ['$payment_date', fromDate] });
  if (toDate) payExprs.push({ $lte: ['$payment_date', toDate] });

  const rows = await User.aggregate<WorkerStmtAggDoc>([
    {
      $match: {
        ...farmMatch,
        _id: new mongoose.Types.ObjectId(workerId),
        role: 'worker'
      }
    },
    { $lookup: { from: 'farms', localField: 'farm_id', foreignField: '_id', as: 'farm' } },
    ...(fromDate
      ? [
          {
            $lookup: {
              from: 'attendance',
              let: { wid: '$_id', fid: '$farm_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$farm_id', '$$fid'] },
                        { $eq: ['$worker_id', '$$wid'] },
                        { $eq: ['$status', 'approved'] },
                        { $lt: ['$work_date', fromDate] }
                      ]
                    }
                  }
                },
                { $group: { _id: null, total: { $sum: { $add: ['$wage_paise', '$overtime_paise'] } } } }
              ],
              as: 'open_wages'
            }
          },
          {
            $lookup: {
              from: 'worker_payments',
              let: { wid: '$_id', fid: '$farm_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$farm_id', '$$fid'] },
                        { $eq: ['$worker_id', '$$wid'] },
                        { $ne: ['$status', 'void'] },
                        { $lt: ['$payment_date', fromDate] }
                      ]
                    }
                  }
                },
                { $group: { _id: null, total: { $sum: '$amount_paise' } } }
              ],
              as: 'open_payments'
            }
          }
        ]
      : [{ $addFields: { open_wages: [], open_payments: [] } }]),
    {
      $lookup: {
        from: 'attendance',
        let: { wid: '$_id', fid: '$farm_id' },
        pipeline: [
          { $match: { $expr: { $and: attExprs } } },
          { $sort: { work_date: 1, _id: 1 } },
          { $lookup: { from: 'crop_cycles', localField: 'cycle_id', foreignField: '_id', as: 'cycle' } },
          { $lookup: { from: 'users', localField: 'employer_user_id', foreignField: '_id', as: 'employer' } }
        ],
        as: 'attendance_rows'
      }
    },
    {
      $lookup: {
        from: 'worker_payments',
        let: { wid: '$_id', fid: '$farm_id' },
        pipeline: [
          { $match: { $expr: { $and: payExprs } } },
          { $sort: { payment_date: 1, _id: 1 } }
        ],
        as: 'payment_rows'
      }
    }
  ]);

  const doc = rows[0];
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }

  const openingWages = doc.open_wages[0]?.total ?? 0;
  const openingPayments = doc.open_payments[0]?.total ?? 0;
  const openingBalancePaise = openingWages - openingPayments;

  let totalDays = 0;
  let totalHours = 0;
  let totalPieces = 0;
  let earnedPaise = 0;

  const attendanceRows = doc.attendance_rows.map((a) => {
    const amount = (a.wage_paise ?? 0) + (a.overtime_paise ?? 0);
    totalDays += a.day_fraction ?? 0;
    totalHours += a.hours_worked ?? 0;
    totalPieces += a.pieces ?? 0;
    earnedPaise += amount;
    return {
      id: a._id.toString(),
      work_date: a.work_date,
      cycle_id: a.cycle_id.toString(),
      crop_name: a.cycle[0]?.crop_name ?? null,
      employer_type: a.employer_type ?? 'farmer',
      employer_name: a.employer[0]?.name ?? (a.employer_type === 'partner' ? 'Partner' : 'Farmer'),
      wage_type: a.wage_type ?? 'daily',
      day_fraction: a.day_fraction ?? 1,
      hours_worked: a.hours_worked ?? 0,
      pieces: a.pieces ?? 0,
      rate_paise: a.rate_paise ?? 0,
      amount_paise: amount
    };
  });

  let paidPaise = 0;
  const paymentRows = doc.payment_rows.map((p) => {
    paidPaise += p.amount_paise ?? 0;
    return {
      id: p._id.toString(),
      payment_date: p.payment_date,
      type: p.type,
      mode: p.mode ?? 'cash',
      payment_ref: p.payment_ref ?? '',
      covers_from: p.covers_from ?? null,
      covers_to: p.covers_to ?? null,
      amount_paise: p.amount_paise,
      notes: p.notes ?? ''
    };
  });

  const farmDoc = doc.farm[0] ?? null;

  return {
    worker: {
      id: doc._id.toString(),
      name: doc.name,
      phone: doc.phone,
      village: doc.village ?? '',
      wage_type: doc.wage_type ?? 'daily',
      daily_rate_paise: doc.daily_rate_paise ?? 0,
      hourly_rate_paise: doc.hourly_rate_paise ?? 0,
      piece_rate_paise: doc.piece_rate_paise ?? 0
    },
    farm: farmDoc
      ? {
          id: farmDoc._id.toString(),
          name: farmDoc.name,
          village: farmDoc.village ?? '',
          district: farmDoc.district ?? ''
        }
      : null,
    period: {
      from: options.from ?? null,
      to: options.to ?? null
    },
    opening_balance_paise: openingBalancePaise,
    total_days: Math.round(totalDays * 100) / 100,
    total_hours: Math.round(totalHours * 100) / 100,
    total_pieces: totalPieces,
    earned_paise: earnedPaise,
    paid_paise: paidPaise,
    balance_paise: openingBalancePaise + earnedPaise - paidPaise,
    attendance_rows: attendanceRows,
    payment_rows: paymentRows
  };
}

export interface CashflowWeekRow {
  week_start: string;
  week_end: string;
  inflow_paise: number;
  outflow_paise: number;
  net_paise: number;
  running_position_paise: number;
}

export interface CashflowReport {
  farm_id: string;
  period: { from: string | null; to: string | null };
  total_inflow_paise: number;
  total_outflow_paise: number;
  net_cashflow_paise: number;
  weeks: CashflowWeekRow[];
}

export function getMondayWeekStartYmd(date: Date): string {
  const d = new Date(date.getTime() + 330 * 60 * 1000); // shift to IST calendar day
  const day = d.getUTCDay(); // 0 Sun .. 6 Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

export function buildWeeklyCashflow(
  events: ReadonlyArray<{ date: Date; direction: 'in' | 'out'; amount_paise: number }>
): {
  weeks: CashflowWeekRow[];
  total_inflow_paise: number;
  total_outflow_paise: number;
  net_cashflow_paise: number;
} {
  const map = new Map<string, { inflow: number; outflow: number }>();
  for (const ev of events) {
    if (!ev.date || ev.amount_paise <= 0) continue;
    const wk = getMondayWeekStartYmd(new Date(ev.date));
    const entry = map.get(wk) ?? { inflow: 0, outflow: 0 };
    if (ev.direction === 'in') {
      entry.inflow += ev.amount_paise;
    } else {
      entry.outflow += ev.amount_paise;
    }
    map.set(wk, entry);
  }

  const sortedWeeks = Array.from(map.keys()).sort();
  let running = 0;
  let totalIn = 0;
  let totalOut = 0;

  const weeks: CashflowWeekRow[] = sortedWeeks.map((weekStart) => {
    const bucket = map.get(weekStart)!;
    const startObj = new Date(`${weekStart}T00:00:00.000Z`);
    const endObj = new Date(startObj.getTime() + 6 * 86_400_000);
    const net = bucket.inflow - bucket.outflow;
    running += net;
    totalIn += bucket.inflow;
    totalOut += bucket.outflow;

    return {
      week_start: weekStart,
      week_end: endObj.toISOString().slice(0, 10),
      inflow_paise: bucket.inflow,
      outflow_paise: bucket.outflow,
      net_paise: net,
      running_position_paise: running
    };
  });

  return {
    weeks,
    total_inflow_paise: totalIn,
    total_outflow_paise: totalOut,
    net_cashflow_paise: totalIn - totalOut
  };
}

interface CashflowAggDoc {
  _id: mongoose.Types.ObjectId;
  receipt_inflows: Array<{ date: Date; amount_paise: number }>;
  cash_sales_inflows: Array<{ date: Date; amount_paise: number }>;
  expense_outflows: Array<{ date: Date; amount_paise: number }>;
  worker_payment_outflows: Array<{ date: Date; amount_paise: number }>;
}

export async function cashflow(
  req: Request,
  options: { from?: string; to?: string } = {}
): Promise<CashflowReport> {
  const scope = getScope(req);
  if (!scope.farmId || !mongoose.Types.ObjectId.isValid(scope.farmId)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'farm_id is required for cashflow report');
  }

  const farmObj = new mongoose.Types.ObjectId(scope.farmId);
  const fromDate = options.from ? parseDateInput(options.from) : null;
  const toDate = options.to ? parseDateInput(options.to) : null;
  if (toDate) toDate.setUTCHours(23, 59, 59, 999);

  const partnerCycleIds =
    scope.role === 'partner' ? scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id)) : null;

  const dateCond = (field: string) => {
    const conds: Array<Record<string, unknown>> = [];
    if (fromDate) conds.push({ $gte: [field, fromDate] });
    if (toDate) conds.push({ $lte: [field, toDate] });
    return conds;
  };

  const rows = await Farm.aggregate<CashflowAggDoc>([
    { $match: { _id: farmObj } },
    {
      $lookup: {
        from: 'receipts',
        let: { fid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $ne: ['$status', 'void'] },
                  ...dateCond('$received_on')
                ]
              }
            }
          },
          ...(partnerCycleIds
            ? [
                {
                  $lookup: {
                    from: 'sales',
                    localField: 'sale_id',
                    foreignField: '_id',
                    as: 'sale_doc'
                  }
                },
                {
                  $match: {
                    'sale_doc.cycle_id': { $in: partnerCycleIds }
                  }
                }
              ]
            : []),
          { $project: { date: '$received_on', amount_paise: 1 } }
        ],
        as: 'receipt_inflows'
      }
    },
    {
      $lookup: {
        from: 'sales',
        let: { fid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $ne: ['$status', 'void'] },
                  { $eq: ['$payment_status', 'paid'] },
                  ...(partnerCycleIds ? [{ $in: ['$cycle_id', partnerCycleIds] }] : []),
                  ...dateCond('$sale_date')
                ]
              }
            }
          },
          {
            $lookup: {
              from: 'receipts',
              let: { sid: '$_id', sfid: '$farm_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$farm_id', '$$sfid'] },
                        { $eq: ['$sale_id', '$$sid'] },
                        { $ne: ['$status', 'void'] }
                      ]
                    }
                  }
                }
              ],
              as: 'recs'
            }
          },
          { $match: { $expr: { $eq: [{ $size: '$recs' }, 0] } } },
          { $project: { date: '$sale_date', amount_paise: '$net_paise' } }
        ],
        as: 'cash_sales_inflows'
      }
    },
    {
      $lookup: {
        from: 'expenses',
        let: { fid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $in: ['$status', ['posted', 'reversed']] },
                  { $ne: ['$source', 'attendance'] },
                  ...(partnerCycleIds ? [{ $in: ['$cycle_id', partnerCycleIds] }] : []),
                  ...dateCond('$expense_date')
                ]
              }
            }
          },
          { $project: { date: '$expense_date', amount_paise: 1 } }
        ],
        as: 'expense_outflows'
      }
    },
    ...(scope.role === 'partner'
      ? [{ $addFields: { worker_payment_outflows: [] } }]
      : [
          {
            $lookup: {
              from: 'worker_payments',
              let: { fid: '$_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$farm_id', '$$fid'] },
                        { $ne: ['$status', 'void'] },
                        ...dateCond('$payment_date')
                      ]
                    }
                  }
                },
                { $project: { date: '$payment_date', amount_paise: 1 } }
              ],
              as: 'worker_payment_outflows'
            }
          }
        ])
  ]);

  const doc = rows[0];
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const events: Array<{ date: Date; direction: 'in' | 'out'; amount_paise: number }> = [
    ...doc.receipt_inflows.map((r) => ({
      date: r.date,
      direction: 'in' as const,
      amount_paise: r.amount_paise
    })),
    ...doc.cash_sales_inflows.map((s) => ({
      date: s.date,
      direction: 'in' as const,
      amount_paise: s.amount_paise
    })),
    ...doc.expense_outflows.map((e) => ({
      date: e.date,
      direction: 'out' as const,
      amount_paise: e.amount_paise
    })),
    ...doc.worker_payment_outflows.map((w) => ({
      date: w.date,
      direction: 'out' as const,
      amount_paise: w.amount_paise
    }))
  ];

  const computed = buildWeeklyCashflow(events);
  return {
    farm_id: scope.farmId,
    period: { from: options.from ?? null, to: options.to ?? null },
    ...computed
  };
}

export interface ReceivablesReportResult {
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  summary: {
    bucket_0_15_paise: number;
    bucket_16_30_paise: number;
    bucket_31_60_paise: number;
    bucket_60_plus_paise: number;
    total_outstanding_paise: number;
  };
  buyers: Array<{
    buyer_name: string;
    buyer_type: string;
    outstanding_paise: number;
    oldest_sale_date: Date;
    oldest_age_days: number;
    bucket_0_15_paise: number;
    bucket_16_30_paise: number;
    bucket_31_60_paise: number;
    bucket_60_plus_paise: number;
    sales_count: number;
  }>;
}

export async function receivablesReport(req: Request): Promise<ReceivablesReportResult> {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const matchFilter: Record<string, unknown> = {
    ...farmMatch,
    status: { $ne: 'void' },
    payment_status: { $ne: 'paid' }
  };
  if (scope.role === 'partner') {
    matchFilter.cycle_id = {
      $in: scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id))
    };
  }

  const nowMs = Date.now();
  const [rows, farmDoc] = await Promise.all([
    Sale.aggregate<{
      _id: { buyer_name: string; buyer_type: string };
      outstanding_paise: number;
      oldest_sale_date: Date;
      bucket_0_15_paise: number;
      bucket_16_30_paise: number;
      bucket_31_60_paise: number;
      bucket_60_plus_paise: number;
      sales_count: number;
    }>([
      { $match: matchFilter },
      {
        $lookup: {
          from: 'receipts',
          let: { sid: '$_id', fid: '$farm_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$farm_id', '$$fid'] },
                    { $eq: ['$sale_id', '$$sid'] },
                    { $ne: ['$status', 'void'] }
                  ]
                }
              }
            },
            { $group: { _id: null, total: { $sum: '$amount_paise' } } }
          ],
          as: '_rec'
        }
      },
      {
        $addFields: {
          received_paise: { $ifNull: [{ $arrayElemAt: ['$_rec.total', 0] }, 0] }
        }
      },
      {
        $addFields: {
          outstanding_paise: { $subtract: ['$net_paise', '$received_paise'] },
          age_days: {
            $max: [
              0,
              {
                $floor: {
                  $divide: [{ $subtract: [new Date(nowMs), '$sale_date'] }, 86_400_000]
                }
              }
            ]
          },
          normalized_buyer: {
            $cond: [
              { $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ['$buyer_name', ''] } } } }, 0] },
              { $trim: { input: '$buyer_name' } },
              'Walk-in Buyer'
            ]
          }
        }
      },
      { $match: { outstanding_paise: { $gt: 0 } } },
      {
        $group: {
          _id: { buyer_name: '$normalized_buyer', buyer_type: '$buyer_type' },
          outstanding_paise: { $sum: '$outstanding_paise' },
          oldest_sale_date: { $min: '$sale_date' },
          sales_count: { $sum: 1 },
          bucket_0_15_paise: {
            $sum: { $cond: [{ $lte: ['$age_days', 15] }, '$outstanding_paise', 0] }
          },
          bucket_16_30_paise: {
            $sum: {
              $cond: [
                { $and: [{ $gt: ['$age_days', 15] }, { $lte: ['$age_days', 30] }] },
                '$outstanding_paise',
                0
              ]
            }
          },
          bucket_31_60_paise: {
            $sum: {
              $cond: [
                { $and: [{ $gt: ['$age_days', 30] }, { $lte: ['$age_days', 60] }] },
                '$outstanding_paise',
                0
              ]
            }
          },
          bucket_60_plus_paise: {
            $sum: { $cond: [{ $gt: ['$age_days', 60] }, '$outstanding_paise', 0] }
          }
        }
      },
      { $sort: { outstanding_paise: -1 } }
    ]),
    scope.farmId ? Farm.findById(scope.farmId).select('name village district').lean() : null
  ]);

  const summary = {
    bucket_0_15_paise: 0,
    bucket_16_30_paise: 0,
    bucket_31_60_paise: 0,
    bucket_60_plus_paise: 0,
    total_outstanding_paise: 0
  };

  const buyers = rows.map((row) => {
    summary.bucket_0_15_paise += row.bucket_0_15_paise;
    summary.bucket_16_30_paise += row.bucket_16_30_paise;
    summary.bucket_31_60_paise += row.bucket_31_60_paise;
    summary.bucket_60_plus_paise += row.bucket_60_plus_paise;
    summary.total_outstanding_paise += row.outstanding_paise;

    return {
      buyer_name: row._id.buyer_name,
      buyer_type: row._id.buyer_type ?? 'trader',
      outstanding_paise: row.outstanding_paise,
      oldest_sale_date: row.oldest_sale_date,
      oldest_age_days: Math.max(
        0,
        Math.floor((nowMs - new Date(row.oldest_sale_date).getTime()) / 86_400_000)
      ),
      bucket_0_15_paise: row.bucket_0_15_paise,
      bucket_16_30_paise: row.bucket_16_30_paise,
      bucket_31_60_paise: row.bucket_31_60_paise,
      bucket_60_plus_paise: row.bucket_60_plus_paise,
      sales_count: row.sales_count
    };
  });

  return {
    farm: farmDoc
      ? {
          id: farmDoc._id.toString(),
          name: farmDoc.name,
          village: farmDoc.village ?? '',
          district: farmDoc.district ?? ''
        }
      : null,
    summary,
    buyers
  };
}

export interface CategorySpendReport {
  farm_id: string | null;
  season: string | null;
  total_spend_paise: number;
  categories: Array<{
    category_id: string;
    category_name: string;
    names: { en?: string; mr?: string; hi?: string } | null;
    group: string;
    total_paise: number;
    share_pct: number;
    count: number;
  }>;
}

export async function categorySpend(
  req: Request,
  options: { season?: string } = {}
): Promise<CategorySpendReport> {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const matchStage: Record<string, unknown> = {
    ...farmMatch,
    status: { $in: ['posted', 'reversed'] }
  };
  if (scope.role === 'partner') {
    matchStage.cycle_id = {
      $in: scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id))
    };
  }

  const pipeline: mongoose.PipelineStage[] = [
    { $match: matchStage },
    {
      $lookup: {
        from: 'crop_cycles',
        localField: 'cycle_id',
        foreignField: '_id',
        as: 'cycle'
      }
    },
    { $unwind: { path: '$cycle', preserveNullAndEmptyArrays: false } }
  ];

  const season = options.season?.trim();
  if (season) {
    pipeline.push({
      $match: {
        'cycle.season_label': season
      }
    });
  }

  pipeline.push(
    {
      $lookup: {
        from: 'expense_categories',
        localField: 'category_id',
        foreignField: '_id',
        as: 'cat'
      }
    },
    {
      $group: {
        _id: '$category_id',
        category_name: { $first: { $ifNull: [{ $arrayElemAt: ['$cat.name', 0] }, 'Other'] } },
        names: { $first: { $ifNull: [{ $arrayElemAt: ['$cat.names', 0] }, null] } },
        group: { $first: { $ifNull: [{ $arrayElemAt: ['$cat.group', 0] }, 'other'] } },
        total_paise: { $sum: '$amount_paise' },
        count: { $sum: 1 }
      }
    },
    { $sort: { total_paise: -1 } }
  );

  const rows = await Expense.aggregate<{
    _id: mongoose.Types.ObjectId;
    category_name: string;
    names: { en?: string; mr?: string; hi?: string } | null;
    group: string;
    total_paise: number;
    count: number;
  }>(pipeline);

  const totalSpend = rows.reduce((sum, r) => sum + r.total_paise, 0);
  const categories = rows.map((r) => ({
    category_id: r._id.toString(),
    category_name: r.category_name,
    names: r.names ?? { en: r.category_name, mr: '', hi: '' },
    group: r.group,
    total_paise: r.total_paise,
    share_pct: totalSpend > 0 ? Math.round((r.total_paise / totalSpend) * 1000) / 10 : 0,
    count: r.count
  }));

  return {
    farm_id: scope.farmId,
    season: season || null,
    total_spend_paise: totalSpend,
    categories
  };
}

export interface LabourByEmployerReport {
  cycle_id: string;
  crop_name: string;
  total_days: number;
  total_wages_paise: number;
  employers: Array<{
    employer_type: 'farmer' | 'partner';
    employer_user_id: string | null;
    employer_name: string;
    days: number;
    hours: number;
    pieces: number;
    wages_paise: number;
    entries_count: number;
  }>;
}

export async function labourByEmployer(
  req: Request,
  cycleId: string
): Promise<LabourByEmployerReport> {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);
  const farmMatch = getAggregateFarmMatch(req);

  const rows = await Attendance.aggregate<{
    _id: { employer_type: 'farmer' | 'partner'; employer_user_id: mongoose.Types.ObjectId | null };
    employer_name: string;
    crop_name: string;
    days: number;
    hours: number;
    pieces: number;
    wages_paise: number;
    entries_count: number;
  }>([
    {
      $match: {
        ...farmMatch,
        cycle_id: new mongoose.Types.ObjectId(cycleId),
        status: 'approved'
      }
    },
    { $lookup: { from: 'users', localField: 'employer_user_id', foreignField: '_id', as: 'emp' } },
    { $lookup: { from: 'crop_cycles', localField: 'cycle_id', foreignField: '_id', as: 'cycle' } },
    {
      $group: {
        _id: { employer_type: '$employer_type', employer_user_id: '$employer_user_id' },
        employer_name: { $first: { $arrayElemAt: ['$emp.name', 0] } },
        crop_name: { $first: { $arrayElemAt: ['$cycle.crop_name', 0] } },
        days: { $sum: '$day_fraction' },
        hours: { $sum: '$hours_worked' },
        pieces: { $sum: '$pieces' },
        wages_paise: { $sum: { $add: ['$wage_paise', '$overtime_paise'] } },
        entries_count: { $sum: 1 }
      }
    },
    { $sort: { wages_paise: -1 } }
  ]);

  let cropName = rows[0]?.crop_name ?? '';
  if (!cropName) {
    const cycle = await CropCycle.findOne({ ...farmMatch, _id: cycleId })
      .select('crop_name')
      .lean();
    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }
    cropName = cycle.crop_name;
  }

  let totalDays = 0;
  let totalWages = 0;
  const employers = rows.map((r) => {
    totalDays += r.days;
    totalWages += r.wages_paise;
    return {
      employer_type: r._id.employer_type ?? 'farmer',
      employer_user_id: r._id.employer_user_id ? r._id.employer_user_id.toString() : null,
      employer_name:
        r.employer_name || (r._id.employer_type === 'partner' ? 'Partner' : 'Farmer'),
      days: Math.round(r.days * 100) / 100,
      hours: Math.round(r.hours * 100) / 100,
      pieces: r.pieces,
      wages_paise: r.wages_paise,
      entries_count: r.entries_count
    };
  });

  return {
    cycle_id: cycleId,
    crop_name: cropName,
    total_days: Math.round(totalDays * 100) / 100,
    total_wages_paise: totalWages,
    employers
  };
}

export interface OrchardYearCategoryBreakdown {
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
  is_establishment: boolean;
  total_paise: number;
  count: number;
}

export interface OrchardYearSaleItem {
  sale_date: string;
  buyer_name: string;
  quantity: number;
  unit: string;
  net_paise: number;
}

export interface OrchardYearDetailBlock {
  categories: OrchardYearCategoryBreakdown[];
  sales: OrchardYearSaleItem[];
}

export interface OrchardPdfReport {
  farm: {
    name: string;
    village: string;
    district: string;
    orchard_year_start_month: number;
  } | null;
  cycle: {
    id: string;
    crop_name: string;
    crop_names: { en?: string; mr?: string; hi?: string } | null;
    variety: string;
    plot_name: string;
    planting_date: string | null;
    status: string;
    mode: 'batch' | 'orchard';
    area: number;
  };
  summary: OrchardSummaryMetrics;
  year_details: Record<number, OrchardYearDetailBlock>;
}

async function buildOrchardPdfReportForCycle(
  farmMatch: Record<string, unknown>,
  cycleDoc: {
    _id: mongoose.Types.ObjectId;
    farm_id: mongoose.Types.ObjectId;
    crop_name: string;
    variety?: string;
    planting_date?: Date | null;
    status: string;
    mode: 'batch' | 'orchard';
    area?: number;
    plot_name?: string;
    crop_names?: { en?: string; mr?: string; hi?: string } | null;
  },
  farmInfo: OrchardPdfReport['farm']
): Promise<OrchardPdfReport> {
  const cycleId = cycleDoc._id.toString();
  const startMonth = farmInfo?.orchard_year_start_month ?? 4;

  const [years, expenseCats, rawSales] = await Promise.all([
    getCycleYearsByScope(farmMatch, cycleId),
    Expense.aggregate<{
      _id: { crop_year: number; category_id: mongoose.Types.ObjectId };
      category_name: string;
      names: { en?: string; mr?: string; hi?: string } | null;
      is_establishment: boolean;
      total_paise: number;
      count: number;
    }>([
      {
        $match: {
          ...farmMatch,
          cycle_id: cycleDoc._id,
          status: { $in: ['posted', 'reversed'] }
        }
      },
      {
        $lookup: {
          from: 'expense_categories',
          localField: 'category_id',
          foreignField: '_id',
          as: '_cat'
        }
      },
      {
        $addFields: {
          _cy: {
            $ifNull: [
              '$crop_year',
              {
                $cond: [
                  { $gte: [{ $month: { date: '$expense_date', timezone: 'UTC' } }, startMonth] },
                  { $year: { date: '$expense_date', timezone: 'UTC' } },
                  { $subtract: [{ $year: { date: '$expense_date', timezone: 'UTC' } }, 1] }
                ]
              }
            ]
          }
        }
      },
      {
        $group: {
          _id: { crop_year: '$_cy', category_id: '$category_id' },
          category_name: { $first: { $ifNull: [{ $arrayElemAt: ['$_cat.name', 0] }, 'Other'] } },
          names: { $first: { $ifNull: [{ $arrayElemAt: ['$_cat.names', 0] }, null] } },
          is_establishment: {
            $first: { $ifNull: [{ $arrayElemAt: ['$_cat.is_establishment', 0] }, false] }
          },
          total_paise: { $sum: '$amount_paise' },
          count: { $sum: 1 }
        }
      },
      { $sort: { total_paise: -1 } }
    ]),
    Sale.find({
      ...farmMatch,
      cycle_id: cycleDoc._id,
      status: { $ne: 'void' }
    })
      .select('sale_date crop_year buyer_name quantity unit net_paise')
      .sort({ sale_date: 1 })
      .lean()
  ]);

  const yearDetails: Record<number, OrchardYearDetailBlock> = {};
  for (const yr of years) {
    yearDetails[yr.crop_year] = { categories: [], sales: [] };
  }

  for (const row of expenseCats) {
    const cy = row._id.crop_year;
    if (!yearDetails[cy]) yearDetails[cy] = { categories: [], sales: [] };
    yearDetails[cy].categories.push({
      category_name: row.category_name,
      names: row.names ?? { en: row.category_name, mr: '', hi: '' },
      is_establishment: row.is_establishment,
      total_paise: row.total_paise,
      count: row.count
    });
  }

  for (const sale of rawSales) {
    const cy = sale.crop_year ?? resolveCropYear(sale.sale_date, startMonth);
    if (!yearDetails[cy]) yearDetails[cy] = { categories: [], sales: [] };
    yearDetails[cy].sales.push({
      sale_date: sale.sale_date.toISOString().slice(0, 10),
      buyer_name: sale.buyer_name || '-',
      quantity: sale.quantity,
      unit: sale.unit || 'kg',
      net_paise: sale.net_paise
    });
  }

  return {
    farm: farmInfo,
    cycle: {
      id: cycleId,
      crop_name: cycleDoc.crop_name,
      crop_names: cycleDoc.crop_names ?? { en: cycleDoc.crop_name, mr: '', hi: '' },
      variety: cycleDoc.variety ?? '',
      plot_name: cycleDoc.plot_name ?? '',
      planting_date: cycleDoc.planting_date
        ? cycleDoc.planting_date.toISOString().slice(0, 10)
        : null,
      status: cycleDoc.status,
      mode: cycleDoc.mode,
      area: cycleDoc.area ?? 0
    },
    summary: buildOrchardSummaryMetrics(years),
    year_details: yearDetails
  };
}

export async function orchardReport(req: Request, cycleId: string): Promise<OrchardPdfReport> {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const [cycleDoc] = await CropCycle.aggregate<{
    _id: mongoose.Types.ObjectId;
    farm_id: mongoose.Types.ObjectId;
    crop_name: string;
    variety?: string;
    planting_date?: Date | null;
    status: string;
    mode: 'batch' | 'orchard';
    area?: number;
    plot_name?: string;
    crop_names?: { en?: string; mr?: string; hi?: string } | null;
  }>([
    { $match: { ...farmMatch, _id: new mongoose.Types.ObjectId(cycleId) } },
    { $lookup: { from: 'plots', localField: 'plot_id', foreignField: '_id', as: '_plot' } },
    { $lookup: { from: 'crops', localField: 'crop_id', foreignField: '_id', as: '_crop' } },
    {
      $project: {
        farm_id: 1,
        crop_name: 1,
        variety: 1,
        planting_date: 1,
        status: 1,
        mode: 1,
        area: 1,
        plot_name: { $ifNull: [{ $arrayElemAt: ['$_plot.name', 0] }, ''] },
        crop_names: { $ifNull: [{ $arrayElemAt: ['$_crop.names', 0] }, null] }
      }
    }
  ]);

  if (!cycleDoc) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }

  const farmDoc = scope.farmId
    ? await Farm.findById(scope.farmId)
        .select('name village district settings.orchard_year_start_month')
        .lean()
    : null;
  const farmInfo = farmDoc
    ? {
        name: farmDoc.name,
        village: farmDoc.village ?? '',
        district: farmDoc.district ?? '',
        orchard_year_start_month: farmDoc.settings?.orchard_year_start_month ?? 4
      }
    : null;

  return buildOrchardPdfReportForCycle(farmMatch, cycleDoc, farmInfo);
}

export async function allOrchardsReport(req: Request): Promise<{
  farm: OrchardPdfReport['farm'];
  orchards: OrchardPdfReport[];
}> {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const cycleFilter: Record<string, unknown> = {
    ...farmMatch,
    mode: 'orchard'
  };
  if (scope.role === 'partner') {
    cycleFilter._id = {
      $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid))
    };
  }

  const [farmDoc, cycleDocs] = await Promise.all([
    scope.farmId
      ? Farm.findById(scope.farmId)
          .select('name village district settings.orchard_year_start_month')
          .lean()
      : null,
    CropCycle.aggregate<{
      _id: mongoose.Types.ObjectId;
      farm_id: mongoose.Types.ObjectId;
      crop_name: string;
      variety?: string;
      planting_date?: Date | null;
      status: string;
      mode: 'batch' | 'orchard';
      area?: number;
      plot_name?: string;
      crop_names?: { en?: string; mr?: string; hi?: string } | null;
    }>([
      { $match: cycleFilter },
      { $lookup: { from: 'plots', localField: 'plot_id', foreignField: '_id', as: '_plot' } },
      { $lookup: { from: 'crops', localField: 'crop_id', foreignField: '_id', as: '_crop' } },
      {
        $project: {
          farm_id: 1,
          crop_name: 1,
          variety: 1,
          planting_date: 1,
          status: 1,
          mode: 1,
          area: 1,
          plot_name: { $ifNull: [{ $arrayElemAt: ['$_plot.name', 0] }, ''] },
          crop_names: { $ifNull: [{ $arrayElemAt: ['$_crop.names', 0] }, null] }
        }
      },
      { $sort: { planting_date: 1, crop_name: 1 } }
    ])
  ]);

  const farmInfo = farmDoc
    ? {
        name: farmDoc.name,
        village: farmDoc.village ?? '',
        district: farmDoc.district ?? '',
        orchard_year_start_month: farmDoc.settings?.orchard_year_start_month ?? 4
      }
    : null;

  const orchards = await Promise.all(
    cycleDocs.map((doc) => buildOrchardPdfReportForCycle(farmMatch, doc, farmInfo))
  );

  return { farm: farmInfo, orchards };
}

export interface StatementVerificationResult {
  verified: boolean;
  status: string;
  head_hash: string;
  entry_count: number;
  verified_count: number;
  farm_name: string | null;
  crop_name: string | null;
  partner_name: string | null;
  settlement_status: string | null;
  attested_at: Date | null;
  verified_at: string;
}

export async function verifyStatementByHash(rawHash: string): Promise<StatementVerificationResult> {
  const hash = rawHash.trim().toLowerCase();
  const checkedAt = new Date().toISOString();

  if (!/^[a-f0-9]{16,128}$/.test(hash)) {
    return {
      verified: false,
      status: 'Invalid verification hash format',
      head_hash: rawHash.trim(),
      entry_count: 0,
      verified_count: 0,
      farm_name: null,
      crop_name: null,
      partner_name: null,
      settlement_status: null,
      attested_at: null,
      verified_at: checkedAt
    };
  }

  const matchedEntry = await PartnerLedger.findOne({ record_hash: hash })
    .select('partnership_id farm_id')
    .lean();

  if (!matchedEntry) {
    const stmtRecord = await StatementVerification.findOne({ head_hash: hash }).lean();
    if (!stmtRecord) {
      return {
        verified: false,
        status: 'Statement hash not found in ledger records',
        head_hash: hash,
        entry_count: 0,
        verified_count: 0,
        farm_name: null,
        crop_name: null,
        partner_name: null,
        settlement_status: null,
        attested_at: null,
        verified_at: checkedAt
      };
    }

    const farmOnly = await Farm.findById(stmtRecord.farm_id).select('name').lean();
    return {
      verified: true,
      status: 'Statement verified',
      head_hash: stmtRecord.head_hash,
      entry_count: stmtRecord.entry_count,
      verified_count: stmtRecord.entry_count,
      farm_name: farmOnly?.name ?? stmtRecord.farm_name,
      crop_name: stmtRecord.crop_name || null,
      partner_name: stmtRecord.partner_name ?? null,
      settlement_status: stmtRecord.settlement_status ?? null,
      attested_at: stmtRecord.attested_at ?? null,
      verified_at: checkedAt
    };
  }

  const integrity = await verifyPartnerLedgerChain(matchedEntry.partnership_id.toString(), {
    farmId: matchedEntry.farm_id.toString()
  });
  const partnership = await Partnership.findById(matchedEntry.partnership_id)
    .select('farm_id cycle_id partner_name settlement_status partner_attested_at owner_attested_at')
    .lean();

  const [farmDoc, cycleDoc] = await Promise.all([
    partnership?.farm_id ? Farm.findById(partnership.farm_id).select('name').lean() : null,
    partnership?.cycle_id ? CropCycle.findById(partnership.cycle_id).select('crop_name').lean() : null
  ]);

  const matchesCurrentHead = integrity.ok && integrity.head_hash.toLowerCase() === hash;
  return {
    verified: matchesCurrentHead,
    status: matchesCurrentHead
      ? 'Statement verified'
      : integrity.ok
        ? 'Superseded statement hash — newer ledger entries exist on this account'
        : 'Statement integrity alert: hash chain broken',
    head_hash: integrity.head_hash,
    entry_count: integrity.total_entries,
    verified_count: integrity.verified_count,
    farm_name: farmDoc?.name ?? null,
    crop_name: cycleDoc?.crop_name ?? null,
    partner_name: partnership?.partner_name ?? null,
    settlement_status: partnership?.settlement_status || null,
    attested_at: partnership?.partner_attested_at ?? partnership?.owner_attested_at ?? null,
    verified_at: checkedAt
  };
}

export interface BankIncomeCycleRow {
  id: string;
  crop_name: string;
  crop_names: { en?: string; mr?: string; hi?: string } | null;
  plot_name: string;
  area: number;
  area_unit: string;
  status: string;
  gross_revenue_paise: number;
  net_revenue_paise: number;
  total_cost_paise: number;
  net_surplus_paise: number;
  attestation_state: 'attested' | 'pending' | 'disputed' | 'farmer_only';
  yield_estimate?: SerializedYieldEstimate | null;
}

export interface BankIncomeCategoryRow {
  category_id: string;
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
  group: string;
  total_paise: number;
  share_pct: number;
}

export interface BankIncomeReport {
  crop_year: number;
  available_years: number[];
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    farmer_name: string;
    farmer_phone: string;
  };
  cycles: BankIncomeCycleRow[];
  costs_by_category: BankIncomeCategoryRow[];
  totals: {
    cycles_count: number;
    gross_revenue_paise: number;
    net_revenue_paise: number;
    total_cost_paise: number;
    net_surplus_paise: number;
  };
  attestation_summary: {
    state: 'attested' | 'pending' | 'disputed' | 'farmer_only';
    attested_count: number;
    pending_count: number;
    disputed_count: number;
    farmer_only_count: number;
  };
}

export async function bankIncomeStatement(
  req: Request,
  options: { crop_year?: number } = {}
): Promise<BankIncomeReport> {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const cycleFilter: Record<string, unknown> = { ...farmMatch };
  if (scope.role === 'partner') {
    cycleFilter._id = { $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid)) };
  }

  const [farmDoc, ownerDoc, allCycles, allPlots] = await Promise.all([
    scope.farmId ? Farm.findById(scope.farmId).select('name village district settings').lean() : null,
    scope.farmId
      ? User.findOne({ farm_id: scope.farmId, role: 'owner', is_active: true })
          .select('name phone')
          .lean()
      : null,
    CropCycle.find(cycleFilter).sort({ planting_date: -1 }).lean(),
    Plot.find({ ...farmMatch }).select('name area area_unit').lean()
  ]);

  const startMonth = farmDoc?.settings?.orchard_year_start_month ?? 4;
  const yearSet = new Set<number>();
  for (const c of allCycles) {
    if (c.planting_date) {
      yearSet.add(resolveCropYear(c.planting_date, startMonth));
    }
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b - a);
  const targetYear =
    options.crop_year && Number.isInteger(options.crop_year)
      ? options.crop_year
      : (availableYears[0] ?? new Date().getUTCFullYear());
  if (!yearSet.has(targetYear)) {
    availableYears.unshift(targetYear);
  }

  const plotMap = new Map(allPlots.map((p) => [p._id.toString(), p]));
  const matchingCycles = allCycles.filter((c) => {
    if (!c.planting_date) return false;
    const cyYear = resolveCropYear(c.planting_date, startMonth);
    return cyYear === targetYear || c.planting_date.getUTCFullYear() === targetYear;
  });

  const cycleIds = matchingCycles.map((c) => c._id);
  const [pnls, partnerships, yieldEstimateDocs] = await Promise.all([
    Promise.all(matchingCycles.map((c) => cyclePnl(req, c._id.toString()))),
    cycleIds.length > 0
      ? Partnership.find({ ...farmMatch, cycle_id: { $in: cycleIds } })
          .select('cycle_id settlement_status has_partnership')
          .lean()
      : [],
    cycleIds.length > 0
      ? YieldEstimate.find({ ...farmMatch, cycle_id: { $in: cycleIds } }).lean()
      : []
  ]);

  const yieldEstimateMap = new Map<string, SerializedYieldEstimate>();
  for (const doc of yieldEstimateDocs) {
    const serialized = serializeYieldEstimateDoc(doc as unknown as Record<string, unknown>);
    if (serialized) {
      yieldEstimateMap.set(doc.cycle_id.toString(), serialized);
    }
  }

  const partnershipMap = new Map<string, string>();
  for (const p of partnerships) {
    partnershipMap.set(p.cycle_id.toString(), p.settlement_status || 'pending');
  }

  const catTotals = new Map<string, BankIncomeCategoryRow>();
  let totalGross = 0;
  let totalNetRev = 0;
  let totalCost = 0;
  let attestedCount = 0;
  let pendingCount = 0;
  let disputedCount = 0;
  let farmerOnlyCount = 0;

  const cycleRows: BankIncomeCycleRow[] = pnls.map((pnl) => {
    totalGross += pnl.gross_revenue_paise;
    totalNetRev += pnl.net_revenue_paise;
    totalCost += pnl.total_cost_paise;

    for (const cat of pnl.expenses_by_category) {
      const prev = catTotals.get(cat.category_id);
      if (prev) {
        prev.total_paise += cat.total_paise;
      } else {
        catTotals.set(cat.category_id, {
          category_id: cat.category_id,
          category_name: cat.category_name,
          names: cat.names,
          group: cat.group,
          total_paise: cat.total_paise,
          share_pct: 0
        });
      }
    }

    let attestationState: BankIncomeCycleRow['attestation_state'] = 'farmer_only';
    if (pnl.cycle.has_partnership) {
      const pStatus = partnershipMap.get(pnl.cycle.id) ?? 'pending';
      if (pStatus === 'attested') {
        attestationState = 'attested';
        attestedCount += 1;
      } else if (pStatus === 'disputed') {
        attestationState = 'disputed';
        disputedCount += 1;
      } else {
        attestationState = 'pending';
        pendingCount += 1;
      }
    } else {
      farmerOnlyCount += 1;
    }

    const cycleObj = matchingCycles.find((c) => c._id.toString() === pnl.cycle.id);
    const plotObj = cycleObj?.plot_id ? plotMap.get(cycleObj.plot_id.toString()) : undefined;

    return {
      id: pnl.cycle.id,
      crop_name: pnl.cycle.crop_name,
      crop_names: pnl.cycle.crop_names ?? { en: pnl.cycle.crop_name, mr: '', hi: '' },
      plot_name: pnl.cycle.plot_name ?? plotObj?.name ?? '-',
      area: pnl.cycle.area ?? plotObj?.area ?? 0,
      area_unit: pnl.cycle.area_unit ?? plotObj?.area_unit ?? 'acre',
      status: pnl.cycle.status,
      gross_revenue_paise: pnl.gross_revenue_paise,
      net_revenue_paise: pnl.net_revenue_paise,
      total_cost_paise: pnl.total_cost_paise,
      net_surplus_paise: pnl.net_revenue_paise - pnl.total_cost_paise,
      attestation_state: attestationState,
      yield_estimate: yieldEstimateMap.get(pnl.cycle.id) ?? null
    };
  });

  const costsByCategory = Array.from(catTotals.values())
    .sort((a, b) => b.total_paise - a.total_paise)
    .map((c) => ({
      ...c,
      share_pct: totalCost > 0 ? Math.round((c.total_paise / totalCost) * 1000) / 10 : 0
    }));

  const overallAttestation: BankIncomeReport['attestation_summary']['state'] =
    disputedCount > 0
      ? 'disputed'
      : pendingCount > 0
        ? 'pending'
        : attestedCount > 0
          ? 'attested'
          : 'farmer_only';

  return {
    crop_year: targetYear,
    available_years: availableYears.sort((a, b) => b - a),
    farm: {
      id: scope.farmId ?? '',
      name: farmDoc?.name ?? 'Farm',
      village: farmDoc?.village ?? '',
      district: farmDoc?.district ?? '',
      farmer_name: ownerDoc?.name ?? farmDoc?.name ?? 'Farmer',
      farmer_phone: ownerDoc?.phone ?? ''
    },
    cycles: cycleRows,
    costs_by_category: costsByCategory,
    totals: {
      cycles_count: cycleRows.length,
      gross_revenue_paise: totalGross,
      net_revenue_paise: totalNetRev,
      total_cost_paise: totalCost,
      net_surplus_paise: totalNetRev - totalCost
    },
    attestation_summary: {
      state: overallAttestation,
      attested_count: attestedCount,
      pending_count: pendingCount,
      disputed_count: disputedCount,
      farmer_only_count: farmerOnlyCount
    }
  };
}

export interface CycleBankIncomeReport {
  crop_year: number;
  period_covered: {
    from: Date;
    to: Date;
  };
  cycle: {
    id: string;
    crop_name: string;
    crop_names: { en?: string; mr?: string; hi?: string } | null;
    plot_name: string;
    season_label: string;
    status: string;
    has_partnership: boolean;
    area: number;
    area_unit: string;
    area_acres: number;
    area_hectares: number;
  };
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    farmer_name: string;
    farmer_phone: string;
  };
  gross_revenue_paise: number;
  net_revenue_paise: number;
  total_cost_paise: number;
  net_profit_paise: number;
  costs_by_category: BankIncomeCategoryRow[];
  attestation: {
    state: 'attested' | 'pending' | 'disputed' | 'farmer_only';
    partner_name: string | null;
    attested_at: Date | null;
  };
  yield_estimate: SerializedYieldEstimate | null;
  credit_readiness: {
    status: 'ready' | 'insufficient_history';
    band_label: string;
    band_range: string;
    score: number | null;
    max_score: 100;
    message?: string;
    disclaimer: string;
    disclaimer_all: typeof CREDIT_PROFILE_DISCLAIMER;
  };
  head_hash: string;
  support_contact: string;
}

export async function cycleBankIncomeStatement(
  req: Request,
  cycleId: string,
  options: { crop_year?: number; lang?: ReportLang } = {}
): Promise<CycleBankIncomeReport> {
  const pnl = await cyclePnl(req, cycleId);
  const scope = getScope(req);
  const lang = options.lang ?? 'en';
  const farmObjectId = scope.farmId
    ? new mongoose.Types.ObjectId(scope.farmId)
    : new mongoose.Types.ObjectId(pnl.farm?.id ?? '');

  const [farmDoc, ownerDoc, cycleDoc, persistedYield, partnershipDoc, creditProfile] =
    await Promise.all([
      Farm.findById(farmObjectId).select('name village district settings.orchard_year_start_month').lean(),
      User.findOne({ farm_id: farmObjectId, role: 'owner', is_active: true })
        .select('name phone')
        .lean(),
      CropCycle.findOne({ _id: cycleId, farm_id: farmObjectId }).lean(),
      YieldEstimate.findOne({ farm_id: farmObjectId, cycle_id: cycleId }).lean(),
      pnl.cycle.has_partnership
        ? Partnership.findOne({ farm_id: farmObjectId, cycle_id: cycleId })
            .select('_id partner_name settlement_status partner_attested_at owner_attested_at')
            .sort({ created_at: 1 })
            .lean()
        : null,
      getCreditProfileForFarm(req, { lang, format: 'json' })
    ]);

  if (!cycleDoc) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }

  const plotDoc = cycleDoc.plot_id
    ? await Plot.findById(cycleDoc.plot_id).select('name area area_unit').lean()
    : null;

  const startMonth = farmDoc?.settings?.orchard_year_start_month ?? 4;
  const resolvedYear =
    options.crop_year && Number.isInteger(options.crop_year)
      ? options.crop_year
      : resolveCropYear(cycleDoc.planting_date, startMonth);

  const areaUnit = ((plotDoc?.area_unit ?? pnl.cycle.area_unit ?? 'acre') as AreaUnit);
  const rawArea =
    cycleDoc.area && cycleDoc.area > 0
      ? cycleDoc.area
      : plotDoc?.area ?? pnl.cycle.area ?? 0;
  const areaAcres = rawArea > 0 ? convertAreaToAcres(rawArea, areaUnit) : 0;
  const areaHectares = Number((areaAcres * 0.40468564224).toFixed(2));

  const yearBounds = cropYearDateRange(resolvedYear, startMonth);
  const periodFrom =
    options.crop_year || cycleDoc.mode === 'orchard'
      ? yearBounds.start
      : cycleDoc.planting_date;
  const periodTo =
    options.crop_year || cycleDoc.mode === 'orchard'
      ? new Date(yearBounds.end.getTime() - 86_400_000)
      : cycleDoc.end_date ?? cycleDoc.expected_harvest_date ?? new Date();

  let attestationState: CycleBankIncomeReport['attestation']['state'] = 'farmer_only';
  if (pnl.cycle.has_partnership) {
    const pStatus = partnershipDoc?.settlement_status ?? 'pending';
    attestationState =
      pStatus === 'attested' ? 'attested' : pStatus === 'disputed' ? 'disputed' : 'pending';
  }

  let ledgerHeadHash = '';
  let entryCount = pnl.expenses_by_category.reduce((s, c) => s + c.count, 0);
  if (partnershipDoc) {
    const chain = await verifyPartnerLedgerChain(partnershipDoc._id.toString(), {
      farmId: farmObjectId.toString()
    });
    if (chain.ok && chain.total_entries > 0) {
      ledgerHeadHash = chain.head_hash;
      entryCount = Math.max(entryCount, chain.total_entries);
    }
  }

  const yieldEst = serializeYieldEstimateDoc(
    persistedYield as unknown as Record<string, unknown> | null
  );

  const insufficientBandLabel =
    lang === 'mr'
      ? 'अपुरा इतिहास'
      : lang === 'hi'
        ? 'अपर्याप्त इतिहास'
        : 'Insufficient history';

  const creditReadiness: CycleBankIncomeReport['credit_readiness'] =
    creditProfile.status === 'ready'
      ? {
          status: 'ready',
          band_label: creditProfile.band.label,
          band_range: creditProfile.band.range,
          score: creditProfile.score,
          max_score: creditProfile.max_score,
          disclaimer: creditProfile.disclaimer,
          disclaimer_all: creditProfile.disclaimer_all
        }
      : {
          status: 'insufficient_history',
          band_label: insufficientBandLabel,
          band_range: '',
          score: null,
          max_score: 100,
          message: creditProfile.guard.message,
          disclaimer: creditProfile.disclaimer,
          disclaimer_all: creditProfile.disclaimer_all
        };

  const headHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        report_type: 'bank_income',
        farm_id: farmObjectId.toString(),
        cycle_id: pnl.cycle.id,
        crop_year: resolvedYear,
        gross_revenue_paise: pnl.gross_revenue_paise,
        total_cost_paise: pnl.total_cost_paise,
        net_profit_paise: pnl.net_revenue_paise - pnl.total_cost_paise,
        attestation_state: attestationState,
        yield_expected_kg: yieldEst?.status === 'ready' ? yieldEst.expected_kg : 0,
        credit_band: creditReadiness.status === 'ready' ? creditProfile.status === 'ready' ? creditProfile.band.key : '' : 'insufficient_history',
        ledger_head_hash: ledgerHeadHash
      }),
      'utf8'
    )
    .digest('hex');

  const attestedAt =
    partnershipDoc?.partner_attested_at ?? partnershipDoc?.owner_attested_at ?? null;
  const farmName = farmDoc?.name ?? pnl.farm?.name ?? 'Farm';

  await StatementVerification.findOneAndUpdate(
    { head_hash: headHash },
    {
      $setOnInsert: {
        farm_id: farmObjectId,
        cycle_id: new mongoose.Types.ObjectId(pnl.cycle.id),
        report_type: 'bank_income',
        crop_year: resolvedYear,
        head_hash: headHash,
        farm_name: farmName,
        crop_name: pnl.cycle.crop_name,
        partner_name: partnershipDoc?.partner_name ?? null,
        entry_count: Math.max(1, entryCount),
        settlement_status: partnershipDoc?.settlement_status ?? null,
        attested_at: attestedAt,
        issued_at: new Date()
      }
    },
    { upsert: true }
  );

  return {
    crop_year: resolvedYear,
    period_covered: { from: periodFrom, to: periodTo },
    cycle: {
      id: pnl.cycle.id,
      crop_name: pnl.cycle.crop_name,
      crop_names: pnl.cycle.crop_names ?? { en: pnl.cycle.crop_name, mr: '', hi: '' },
      plot_name: pnl.cycle.plot_name ?? plotDoc?.name ?? '-',
      season_label: pnl.cycle.season_label ?? '',
      status: pnl.cycle.status,
      has_partnership: pnl.cycle.has_partnership,
      area: Number(rawArea),
      area_unit: areaUnit,
      area_acres: Number(areaAcres.toFixed(2)),
      area_hectares: areaHectares
    },
    farm: {
      id: farmObjectId.toString(),
      name: farmName,
      village: farmDoc?.village ?? pnl.farm?.village ?? '',
      district: farmDoc?.district ?? pnl.farm?.district ?? '',
      farmer_name: ownerDoc?.name ?? farmName,
      farmer_phone: ownerDoc?.phone ?? ''
    },
    gross_revenue_paise: pnl.gross_revenue_paise,
    net_revenue_paise: pnl.net_revenue_paise,
    total_cost_paise: pnl.total_cost_paise,
    net_profit_paise: pnl.net_revenue_paise - pnl.total_cost_paise,
    costs_by_category: pnl.expenses_by_category.map((c) => ({
      category_id: c.category_id,
      category_name: c.category_name,
      names: c.names,
      group: c.group,
      total_paise: c.total_paise,
      share_pct: c.share_pct
    })),
    attestation: {
      state: attestationState,
      partner_name: partnershipDoc?.partner_name ?? null,
      attested_at: attestedAt
    },
    yield_estimate: yieldEst,
    credit_readiness: creditReadiness,
    head_hash: headHash,
    support_contact: APP_SUPPORT_CONTACT_LINE
  };
}

export interface InsuranceClaimReport {
  cycle: CyclePnlReport['cycle'] & {
    area_acres: number;
    area_hectares: number;
  };
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
    farmer_name: string;
    farmer_phone: string;
  };
  damage_date: string;
  damage_description: string;
  expected_yield_kg: number;
  realised_yield_kg: number;
  expected_revenue_paise: number;
  realised_revenue_paise: number;
  estimated_loss_paise: number;
  costs_incurred_paise: number;
  expenses_by_category: CyclePnlCategoryRow[];
  yield_estimate: SerializedYieldEstimate | null;
  head_hash: string;
  support_contact: string;
}

export async function insuranceClaimReport(
  req: Request,
  options: {
    cycle_id: string;
    damage_description?: string;
    damage_date?: string;
    expected_yield_kg?: number;
    expected_revenue_paise?: number;
  }
): Promise<InsuranceClaimReport> {
  const pnl = await cyclePnl(req, options.cycle_id);
  const scope = getScope(req);
  const farmObjectId = scope.farmId
    ? new mongoose.Types.ObjectId(scope.farmId)
    : new mongoose.Types.ObjectId(pnl.farm?.id ?? '');

  const [ownerDoc, cycleDoc, persistedYield] = await Promise.all([
    User.findOne({ farm_id: farmObjectId, role: 'owner', is_active: true })
      .select('name phone')
      .lean(),
    CropCycle.findOne({ _id: options.cycle_id, farm_id: farmObjectId })
      .select('plot_id area damage_description')
      .lean(),
    YieldEstimate.findOne({ farm_id: farmObjectId, cycle_id: options.cycle_id }).lean()
  ]);

  const plotDoc = cycleDoc?.plot_id
    ? await Plot.findById(cycleDoc.plot_id).select('area area_unit').lean()
    : null;
  const areaUnit = ((plotDoc?.area_unit ?? pnl.cycle.area_unit ?? 'acre') as AreaUnit);
  const rawArea =
    cycleDoc?.area && cycleDoc.area > 0 ? cycleDoc.area : plotDoc?.area ?? pnl.cycle.area ?? 0;
  const areaAcres = rawArea > 0 ? convertAreaToAcres(rawArea, areaUnit) : 0;
  const areaHectares = Number((areaAcres * 0.40468564224).toFixed(2));

  const yieldEst = serializeYieldEstimateDoc(
    persistedYield as unknown as Record<string, unknown> | null
  );

  const expectedYieldKg =
    options.expected_yield_kg !== undefined && Number.isFinite(options.expected_yield_kg)
      ? Math.max(0, options.expected_yield_kg)
      : yieldEst?.status === 'ready'
        ? yieldEst.expected_kg
        : pnl.total_harvest_kg;
  const expectedRevenuePaise =
    options.expected_revenue_paise !== undefined && Number.isFinite(options.expected_revenue_paise)
      ? Math.max(0, Math.round(options.expected_revenue_paise))
      : Math.max(pnl.total_cost_paise, pnl.net_revenue_paise);
  const realisedRevenuePaise = pnl.net_revenue_paise;
  const estimatedLossPaise = Math.max(0, expectedRevenuePaise - realisedRevenuePaise);
  const damageDate = options.damage_date?.trim() || new Date().toISOString().slice(0, 10);
  const storedDesc = (cycleDoc as unknown as { damage_description?: string } | null)
    ?.damage_description;
  const damageDescription =
    options.damage_description?.trim() ||
    storedDesc?.trim() ||
    'Unseasonal weather / crop damage reported during standing crop stage.';

  const farmName = pnl.farm?.name ?? 'Farm';
  const entryCount = pnl.expenses_by_category.reduce((s, c) => s + c.count, 0);
  const headHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        report_type: 'insurance_claim',
        farm_id: farmObjectId.toString(),
        cycle_id: pnl.cycle.id,
        damage_date: damageDate,
        damage_description: damageDescription,
        costs_incurred_paise: pnl.total_cost_paise,
        expected_revenue_paise: expectedRevenuePaise,
        realised_revenue_paise: realisedRevenuePaise
      }),
      'utf8'
    )
    .digest('hex');

  await StatementVerification.findOneAndUpdate(
    { head_hash: headHash },
    {
      $setOnInsert: {
        farm_id: farmObjectId,
        cycle_id: new mongoose.Types.ObjectId(pnl.cycle.id),
        report_type: 'insurance_claim',
        crop_year: null,
        head_hash: headHash,
        farm_name: farmName,
        crop_name: pnl.cycle.crop_name,
        partner_name: null,
        entry_count: Math.max(1, entryCount),
        settlement_status: null,
        attested_at: null,
        issued_at: new Date()
      }
    },
    { upsert: true }
  );

  return {
    cycle: {
      ...pnl.cycle,
      area_acres: Number(areaAcres.toFixed(2)),
      area_hectares: areaHectares
    },
    farm: {
      id: farmObjectId.toString(),
      name: farmName,
      village: pnl.farm?.village ?? '',
      district: pnl.farm?.district ?? '',
      farmer_name: ownerDoc?.name ?? farmName,
      farmer_phone: ownerDoc?.phone ?? ''
    },
    damage_date: damageDate,
    damage_description: damageDescription,
    expected_yield_kg: expectedYieldKg,
    realised_yield_kg: pnl.total_harvest_kg,
    expected_revenue_paise: expectedRevenuePaise,
    realised_revenue_paise: realisedRevenuePaise,
    estimated_loss_paise: estimatedLossPaise,
    costs_incurred_paise: pnl.total_cost_paise,
    expenses_by_category: pnl.expenses_by_category,
    yield_estimate: yieldEst,
    head_hash: headHash,
    support_contact: APP_SUPPORT_CONTACT_LINE
  };
}

export interface SeasonComparisonMetricRow {
  key: 'harvest_kg' | 'total_cost_paise' | 'net_revenue_paise' | 'net_profit_paise' | 'cost_per_kg_paise';
  year_a_val: number;
  year_b_val: number;
  delta_val: number;
  delta_pct: number | null;
  is_money: boolean;
}

export interface SeasonComparisonReport {
  farm: { id: string; name: string; village: string; district: string } | null;
  plot_id: string | null;
  plot_name: string;
  crop_name: string;
  crop_names: { en?: string; mr?: string; hi?: string } | null;
  year_a: number;
  year_b: number;
  available_plots: Array<{ id: string; name: string }>;
  available_crops: string[];
  available_years: number[];
  metrics: SeasonComparisonMetricRow[];
  summary_sentence: string;
  summary_sentence_mr: string;
  summary_sentence_hi: string;
}

export async function seasonComparisonReport(
  req: Request,
  options: { plot_id?: string; crop_name?: string; year_a?: number; year_b?: number } = {}
): Promise<SeasonComparisonReport> {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const cycleFilter: Record<string, unknown> = { ...farmMatch };
  if (scope.role === 'partner') {
    cycleFilter._id = { $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid)) };
  }

  const [farmDoc, plots, cycles] = await Promise.all([
    scope.farmId ? Farm.findById(scope.farmId).select('name village district settings').lean() : null,
    Plot.find({ ...farmMatch }).select('name').sort({ name: 1 }).lean(),
    CropCycle.find(cycleFilter).sort({ planting_date: 1 }).lean()
  ]);

  const startMonth = farmDoc?.settings?.orchard_year_start_month ?? 4;
  const availablePlots = plots.map((p) => ({ id: p._id.toString(), name: p.name }));
  const plotMap = new Map(availablePlots.map((p) => [p.id, p.name]));

  const chosenPlotId = options.plot_id?.trim() || (cycles[0]?.plot_id ? cycles[0].plot_id.toString() : '');
  const cyclesOnPlot = chosenPlotId
    ? cycles.filter((c) => c.plot_id?.toString() === chosenPlotId)
    : cycles;
  const cropSet = Array.from(new Set(cyclesOnPlot.map((c) => c.crop_name).filter(Boolean)));
  const chosenCrop = options.crop_name?.trim() || cropSet[0] || cycles[0]?.crop_name || '';

  const matchedCycles = cyclesOnPlot.filter(
    (c) => !chosenCrop || c.crop_name.toLowerCase() === chosenCrop.toLowerCase()
  );

  // Collect year buckets from either multi-year orchard metrics OR matching batch cycles
  interface YearBucket {
    crop_year: number;
    harvest_kg: number;
    total_cost_paise: number;
    net_revenue_paise: number;
    net_profit_paise: number;
    cost_per_kg_paise: number;
  }
  const bucketMap = new Map<number, YearBucket>();

  for (const cy of matchedCycles) {
    if (cy.mode === 'orchard') {
      const years = await getCycleYearsByScope(farmMatch, cy._id.toString());
      for (const yr of years) {
        const existing = bucketMap.get(yr.crop_year) ?? {
          crop_year: yr.crop_year,
          harvest_kg: 0,
          total_cost_paise: 0,
          net_revenue_paise: 0,
          net_profit_paise: 0,
          cost_per_kg_paise: 0
        };
        existing.harvest_kg += yr.harvest_kg;
        existing.total_cost_paise += yr.total_expenses_paise;
        existing.net_revenue_paise += yr.total_revenue_paise;
        existing.net_profit_paise += yr.net_paise;
        existing.cost_per_kg_paise =
          existing.harvest_kg > 0 ? Math.round(existing.total_cost_paise / existing.harvest_kg) : 0;
        bucketMap.set(yr.crop_year, existing);
      }
    } else {
      const pnl = await cyclePnl(req, cy._id.toString());
      const yrNum = cy.planting_date ? resolveCropYear(cy.planting_date, startMonth) : new Date().getUTCFullYear();
      const existing = bucketMap.get(yrNum) ?? {
        crop_year: yrNum,
        harvest_kg: 0,
        total_cost_paise: 0,
        net_revenue_paise: 0,
        net_profit_paise: 0,
        cost_per_kg_paise: 0
      };
      existing.harvest_kg += pnl.total_harvest_kg;
      existing.total_cost_paise += pnl.total_cost_paise;
      existing.net_revenue_paise += pnl.net_revenue_paise;
      existing.net_profit_paise += pnl.gross_profit_paise;
      existing.cost_per_kg_paise =
        existing.harvest_kg > 0 ? Math.round(existing.total_cost_paise / existing.harvest_kg) : 0;
      bucketMap.set(yrNum, existing);
    }
  }

  const availableYears = Array.from(bucketMap.keys()).sort((a, b) => a - b);
  const yearB =
    options.year_b && Number.isInteger(options.year_b)
      ? options.year_b
      : (availableYears[availableYears.length - 1] ?? new Date().getUTCFullYear());
  const yearA =
    options.year_a && Number.isInteger(options.year_a)
      ? options.year_a
      : (availableYears.length >= 2 ? availableYears[availableYears.length - 2]! : yearB - 1);

  const emptyBucket = (y: number): YearBucket => ({
    crop_year: y,
    harvest_kg: 0,
    total_cost_paise: 0,
    net_revenue_paise: 0,
    net_profit_paise: 0,
    cost_per_kg_paise: 0
  });

  const a = bucketMap.get(yearA) ?? emptyBucket(yearA);
  const b = bucketMap.get(yearB) ?? emptyBucket(yearB);

  const makeRow = (
    key: SeasonComparisonMetricRow['key'],
    aVal: number,
    bVal: number,
    isMoney: boolean
  ): SeasonComparisonMetricRow => {
    const delta = bVal - aVal;
    const pct = aVal !== 0 ? Math.round((delta / Math.abs(aVal)) * 1000) / 10 : null;
    return { key, year_a_val: aVal, year_b_val: bVal, delta_val: delta, delta_pct: pct, is_money: isMoney };
  };

  const metrics: SeasonComparisonMetricRow[] = [
    makeRow('harvest_kg', a.harvest_kg, b.harvest_kg, false),
    makeRow('total_cost_paise', a.total_cost_paise, b.total_cost_paise, true),
    makeRow('net_revenue_paise', a.net_revenue_paise, b.net_revenue_paise, true),
    makeRow('net_profit_paise', a.net_profit_paise, b.net_profit_paise, true),
    makeRow('cost_per_kg_paise', a.cost_per_kg_paise, b.cost_per_kg_paise, true)
  ];

  const netRow = metrics[3]!;
  const netVerbEn = netRow.delta_val >= 0 ? 'increased' : 'decreased';
  const netVerbMr = netRow.delta_val >= 0 ? 'वाढला' : 'कमी झाला';
  const netVerbHi = netRow.delta_val >= 0 ? 'बढ़ा' : 'कम हुआ';
  const pctSuffix = netRow.delta_pct !== null ? ` (${netRow.delta_pct >= 0 ? '+' : ''}${netRow.delta_pct}%)` : '';
  const absDeltaFormatted = formatRupeesFromPaise(Math.abs(netRow.delta_val));
  const absDeltaLocal = absDeltaFormatted.replace(/^Rs\s+/, 'रु. ');
  const plotLabel = plotMap.get(chosenPlotId) ?? 'Plot';

  const summarySentence = `${chosenCrop || 'Crop'} (${plotLabel}): Net profit ${netVerbEn} by ${absDeltaFormatted}${pctSuffix} from ${yearA} to ${yearB}.`;
  const summarySentenceMr = `${chosenCrop || 'पीक'} (${plotLabel}): ${yearA} च्या तुलनेत ${yearB} मध्ये निव्वळ नफा ${absDeltaLocal}${pctSuffix} ने ${netVerbMr}.`;
  const summarySentenceHi = `${chosenCrop || 'फसल'} (${plotLabel}): ${yearA} की तुलना में ${yearB} में शुद्ध लाभ ${absDeltaLocal}${pctSuffix} ${netVerbHi}.`;

  return {
    farm: farmDoc
      ? { id: farmDoc._id.toString(), name: farmDoc.name, village: farmDoc.village ?? '', district: farmDoc.district ?? '' }
      : null,
    plot_id: chosenPlotId || null,
    plot_name: plotLabel,
    crop_name: chosenCrop,
    crop_names: null,
    year_a: yearA,
    year_b: yearB,
    available_plots: availablePlots,
    available_crops: cropSet,
    available_years: availableYears,
    metrics,
    summary_sentence: summarySentence,
    summary_sentence_mr: summarySentenceMr,
    summary_sentence_hi: summarySentenceHi
  };
}

export interface BulkAllCyclesReport {
  farm: { id: string; name: string; village: string; district: string } | null;
  generated_at: Date;
  cycles: CyclePnlReport[];
}

export async function bulkAllCyclesReport(req: Request): Promise<BulkAllCyclesReport> {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const cycleFilter: Record<string, unknown> = { ...farmMatch };
  if (scope.role === 'partner') {
    cycleFilter._id = { $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid)) };
  }

  const [farmDoc, cycles] = await Promise.all([
    scope.farmId ? Farm.findById(scope.farmId).select('name village district').lean() : null,
    CropCycle.find(cycleFilter).sort({ planting_date: -1 }).lean()
  ]);

  const reports = await Promise.all(cycles.map((c) => cyclePnl(req, c._id.toString())));
  return {
    farm: farmDoc
      ? { id: farmDoc._id.toString(), name: farmDoc.name, village: farmDoc.village ?? '', district: farmDoc.district ?? '' }
      : null,
    generated_at: new Date(),
    cycles: reports
  };
}
