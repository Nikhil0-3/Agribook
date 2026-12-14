import type { Request } from 'express';
import mongoose from 'mongoose';
import Attendance from '../db/models/Attendance.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAnomaly from '../db/models/ExpenseAnomaly.js';
import MandiPrice from '../db/models/MandiPrice.js';
import MarketSyncRun from '../db/models/MarketSyncRun.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import SprayLog from '../db/models/SprayLog.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { getAggregateFarmMatch, getScope, ownOnly, scoped } from '../db/scope.js';
import { getLatestSucceededSyncAt, isMarketConfigured } from './mandi.service.js';
import { computePhiCountdownDays, toIstCalendarYmd, utcTodayMidnight } from './spray.service.js';

interface AggregateTotal {
  total: number;
}

interface SaleAggRow {
  total_net: number;
  total_kg: number;
}

interface CategoryAggRow {
  _id: mongoose.Types.ObjectId | null;
  total: number;
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
}

interface MonthlyAggRow {
  _id: string;
  total: number;
}

interface PopulatedPlotRef {
  name?: string;
}

interface PopulatedCycleRef {
  _id?: mongoose.Types.ObjectId;
  crop_id?: mongoose.Types.ObjectId;
  crop_name?: string;
  season_label?: string;
  status?: string;
}

interface CycleBalanceAggRow {
  _id: mongoose.Types.ObjectId;
  total: number;
}

interface CycleSaleAggRow {
  _id: mongoose.Types.ObjectId;
  total_net: number;
  total_kg: number;
}

interface PartnershipLedgerAggRow {
  _id: mongoose.Types.ObjectId;
  credit: number;
  debit: number;
}

interface UnpaidSaleRow {
  _id: mongoose.Types.ObjectId;
  net_paise: number;
  received_paise: number;
}

interface WorkerAggRow {
  _id: mongoose.Types.ObjectId;
  total: number;
}

function buildSaleKgExpression() {
  return {
    $sum: {
      $switch: {
        branches: [
          {
            case: {
              $in: [{ $toLower: { $ifNull: ['$unit', 'kg'] } }, ['kg', 'kgs', 'kilogram']]
            },
            then: '$quantity'
          },
          {
            case: {
              $in: [{ $toLower: { $ifNull: ['$unit', 'kg'] } }, ['quintal', 'qtl']]
            },
            then: { $multiply: ['$quantity', 100] }
          },
          {
            case: {
              $in: [{ $toLower: { $ifNull: ['$unit', 'kg'] } }, ['tonne', 'ton', 'mt']]
            },
            then: { $multiply: ['$quantity', 1000] }
          }
        ],
        default: 0
      }
    }
  };
}

interface ExpenseFacetResult {
  by_category: CategoryAggRow[];
  by_month: MonthlyAggRow[];
  by_cycle: Array<{ _id: mongoose.Types.ObjectId; total: number; count: number }>;
}

interface SaleFacetResult {
  by_cycle: CycleSaleAggRow[];
}

