import { Router } from 'express';
import { z } from 'zod';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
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
import {
  createExpense,
  updateExpense,
  voidExpense,
  type ServiceActor
} from '../services/expense.service.js';
import { submitPartnerWrite } from '../services/request.service.js';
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

interface PopulatedRef {
  _id: { toString(): string };
  name?: string;
  local_name?: string;
  crop_name?: string;
  group?: string;
}

function serializeExpense(e: Record<string, unknown>) {
  const plotObj = e.plot_id as PopulatedRef | null | undefined;
  const cycleObj = e.cycle_id as PopulatedRef | null | undefined;
  const catObj = e.category_id as PopulatedRef | null | undefined;
  const payerObj = e.paid_by_user_id as PopulatedRef | null | undefined;

  const hasPlot = Boolean(plotObj && typeof plotObj === 'object' && 'name' in plotObj);
  const hasCycle = Boolean(cycleObj && typeof cycleObj === 'object' && 'crop_name' in cycleObj);
  const hasCat = Boolean(catObj && typeof catObj === 'object' && 'name' in catObj);
  const hasPayer = Boolean(payerObj && typeof payerObj === 'object' && 'name' in payerObj);

  return {
    ...e,
    id: String(e._id),
    plot_name: hasPlot ? plotObj?.name ?? null : null,
    plot_id: hasPlot ? plotObj?._id.toString() : e.plot_id,
    crop_name: hasCycle ? cycleObj?.crop_name ?? null : null,
    cycle_id: hasCycle ? cycleObj?._id.toString() : e.cycle_id,
    category_name: hasCat ? catObj?.name ?? null : null,
    category_local_name: hasCat ? catObj?.local_name ?? null : null,
    category_group: hasCat ? catObj?.group ?? null : null,
    category_id: hasCat ? catObj?._id.toString() : e.category_id,
    payer_name: hasPayer ? payerObj?.name ?? null : null,
    paid_by_user_id: hasPayer ? payerObj?._id.toString() : e.paid_by_user_id
  };
}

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

router.get(
  '/',
  requireCapability('expense.read'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req);
    const extra: Record<string, unknown> = {};

    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (rawStatus === 'all') {
      // Include voided expenses when explicitly requested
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
    if (req.query.category_id) extra.category_id = String(req.query.category_id);
    if (req.query.crop_year !== undefined && req.query.crop_year !== '') {
      const cy = Number(req.query.crop_year);
      if (!Number.isInteger(cy)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid crop_year');
      }
      extra.crop_year = cy;
    }

    const payerId = req.query.paid_by_user_id || req.query.payer_id;
    if (payerId) extra.paid_by_user_id = String(payerId);

    const dateFrom = req.query.date_from || req.query.startDate || req.query.from;
    const dateTo = req.query.date_to || req.query.endDate || req.query.to;
    if (dateFrom || dateTo) {
      const dateFilter: Record<string, Date> = {};
      if (dateFrom) dateFilter.$gte = parseDateInput(String(dateFrom));
      if (dateTo) {
        const end = parseDateInput(String(dateTo));
        end.setUTCHours(23, 59, 59, 999);
        dateFilter.$lte = end;
      }
      extra.expense_date = dateFilter;
    }

    const baseQuery = ownOnly(req, scoped(Expense, req).find(extra), 'cycle');

    const [expenses, total] = await Promise.all([
      baseQuery
        .clone()
        .populate('plot_id', 'name')
        .populate('cycle_id', 'crop_name')
        .populate('category_id', 'name local_name group is_establishment')
        .populate('paid_by_user_id', 'name phone')
        .sort({ expense_date: -1, created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      baseQuery.clone().countDocuments()
    ]);

    const expenseIds = expenses.map((e) => e._id);
    const allocs =
      expenseIds.length > 0
        ? await ExpenseAllocation.find({ expense_id: { $in: expenseIds } }).lean()
        : [];
    const allocsByExp = new Map<string, Array<Record<string, unknown>>>();
    for (const a of allocs) {
      const key = a.expense_id.toString();
      const list = allocsByExp.get(key) ?? [];
      list.push({ ...a, id: a._id.toString() });
      allocsByExp.set(key, list);
    }

    ok(
      res,
      expenses.map((e) => ({
        ...serializeExpense(e as unknown as Record<string, unknown>),
        allocations: allocsByExp.get(e._id.toString()) ?? []
      })),
      buildMeta(page, limit, total)
    );
  })
);

router.post(
  '/',
  requireCapabilityOrPartner('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const normalizedInput = {
      ...rawBody,
      paid_by_user_id: rawBody.paid_by_user_id || actor.userId,
      expense_date: rawBody.expense_date || new Date().toISOString().slice(0, 10)
    };
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'expense', 'create', normalizedInput);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data, undefined, 201);
      return;
    }
    const result = await createExpense(normalizedInput, actor);
    ok(res, result.expense, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/:id',
  requireCapability('expense.read'),
  asyncHandler(async (req, res) => {
    const expense = await ownOnly(req, scopedOne(Expense, req, { _id: req.params.id }), 'cycle')
      .populate('plot_id', 'name')
      .populate('cycle_id', 'crop_name')
      .populate('category_id', 'name local_name group')
      .populate('paid_by_user_id', 'name phone')
      .lean();

    if (!expense) {
      throw new AppError(404, 'NOT_FOUND', 'Expense not found');
    }

    const allocations = await ExpenseAllocation.find({
      farm_id: expense.farm_id,
      expense_id: expense._id
    }).lean();

    ok(res, {
      ...serializeExpense(expense as unknown as Record<string, unknown>),
      allocations: allocations.map((a) => ({ ...a, id: a._id.toString() }))
    });
  })
);

router.patch(
  '/:id',
  requireCapabilityOrPartner('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const expenseId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'expense', 'update', req.body, expenseId);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const updated = await updateExpense(expenseId, req.body, actor);
    ok(res, updated);
  })
);

router.put(
  '/:id',
  requireCapabilityOrPartner('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const expenseId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'expense', 'update', req.body, expenseId);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const updated = await updateExpense(expenseId, req.body, actor);
    ok(res, updated);
  })
);

router.post(
  '/:id/void',
  requireCapabilityOrPartner('expense.void'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const expenseId = String(req.params.id ?? '');
    const { reason } = voidRequiredSchema.parse(req.body);
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'expense',
        'void',
        { reason },
        expenseId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const expense = await voidExpense(expenseId, reason, actor);
    ok(res, expense);
  })
);

router.delete(
  '/:id',
  requireCapabilityOrPartner('expense.void'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const expenseId = String(req.params.id ?? '');
    const body = voidOptionalSchema.parse(req.body ?? {});
    const reason = body.reason ?? 'Voided by user';
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'expense',
        'void',
        { reason },
        expenseId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const expense = await voidExpense(expenseId, reason, actor);
    ok(res, expense);
  })
);

export default router;
