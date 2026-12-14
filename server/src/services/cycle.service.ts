import type { Request } from 'express';
import mongoose from 'mongoose';
import Attendance from '../db/models/Attendance.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import CropYearClosing from '../db/models/CropYearClosing.js';
import Expense from '../db/models/Expense.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import SplitRule from '../db/models/SplitRule.js';
import YieldEstimate from '../db/models/YieldEstimate.js';
import {
  assertPartnerCycleAccess,
  getAggregateFarmMatch,
  getScope,
  ownOnly,
  resolveWriteFarmId,
  scoped,
  scopedOne
} from '../db/scope.js';
import {
  buildOrchardSummaryMetrics,
  cropYearDateRange,
  type OrchardSummaryMetrics,
  type OrchardYearMetrics
} from '../utils/cropYear.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { postLedgerLines } from './ledger.service.js';
import { createPeriodLock } from './periodLock.service.js';
import { assertPlanLimit } from './plan.service.js';
import { assertNoActivePhiWindow } from './spray.service.js';
import {
  recomputeYieldEstimatesForFarm,
  serializeYieldEstimateDoc
} from './yieldEstimate.service.js';

export interface CycleCreateInput {
  plot_id: string;
  crop_id?: string | null;
  crop_name?: string;
  variety?: string;
  mode?: 'batch' | 'orchard';
  season_label?: string;
  planting_date?: string;
  expected_harvest_date?: string | null;
  end_date?: string | null;
  area?: number;
  status?: 'planned' | 'active' | 'harvested' | 'settled';
  has_partnership?: boolean;
  notes?: string;
  damage_description?: string;
  client_uuid?: string;
}

export interface CycleUpdateInput {
  crop_name?: string;
  variety?: string;
  mode?: 'batch' | 'orchard';
  season_label?: string;
  planting_date?: string;
  expected_harvest_date?: string | null;
  end_date?: string | null;
  area?: number;
  status?: 'planned' | 'active' | 'harvested';
  has_partnership?: boolean;
  notes?: string;
  damage_description?: string;
  client_uuid?: string;
}

export interface CycleSummaryBlock {
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
  partner_count: number;
  worker_days: number;
  last_activity_date: Date | null;
}

export interface CycleCostBreakdownItem {
  category_id: string;
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
  group: string;
  total_paise: number;
  count: number;
}

export interface CycleActivityItem {
  id: string;
  type: 'expense' | 'sale' | 'attendance';
  date: Date;
  title: string;
  subtitle: string;
  amount_paise: number;
  tone: 'expense' | 'sale' | 'labour';
}

interface CycleFinanceRow {
  _id: mongoose.Types.ObjectId;
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
}

interface AggregatedCycleDetailDoc {
  _id: mongoose.Types.ObjectId;
  farm_id: mongoose.Types.ObjectId;
  plot_id: mongoose.Types.ObjectId;
  crop_id: mongoose.Types.ObjectId | null;
  crop_name: string;
  variety: string;
  mode: 'batch' | 'orchard';
  season_label: string;
  planting_date: Date;
  expected_harvest_date: Date | null;
  end_date: Date | null;
  area: number;
  status: 'planned' | 'active' | 'harvested' | 'settled';
  has_partnership: boolean;
  notes: string;
  created_at: Date;
  updated_at: Date;
  plot_name: string | null;
  plot_area_unit: string | null;
  plot_village: string | null;
  crop_names: { en?: string; mr?: string; hi?: string } | null;
  crop_sale_unit: string | null;
  summary: CycleSummaryBlock;
  cost_breakdown: CycleCostBreakdownItem[];
  recent_expenses: CycleActivityItem[];
  recent_sales: CycleActivityItem[];
  recent_attendance: CycleActivityItem[];
}

function serializeCycleBase(c: Record<string, unknown>) {
  const plotObj = c.plot_id as { _id?: { toString(): string }; name?: string; area_unit?: string } | null | undefined;
  const hasPopulatedPlot = Boolean(plotObj && typeof plotObj === 'object' && 'name' in plotObj);
  return {
    ...c,
    id: String(c._id),
    plot_name: hasPopulatedPlot ? plotObj?.name ?? null : null,
    plot_area_unit: hasPopulatedPlot ? plotObj?.area_unit ?? null : null,
    plot_id: hasPopulatedPlot ? plotObj?._id?.toString() : String(c.plot_id)
  };
}

function assertBatchHarvestDate(mode: 'batch' | 'orchard', expectedHarvestDate: Date | null): void {
  if (mode === 'batch' && !expectedHarvestDate) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'Expected harvest date is required for batch crop cycles',
      { expected_harvest_date: 'Expected harvest date is required for batch cycles' }
    );
  }
}

function computeLastActivityDate(dates: Array<Date | null | undefined>): Date | null {
  let maxTime = 0;
  let result: Date | null = null;
  for (const d of dates) {
    if (!d) continue;
    const t = new Date(d).getTime();
    if (!Number.isNaN(t) && t > maxTime) {
      maxTime = t;
      result = new Date(t);
    }
  }
  return result;
}