export async function getDashboardSummary(req: Request) {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);
  const rawSeason = typeof req.query.season === 'string' ? req.query.season.trim() : '';
  const seasonFilter = rawSeason && rawSeason !== 'all' ? rawSeason : null;

  const cycleScopeFilter: Record<string, unknown> = seasonFilter ? { season_label: seasonFilter } : {};

  let cycleMatch: Record<string, unknown> = {};
  let scopedCycleIds: mongoose.Types.ObjectId[] = [];
  if (seasonFilter) {
    const matchingCycles = await ownOnly(
      req,
      scoped(CropCycle, req).where(cycleScopeFilter),
      'cycleSelf'
    )
      .select('_id')
      .lean();
    scopedCycleIds = matchingCycles.map((c) => c._id);
    cycleMatch = { cycle_id: { $in: scopedCycleIds } };
  }

  const todayMidnight = utcTodayMidnight();
  const needsExtraAllFarmCounts = Boolean(seasonFilter) || scope.role === 'partner';

  const [
    totalPlots,
    totalWorkers,
    extraAllFarmPlotsCount,
    extraAllFarmCyclesCount,
    extraAllFarmExpensesCount,
    expenseFacetRows,
    saleFacetRows,
    recentExpenses,
    recentSales,
    openPartnerships,
    unpaidSalesDocs,
    workerWageRows,
    workerPaymentRows,
    scopedCyclesList,
    pendingRequestsCount,
    draftAttendanceCount,
    activeSprayDocs,
    latestSyncRun,
    latestSyncedAt,
    latestPriceDoc,
    unusualExpensesCount
  ] = await Promise.all([
    ownOnly(req, scoped(Plot, req).where({ is_active: { $ne: false } }), 'plot').countDocuments(),
    scoped(User, req).where({ role: 'worker', is_active: true }).countDocuments(),
    needsExtraAllFarmCounts
      ? scoped(Plot, req).where({ is_active: { $ne: false } }).countDocuments()
      : Promise.resolve(-1),
    needsExtraAllFarmCounts ? scoped(CropCycle, req).countDocuments() : Promise.resolve(-1),
    needsExtraAllFarmCounts
      ? scoped(Expense, req).where({ status: { $in: ['posted', 'reversed'] } }).countDocuments()
      : Promise.resolve(-1),
    Expense.aggregate<ExpenseFacetResult>([
      { $match: { ...farmMatch, ...cycleMatch, status: { $in: ['posted', 'reversed'] } } },
      {
        $facet: {
          by_category: [
            { $group: { _id: '$category_id', total: { $sum: '$amount_paise' } } },
            {
              $lookup: {
                from: 'expense_categories',
                localField: '_id',
                foreignField: '_id',
                as: '_cat'
              }
            },
            {
              $project: {
                _id: 1,
                total: 1,
                category_name: { $ifNull: [{ $arrayElemAt: ['$_cat.name', 0] }, 'Other'] },
                names: { $ifNull: [{ $arrayElemAt: ['$_cat.names', 0] }, null] }
              }
            },
            { $sort: { total: -1 } }
          ],
          by_month: [
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m', date: '$expense_date' } },
                total: { $sum: '$amount_paise' }
              }
            },
            { $sort: { _id: 1 } }
          ],
          by_cycle: [
            {
              $group: {
                _id: '$cycle_id',
                total: { $sum: '$amount_paise' },
                count: { $sum: 1 }
              }
            }
          ]
        }
      }
    ]),
    Sale.aggregate<SaleFacetResult>([
      { $match: { ...farmMatch, ...cycleMatch, status: { $ne: 'void' } } },
      {
        $facet: {
          by_cycle: [
            {
              $group: {
                _id: '$cycle_id',
                total_net: { $sum: '$net_paise' },
                total_kg: buildSaleKgExpression()
              }
            }
          ]
        }
      }
    ]),
    ownOnly(
      req,
      scoped(Expense, req).where({ ...cycleMatch, status: { $in: ['posted', 'reversed'] } }),
      'cycle'
    )
      .populate('plot_id', 'name')
      .sort({ expense_date: -1 })
      .limit(5)
      .lean(),
    ownOnly(req, scoped(Sale, req).where({ ...cycleMatch, status: { $ne: 'void' } }), 'cycle')
      .populate('plot_id', 'name')
      .sort({ sale_date: -1 })
      .limit(5)
      .lean(),
    Partnership.find({
      ...farmMatch,
      ...(seasonFilter ? { cycle_id: { $in: scopedCycleIds } } : {}),
      status: { $ne: 'closed' }
    })
      .populate('cycle_id', 'crop_name season_label status')
      .lean(),
    Sale.find({
      ...farmMatch,
      status: { $ne: 'void' },
      payment_status: { $ne: 'paid' }
    })
      .select('_id net_paise')
      .lean(),
    Attendance.aggregate<WorkerAggRow>([
      { $match: { ...farmMatch, status: 'approved' } },
      {
        $group: {
          _id: '$worker_id',
          total: { $sum: { $add: ['$wage_paise', '$overtime_paise'] } }
        }
      }
    ]),
    WorkerPayment.aggregate<WorkerAggRow>([
      { $match: { ...farmMatch, status: { $ne: 'void' } } },
      { $group: { _id: '$worker_id', total: { $sum: '$amount_paise' } } }
    ]),
    ownOnly(req, scoped(CropCycle, req).where(cycleScopeFilter), 'cycleSelf')
      .populate('plot_id', 'name')
      .sort({ updated_at: -1, planting_date: -1 })
      .lean(),
    ChangeRequest.countDocuments({ ...farmMatch, status: 'pending' }),
    Attendance.countDocuments({ ...farmMatch, status: 'draft' }),
    SprayLog.find({
      ...farmMatch,
      status: { $ne: 'void' },
      safe_harvest_date: { $gt: todayMidnight }
    })
      .populate('cycle_id', 'crop_name crop_id status')
      .sort({ safe_harvest_date: 1 })
      .lean(),
    MarketSyncRun.findOne().sort({ started_at: -1 }).lean(),
    getLatestSucceededSyncAt(),
    MandiPrice.findOne().sort({ arrival_date: -1 }).select('arrival_date').lean(),
    ExpenseAnomaly.countDocuments({ ...farmMatch, ...cycleMatch, status: 'active' })
  ]);

  const expenseFacet = expenseFacetRows[0] ?? {
    by_category: [],
    by_month: [],
    by_cycle: []
  };
  const categoryAgg = expenseFacet.by_category;
  const monthlyAgg = expenseFacet.by_month;
  const cycleExpenseRows: CycleBalanceAggRow[] = expenseFacet.by_cycle.map((r) => ({
    _id: r._id,
    total: r.total
  }));
  const scopedExpensesCount = expenseFacet.by_cycle.reduce((sum, r) => sum + (r.count ?? 0), 0);
  const expenseAgg: AggregateTotal[] = [
    { total: expenseFacet.by_cycle.reduce((sum, r) => sum + (r.total ?? 0), 0) }
  ];

  const saleFacet = saleFacetRows[0] ?? { by_cycle: [] };
  const cycleSaleRows = saleFacet.by_cycle;
  const saleAgg: SaleAggRow[] = [
    {
      total_net: cycleSaleRows.reduce((sum, r) => sum + (r.total_net ?? 0), 0),
      total_kg: cycleSaleRows.reduce((sum, r) => sum + (r.total_kg ?? 0), 0)
    }
  ];

  const totalCycles = scopedCyclesList.length;
  const activeCrops = scopedCyclesList.filter((c) => c.status === 'active').length;
  const allFarmPlotsCount = extraAllFarmPlotsCount >= 0 ? extraAllFarmPlotsCount : totalPlots;
  const allFarmCyclesCount = extraAllFarmCyclesCount >= 0 ? extraAllFarmCyclesCount : totalCycles;
  const allFarmExpensesCount =
    extraAllFarmExpensesCount >= 0 ? extraAllFarmExpensesCount : scopedExpensesCount;

  const partnershipIds = openPartnerships.map((p) => p._id);
  const unpaidSaleIds = unpaidSalesDocs.map((s) => s._id);

  const [partnerLedgerRows, receiptAggRows] = await Promise.all([
    partnershipIds.length > 0
      ? PartnerLedger.aggregate<PartnershipLedgerAggRow>([
          {
            $match: {
              ...farmMatch,
              partnership_id: { $in: partnershipIds },
              status: 'posted'
            }
          },
          {
            $group: {
              _id: '$partnership_id',
              credit: { $sum: '$credit_paise' },
              debit: { $sum: '$debit_paise' }
            }
          }
        ])
      : Promise.resolve([]),
    unpaidSaleIds.length > 0
      ? Receipt.aggregate<{ _id: mongoose.Types.ObjectId; total: number }>([
          {
            $match: {
              ...farmMatch,
              sale_id: { $in: unpaidSaleIds },
              status: { $ne: 'void' }
            }
          },
          { $group: { _id: '$sale_id', total: { $sum: '$amount_paise' } } }
        ])
      : Promise.resolve([])
  ]);

  const receiptBySale = new Map(receiptAggRows.map((r) => [r._id.toString(), r.total]));
  const unpaidSalesRows: UnpaidSaleRow[] = unpaidSalesDocs.map((s) => ({
    _id: s._id,
    net_paise: s.net_paise,
    received_paise: receiptBySale.get(s._id.toString()) ?? 0
  }));

  const ledgerByPartnership = new Map(
    partnerLedgerRows.map((row) => [row._id.toString(), row.credit - row.debit])
  );
  const partnerItems = openPartnerships.map((p) => {
    const cycleRef = p.cycle_id as PopulatedCycleRef | null | undefined;
    const balancePaise = ledgerByPartnership.get(p._id.toString()) ?? 0;
    return {
      partnership_id: p._id.toString(),
      cycle_id: cycleRef?._id?.toString() ?? '',
      crop_name: cycleRef?.crop_name ?? '',
      partner_name: p.partner_name,
      balance_paise: balancePaise
    };
  });
  const totalPartnerBalancePaise = partnerItems.reduce((sum, item) => sum + item.balance_paise, 0);
  const sortedPartnersByMagnitude = [...partnerItems].sort(
    (a, b) => Math.abs(b.balance_paise) - Math.abs(a.balance_paise)
  );
  const primaryPartner = sortedPartnersByMagnitude[0] ?? null;

  const receivablesPaise = unpaidSalesRows.reduce(
    (sum, r) => sum + Math.max(0, (r.net_paise ?? 0) - (r.received_paise ?? 0)),
    0
  );

  const workerEarnedMap = new Map(workerWageRows.map((r) => [r._id.toString(), r.total]));
  const workerPaidMap = new Map(workerPaymentRows.map((r) => [r._id.toString(), r.total]));
  const workerIds = new Set([...workerEarnedMap.keys(), ...workerPaidMap.keys()]);
  let workersDuePaise = 0;
  for (const wid of workerIds) {
    const due = (workerEarnedMap.get(wid) ?? 0) - (workerPaidMap.get(wid) ?? 0);
    if (due > 0) workersDuePaise += due;
  }

  const cropIdsSet = new Set<string>();
  for (const c of scopedCyclesList) {
    if (c.crop_id) cropIdsSet.add(c.crop_id.toString());
  }
  for (const spray of activeSprayDocs) {
    const cycleRef = spray.cycle_id as PopulatedCycleRef | null | undefined;
    if (cycleRef?.crop_id) cropIdsSet.add(cycleRef.crop_id.toString());
  }
  const cropDocsForNames =
    cropIdsSet.size > 0
      ? await Crop.find({ _id: { $in: Array.from(cropIdsSet) } })
          .select('names')
          .lean()
      : [];
  const cropNamesMap = new Map(
    cropDocsForNames.map((cd) => [cd._id.toString(), cd.names ?? null])
  );

  const cycleExpMap = new Map(cycleExpenseRows.map((r) => [r._id.toString(), r.total]));
  const cycleSaleMap = new Map(
    cycleSaleRows.map((r) => [r._id.toString(), { net: r.total_net, kg: r.total_kg }])
  );
  const enrichedCycles = scopedCyclesList.map((c) => {
    const cid = c._id.toString();
    const exp = cycleExpMap.get(cid) ?? 0;
    const sal = cycleSaleMap.get(cid) ?? { net: 0, kg: 0 };
    const harvestKg = Math.round(sal.kg * 100) / 100;
    return {
      id: cid,
      crop_name: c.crop_name,
      crop_names: c.crop_id ? cropNamesMap.get(c.crop_id.toString()) ?? null : null,
      plot_name: (c.plot_id as PopulatedPlotRef | null | undefined)?.name ?? null,
      season_label: c.season_label,
      status: c.status,
      expense_paise: exp,
      revenue_paise: sal.net,
      profit_paise: sal.net - exp,
      harvest_kg: harvestKg,
      cost_per_kg_paise: harvestKg > 0 ? Math.round(exp / harvestKg) : null
    };
  });
  const featuredCycle =
    enrichedCycles.find((c) => c.status === 'active' && c.harvest_kg > 0) ??
    enrichedCycles.find((c) => c.status === 'active' && (c.revenue_paise > 0 || c.expense_paise > 0)) ??
    enrichedCycles.find((c) => c.status === 'active') ??
    enrichedCycles.find((c) => c.harvest_kg > 0 || c.revenue_paise > 0 || c.expense_paise > 0) ??
    enrichedCycles[0] ??
    null;

  const phiMap = new Map<
    string,
    {
      cycle_id: string;
      crop_name: string;
      crop_names: { en?: string; mr?: string; hi?: string } | null;
      chemical_name: string;
      safe_harvest_date: string;
      days_remaining: number;
    }
  >();
  for (const spray of activeSprayDocs) {
    const cycleRef = spray.cycle_id as PopulatedCycleRef | null | undefined;
    const cid = cycleRef?._id?.toString() ?? '';
    if (!cid || cycleRef?.status === 'settled') continue;
    const safeYmd = toIstCalendarYmd(spray.safe_harvest_date);
    const existing = phiMap.get(cid);
    if (!existing || safeYmd > existing.safe_harvest_date) {
      phiMap.set(cid, {
        cycle_id: cid,
        crop_name: cycleRef?.crop_name ?? '',
        crop_names: cycleRef?.crop_id ? cropNamesMap.get(cycleRef.crop_id.toString()) ?? null : null,
        chemical_name: spray.chemical_name,
        safe_harvest_date: safeYmd,
        days_remaining: computePhiCountdownDays(spray.safe_harvest_date, todayMidnight)
      });
    }
  }
  const phiBlocks = Array.from(phiMap.values()).sort((a, b) =>
    a.safe_harvest_date.localeCompare(b.safe_harvest_date)
  );

  const marketConfigured = isMarketConfigured();
  const todayIstYmd = toIstCalendarYmd(new Date());
  const lastSyncIstYmd = latestSyncedAt ? toIstCalendarYmd(latestSyncedAt) : null;
  const noPricesSyncedToday =
    marketConfigured &&
    (!latestSyncRun ||
      latestSyncRun.status !== 'succeeded' ||
      !lastSyncIstYmd ||
      lastSyncIstYmd !== todayIstYmd);

  const totalExpensesPaise = expenseAgg[0]?.total ?? 0;
  const totalRevenuePaise = saleAgg[0]?.total_net ?? 0;
  const netProfitPaise = totalRevenuePaise - totalExpensesPaise;
  const totalHarvestKg = Math.round((saleAgg[0]?.total_kg ?? 0) * 100) / 100;
  const costPerKgPaise = totalHarvestKg > 0 ? Math.round(totalExpensesPaise / totalHarvestKg) : null;

  const hasPlot = allFarmPlotsCount > 0;
  const hasCycle = allFarmCyclesCount > 0;
  const hasExpense = allFarmExpensesCount > 0;

  return {
    season: seasonFilter ?? 'all',
    onboarding: {
      plots_count: allFarmPlotsCount,
      cycles_count: allFarmCyclesCount,
      expenses_count: allFarmExpensesCount,
      has_plot: hasPlot,
      has_cycle: hasCycle,
      has_expense: hasExpense,
      completed: hasPlot && hasCycle && hasExpense
    },
    obligations: {
      has_partnership: partnerItems.length > 0,
      partner_balance_paise: totalPartnerBalancePaise,
      partner_count: partnerItems.length,
      primary_partner_name: primaryPartner?.partner_name ?? null,
      primary_cycle_id: primaryPartner?.cycle_id || null,
      primary_partnership_id: primaryPartner?.partnership_id ?? null,
      receivables_paise: receivablesPaise,
      workers_due_paise: workersDuePaise,
      partners: partnerItems
    },
    featured_cycle: featuredCycle,
    attention: {
      pending_requests_count: pendingRequestsCount,
      draft_attendance_count: draftAttendanceCount,
      unusual_expenses_count: unusualExpensesCount,
      phi_blocks: phiBlocks,
      market_status: {
        is_configured: marketConfigured,
        latest_run_status: latestSyncRun?.status ?? null,
        last_sync_at: latestSyncedAt,
        latest_arrival_date: latestPriceDoc?.arrival_date
          ? latestPriceDoc.arrival_date.toISOString()
          : null,
        no_prices_synced_today: noPricesSyncedToday
      }
    },
    summary: {
      total_plots: totalPlots,
      total_cycles: totalCycles,
      active_crops: activeCrops,
      total_workers: totalWorkers,
      total_expenses_paise: totalExpensesPaise,
      total_revenue_paise: totalRevenuePaise,
      net_profit_paise: netProfitPaise,
      total_harvest_kg: totalHarvestKg,
      cost_per_kg_paise: costPerKgPaise
    },
    recent_expenses: recentExpenses.map((e) => ({
      ...e,
      id: e._id.toString(),
      plot_name: (e.plot_id as PopulatedPlotRef | null | undefined)?.name ?? null
    })),
    recent_revenues: recentSales.map((r) => ({
      ...r,
      id: r._id.toString(),
      plot_name: (r.plot_id as PopulatedPlotRef | null | undefined)?.name ?? null
    })),
    expense_by_category: categoryAgg.map((c) => ({
      category_id: c._id ? String(c._id) : null,
      category_name: c.category_name,
      names: c.names ?? { en: c.category_name, mr: '', hi: '' },
      total_paise: c.total
    })),
    monthly_spend: monthlyAgg.map((m) => ({
      month: m._id,
      total_paise: m.total
    }))
  };
}
