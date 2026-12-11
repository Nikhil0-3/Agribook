import { Router } from 'express';
import { z } from 'zod';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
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
import { submitPartnerWrite } from '../services/request.service.js';
import {
  createSaleWithLedger,
  recordSaleReceipt,
  reverseSaleWithLedger,
  updateSaleMetadata,
  voidSaleWithLedger
} from '../services/sale.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const voidRequiredSchema = z.object({
  reason: z.string().trim().min(1, 'Void reason is required')
});

const voidOptionalSchema = z.object({
  reason: z.string().trim().min(1).optional()
});

const reverseSaleSchema = z.object({
  reason: z.string().trim().min(1, 'Reversal reason is required'),
  reversal_date: z.string().trim().optional()
});

interface PopulatedNamed {
  _id: { toString(): string };
  name?: string;
  crop_name?: string;
}

function serializeSale(r: Record<string, unknown>) {
  const plotObj = r.plot_id as PopulatedNamed | null | undefined;
  const cycleObj = r.cycle_id as PopulatedNamed | null | undefined;
  const payerObj = r.received_by_user_id as PopulatedNamed | null | undefined;
  const hasPlot = Boolean(plotObj && typeof plotObj === 'object' && 'name' in plotObj);
  const hasCycle = Boolean(cycleObj && typeof cycleObj === 'object' && 'crop_name' in cycleObj);
  const hasReceiver = Boolean(payerObj && typeof payerObj === 'object' && 'name' in payerObj);

  return {
    ...r,
    id: String(r._id),
    plot_name: hasPlot ? plotObj?.name ?? null : null,
    plot_id: hasPlot ? plotObj?._id.toString() : r.plot_id,
    crop_name: hasCycle ? cycleObj?.crop_name ?? null : null,
    cycle_id: hasCycle ? cycleObj?._id.toString() : r.cycle_id,
    receiver_name: hasReceiver ? payerObj?.name ?? null : null,
    received_by_user_id: hasReceiver ? payerObj?._id.toString() : r.received_by_user_id
  };
}

router.get(
  '/',
  requireCapability('sale.read'),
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
    if (req.query.plot_id) extra.plot_id = String(req.query.plot_id);
    if (req.query.crop_year !== undefined && req.query.crop_year !== '') {
      const cy = Number(req.query.crop_year);
      if (!Number.isInteger(cy)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid crop_year');
      }
      extra.crop_year = cy;
    }
    if (req.query.grade) extra.grade = String(req.query.grade);
    if (req.query.payment_status) extra.payment_status = String(req.query.payment_status);
    if (typeof req.query.buyer_name === 'string' && req.query.buyer_name.trim()) {
      extra.buyer_name = new RegExp(req.query.buyer_name.trim(), 'i');
    }

    if (req.query.date_from || req.query.date_to) {
      const dateFilter: Record<string, Date> = {};
      if (req.query.date_from) dateFilter.$gte = parseDateInput(String(req.query.date_from));
      if (req.query.date_to) {
        const end = parseDateInput(String(req.query.date_to));
        end.setUTCHours(23, 59, 59, 999);
        dateFilter.$lte = end;
      }
      extra.sale_date = dateFilter;
    }

    const baseQuery = ownOnly(req, scoped(Sale, req).find(extra), 'cycle');

    const [sales, total] = await Promise.all([
      baseQuery
        .clone()
        .populate('plot_id', 'name')
        .populate('cycle_id', 'crop_name')
        .populate('received_by_user_id', 'name')
        .sort({ sale_date: -1, created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      baseQuery.clone().countDocuments()
    ]);

    const saleIds = sales.map((s) => s._id);
    const receiptAgg =
      saleIds.length > 0
        ? await Receipt.aggregate<{ _id: { toString(): string }; total: number }>([
            {
              $match: {
                sale_id: { $in: saleIds },
                status: { $ne: 'void' }
              }
            },
            { $group: { _id: '$sale_id', total: { $sum: '$amount_paise' } } }
          ])
        : [];
    const receivedMap = new Map(receiptAgg.map((r) => [r._id.toString(), r.total]));

    ok(
      res,
      sales.map((s) => {
        const sid = s._id.toString();
        const received =
          s.payment_status === 'paid' && !receivedMap.has(sid)
            ? s.net_paise
            : (receivedMap.get(sid) ?? 0);
        return {
          ...serializeSale(s as unknown as Record<string, unknown>),
          received_paise: received,
          outstanding_paise: Math.max(0, s.net_paise - received)
        };
      }),
      buildMeta(page, limit, total)
    );
  })
);