export async function listCycles(req: Request) {
  const { page, limit, skip } = parsePagination(req);
  const filter: Record<string, unknown> = {};

  if (typeof req.query.plot_id === 'string' && req.query.plot_id.trim()) {
    filter.plot_id = req.query.plot_id.trim();
  }
  if (typeof req.query.status === 'string' && req.query.status.trim()) {
    filter.status = req.query.status.trim();
  }
  if (typeof req.query.season === 'string' && req.query.season.trim() && req.query.season !== 'all') {
    filter.season_label = req.query.season.trim();
  }

  const baseQuery = ownOnly(req, scoped(CropCycle, req).find(filter), 'cycleSelf');

  const [cycles, total] = await Promise.all([
    baseQuery
      .clone()
      .populate('plot_id', 'name village area_unit')
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    baseQuery.clone().countDocuments()
  ]);

  const financeMap = new Map<string, CycleFinanceRow>();
  const cropNamesMap = new Map<string, { en?: string; mr?: string; hi?: string } | null>();
  if (cycles.length > 0) {
    const farmMatch = getAggregateFarmMatch(req);
    const cycleObjectIds = cycles.map((c) => c._id);
    const cropObjectIds = Array.from(
      new Set(cycles.map((c) => c.crop_id?.toString()).filter((x): x is string => Boolean(x)))
    );
    const [rows, cropDocs] = await Promise.all([
      CropCycle.aggregate<CycleFinanceRow>([
        { $match: { ...farmMatch, _id: { $in: cycleObjectIds } } },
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
              { $group: { _id: null, total: { $sum: '$amount_paise' } } }
            ],
            as: '_exp'
          }
        },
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
              { $group: { _id: null, total: { $sum: '$net_paise' } } }
            ],
            as: '_sal'
          }
        },
        {
          $project: {
            _id: 1,
            total_expense_paise: { $ifNull: [{ $arrayElemAt: ['$_exp.total', 0] }, 0] },
            total_revenue_paise: { $ifNull: [{ $arrayElemAt: ['$_sal.total', 0] }, 0] },
            net_paise: {
              $subtract: [
                { $ifNull: [{ $arrayElemAt: ['$_sal.total', 0] }, 0] },
                { $ifNull: [{ $arrayElemAt: ['$_exp.total', 0] }, 0] }
              ]
            }
          }
        }
      ]),
      cropObjectIds.length > 0
        ? Crop.find({ _id: { $in: cropObjectIds } }).select('names').lean()
        : Promise.resolve([])
    ]);
    for (const row of rows) {
      financeMap.set(row._id.toString(), row);
    }
    for (const cd of cropDocs) {
      cropNamesMap.set(cd._id.toString(), cd.names ?? null);
    }
  }

  return {
    items: cycles.map((c) => {
      const fin = financeMap.get(c._id.toString());
      const cropIdStr = c.crop_id ? c.crop_id.toString() : null;
      return {
        ...serializeCycleBase(c as unknown as Record<string, unknown>),
        crop_names: cropIdStr ? (cropNamesMap.get(cropIdStr) ?? null) : null,
        total_expense_paise: fin?.total_expense_paise ?? 0,
        total_revenue_paise: fin?.total_revenue_paise ?? 0,
        net_paise: fin?.net_paise ?? 0
      };
    }),
    meta: buildMeta(page, limit, total)
  };
}

export async function listCycleSeasons(req: Request): Promise<string[]> {
  const rows = await ownOnly(
    req,
    scoped(CropCycle, req).where({ season_label: { $nin: ['', null] } }),
    'cycleSelf'
  )
    .select('season_label planting_date created_at')
    .sort({ planting_date: -1, created_at: -1 })
    .lean();

  const seen = new Set<string>();
  for (const row of rows) {
    const label = typeof row.season_label === 'string' ? row.season_label.trim() : '';
    if (label) {
      seen.add(label);
    }
  }
  return Array.from(seen);
}

