import { Router } from 'express';
import { z } from 'zod';
import { assertPartnerPlotAccess } from '../db/scope.js';
import { authenticate, requireCapability } from '../middleware/auth.js';
import { createCycle, listCycles } from '../services/cycle.service.js';
import {
  archivePlot,
  createPlot,
  getPlotById,
  listPlots,
  updatePlot
} from '../services/plot.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const createPlotSchema = z.object({
  name: z.string().trim().min(1, 'Plot name is required'),
  survey_no: z.string().optional().default(''),
  area: z.coerce.number().nonnegative().optional().default(0),
  area_unit: z.enum(['guntha', 'acre', 'hectare']).optional().default('guntha'),
  village: z.string().optional().default(''),
  soil_type: z.string().optional().default(''),
  ownership: z.enum(['owned', 'leased', 'sharecrop']).optional().default('owned'),
  lease_rent_paise: z.coerce.number().int().nonnegative().optional().default(0),
  lat: z.coerce.number().nullable().optional().default(null),
  lng: z.coerce.number().nullable().optional().default(null),
  notes: z.string().optional().default(''),
  client_uuid: z.string().trim().min(1).optional()
});

const updatePlotSchema = createPlotSchema.partial();

const createPlotCycleSchema = z.object({
  crop_id: z.string().trim().nullable().optional().default(null),
  crop_name: z.string().trim().optional(),
  variety: z.string().optional().default(''),
  mode: z.enum(['batch', 'orchard']).optional(),
  season_label: z.string().optional().default(''),
  planting_date: z.string().optional(),
  expected_harvest_date: z.string().nullable().optional(),
  area: z.coerce.number().nonnegative().optional(),
  has_partnership: z.boolean().optional().default(false),
  notes: z.string().optional().default(''),
  client_uuid: z.string().trim().min(1).optional()
});

const voidBodySchema = z.object({
  reason: z.string().trim().min(1).optional()
});

router.get(
  '/',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const result = await listPlots(req);
    ok(res, result.items, result.meta);
  })
);

router.post(
  '/',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = createPlotSchema.parse(req.body);
    const result = await createPlot(req, body);
    ok(res, result.plot, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/:id/cycles',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    assertPartnerPlotAccess(req, String(req.params.id ?? ''));
    req.query.plot_id = String(req.params.id ?? '');
    const result = await listCycles(req);
    ok(res, result.items, result.meta);
  })
);

router.post(
  '/:id/cycles',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    assertPartnerPlotAccess(req, String(req.params.id ?? ''));
    const body = createPlotCycleSchema.parse(req.body);
    const result = await createCycle(req, {
      ...body,
      plot_id: String(req.params.id ?? '')
    });
    ok(res, result.cycle, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/:id',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const plot = await getPlotById(req, String(req.params.id ?? ''));
    ok(res, plot);
  })
);

router.patch(
  '/:id',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = updatePlotSchema.parse(req.body);
    const plot = await updatePlot(req, String(req.params.id ?? ''), body);
    ok(res, plot);
  })
);

router.put(
  '/:id',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = updatePlotSchema.parse(req.body);
    const plot = await updatePlot(req, String(req.params.id ?? ''), body);
    ok(res, plot);
  })
);

router.delete(
  '/:id',
  requireCapability('cycle.close'),
  asyncHandler(async (req, res) => {
    const body = voidBodySchema.parse(req.body ?? {});
    const archived = await archivePlot(
      req,
      String(req.params.id ?? ''),
      body.reason ?? 'Archived by user'
    );
    ok(res, archived);
  })
);

export default router;
