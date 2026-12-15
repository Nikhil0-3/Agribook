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
  authorize,
  requireCapability,
  requireCapabilityOrPartner
} from '../middleware/auth.js';
import {
  attachExpensePhoto,
  commitExpenseCsvImport,
  confirmPendingExpense,
  createExpense,
  createSharedAreaExpenses,
  dismissExpenseAnomaly,
  findDuplicateExpenseMatches,
  loadActiveAnomaliesByExpenseIds,
  previewAreaSplitForFarm,
  previewExpenseCsvImport,
  rejectPendingExpense,
  resolveExpenseConflict,
  reverseExpense,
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

const reverseSchema = z.object({
  reason: z.string().trim().min(1, 'Reversal reason is required'),
  reversal_date: z.string().trim().optional()
});

const rejectSchema = z.object({
  reason: z.string().trim().min(1, 'Rejection reason is required')
});

const csvImportSchema = z.object({
  cycle_id: z.string().trim().min(1, 'Cycle ID is required'),
  csv_text: z.string().min(1, 'CSV content is required')
});

const areaPreviewSchema = z.object({
  amount_paise: z.coerce.number().int().positive('Amount must be positive integer paise'),
  cycle_ids: z.array(z.string().trim().min(1)).optional(),
  custom_plots: z
    .array(
      z.object({
        cycle_id: z.string().optional(),
        plot_id: z.string().optional(),
        plot_name: z.string().trim().min(1),
        area: z.coerce.number().positive(),
        area_unit: z.enum(['guntha', 'acre', 'hectare']).default('acre')
      })
    )
    .optional()
});

const sharedAreaCreateSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  cycle_ids: z.array(z.string().trim().min(1)).min(1, 'Select at least one crop cycle'),
  category_id: z.string().trim().min(1, 'Category ID is required'),
  amount_paise: z.coerce.number().int().positive('Amount must be positive integer paise'),
  expense_date: z.string().trim().min(1, 'Expense date is required'),
  paid_by_user_id: z.string().trim().optional(),
  paid_from: z.enum(['cash', 'bank', 'upi', 'credit']).optional().default('cash'),
  description: z.string().optional().default(''),
  vendor_name: z.string().optional().default(''),
  bill_no: z.string().optional().default(''),
  payment_ref: z.string().optional().default('')
});

interface PopulatedRef {
  _id: { toString(): string };
  name?: string;
  names?: { en?: string; mr?: string; hi?: string };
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
    category_names: hasCat ? catObj?.names ?? null : null,
    category_group: hasCat ? catObj?.group ?? null : null,
    category_id: hasCat ? catObj?._id.toString() : e.category_id,
    payer_name: hasPayer ? payerObj?.name ?? null : null,
    paid_by_user_id: hasPayer ? payerObj?._id.toString() : e.paid_by_user_id
  };
}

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
        .populate('category_id', 'name names group is_establishment')
        .populate('paid_by_user_id', 'name phone')
        .sort({ expense_date: -1, created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      baseQuery.clone().countDocuments()
    ]);

    const expenseIds = expenses.map((e) => e._id);
    const [allocs, anomaliesByExp] = await Promise.all([
      expenseIds.length > 0
        ? ExpenseAllocation.find({ expense_id: { $in: expenseIds } }).lean()
        : Promise.resolve([]),
      loadActiveAnomaliesByExpenseIds(expenseIds, getScope(req).farmId)
    ]);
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
        allocations: allocsByExp.get(e._id.toString()) ?? [],
        anomaly: anomaliesByExp.get(e._id.toString()) ?? null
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
    const responseData = result.duplicate_warning
      ? { ...result.expense, duplicate_warning: result.duplicate_warning }
      : result.expense;
    ok(res, responseData, undefined, result.created ? 201 : 200);
  })
);

router.get(
  '/check-duplicate',
  requireCapability('expense.read'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const cycleId = typeof req.query.cycle_id === 'string' ? req.query.cycle_id : '';
    const categoryId = typeof req.query.category_id === 'string' ? req.query.category_id : '';
    const amountPaise = Number(req.query.amount_paise ?? 0);
    const expenseDateStr = typeof req.query.expense_date === 'string' ? req.query.expense_date : '';
    const description = typeof req.query.description === 'string' ? req.query.description : undefined;
    const excludeId = typeof req.query.exclude_id === 'string' ? req.query.exclude_id : undefined;

    if (!cycleId || !categoryId || !Number.isInteger(amountPaise) || amountPaise <= 0 || !expenseDateStr) {
      ok(res, { duplicate: false, matches: [] });
      return;
    }

    const matches = await findDuplicateExpenseMatches({
      farmId,
      cycleId,
      categoryId,
      amountPaise,
      expenseDate: parseDateInput(expenseDateStr),
      description,
      excludeId
    });
    ok(res, { duplicate: matches.length > 0, matches });
  })
);