export async function getCycleDetail(req: Request, cycleId: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);

  const farmMatch = getAggregateFarmMatch(req);
  const [doc] = await CropCycle.aggregate<AggregatedCycleDetailDoc>([
    {
      $match: {
        ...farmMatch,
        _id: new mongoose.Types.ObjectId(cycleId)
      }
    },
    {
      $lookup: {
        from: 'plots',
        localField: 'plot_id',
        foreignField: '_id',
        as: '_plot'
      }
    },
    {
      $lookup: {
        from: 'crops',
        localField: 'crop_id',
        foreignField: '_id',
        as: '_crop'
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
            $facet: {
              totals: [
                {
                  $group: {
                    _id: null,
                    total: { $sum: '$amount_paise' },
                    last_date: { $max: '$expense_date' }
                  }
                }
              ],
              by_category: [
                {
                  $group: {
                    _id: '$category_id',
                    total_paise: { $sum: '$amount_paise' },
                    count: { $sum: 1 }
                  }
                },
                { $sort: { total_paise: -1 } },
                {
                  $lookup: {
                    from: 'expense_categories',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'cat'
                  }
                },
                { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
                {
                  $project: {
                    _id: 0,
                    category_id: { $toString: '$_id' },
                    category_name: { $ifNull: ['$cat.name', 'Other'] },
                    names: { $ifNull: ['$cat.names', null] },
                    group: { $ifNull: ['$cat.group', 'other'] },
                    total_paise: 1,
                    count: 1
                  }
                }
              ],
              recent: [
                { $sort: { expense_date: -1, created_at: -1 } },
                { $limit: 5 },
                {
                  $lookup: {
                    from: 'expense_categories',
                    localField: 'category_id',
                    foreignField: '_id',
                    as: 'cat'
                  }
                },
                { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
                {
                  $project: {
                    _id: 0,
                    id: { $toString: '$_id' },
                    type: { $literal: 'expense' },
                    date: '$expense_date',
                    title: {
                      $cond: [
                        { $ne: ['$description', ''] },
                        '$description',
                        { $ifNull: ['$cat.name', 'Expense'] }
                      ]
                    },
                    subtitle: { $ifNull: ['$cat.name', ''] },
                    amount_paise: '$amount_paise',
                    tone: { $literal: 'expense' }
                  }
                }
              ]
            }
          }
        ],
        as: '_expenses'
      }
    },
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
            $facet: {
              totals: [
                {
                  $group: {
                    _id: null,
                    total: { $sum: '$net_paise' },
                    last_date: { $max: '$sale_date' }
                  }
                }
              ],
              recent: [
                { $sort: { sale_date: -1, created_at: -1 } },
                { $limit: 5 },
                {
                  $project: {
                    _id: 0,
                    id: { $toString: '$_id' },
                    type: { $literal: 'sale' },
                    date: '$sale_date',
                    title: {
                      $cond: [{ $ne: ['$buyer_name', ''] }, '$buyer_name', 'Crop sale']
                    },
                    subtitle: { $concat: [{ $toString: '$quantity' }, ' ', '$unit'] },
                    amount_paise: '$net_paise',
                    tone: { $literal: 'sale' }
                  }
                }
              ]
            }
          }
        ],
        as: '_sales'
      }
    },
    {
      $lookup: {
        from: 'attendance',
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
            $facet: {
              totals: [
                {
                  $group: {
                    _id: null,
                    worker_days: { $sum: '$day_fraction' },
                    last_date: { $max: '$work_date' }
                  }
                }
              ],
              recent: [
                { $sort: { work_date: -1, created_at: -1 } },
                { $limit: 5 },
                {
                  $project: {
                    _id: 0,
                    id: { $toString: '$_id' },
                    type: { $literal: 'attendance' },
                    date: '$work_date',
                    title: {
                      $cond: [{ $ne: ['$work_type', ''] }, '$work_type', 'Labour attendance']
                    },
                    subtitle: '$status',
                    amount_paise: { $add: ['$wage_paise', '$overtime_paise'] },
                    tone: { $literal: 'labour' }
                  }
                }
              ]
            }
          }
        ],
        as: '_attendance'
      }
    },
    {
      $lookup: {
        from: 'partnerships',
        let: { cid: '$_id', fid: '$farm_id', enabled: '$has_partnership' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$$enabled', true] },
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$cycle_id', '$$cid'] },
                  { $in: ['$status', ['draft', 'active']] }
                ]
              }
            }
          },
          { $count: 'count' }
        ],
        as: '_partnerships'
      }
    },
    {
      $project: {
        _id: 1,
        farm_id: 1,
        plot_id: 1,
        crop_id: 1,
        crop_name: 1,
        variety: 1,
        mode: 1,
        season_label: 1,
        planting_date: 1,
        expected_harvest_date: 1,
        end_date: 1,
        area: 1,
        status: 1,
        has_partnership: 1,
        notes: 1,
        damage_description: 1,
        created_at: 1,
        updated_at: 1,
        plot_name: { $ifNull: [{ $arrayElemAt: ['$_plot.name', 0] }, null] },
        plot_area_unit: { $ifNull: [{ $arrayElemAt: ['$_plot.area_unit', 0] }, null] },
        plot_village: { $ifNull: [{ $arrayElemAt: ['$_plot.village', 0] }, null] },
        crop_names: { $ifNull: [{ $arrayElemAt: ['$_crop.names', 0] }, null] },
        crop_sale_unit: { $ifNull: [{ $arrayElemAt: ['$_crop.sale_unit', 0] }, null] },
        summary: {
          total_expense_paise: {
            $ifNull: [
              { $arrayElemAt: [{ $arrayElemAt: ['$_expenses.totals.total', 0] }, 0] },
              0
            ]
          },
          total_revenue_paise: {
            $ifNull: [
              { $arrayElemAt: [{ $arrayElemAt: ['$_sales.totals.total', 0] }, 0] },
              0
            ]
          },
          net_paise: {
            $subtract: [
              {
                $ifNull: [
                  { $arrayElemAt: [{ $arrayElemAt: ['$_sales.totals.total', 0] }, 0] },
                  0
                ]
              },
              {
                $ifNull: [
                  { $arrayElemAt: [{ $arrayElemAt: ['$_expenses.totals.total', 0] }, 0] },
                  0
                ]
              }
            ]
          },
          partner_count: {
            $ifNull: [{ $arrayElemAt: ['$_partnerships.count', 0] }, 0]
          },
          worker_days: {
            $ifNull: [
              { $arrayElemAt: [{ $arrayElemAt: ['$_attendance.totals.worker_days', 0] }, 0] },
              0
            ]
          },
          last_activity_date: {
            $max: [
              { $arrayElemAt: [{ $arrayElemAt: ['$_expenses.totals.last_date', 0] }, 0] },
              { $arrayElemAt: [{ $arrayElemAt: ['$_sales.totals.last_date', 0] }, 0] },
              { $arrayElemAt: [{ $arrayElemAt: ['$_attendance.totals.last_date', 0] }, 0] }
            ]
          }
        },
        cost_breakdown: { $ifNull: [{ $arrayElemAt: ['$_expenses.by_category', 0] }, []] },
        recent_expenses: { $ifNull: [{ $arrayElemAt: ['$_expenses.recent', 0] }, []] },
        recent_sales: { $ifNull: [{ $arrayElemAt: ['$_sales.recent', 0] }, []] },
        recent_attendance: { $ifNull: [{ $arrayElemAt: ['$_attendance.recent', 0] }, []] }
      }
    }
  ]);

  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }

  const persistedYield = await YieldEstimate.findOne({
    farm_id: doc.farm_id,
    cycle_id: doc._id
  }).lean();

  const recentActivity = [
    ...doc.recent_expenses,
    ...doc.recent_sales,
    ...doc.recent_attendance
  ]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 8);

  const lastActivityDate =
    doc.summary.last_activity_date ??
    computeLastActivityDate(recentActivity.map((item) => item.date));

  return {
    id: doc._id.toString(),
    farm_id: doc.farm_id.toString(),
    plot_id: doc.plot_id.toString(),
    crop_id: doc.crop_id ? doc.crop_id.toString() : null,
    crop_name: doc.crop_name,
    variety: doc.variety,
    mode: doc.mode,
    season_label: doc.season_label,
    planting_date: doc.planting_date,
    expected_harvest_date: doc.expected_harvest_date,
    end_date: doc.end_date,
    area: doc.area,
    status: doc.status,
    has_partnership: doc.has_partnership,
    notes: doc.notes,
    damage_description: (doc as unknown as { damage_description?: string }).damage_description ?? '',
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    plot_name: doc.plot_name,
    plot_area_unit: doc.plot_area_unit,
    plot_village: doc.plot_village,
    crop_names: doc.crop_names,
    crop_sale_unit: doc.crop_sale_unit,
    summary: {
      total_expense_paise: doc.summary.total_expense_paise,
      total_revenue_paise: doc.summary.total_revenue_paise,
      net_paise: doc.summary.net_paise,
      partner_count: doc.has_partnership ? doc.summary.partner_count : 0,
      worker_days: doc.summary.worker_days,
      last_activity_date: lastActivityDate
    },
    cost_breakdown: doc.cost_breakdown,
    recent_activity: recentActivity,
    yield_estimate: serializeYieldEstimateDoc(
      persistedYield as unknown as Record<string, unknown> | null
    )
  };
}