function buildActor(req: Parameters<typeof getScope>[0]): ServiceActor {
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const requestOrigin = host ? `${proto.split(',')[0]!.trim()}://${host.split(',')[0]!.trim()}` : '';
  return {
    farmId,
    userId: scope.userId,
    role: scope.role,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? '',
    requestOrigin
  };
}

router.post(
  '/',
  requireCapabilityOrPartner('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'sale', 'create', req.body);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data, undefined, 201);
      return;
    }

    const result = await createSaleWithLedger(req.body, actor);
    const payload = result.phi_warning
      ? { ...result.sale, phi_warning: result.phi_warning }
      : result.sale;
    ok(res, payload, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/:id',
  requireCapability('sale.read'),
  asyncHandler(async (req, res) => {
    const sale = await ownOnly(req, scopedOne(Sale, req, { _id: req.params.id }), 'cycle')
      .populate('plot_id', 'name')
      .populate('cycle_id', 'crop_name')
      .populate('received_by_user_id', 'name')
      .lean();

    if (!sale) {
      throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
    }

    const receipts = await Receipt.find({
      farm_id: sale.farm_id,
      sale_id: sale._id,
      status: { $ne: 'void' }
    })
      .sort({ received_on: 1 })
      .lean();

    const receivedPaise = receipts.reduce((sum, r) => sum + r.amount_paise, 0);

    ok(res, {
      ...serializeSale(sale as unknown as Record<string, unknown>),
      receipts: receipts.map((r) => ({ ...r, id: r._id.toString() })),
      received_paise: receivedPaise,
      outstanding_paise: Math.max(0, sale.net_paise - receivedPaise)
    });
  })
);

router.patch(
  '/:id',
  requireCapabilityOrPartner('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const saleId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'sale', 'update', req.body, saleId);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const sale = await updateSaleMetadata(saleId, req.body, actor);
    ok(res, sale);
  })
);

router.put(
  '/:id',
  requireCapabilityOrPartner('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const saleId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'sale', 'update', req.body, saleId);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const sale = await updateSaleMetadata(saleId, req.body, actor);
    ok(res, sale);
  })
);

router.post(
  '/:id/receipts',
  requireCapabilityOrPartner('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const saleId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'receipt',
        'create',
        { ...(req.body as Record<string, unknown>), sale_id: saleId },
        saleId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data, undefined, 201);
      return;
    }
    const result = await recordSaleReceipt(saleId, req.body, actor);
    ok(res, result, undefined, result.created ? 201 : 200);
  })
);

router.post(
  '/:id/void',
  requireCapabilityOrPartner('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const saleId = String(req.params.id ?? '');
    const { reason } = voidRequiredSchema.parse(req.body);
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'sale', 'void', { reason }, saleId);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const sale = await voidSaleWithLedger(saleId, reason, actor);
    ok(res, sale);
  })
);

router.delete(
  '/:id',
  requireCapabilityOrPartner('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const saleId = String(req.params.id ?? '');
    const body = voidOptionalSchema.parse(req.body ?? {});
    const reason = body.reason ?? 'Voided by user';
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'sale', 'void', { reason }, saleId);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const sale = await voidSaleWithLedger(saleId, reason, actor);
    ok(res, sale);
  })
);

router.post(
  '/:id/reverse',
  requireCapability('sale.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = reverseSaleSchema.parse(req.body);
    const result = await reverseSaleWithLedger(String(req.params.id ?? ''), body.reason, actor, {
      reversal_date: body.reversal_date
    });
    ok(res, result, undefined, 201);
  })
);

export default router;
