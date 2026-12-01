import { Router } from 'express';
import { z } from 'zod';
import { getScope, resolveWriteFarmId } from '../db/scope.js';
import { authenticate, authorize } from '../middleware/auth.js';
import type { ServiceActor } from '../services/expense.service.js';
import {
  approve,
  createChangeRequestBodySchema,
  getRequestById,
  listRequests,
  reject,
  submitPartnerWrite,
  withdraw
} from '../services/request.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const rejectBodySchema = z.object({
  note: z.string().trim().optional().default(''),
  reason: z.string().trim().optional()
});

function buildActor(req: Parameters<typeof getScope>[0]): ServiceActor {
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);
  return {
    farmId,
    userId: scope.userId,
    role: scope.role,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  };
}

router.get(
  '/',
  authorize('owner', 'partner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const result = await listRequests(req);
    ok(res, result.items, result.meta);
  })
);

router.post(
  '/',
  authorize('partner', 'owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = createChangeRequestBodySchema.parse(req.body);
    const result = await submitPartnerWrite(
      actor,
      body.entity_type,
      body.action,
      body.payload,
      body.entity_id
    );
    if (result.mode === 'applied') {
      ok(res, { mode: 'applied', applied_result: result.data, request: null }, undefined, 201);
      return;
    }
    ok(res, { mode: 'pending', request: result.request }, undefined, 202);
  })
);

router.get(
  '/:id',
  authorize('owner', 'partner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const data = await getRequestById(req, String(req.params.id ?? ''));
    ok(res, data);
  })
);

router.post(
  '/:id/approve',
  authorize('owner', 'superadmin', 'partner'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const data = await approve(String(req.params.id ?? ''), actor);
    ok(res, data);
  })
);

router.post(
  '/:id/reject',
  authorize('owner', 'superadmin', 'partner'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = rejectBodySchema.parse(req.body ?? {});
    const note = body.note || body.reason || '';
    const data = await reject(String(req.params.id ?? ''), actor, note);
    ok(res, data);
  })
);

router.post(
  '/:id/withdraw',
  authorize('partner', 'owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const data = await withdraw(String(req.params.id ?? ''), actor);
    ok(res, data);
  })
);

export default router;