export async function createCycle(req: Request, input: CycleCreateInput) {
  const farmId = resolveWriteFarmId(req);

  if (input.client_uuid) {
    const existing = await CropCycle.findOne({
      farm_id: farmId,
      client_uuid: input.client_uuid
    }).lean();
    if (existing) {
      return {
        created: false,
        cycle: serializeCycleBase(existing as unknown as Record<string, unknown>)
      };
    }
  }

  if (!mongoose.Types.ObjectId.isValid(input.plot_id)) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }
  const plot = await ownOnly(
    req,
    scopedOne(Plot, req, {
      _id: input.plot_id,
      is_active: { $ne: false }
    }),
    'plot'
  ).lean();
  if (!plot) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }

  let resolvedCropName = input.crop_name?.trim() ?? '';
  let resolvedMode = input.mode;
  const resolvedCropId: string | null = input.crop_id ?? null;

  if (resolvedCropId) {
    if (!mongoose.Types.ObjectId.isValid(resolvedCropId)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Invalid crop ID', {
        crop_id: 'Invalid crop ID'
      });
    }
    const crop = await Crop.findById(resolvedCropId).lean();
    if (!crop) {
      throw new AppError(404, 'NOT_FOUND', 'Crop master record not found');
    }
    if (!resolvedCropName) resolvedCropName = crop.name;
    if (!resolvedMode) resolvedMode = crop.default_mode;
  }

  if (!resolvedCropName) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Crop name is required', {
      crop_name: 'Crop name is required'
    });
  }

  const finalMode: 'batch' | 'orchard' = resolvedMode ?? 'batch';
  const plantingDate = input.planting_date ? parseDateInput(input.planting_date) : new Date();
  const expectedHarvestDate = input.expected_harvest_date
    ? parseDateInput(input.expected_harvest_date)
    : null;

  assertBatchHarvestDate(finalMode, expectedHarvestDate);

  const initialStatus = input.status ?? 'active';
  if (initialStatus === 'active') {
    await assertPlanLimit({ farmId, limitName: 'active_cycles' });
  }

  const cycle = await CropCycle.create({
    farm_id: farmId,
    ...(input.client_uuid ? { client_uuid: input.client_uuid } : {}),
    plot_id: plot._id,
    crop_id: resolvedCropId,
    crop_name: resolvedCropName,
    variety: input.variety ?? '',
    mode: finalMode,
    season_label: input.season_label ?? '',
    planting_date: plantingDate,
    expected_harvest_date: expectedHarvestDate,
    end_date: input.end_date ? parseDateInput(input.end_date) : null,
    area: input.area ?? plot.area ?? 0,
    status: initialStatus,
    has_partnership: input.has_partnership ?? false,
    notes: input.notes ?? '',
    damage_description: input.damage_description ?? ''
  });

  await cycle.save();
  await recomputeYieldEstimatesForFarm(farmId);

  return {
    created: true,
    cycle: serializeCycleBase(cycle.toObject() as unknown as Record<string, unknown>)
  };
}

export async function updateCycle(req: Request, cycleId: string, input: CycleUpdateInput) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);

  const cycle = await scopedOne(CropCycle, req, { _id: cycleId });
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only');
  }

  if (input.crop_name !== undefined) cycle.crop_name = input.crop_name;
  if (input.variety !== undefined) cycle.variety = input.variety;
  if (input.mode !== undefined) cycle.mode = input.mode;
  if (input.season_label !== undefined) cycle.season_label = input.season_label;
  if (input.planting_date !== undefined) cycle.planting_date = parseDateInput(input.planting_date);
  if (input.expected_harvest_date !== undefined) {
    cycle.expected_harvest_date = input.expected_harvest_date
      ? parseDateInput(input.expected_harvest_date)
      : null;
  }
  if (input.end_date !== undefined) {
    cycle.end_date = input.end_date ? parseDateInput(input.end_date) : null;
  }
  if (input.area !== undefined) cycle.area = input.area;
  if (input.status !== undefined) {
    if (input.status === 'harvested' && cycle.status !== 'harvested') {
      await assertNoActivePhiWindow(cycle.farm_id.toString(), cycleId);
    }
    if (input.status === 'active' && cycle.status !== 'active') {
      await assertPlanLimit({ farmId: cycle.farm_id.toString(), limitName: 'active_cycles' });
    }
    cycle.status = input.status;
  }
  if (input.has_partnership !== undefined) cycle.has_partnership = input.has_partnership;
  if (input.notes !== undefined) cycle.notes = input.notes;
  if (input.damage_description !== undefined) {
    cycle.damage_description = input.damage_description.trim();
  }

  assertBatchHarvestDate(cycle.mode, cycle.expected_harvest_date ?? null);

  await cycle.save();
  if (input.area !== undefined) {
    await recomputeYieldEstimatesForFarm(cycle.farm_id.toString());
  }
  return serializeCycleBase(cycle.toObject() as unknown as Record<string, unknown>);
}

export async function harvestCycle(req: Request, cycleId: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);

  const cycle = await scopedOne(CropCycle, req, { _id: cycleId });
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only');
  }

  await assertNoActivePhiWindow(cycle.farm_id.toString(), cycleId);

  if (cycle.status !== 'harvested') {
    cycle.status = 'harvested';
    await cycle.save();
  }

  return serializeCycleBase(cycle.toObject() as unknown as Record<string, unknown>);
}

