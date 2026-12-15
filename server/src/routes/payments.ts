import { Router } from 'express';
import { z } from 'zod';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { getScope, ownOnly, resolveWriteFarmId, scoped, scopedOne } from '../db/scope.js';
import { authenticate, requireAnyCapability, requireCapability } from '../middleware/auth.js';
import {
  recordWorkerPayment,
  reverseWorkerPayment,
  voidWorkerPayment
} from '../services/worker-payment.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const voidRequiredSchema = z.object({
  reason: z.string().trim().min(1, 'Void reason is required')
});

const voidOptionalSchema = z.object({
  reason: z.string().trim().min(1).optional()
});

const reversePaymentSchema = z.object({
  reason: z.string().trim().min(1, 'Reversal reason is required'),
  reversal_date: z.string().trim().optional()
});

interface PopulatedWorker {
  _id: { toString(): string };
  name?: string;
}

function serializePayment(p: Record<string, unknown>) {
  const workerObj = p.worker_id as PopulatedWorker | null | undefined;
  const hasWorker = Boolean(workerObj && typeof workerObj === 'object' && 'name' in workerObj);
  return {
    ...p,
    id: String(p._id),
    worker_name: hasWorker ? workerObj?.name ?? null : null,
    worker_id: hasWorker ? workerObj?._id.toString() : p.worker_id
  };
}

router.get(
  '/',
  requireAnyCapability('worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    if (getScope(req).role === 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Partners cannot access worker advances or worker payment records'
      );
    }
    const { page, limit, skip } = parsePagination(req);
    const extra: Record<string, unknown> = { status: { $ne: 'void' } };

    if (req.query.worker_id) extra.worker_id = String(req.query.worker_id);
    if (req.query.type) extra.type = String(req.query.type);
    if (req.query.status) extra.status = String(req.query.status);

    const baseQuery = ownOnly(req, scoped(WorkerPayment, req).find(extra), 'worker');

    const [payments, total] = await Promise.all([
      baseQuery
        .clone()
        .populate('worker_id', 'name phone')
        .sort({ payment_date: -1, created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      baseQuery.clone().countDocuments()
    ]);

    ok(
      res,
      payments.map((p) => serializePayment(p as unknown as Record<string, unknown>)),
      buildMeta(page, limit, total)
    );
  })
);

router.post(
  '/',
  requireCapability('payment.write'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const result = await recordWorkerPayment(req.body, {
      farmId,
      userId: scope.userId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });

    ok(res, result.payment, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/:id',
  requireAnyCapability('worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    if (getScope(req).role === 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Partners cannot access worker advances or worker payment records'
      );
    }
    const payment = await ownOnly(
      req,
      scopedOne(WorkerPayment, req, { _id: req.params.id }),
      'worker'
    )
      .populate('worker_id', 'name phone')
      .lean();

    if (!payment) {
      throw new AppError(404, 'NOT_FOUND', 'Worker payment record not found');
    }

    ok(res, serializePayment(payment as unknown as Record<string, unknown>));
  })
);

router.post(
  '/:id/void',
  requireCapability('payment.write'),
  asyncHandler(async (req, res) => {
    const { reason } = voidRequiredSchema.parse(req.body);
    const payment = await voidWorkerPayment(String(req.params.id ?? ''), reason, req);
    ok(res, payment);
  })
);

router.delete(
  '/:id',
  requireCapability('payment.write'),
  asyncHandler(async (req, res) => {
    const body = voidOptionalSchema.parse(req.body ?? {});
    const payment = await voidWorkerPayment(
      String(req.params.id ?? ''),
      body.reason ?? 'Voided by user',
      req
    );
    ok(res, payment);
  })
);

router.post(
  '/:id/reverse',
  requireCapability('payment.write'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const body = reversePaymentSchema.parse(req.body);
    const result = await reverseWorkerPayment(String(req.params.id ?? ''), body.reason, {
      farmId,
      userId: scope.userId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    }, {
      reversal_date: body.reversal_date
    });
    ok(res, result, undefined, 201);
  })
);

export default router;
