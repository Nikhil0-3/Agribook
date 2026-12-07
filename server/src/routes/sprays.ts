import { Router } from 'express';
import { z } from 'zod';
import SprayLog from '../db/models/SprayLog.js';
import {
  assertPartnerCycleAccess,
  getScope,
  ownOnly,
  resolveWriteFarmId,
  scoped,
  scopedOne
} from '../db/scope.js';
import {
  authenticate,
  requireCapability,
  requireCapabilityOrPartner
} from '../middleware/auth.js';
import type { ServiceActor } from '../services/expense.service.js';
import {
  createSprayLog,
  serializeSprayLog,
  updateSprayLog,
  voidSprayLog
} from '../services/spray.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const voidRequiredSchema = z.object({
  reason: z.string().trim().min(1, 'Void reason is required')
});

function buildActor(req: Parameters<typeof getScope>[0]): ServiceActor {
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);
  const proto = req.protocol || 'http';
  const host = req.get('host');
  const requestOrigin = host ? `${proto}://${host}` : undefined;
  return {
    farmId,
    userId: scope.userId,
    role: scope.role,
    source: scope.role === 'partner' ? 'partner' : 'farmer',
    ip: req.ip,
    userAgent: req.get('user-agent') ?? '',
    requestOrigin
  };
}

router.get(
  '/',
  requireCapability('cycle.read'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req);
    const extra: Record<string, unknown> = {};

    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (rawStatus === 'all') {
      // include void
    } else if (rawStatus) {
      extra.status = rawStatus;
    } else {
      extra.status = { $ne: 'void' };
    }

    if (req.query.cycle_id) {
      const cycleId = String(req.query.cycle_id);
      assertPartnerCycleAccess(req, cycleId);
      extra.cycle_id = cycleId;
    }
    if (req.query.plot_id) {
      extra.plot_id = String(req.query.plot_id);
    }

    const baseQuery = ownOnly(req, scoped(SprayLog, req).find(extra), 'cycle');
    const [sprays, total] = await Promise.all([
      baseQuery.clone().sort({ applied_on: -1, created_at: -1 }).skip(skip).limit(limit).lean(),
      baseQuery.clone().countDocuments()
    ]);

    ok(
      res,
      sprays.map((s) => serializeSprayLog(s as unknown as Record<string, unknown>)),
      buildMeta(page, limit, total)
    );
  })
);

router.post(
  '/',
  requireCapabilityOrPartner('cycle.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const result = await createSprayLog(req.body, actor);
    ok(res, result.spray, undefined, result.created ? 201 : 200);
  })
);

router.patch(
  '/:id',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? '');
    const actor = buildActor(req);
    const existing = await ownOnly(req, scopedOne(SprayLog, req, { _id: id }), 'cycle').lean();
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Spray log not found');
    }
    const updated = await updateSprayLog(id, req.body, actor);
    ok(res, updated);
  })
);

router.post(
  '/:id/void',
  requireCapability('cycle.write'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? '');
    const actor = buildActor(req);
    const existing = await ownOnly(req, scopedOne(SprayLog, req, { _id: id }), 'cycle').lean();
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Spray log not found');
    }
    const { reason } = voidRequiredSchema.parse(req.body);
    const voided = await voidSprayLog(id, reason, actor);
    ok(res, voided);
  })
);

export default router;