export async function closeCycle(req: Request, cycleId: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  const scope = getScope(req);
  const cycle = await scopedOne(CropCycle, req, { _id: cycleId });
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'ALREADY_SETTLED', 'Cycle is already settled');
  }

  const [unapprovedAttendanceCount, expenseIds, saleIds, attendanceIds, partnershipIds] =
    await Promise.all([
      Attendance.countDocuments({
        farm_id: cycle.farm_id,
        cycle_id: cycle._id,
        status: { $in: ['draft', 'submitted'] }
      }),
      Expense.distinct('_id', { farm_id: cycle.farm_id, cycle_id: cycle._id }),
      Sale.distinct('_id', { farm_id: cycle.farm_id, cycle_id: cycle._id }),
      Attendance.distinct('_id', { farm_id: cycle.farm_id, cycle_id: cycle._id }),
      Partnership.distinct('_id', { farm_id: cycle.farm_id, cycle_id: cycle._id })
    ]);

  const relatedEntityIds = [
    cycle._id,
    ...expenseIds,
    ...saleIds,
    ...attendanceIds,
    ...partnershipIds
  ];

  const pendingChangeRequestsCount = await ChangeRequest.countDocuments({
    farm_id: cycle.farm_id,
    status: 'pending',
    $or: [
      { entity_id: { $in: relatedEntityIds } },
      { 'payload.cycle_id': cycle._id.toString() },
      { 'payload.cycle_id': cycle._id }
    ]
  });

  const blockers: string[] = [];
  if (pendingChangeRequestsCount > 0) {
    blockers.push(
      `${pendingChangeRequestsCount} pending change ${pendingChangeRequestsCount === 1 ? 'request' : 'requests'}`
    );
  }
  if (unapprovedAttendanceCount > 0) {
    blockers.push(
      `${unapprovedAttendanceCount} unapproved attendance ${unapprovedAttendanceCount === 1 ? 'record' : 'records'}`
    );
  }

  if (blockers.length > 0) {
    throw new AppError(
      409,
      'CYCLE_CLOSE_BLOCKED',
      `Cannot close cycle due to open blockers: ${blockers.join(' and ')}`,
      {
        pending_change_requests: String(pendingChangeRequestsCount),
        unapproved_attendance: String(unapprovedAttendanceCount)
      }
    );
  }

  cycle.status = 'settled';
  if (!cycle.end_date) {
    cycle.end_date = new Date();
  }
  await cycle.save();
  await recomputeYieldEstimatesForFarm(cycle.farm_id.toString());

  return {
    ...serializeCycleBase(cycle.toObject() as unknown as Record<string, unknown>),
    closed_by: scope.userId
  };
}

