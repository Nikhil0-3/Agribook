import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize, requireCapability } from '../middleware/auth.js';
import { resolveWriteFarmId } from '../db/scope.js';
import {
  closeCycle,
  closeCropYear,
  createCycle,
  deleteOrVoidCycle,
  getCycleDetail,
  getCycleYears,
  getOrchardSummary,
  harvestCycle,
  listCropYearClosings,
  listCycleSeasons,
  listCycles,
  updateCycle
} from '../services/cycle.service.js';
import {
  createPartnership,
  listCyclePartnerships
} from '../services/partnership.service.js';
import { getCycleLedgers } from '../services/ledger.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const createCycleSchema = z
  .object({
    plot_id: z.string().trim().min(1, 'Plot ID is required'),
    crop_id: z.string().trim().nullable().optional().default(null),
    crop_name: z.string().trim().optional(),
    variety: z.string().optional().default(''),
    mode: z.enum(['batch', 'orchard']).optional(),
    season_label: z.string().optional().default(''),
    planting_date: z.string().optional(),
    expected_harvest_date: z.string().nullable().optional(),
    end_date: z.string().nullable().optional(),
    area: z.coerce.number().nonnegative().optional(),
    status: z.enum(['planned', 'active', 'harvested', 'settled']).optional(),
    has_partnership: z.boolean().optional().default(false),
    notes: z.string().optional().default(''),
    damage_description: z.string().max(1000).optional().default(''),
    client_uuid: z.string().trim().min(1).optional()
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'batch' && !data.expected_harvest_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expected_harvest_date'],
        message: 'Expected harvest date is required for batch crop cycles'
      });
    }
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
  status: z.enum(['planned', 'active', 'harvested']).optional(),
  has_partnership: z.boolean().optional(),
  notes: z.string().optional(),
  damage_description: z.string().max(1000).optional()
});

router.get(
  '/',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const result = await listCycles(req);
    ok(res, result.items, result.meta);
  })
);

router.post(
  '/',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = createCycleSchema.parse(req.body);
    const result = await createCycle(req, body);
    ok(res, result.cycle, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/seasons',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const seasons = await listCycleSeasons(req);
    ok(res, seasons);
  })
);

router.get(
  '/:id',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const cycle = await getCycleDetail(req, String(req.params.id ?? ''));
    ok(res, cycle);
  })
);

router.patch(
  '/:id',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const body = updateCycleSchema.parse(req.body);
    const cycle = await updateCycle(req, String(req.params.id ?? ''), body);
    ok(res, cycle);
  })
);

const addPartnerSchema = z
  .object({
    partner_user_id: z.string().trim().optional(),
    new_partner: z
      .object({
        name: z.string().trim().min(1, 'Partner name is required'),
        phone: z.string().trim().min(4, 'Valid phone number is required'),
        birth_year: z.coerce.number().int().min(1920).max(2020).nullable().optional()
      })
      .optional(),
    revenue_share_pct: z.coerce.number().min(0).max(100),
    approval_required: z.boolean().optional().default(true),
    rules: z
      .array(
        z.object({
          category_id: z.string().trim().min(1),
          category_name: z.string().optional(),
          farmer_pct: z.coerce.number().min(0).max(100),
          partner_pct: z.coerce.number().min(0).max(100),
          bearer: z.enum(['both', 'farmer', 'partner']).optional()
        })
      )
      .optional()
  })
  .refine((data) => Boolean(data.partner_user_id || data.new_partner), {
    message: 'Select an existing partner or provide new partner details',
    path: ['partner_user_id']
  });

router.post(
  '/:id/harvest',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const cycle = await harvestCycle(req, String(req.params.id ?? ''));
    ok(res, cycle);
  })
);

router.post(
  '/:id/close',
  requireCapability('cycle.close'),
  asyncHandler(async (req, res) => {
    const cycle = await closeCycle(req, String(req.params.id ?? ''));
    ok(res, cycle);
  })
);

router.delete(
  '/:id',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const cycle = await deleteOrVoidCycle(req, String(req.params.id ?? ''), reason);
    ok(res, cycle);
  })
);

router.get(
  '/:id/partners',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const partners = await listCyclePartnerships(req, String(req.params.id ?? ''));
    ok(res, partners);
  })
);

router.post(
  '/:id/partners',
  requireCapability('partnership.write'),
  asyncHandler(async (req, res) => {
    const body = addPartnerSchema.parse(req.body);
    const created = await createPartnership(req, String(req.params.id ?? ''), body);
    ok(res, created, undefined, 201);
  })
);

router.get(
  '/:id/years',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const years = await getCycleYears(req, String(req.params.id ?? ''));
    ok(res, years);
  })
);

router.get(
  '/:id/orchard-summary',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const summary = await getOrchardSummary(req, String(req.params.id ?? ''));
    ok(res, summary);
  })
);

router.get(
  '/:id/ledger',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const ledgers = await getCycleLedgers(req, String(req.params.id ?? ''), { from, to });
    ok(res, ledgers);
  })
);

const closeCropYearBodySchema = z.object({
  crop_year: z.coerce.number().int().min(2000).max(2100),
  next_cycle_id: z.string().trim().nullable().optional().default(null),
  note: z.string().trim().max(300).optional().default('')
});

router.get(
  '/:id/year-end-closings',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const rows = await listCropYearClosings(farmId, String(req.params.id ?? ''));
    ok(res, rows);
  })
);

router.post(
  '/:id/year-end-close',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const body = closeCropYearBodySchema.parse(req.body);
    const result = await closeCropYear(req, {
      ...body,
      cycle_id: String(req.params.id ?? '')
    });
    ok(res, result, undefined, 201);
  })
);

export default router;
