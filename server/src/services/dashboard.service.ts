import type { Request } from 'express';
import mongoose from 'mongoose';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { getAggregateFarmMatch, ownOnly, scoped } from '../db/scope.js';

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
  local_name: string;
}

interface MonthlyAggRow {
  _id: string;
  total: number;
}

interface PopulatedPlotRef {
  name?: string;
}

export async function getDashboardSummary(req: Request) {
  const farmMatch = getAggregateFarmMatch(req);
  const rawSeason = typeof req.query.season === 'string' ? req.query.season.trim() : '';
  const seasonFilter = rawSeason && rawSeason !== 'all' ? rawSeason : null;

  const cycleScopeFilter: Record<string, unknown> = seasonFilter ? { season_label: seasonFilter } : {};

  let cycleMatch: Record<string, unknown> = {};
  if (seasonFilter) {
    const matchingCycles = await ownOnly(
      req,
      scoped(CropCycle, req).where(cycleScopeFilter),
      'cycleSelf'
    )
      .select('_id')
      .lean();
    cycleMatch = { cycle_id: { $in: matchingCycles.map((c) => c._id) } };
  }

  const [
    totalPlots,
    totalCycles,
    activeCrops,
    totalWorkers,
    allFarmPlotsCount,
    allFarmCyclesCount,
    allFarmExpensesCount,
    expenseAgg,
    saleAgg,
    recentExpenses,
    recentSales,
    categoryAgg,
    monthlyAgg
  ] = await Promise.all([
    ownOnly(req, scoped(Plot, req).where({ is_active: { $ne: false } }), 'plot').countDocuments(),
    ownOnly(req, scoped(CropCycle, req).where(cycleScopeFilter), 'cycleSelf').countDocuments(),
    ownOnly(
      req,
      scoped(CropCycle, req).where({ ...cycleScopeFilter, status: 'active' }),
      'cycleSelf'
    ).countDocuments(),
    scoped(User, req).where({ role: 'worker', is_active: true }).countDocuments(),
    scoped(Plot, req).where({ is_active: { $ne: false } }).countDocuments(),
    scoped(CropCycle, req).countDocuments(),
    scoped(Expense, req).where({ status: { $ne: 'void' } }).countDocuments(),
    Expense.aggregate<AggregateTotal>([
      { $match: { ...farmMatch, ...cycleMatch, status: { $ne: 'void' } } },
      { $group: { _id: null, total: { $sum: '$amount_paise' } } }
    ]),
    Sale.aggregate<SaleAggRow>([
      { $match: { ...farmMatch, ...cycleMatch, status: { $ne: 'void' } } },
      {
        $group: {
          _id: null,
          total_net: { $sum: '$net_paise' },
          total_kg: {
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
          }
        }
      }
    ]),
    ownOnly(req, scoped(Expense, req).where({ ...cycleMatch, status: { $ne: 'void' } }), 'cycle')
      .populate('plot_id', 'name')
      .sort({ expense_date: -1 })
      .limit(5)
      .lean(),
    ownOnly(req, scoped(Sale, req).where({ ...cycleMatch, status: { $ne: 'void' } }), 'cycle')
      .populate('plot_id', 'name')
      .sort({ sale_date: -1 })
      .limit(5)
      .lean(),
    Expense.aggregate<CategoryAggRow>([
      { $match: { ...farmMatch, ...cycleMatch, status: { $ne: 'void' } } },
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
          local_name: { $ifNull: [{ $arrayElemAt: ['$_cat.local_name', 0] }, ''] }
        }
      },
      { $sort: { total: -1 } }
    ]),
    Expense.aggregate<MonthlyAggRow>([
      { $match: { ...farmMatch, ...cycleMatch, status: { $ne: 'void' } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$expense_date' } },
          total: { $sum: '$amount_paise' }
        }
      },
      { $sort: { _id: 1 } }
    ])
  ]);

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
      local_name: c.local_name,
      total_paise: c.total
    })),
    monthly_spend: monthlyAgg.map((m) => ({
      month: m._id,
      total_paise: m.total
    }))
  };
}