export async function deleteOrVoidCycle(req: Request, cycleId: string, reason?: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  const scope = getScope(req);
  const cycle = await scopedOne(CropCycle, req, { _id: cycleId });
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only and cannot be removed');
  }

  const [expenseCount, saleCount, attendanceCount] = await Promise.all([
    Expense.countDocuments({ farm_id: cycle.farm_id, cycle_id: cycle._id, status: { $ne: 'void' } }),
    Sale.countDocuments({ farm_id: cycle.farm_id, cycle_id: cycle._id, status: { $ne: 'void' } }),
    Attendance.countDocuments({ farm_id: cycle.farm_id, cycle_id: cycle._id, status: { $ne: 'void' } })
  ]);

  if (expenseCount > 0 || saleCount > 0 || attendanceCount > 0) {
    throw new AppError(
      409,
      'CYCLE_HAS_TRANSACTIONS',
      'Cannot delete a cycle that still has active expenses, sales, or attendance rows. Reverse them or close the cycle instead.'
    );
  }

  const before = cycle.toObject();
  cycle.status = 'settled';
  cycle.notes = [cycle.notes, reason ? `Archived: ${reason}` : 'Archived cleanly'].filter(Boolean).join(' | ');
  cycle.end_date = cycle.end_date ?? new Date();
  await cycle.save();

  await recordAudit({
    farmId: cycle.farm_id.toString(),
    userId: scope.userId,
    action: 'VOID_CYCLE',
    entity: 'crop_cycles',
    entityId: cycle._id.toString(),
    before,
    after: { status: cycle.status, reason: reason ?? '' },
    source: scope.role,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return serializeCycleBase(cycle.toObject() as unknown as Record<string, unknown>);
}

interface RawYearAggRow {
  _id: number | null;
  expense_count: number;
  total_expenses_paise: number;
  establishment_paise: number;
  maintenance_paise: number;
  revenue_count: number;
  total_revenue_paise: number;
  harvest_kg: number;
  first_activity: Date | null;
  last_activity: Date | null;
}

export async function getCycleYearsByScope(
  farmMatch: Record<string, unknown>,
  cycleId: string
): Promise<OrchardYearMetrics[]> {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }

  const rows = await CropCycle.aggregate<RawYearAggRow>([
    {
      $match: {
        ...farmMatch,
        _id: new mongoose.Types.ObjectId(cycleId)
      }
    },
    {
      $lookup: {
        from: 'farms',
        localField: 'farm_id',
        foreignField: '_id',
        as: '_farm'
      }
    },
    {
      $addFields: {
        _startMonth: {
          $ifNull: [{ $arrayElemAt: ['$_farm.settings.orchard_year_start_month', 0] }, 4]
        }
      }
    },
    {
      $lookup: {
        from: 'expenses',
        let: { cid: '$_id', fid: '$farm_id', startMonth: '$_startMonth' },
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
                      {
                        $gte: [
                          { $month: { date: '$expense_date', timezone: 'UTC' } },
                          '$$startMonth'
                        ]
                      },
                      { $year: { date: '$expense_date', timezone: 'UTC' } },
                      { $subtract: [{ $year: { date: '$expense_date', timezone: 'UTC' } }, 1] }
                    ]
                  }
                ]
              },
              _isEst: { $ifNull: [{ $arrayElemAt: ['$_cat.is_establishment', 0] }, false] }
            }
          },
          {
            $group: {
              _id: '$_cy',
              expense_count: { $sum: 1 },
              total_expenses_paise: { $sum: '$amount_paise' },
              establishment_paise: {
                $sum: { $cond: ['$_isEst', '$amount_paise', 0] }
              },
              maintenance_paise: {
                $sum: { $cond: ['$_isEst', 0, '$amount_paise'] }
              },
              first_activity: { $min: '$expense_date' },
              last_activity: { $max: '$expense_date' }
            }
          },
          {
            $project: {
              _id: 0,
              crop_year: '$_id',
              expense_count: 1,
              total_expenses_paise: 1,
              establishment_paise: 1,
              maintenance_paise: 1,
              revenue_count: { $literal: 0 },
              total_revenue_paise: { $literal: 0 },
              harvest_kg: { $literal: 0 },
              first_activity: 1,
              last_activity: 1
            }
          }
        ],
        as: '_expByYear'
      }
    },
    {
      $lookup: {
        from: 'sales',
        let: { cid: '$_id', fid: '$farm_id', startMonth: '$_startMonth' },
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
            $addFields: {
              _cy: {
                $ifNull: [
                  '$crop_year',
                  {
                    $cond: [
                      {
                        $gte: [
                          { $month: { date: '$sale_date', timezone: 'UTC' } },
                          '$$startMonth'
                        ]
                      },
                      { $year: { date: '$sale_date', timezone: 'UTC' } },
                      { $subtract: [{ $year: { date: '$sale_date', timezone: 'UTC' } }, 1] }
                    ]
                  }
                ]
              },
              _qtyKg: {
                $switch: {
                  branches: [
                    { case: { $eq: ['$unit', 'quintal'] }, then: { $multiply: ['$quantity', 100] } },
                    { case: { $eq: ['$unit', 'tonne'] }, then: { $multiply: ['$quantity', 1000] } }
                  ],
                  default: '$quantity'
                }
              }
            }
          },
          {
            $group: {
              _id: '$_cy',
              revenue_count: { $sum: 1 },
              total_revenue_paise: { $sum: '$net_paise' },
              harvest_kg: { $sum: '$_qtyKg' },
              first_activity: { $min: '$sale_date' },
              last_activity: { $max: '$sale_date' }
            }
          },
          {
            $project: {
              _id: 0,
              crop_year: '$_id',
              expense_count: { $literal: 0 },
              total_expenses_paise: { $literal: 0 },
              establishment_paise: { $literal: 0 },
              maintenance_paise: { $literal: 0 },
              revenue_count: 1,
              total_revenue_paise: 1,
              harvest_kg: 1,
              first_activity: 1,
              last_activity: 1
            }
          }
        ],
        as: '_saleByYear'
      }
    },
    {
      $project: {
        _id: 1,
        items: { $concatArrays: ['$_expByYear', '$_saleByYear'] }
      }
    },
    {
      $unwind: {
        path: '$items',
        preserveNullAndEmptyArrays: true
      }
    },
    {
      $group: {
        _id: '$items.crop_year',
        expense_count: { $sum: { $ifNull: ['$items.expense_count', 0] } },
        total_expenses_paise: { $sum: { $ifNull: ['$items.total_expenses_paise', 0] } },
        establishment_paise: { $sum: { $ifNull: ['$items.establishment_paise', 0] } },
        maintenance_paise: { $sum: { $ifNull: ['$items.maintenance_paise', 0] } },
        revenue_count: { $sum: { $ifNull: ['$items.revenue_count', 0] } },
        total_revenue_paise: { $sum: { $ifNull: ['$items.total_revenue_paise', 0] } },
        harvest_kg: { $sum: { $ifNull: ['$items.harvest_kg', 0] } },
        first_activity: { $min: '$items.first_activity' },
        last_activity: { $max: '$items.last_activity' }
      }
    },
    { $sort: { _id: 1 } }
  ]);

  if (rows.length === 0) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }

  return rows
    .filter((row): row is RawYearAggRow & { _id: number } => typeof row._id === 'number')
    .map((row) => {
      const harvestKg = Math.round(row.harvest_kg * 1000) / 1000;
      const totalExp = row.total_expenses_paise;
      const totalRev = row.total_revenue_paise;
      return {
        crop_year: row._id,
        expense_count: row.expense_count,
        total_expenses_paise: totalExp,
        establishment_paise: row.establishment_paise,
        maintenance_paise: row.maintenance_paise,
        revenue_count: row.revenue_count,
        total_revenue_paise: totalRev,
        net_paise: totalRev - totalExp,
        harvest_kg: harvestKg,
        cost_per_kg_paise: harvestKg > 0 ? Math.round(totalExp / harvestKg) : null,
        has_harvest: harvestKg > 0,
        first_activity: row.first_activity ? row.first_activity.toISOString().slice(0, 10) : null,
        last_activity: row.last_activity ? row.last_activity.toISOString().slice(0, 10) : null
      };
    });
}

export async function getCycleYears(req: Request, cycleId: string): Promise<OrchardYearMetrics[]> {
  assertPartnerCycleAccess(req, cycleId);
  const farmMatch = getAggregateFarmMatch(req);
  return getCycleYearsByScope(farmMatch, cycleId);
}

export async function getOrchardSummary(
  req: Request,
  cycleId: string
): Promise<OrchardSummaryMetrics> {
  const years = await getCycleYears(req, cycleId);
  return buildOrchardSummaryMetrics(years);
}