router.post(
  '/import/preview',
  requireCapability('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = csvImportSchema.parse(req.body);
    const preview = await previewExpenseCsvImport(body.csv_text, body.cycle_id, actor);
    ok(res, preview);
  })
);

router.post(
  '/import/commit',
  requireCapability('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = csvImportSchema.parse(req.body);
    const result = await commitExpenseCsvImport(body.csv_text, body.cycle_id, actor);
    ok(res, result, undefined, 201);
  })
);

router.post(
  '/preview-area-split',
  requireCapabilityOrPartner('expense.write'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const body = areaPreviewSchema.parse(req.body);
    const shares = await previewAreaSplitForFarm(farmId, body);
    ok(res, {
      total_paise: body.amount_paise,
      shares
    });
  })
);

router.post(
  '/shared-area',
  requireCapability('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = sharedAreaCreateSchema.parse(req.body);
    const result = await createSharedAreaExpenses(
      {
        ...body,
        paid_by_user_id: body.paid_by_user_id || actor.userId
      },
      actor
    );
    ok(res, result, undefined, 201);
  })
);

router.get(
  '/:id',
  requireCapability('expense.read'),
  asyncHandler(async (req, res) => {
    const expense = await ownOnly(req, scopedOne(Expense, req, { _id: req.params.id }), 'cycle')
      .populate('plot_id', 'name')
      .populate('cycle_id', 'crop_name')
      .populate('category_id', 'name names group')
      .populate('paid_by_user_id', 'name phone')
      .lean();

    if (!expense) {
      throw new AppError(404, 'NOT_FOUND', 'Expense not found');
    }

    const [allocations, anomaliesByExp] = await Promise.all([
      ExpenseAllocation.find({
        farm_id: expense.farm_id,
        expense_id: expense._id
      }).lean(),
      loadActiveAnomaliesByExpenseIds([expense._id], expense.farm_id.toString())
    ]);

    ok(res, {
      ...serializeExpense(expense as unknown as Record<string, unknown>),
      allocations: allocations.map((a) => ({ ...a, id: a._id.toString() })),
      anomaly: anomaliesByExp.get(expense._id.toString()) ?? null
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

router.post(
  '/:id/reverse',
  requireCapability('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = reverseSchema.parse(req.body);
    const result = await reverseExpense(String(req.params.id ?? ''), body.reason, actor, {
      reversal_date: body.reversal_date
    });
    ok(res, result, undefined, 201);
  })
);

router.post(
  '/:id/confirm',
  authenticate,
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const confirmed = await confirmPendingExpense(String(req.params.id ?? ''), actor);
    ok(res, confirmed);
  })
);

router.post(
  '/:id/reject',
  authenticate,
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const { reason } = rejectSchema.parse(req.body ?? {});
    const rejected = await rejectPendingExpense(String(req.params.id ?? ''), reason, actor);
    ok(res, rejected);
  })
);

const attachPhotoSchema = z.object({
  bill_photo_url: z.string().trim().optional().default(''),
  bill_photo_key: z.string().trim().optional().default('')
});

router.post(
  '/:id/photo',
  requireCapabilityOrPartner('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = attachPhotoSchema.parse(req.body ?? {});
    const updated = await attachExpensePhoto(String(req.params.id ?? ''), body, actor);
    ok(res, updated);
  })
);

router.post(
  '/:id/conflict-resolve',
  requireCapabilityOrPartner('expense.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const result = await resolveExpenseConflict(String(req.params.id ?? ''), req.body ?? {}, actor);
    ok(res, result);
  })
);

const dismissAnomalySchema = z.object({
  reason: z.string().trim().min(1, 'Dismissal reason is required')
});

router.post(
  '/:id/anomaly/dismiss',
  authorize('owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const { reason } = dismissAnomalySchema.parse(req.body ?? {});
    const dismissed = await dismissExpenseAnomaly(String(req.params.id ?? ''), reason, actor);
    ok(res, dismissed);
  })
);

export default router;
