import type { Request } from 'express';
import mongoose, { type PipelineStage } from 'mongoose';
import CropCycle from '../db/models/CropCycle.js';
import Plot from '../db/models/Plot.js';
import {
  assertPartnerPlotAccess,
  getAggregateFarmMatch,
  getScope,
  ownOnly,
  resolveWriteFarmId,
  scoped,
  scopedOne
} from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
import { assertPlanLimit } from './plan.service.js';
import { deactivateRecord } from './voidService.js';
import { recomputeYieldEstimatesForFarm } from './yieldEstimate.service.js';

export interface PlotCreateInput {
  name: string;
  survey_no?: string;
  area?: number;
  area_unit?: 'guntha' | 'acre' | 'hectare';
  village?: string;
  soil_type?: string;
  ownership?: 'owned' | 'leased' | 'sharecrop';
  lease_rent_paise?: number;
  lat?: number | null;
  lng?: number | null;
  notes?: string;
  client_uuid?: string;
}

export type PlotUpdateInput = Partial<PlotCreateInput>;

export interface PlotActiveCycleSummary {
  id: string;
  crop_name: string;
  variety: string;
  mode: 'batch' | 'orchard';
  season_label: string;
  status: 'planned' | 'active' | 'harvested' | 'settled';
  planting_date: Date;
  expected_harvest_date: Date | null;
  has_partnership: boolean;
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
}

interface AggregatedPlotCycleRow {
  _id: mongoose.Types.ObjectId;
  plot_id: mongoose.Types.ObjectId;
  crop_name: string;
  variety: string;
  mode: 'batch' | 'orchard';
  season_label: string;
  status: 'planned' | 'active' | 'harvested' | 'settled';
  planting_date: Date;
  expected_harvest_date: Date | null;
  has_partnership: boolean;
  total_expense_paise: number;
  total_revenue_paise: number;
  net_paise: number;
}

function serializePlot(plot: Record<string, unknown>) {
  return {
    ...plot,
    id: String(plot._id)
  };
}

function buildCycleFinancePipeline(
  matchFilter: Record<string, unknown>,
  sortStage: Record<string, 1 | -1>
): PipelineStage[] {
  return [
    { $match: matchFilter },
    {
      $addFields: {
        status_rank: {
          $switch: {
            branches: [
              { case: { $eq: ['$status', 'active'] }, then: 1 },
              { case: { $eq: ['$status', 'harvested'] }, then: 2 },
              { case: { $eq: ['$status', 'planned'] }, then: 3 }
            ],
            default: 4
          }
        }
      }
    },
    { $sort: sortStage },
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
                  { $ne: ['$status', 'void'] }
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
                  { $ne: ['$status', 'void'] }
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
        plot_id: 1,
        crop_name: 1,
        variety: 1,
        mode: 1,
        season_label: 1,
        status: 1,
        planting_date: 1,
        expected_harvest_date: 1,
        has_partnership: 1,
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
  ];
}

export async function listPlots(req: Request) {
  const { page, limit, skip } = parsePagination(req);
  const season = typeof req.query.season === 'string' ? req.query.season.trim() : '';
  const includeInactive = req.query.include_inactive === 'true';

  const activeFilter = includeInactive ? {} : { is_active: { $ne: false } };
  const baseQuery = ownOnly(req, scoped(Plot, req).where(activeFilter), 'plot');

  const [plots, total] = await Promise.all([
    baseQuery.clone().sort({ created_at: -1 }).skip(skip).limit(limit).lean(),
    baseQuery.clone().countDocuments()
  ]);

  const activeByPlot = new Map<string, PlotActiveCycleSummary>();
  if (plots.length > 0) {
    const scope = getScope(req);
    const farmMatch = getAggregateFarmMatch(req);
    const plotObjectIds = plots.map((p) => p._id);

    const cycleMatch: Record<string, unknown> = {
      ...farmMatch,
      plot_id: { $in: plotObjectIds },
      status: { $in: ['active', 'harvested', 'planned'] }
    };
    if (season && season !== 'all') {
      cycleMatch.season_label = season;
    }
    if (scope.role === 'partner') {
      cycleMatch._id = {
        $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid))
      };
    }

    const cycleRows = await CropCycle.aggregate<AggregatedPlotCycleRow>(
      buildCycleFinancePipeline(cycleMatch, { status_rank: 1, created_at: -1 })
    );

    for (const row of cycleRows) {
      const plotKey = row.plot_id.toString();
      if (!activeByPlot.has(plotKey)) {
        activeByPlot.set(plotKey, {
          id: row._id.toString(),
          crop_name: row.crop_name,
          variety: row.variety,
          mode: row.mode,
          season_label: row.season_label,
          status: row.status,
          planting_date: row.planting_date,
          expected_harvest_date: row.expected_harvest_date ?? null,
          has_partnership: row.has_partnership,
          total_expense_paise: row.total_expense_paise,
          total_revenue_paise: row.total_revenue_paise,
          net_paise: row.net_paise
        });
      }
    }
  }

  return {
    items: plots.map((p) => ({
      ...serializePlot(p as unknown as Record<string, unknown>),
      active_cycle: activeByPlot.get(p._id.toString()) ?? null
    })),
    meta: buildMeta(page, limit, total)
  };
}