export async function listCropYearClosings(farmId: string, cycleId?: string) {
  const filter: Record<string, unknown> = { farm_id: farmId };
  if (cycleId && mongoose.Types.ObjectId.isValid(cycleId)) {
    filter.cycle_id = cycleId;
  }
  const rows = await CropYearClosing.find(filter)
    .populate('lock_id', 'is_active lock_date label')
    .sort({ crop_year: -1, closed_at: -1 })
    .lean();

  return rows.map((r) => {
    const lockObj = r.lock_id as unknown as {
      _id?: unknown;
      is_active?: boolean;
      lock_date?: Date;
      label?: string;
    } | null;
    return {
      ...r,
      id: r._id.toString(),
      farm_id: r.farm_id.toString(),
      cycle_id: r.cycle_id ? r.cycle_id.toString() : null,
      next_cycle_id: r.next_cycle_id ? r.next_cycle_id.toString() : null,
      lock_id: lockObj && typeof lockObj === 'object' && '_id' in lockObj ? String(lockObj._id) : r.lock_id.toString(),
      lock_active: lockObj && typeof lockObj === 'object' ? Boolean(lockObj.is_active) : true
    };
  });
}

export async function closeCropYear(
  req: Request,
  input: {
    crop_year: number;
    cycle_id?: string | null;
    next_cycle_id?: string | null;
    note?: string;
  }
) {
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);
  const farm = await Farm.findById(farmId).select('settings.orchard_year_start_month name').lean();
  if (!farm) {
    throw new AppError(404, 'NOT_FOUND', 'Farm not found');
  }

  const startMonth = farm.settings?.orchard_year_start_month ?? 4;
  const { start: yearStart, end: nextYearStart } = cropYearDateRange(input.crop_year, startMonth);
  const closingDate = new Date(nextYearStart.getTime() - 86_400_000);
  const closingDateYmd = closingDate.toISOString().slice(0, 10);
  const nextYearStartYmd = nextYearStart.toISOString().slice(0, 10);

  if (input.cycle_id && !mongoose.Types.ObjectId.isValid(input.cycle_id)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  if (input.next_cycle_id && !mongoose.Types.ObjectId.isValid(input.next_cycle_id)) {
    throw new AppError(404, 'NOT_FOUND', 'Target next crop cycle not found');
  }

  const existingClose = await CropYearClosing.findOne({
    farm_id: farmId,
    crop_year: input.crop_year,
    cycle_id: input.cycle_id ? new mongoose.Types.ObjectId(input.cycle_id) : null
  }).lean();
  if (existingClose) {
    throw new AppError(
      409,
      'YEAR_ALREADY_CLOSED',
      `Crop year ${input.crop_year} has already been closed`
    );
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    let sourceCycle = null;
    if (input.cycle_id) {
      sourceCycle = await CropCycle.findOne({ _id: input.cycle_id, farm_id: farmId }).session(session);
      if (!sourceCycle) {
        throw new AppError(404, 'NOT_FOUND', 'Source crop cycle not found');
      }
    }

    let nextCycle = null;
    if (input.next_cycle_id) {
      nextCycle = await CropCycle.findOne({ _id: input.next_cycle_id, farm_id: farmId }).session(session);
      if (!nextCycle) {
        throw new AppError(404, 'NOT_FOUND', 'Next year crop cycle not found');
      }
      if (nextCycle.status === 'settled') {
        throw new AppError(409, 'CYCLE_SETTLED', 'Target next year cycle is already settled');
      }
    }

    const expMatch: Record<string, unknown> = {
      farm_id: new mongoose.Types.ObjectId(farmId),
      status: { $in: ['posted', 'reversed'] },
      $or: [
        { crop_year: input.crop_year },
        { expense_date: { $gte: yearStart, $lt: nextYearStart } }
      ]
    };
    const saleMatch: Record<string, unknown> = {
      farm_id: new mongoose.Types.ObjectId(farmId),
      status: { $ne: 'void' },
      $or: [
        { crop_year: input.crop_year },
        { sale_date: { $gte: yearStart, $lt: nextYearStart } }
      ]
    };
    if (sourceCycle) {
      expMatch.cycle_id = sourceCycle._id;
      saleMatch.cycle_id = sourceCycle._id;
    }

    const [expTotals, saleTotals] = await Promise.all([
      Expense.aggregate<{ total: number }>([
        { $match: expMatch },
        { $group: { _id: null, total: { $sum: '$amount_paise' } } }
      ]).session(session),
      Sale.aggregate<{ total: number }>([
        { $match: saleMatch },
        { $group: { _id: null, total: { $sum: '$net_paise' } } }
      ]).session(session)
    ]);

    const totalExpensePaise = expTotals[0]?.total ?? 0;
    const totalRevenuePaise = saleTotals[0]?.total ?? 0;
    const netPaise = totalRevenuePaise - totalExpensePaise;

    const shortNextYear = String((input.crop_year + 1) % 100).padStart(2, '0');
    const yearLabel = `Crop Year ${input.crop_year}-${shortNextYear}`;

    const lock = await createPeriodLock(
      {
        scope_type: 'year',
        label: yearLabel,
        lock_date: closingDateYmd,
        crop_year: input.crop_year,
        note: input.note?.trim() || `Year-end close (${yearLabel})`
      },
      {
        farmId,
        userId: scope.userId,
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      },
      session
    );

    const partnershipFilter: Record<string, unknown> = {
      farm_id: farmId,
      status: { $ne: 'closed' }
    };
    if (sourceCycle) {
      partnershipFilter.cycle_id = sourceCycle._id;
    }
    const openPartnerships = await Partnership.find(partnershipFilter).session(session);

    const carriedBalances: Array<{
      partnership_id: mongoose.Types.ObjectId;
      next_partnership_id: mongoose.Types.ObjectId | null;
      partner_user_id: mongoose.Types.ObjectId;
      partner_name: string;
      balance_paise: number;
      closing_entry_id: mongoose.Types.ObjectId | null;
      opening_entry_id: mongoose.Types.ObjectId | null;
    }> = [];

    for (const p of openPartnerships) {
      const ledgerLines = await PartnerLedger.find({
        farm_id: farmId,
        partnership_id: p._id,
        status: { $ne: 'void' },
        entry_date: { $lt: nextYearStart }
      })
        .session(session)
        .lean();

      const bal = ledgerLines.reduce((sum, l) => sum + l.credit_paise - l.debit_paise, 0);
      let closingEntryId: mongoose.Types.ObjectId | null = null;
      let openingEntryId: mongoose.Types.ObjectId | null = null;
      let nextPartnershipId: mongoose.Types.ObjectId | null = null;

      if (nextCycle && bal !== 0) {
        let targetPartnership = await Partnership.findOne({
          farm_id: farmId,
          cycle_id: nextCycle._id,
          partner_user_id: p.partner_user_id
        }).session(session);

        if (!targetPartnership) {
          targetPartnership = new Partnership({
            farm_id: farmId,
            cycle_id: nextCycle._id,
            partner_user_id: p.partner_user_id,
            partner_name: p.partner_name,
            revenue_share_pct: p.revenue_share_pct,
            start_date: nextYearStart,
            status: 'active',
            approval_required: p.approval_required
          });
          await targetPartnership.save({ session });
          if (!nextCycle.has_partnership) {
            nextCycle.has_partnership = true;
            await nextCycle.save({ session });
          }
          const oldRules = await SplitRule.find({
            partnership_id: p._id,
            effective_to: null
          })
            .session(session)
            .lean();
          if (oldRules.length > 0) {
            await SplitRule.insertMany(
              oldRules.map((r) => ({
                farm_id: r.farm_id,
                partnership_id: targetPartnership!._id,
                category_id: r.category_id,
                bearer: r.bearer,
                farmer_pct: r.farmer_pct,
                partner_pct: r.partner_pct,
                effective_from: nextYearStart,
                effective_to: null,
                version: 1,
                reason: `Carried forward from ${yearLabel}`,
                created_by: scope.userId
              })),
              { session }
            );
          }
        }
        nextPartnershipId = targetPartnership._id;

        // Clear closing partnership's balance on closingDate and open next partnership on nextYearStart
        const absBal = Math.abs(bal);
        const [closingEntry] = await postLedgerLines(
          p._id.toString(),
          [
            {
              farm_id: p.farm_id,
              partnership_id: p._id,
              entry_date: closingDate,
              type: 'adjustment',
              ref_type: 'year_close',
              ref_id: nextCycle._id,
              debit_paise: bal > 0 ? absBal : 0,
              credit_paise: bal < 0 ? absBal : 0,
              narration: `Year-end closing carry-forward from ${yearLabel} to ${nextYearStartYmd}`,
              created_by: scope.userId,
              is_reversal: false
            }
          ],
          session
        );
        closingEntryId = closingEntry?._id ?? null;

        const [openingEntry] = await postLedgerLines(
          targetPartnership._id.toString(),
          [
            {
              farm_id: targetPartnership.farm_id,
              partnership_id: targetPartnership._id,
              entry_date: nextYearStart,
              type: 'opening_balance',
              ref_type: 'year_close',
              ref_id: p._id,
              debit_paise: bal < 0 ? absBal : 0,
              credit_paise: bal > 0 ? absBal : 0,
              narration: `Opening balance carried forward from ${yearLabel}`,
              created_by: scope.userId,
              is_reversal: false
            }
          ],
          session
        );
        openingEntryId = openingEntry?._id ?? null;

        targetPartnership.opening_balance_set = true;
        targetPartnership.opening_balance_paise = bal;
        targetPartnership.opening_balance_date = nextYearStart;
        targetPartnership.opening_balance_note = `Carried forward from ${yearLabel}`;
        await targetPartnership.save({ session });
      }

      carriedBalances.push({
        partnership_id: p._id,
        next_partnership_id: nextPartnershipId,
        partner_user_id: p.partner_user_id,
        partner_name: p.partner_name,
        balance_paise: bal,
        closing_entry_id: closingEntryId,
        opening_entry_id: openingEntryId
      });
    }

    const closingDoc = new CropYearClosing({
      farm_id: farmId,
      crop_year: input.crop_year,
      cycle_id: sourceCycle?._id ?? null,
      next_cycle_id: nextCycle?._id ?? null,
      lock_id: new mongoose.Types.ObjectId(lock.id),
      closing_date: closingDate,
      next_year_start_date: nextYearStart,
      total_revenue_paise: totalRevenuePaise,
      total_expense_paise: totalExpensePaise,
      net_paise: netPaise,
      carried_balances: carriedBalances,
      note: input.note?.trim() ?? '',
      closed_by: scope.userId,
      closed_at: new Date()
    });
    await closingDoc.save({ session });

    await session.commitTransaction();

    await recordAudit({
      farmId,
      userId: scope.userId,
      action: 'CLOSE_CROP_YEAR',
      entity: 'crop_year_closings',
      entityId: closingDoc._id.toString(),
      after: {
        crop_year: input.crop_year,
        label: yearLabel,
        lock_id: lock.id,
        closing_date: closingDateYmd,
        next_year_start_date: nextYearStartYmd,
        cycle_id: sourceCycle?._id?.toString() ?? null,
        next_cycle_id: nextCycle?._id?.toString() ?? null,
        carried_balances: carriedBalances.map((cb) => ({
          partnership_id: cb.partnership_id.toString(),
          next_partnership_id: cb.next_partnership_id?.toString() ?? null,
          partner_name: cb.partner_name,
          balance_paise: cb.balance_paise
        }))
      },
      source: 'farmer',
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });

    return {
      id: closingDoc._id.toString(),
      crop_year: input.crop_year,
      label: yearLabel,
      closing_date: closingDateYmd,
      next_year_start_date: nextYearStartYmd,
      lock,
      total_revenue_paise: totalRevenuePaise,
      total_expense_paise: totalExpensePaise,
      net_paise: netPaise,
      carried_balances: carriedBalances.map((cb) => ({
        partnership_id: cb.partnership_id.toString(),
        next_partnership_id: cb.next_partnership_id?.toString() ?? null,
        partner_user_id: cb.partner_user_id.toString(),
        partner_name: cb.partner_name,
        balance_paise: cb.balance_paise,
        closing_entry_id: cb.closing_entry_id?.toString() ?? null,
        opening_entry_id: cb.opening_entry_id?.toString() ?? null
      }))
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}
