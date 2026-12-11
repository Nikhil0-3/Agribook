import { Router } from 'express';
import { z } from 'zod';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import {
  assertPartnerCycleAccess,
  ownOnly,
  resolveWriteFarmId,
  scoped,
  scopedOne
} from '../db/scope.js';
import { authenticate, requireCapability } from '../middleware/auth.js';
import { assertNoActivePhiWindow } from '../services/spray.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const createCycleSchema = z.object({
  plot_id: z.string().trim().min(1, 'Plot ID is required'),
  crop_id: z.string().trim().nullable().optional().default(null),
  crop_name: z.string().trim().min(1, 'Crop name is required'),
  variety: z.string().optional().default(''),
  mode: z.enum(['batch', 'orchard']).optional().default('batch'),
  season_label: z.string().optional().default(''),
  planting_date: z.string().optional(),
  expected_harvest_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  area: z.coerce.number().nonnegative().optional().default(0),
  status: z.enum(['planned', 'active', 'harvested', 'settled']).optional().default('active'),
  has_partnership: z.boolean().optional().default(false),
  notes: z.string().optional().default('')
});

const updateCycleSchema = z.object({
  crop_name: z.string().trim().min(1).optional(),
  variety: z.string().optional(),
  mode: z.enum(['batch', 'orchard']).optional(),
  season_label: z.string().optional(),
  planting_date: z.string().optional(),
  expected_harvest_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  area: z.coerce.number().nonnegative().optional(),
  status: z.enum(['planned', 'active', 'harvested', 'settled']).optional(),
  has_partnership: z.boolean().optional(),
  notes: z.string().optional()
});

interface PopulatedPlot {
  _id: { toString(): string };
  name: string;
}

function serializeCycle(c: Record<string, unknown>) {
  const plotObj = c.plot_id as PopulatedPlot | null | undefined;
  const hasPopulatedPlot = Boolean(plotObj && typeof plotObj === 'object' && 'name' in plotObj);
  return {
    ...c,
    id: String(c._id),
    plot_name: hasPopulatedPlot ? plotObj?.name ?? null : null,
    plot_id: hasPopulatedPlot ? plotObj?._id.toString() : c.plot_id
  };
}

router.get(
  '/master',
  requireCapability('cycle.read'),
  asyncHandler(async (_req, res) => {
    const crops = await Crop.find({}).sort({ name: 1 }).limit(200).lean();
    res.setHeader('Cache-Control', 'private, max-age=1800');
    ok(
      res,
      crops.map((c) => ({ ...c, id: c._id.toString() }))
    );
  })
);

router.get(
  '/',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req);
    const extra: Record<string, unknown> = {};
    if (req.query.plot_id) extra.plot_id = String(req.query.plot_id);
    if (req.query.status) extra.status = String(req.query.status);

    const baseQuery = ownOnly(req, scoped(CropCycle, req).find(extra), 'cycleSelf');

    const [cycles, total] = await Promise.all([
      baseQuery
        .clone()
        .populate('plot_id', 'name village')
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      baseQuery.clone().countDocuments()
    ]);

    ok(
      res,
      cycles.map((c) => serializeCycle(c as unknown as Record<string, unknown>)),
      buildMeta(page, limit, total)
    );
  })
);

router.post(
  '/',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = createCycleSchema.parse(req.body);
    const farmId = resolveWriteFarmId(req);

    const cycle = await CropCycle.create({
      farm_id: farmId,
      plot_id: body.plot_id,
      crop_id: body.crop_id || null,
      crop_name: body.crop_name,
      variety: body.variety,
      mode: body.mode,
      season_label: body.season_label,
      planting_date: body.planting_date ? parseDateInput(body.planting_date) : new Date(),
      expected_harvest_date: body.expected_harvest_date
        ? parseDateInput(body.expected_harvest_date)
        : null,
      end_date: body.end_date ? parseDateInput(body.end_date) : null,
      area: body.area,
      status: body.status,
      has_partnership: body.has_partnership,
      notes: body.notes
    });

    ok(res, { ...cycle.toObject(), id: cycle._id.toString() }, undefined, 201);
  })
);

router.get(
  '/:id',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    assertPartnerCycleAccess(req, String(req.params.id ?? ''));
    const cycle = await ownOnly(
      req,
      scopedOne(CropCycle, req, { _id: req.params.id }),
      'cycleSelf'
    )
      .populate('plot_id', 'name village')
      .lean();

    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }

    ok(res, serializeCycle(cycle as unknown as Record<string, unknown>));
  })
);

router.put(
  '/:id',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = updateCycleSchema.parse(req.body);
    const cycle = await scopedOne(CropCycle, req, { _id: req.params.id });

    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }
    if (cycle.status === 'settled') {
      throw new AppError(409, 'CYCLE_READ_ONLY', 'Cannot edit a settled crop cycle');
    }

    if (body.crop_name !== undefined) cycle.crop_name = body.crop_name;
    if (body.variety !== undefined) cycle.variety = body.variety;
    if (body.mode !== undefined) cycle.mode = body.mode;
    if (body.season_label !== undefined) cycle.season_label = body.season_label;
    if (body.planting_date !== undefined) cycle.planting_date = parseDateInput(body.planting_date);
    if (body.expected_harvest_date !== undefined) {
      cycle.expected_harvest_date = body.expected_harvest_date
        ? parseDateInput(body.expected_harvest_date)
        : null;
    }
    if (body.end_date !== undefined) {
      cycle.end_date = body.end_date ? parseDateInput(body.end_date) : null;
    }
    if (body.area !== undefined) cycle.area = body.area;
    if (body.status !== undefined) {
      if (body.status === 'harvested' && cycle.status !== 'harvested') {
        await assertNoActivePhiWindow(cycle.farm_id.toString(), cycle._id.toString());
      }
      cycle.status = body.status;
    }
    if (body.has_partnership !== undefined) cycle.has_partnership = body.has_partnership;
    if (body.notes !== undefined) cycle.notes = body.notes;

    await cycle.save();
    ok(res, { ...cycle.toObject(), id: cycle._id.toString() });
  })
);

export default router;
