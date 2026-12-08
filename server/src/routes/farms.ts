import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize, requireCapability } from '../middleware/auth.js';
import {
  exportCurrentFarmArchive,
  getCurrentFarm,
  updateCurrentFarm
} from '../services/farm.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const updateFarmSchema = z.object({
  name: z.string().trim().min(1, 'Farm name is required').optional(),
  village: z.string().trim().optional(),
  district: z.string().trim().optional(),
  area_unit: z.enum(['guntha', 'acre', 'hectare']).optional(),
  language: z.enum(['mr', 'hi', 'en']).optional(),
  settings: z
    .object({
      day_hours: z.coerce.number().positive().max(24).optional(),
      overtime_multiplier: z.coerce.number().positive().max(5).optional(),
      labour_advance_limit_paise: z.coerce.number().int().nonnegative().optional(),
      transport_as_deduction: z.boolean().optional(),
      worker_self_mark: z.boolean().optional(),
      mandi_transport_paise_per_qtl_km: z.coerce.number().int().nonnegative().max(10000).optional(),
      road_distance_factor: z.coerce.number().min(1).max(5).optional(),
      orchard_year_start_month: z.coerce.number().int().min(1).max(12).optional()
    })
    .optional()
});

router.get(
  '/current',
  requireCapability('farm.manage'),
  asyncHandler(async (req, res) => {
    const farm = await getCurrentFarm(req);
    ok(res, farm);
  })
);

router.patch(
  '/current',
  requireCapability('settings.manage'),
  asyncHandler(async (req, res) => {
    const body = updateFarmSchema.parse(req.body);
    const farm = await updateCurrentFarm(req, body);
    ok(res, farm);
  })
);

const exportQuerySchema = z.object({
  format: z.enum(['json', 'csv']).optional().default('json')
});

router.get(
  '/current/export',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const { format } = exportQuerySchema.parse({ format: req.query.format });
    const exported = await exportCurrentFarmArchive(req, format);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('Content-Length', String(exported.buffer.length));
    res.setHeader('X-Export-Counts', JSON.stringify(exported.counts));
    res.setHeader('X-Export-Total', String(exported.total_records));
    res.send(exported.buffer);
  })
);

export default router;