export async function getPlotById(req: Request, plotId: string) {
  if (!mongoose.Types.ObjectId.isValid(plotId)) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }

  assertPartnerPlotAccess(req, plotId);

  const plot = await ownOnly(req, scopedOne(Plot, req, { _id: plotId }), 'plot').lean();
  if (!plot) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }

  const season = typeof req.query.season === 'string' ? req.query.season.trim() : '';
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const cycleMatch: Record<string, unknown> = {
    ...farmMatch,
    plot_id: new mongoose.Types.ObjectId(plotId)
  };
  if (season && season !== 'all') {
    cycleMatch.season_label = season;
  }
  if (scope.role === 'partner') {
    cycleMatch._id = {
      $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid))
    };
  }

  const cycles = await CropCycle.aggregate<AggregatedPlotCycleRow>(
    buildCycleFinancePipeline(cycleMatch, { status_rank: 1, planting_date: -1, created_at: -1 })
  );

  return {
    ...serializePlot(plot as unknown as Record<string, unknown>),
    cycles: cycles.map((c) => ({
      id: c._id.toString(),
      plot_id: c.plot_id.toString(),
      crop_name: c.crop_name,
      variety: c.variety,
      mode: c.mode,
      season_label: c.season_label,
      status: c.status,
      planting_date: c.planting_date,
      expected_harvest_date: c.expected_harvest_date ?? null,
      has_partnership: c.has_partnership,
      total_expense_paise: c.total_expense_paise,
      total_revenue_paise: c.total_revenue_paise,
      net_paise: c.net_paise
    }))
  };
}

export async function createPlot(req: Request, input: PlotCreateInput) {
  const farmId = resolveWriteFarmId(req);

  if (input.client_uuid) {
    const existing = await Plot.findOne({ farm_id: farmId, client_uuid: input.client_uuid }).lean();
    if (existing) {
      return {
        created: false,
        plot: serializePlot(existing as unknown as Record<string, unknown>)
      };
    }
  }

  await assertPlanLimit({ farmId, limitName: 'plots' });

  const plot = await Plot.create({
    farm_id: farmId,
    ...(input.client_uuid ? { client_uuid: input.client_uuid } : {}),
    name: input.name,
    survey_no: input.survey_no ?? '',
    area: input.area ?? 0,
    area_unit: input.area_unit ?? 'guntha',
    village: input.village ?? '',
    soil_type: input.soil_type ?? '',
    ownership: input.ownership ?? 'owned',
    lease_rent_paise: input.lease_rent_paise ?? 0,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    notes: input.notes ?? ''
  });

  return {
    created: true,
    plot: serializePlot(plot.toObject() as unknown as Record<string, unknown>)
  };
}

export async function updatePlot(req: Request, plotId: string, input: PlotUpdateInput) {
  if (!mongoose.Types.ObjectId.isValid(plotId)) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }

  const plot = await ownOnly(req, scopedOne(Plot, req, { _id: plotId }), 'plot');
  if (!plot) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }
  if (!plot.is_active) {
    throw new AppError(409, 'PLOT_ARCHIVED', 'Archived plots cannot be edited');
  }

  if (input.name !== undefined) plot.name = input.name;
  if (input.survey_no !== undefined) plot.survey_no = input.survey_no;
  if (input.area !== undefined) plot.area = input.area;
  if (input.area_unit !== undefined) plot.area_unit = input.area_unit;
  if (input.village !== undefined) plot.village = input.village;
  if (input.soil_type !== undefined) plot.soil_type = input.soil_type;
  if (input.ownership !== undefined) plot.ownership = input.ownership;
  if (input.lease_rent_paise !== undefined) plot.lease_rent_paise = input.lease_rent_paise;
  if (input.lat !== undefined) plot.lat = input.lat;
  if (input.lng !== undefined) plot.lng = input.lng;
  if (input.notes !== undefined) plot.notes = input.notes;

  await plot.save();
  if (input.area !== undefined || input.area_unit !== undefined) {
    await recomputeYieldEstimatesForFarm(plot.farm_id.toString());
  }
  return serializePlot(plot.toObject() as unknown as Record<string, unknown>);
}

export async function archivePlot(req: Request, plotId: string, reason: string) {
  if (!mongoose.Types.ObjectId.isValid(plotId)) {
    throw new AppError(404, 'NOT_FOUND', 'Plot not found');
  }

  assertPartnerPlotAccess(req, plotId);
  const plot = await deactivateRecord(Plot, 'plot', plotId, reason, req);
  return { id: plot._id.toString(), is_active: false };
}
