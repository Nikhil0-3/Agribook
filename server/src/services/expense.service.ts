import mongoose, { type ClientSession } from 'mongoose';
import { z } from 'zod';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import SplitRule from '../db/models/SplitRule.js';
import { AppError } from '../utils/errors.js';
import { resolveCropYear } from '../utils/cropYear.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import {
  buildExpenseLedgerLines,
  buildReversalLines,
  postLedgerLines
} from './ledger.service.js';
import { splitAmount, type EffectiveSplitRule, type SplitBearer } from './split.service.js';
import { normalizeStoredPhotoUrl } from './storage.service.js';
import { recordPushInteraction } from './push.service.js';

export interface ServiceActor {
  farmId: string;
  userId: string;
  role: string;
  source?: 'farmer' | 'partner' | 'manager' | 'worker' | 'system';
  ip?: string;
  userAgent?: string;
  requestOrigin?: string;
}

export const createExpenseInputSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  cycle_id: z.string().trim().min(1, 'Cycle ID is required'),
  plot_id: z.string().trim().nullable().optional().default(null),
  category_id: z.string().trim().min(1, 'Category ID is required'),
  description: z.string().optional().default(''),
  amount_paise: z.coerce
    .number()
    .int('Amount must be integer paise')
    .positive('Amount must be greater than zero'),
  quantity: z.coerce.number().nonnegative().optional().default(0),
  unit: z.string().optional().default(''),
  rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  vendor_name: z.string().optional().default(''),
  paid_by_user_id: z.string().trim().min(1, 'Payer user ID is required'),
  paid_from: z.enum(['cash', 'bank', 'upi', 'credit']).optional().default('cash'),
  payment_ref: z.string().optional().default(''),
  bill_no: z.string().optional().default(''),
  bill_photo_url: z.string().optional().default(''),
  expense_date: z.string().trim().min(1, 'Expense date is required'),
  attendance_ids: z.array(z.string().trim()).optional().default([]),
  source: z.enum(['manual', 'attendance', 'import']).optional().default('manual'),
  status: z.enum(['draft', 'posted']).optional().default('posted'),
  replaces_expense_id: z.string().trim().nullable().optional().default(null)
});

export type CreateExpenseInput = z.infer<typeof createExpenseInputSchema>;

export const updateExpenseInputSchema = createExpenseInputSchema.partial();
export type UpdateExpenseInput = z.infer<typeof updateExpenseInputSchema>;

async function resolveRuleInSession(
  partnershipId: mongoose.Types.ObjectId,
  categoryId: mongoose.Types.ObjectId,
  date: Date,
  categoryFallback: { default_bearer: string; default_farmer_pct: number; default_partner_pct: number },
  session: ClientSession
): Promise<EffectiveSplitRule> {
  const rule = await SplitRule.findOne({
    partnership_id: partnershipId,
    category_id: categoryId,
    effective_from: { $lte: date },
    $or: [{ effective_to: null }, { effective_to: { $gte: date } }]
  })
    .sort({ effective_from: -1 })
    .session(session)
    .lean();

  if (rule) {
    return {
      bearer: rule.bearer as SplitBearer,
      farmer_pct: rule.farmer_pct,
      partner_pct: rule.partner_pct,
      effective_from: rule.effective_from
    };
  }

  return {
    bearer: categoryFallback.default_bearer as SplitBearer,
    farmer_pct: categoryFallback.default_farmer_pct,
    partner_pct: categoryFallback.default_partner_pct,
    effective_from: date
  };
}

async function createExpenseInsideSession(
  body: CreateExpenseInput,
  actor: ServiceActor,
  session: ClientSession
) {
  if (body.client_uuid) {
    const existing = await Expense.findOne({
      farm_id: actor.farmId,
      client_uuid: body.client_uuid
    })
      .session(session)
      .lean();
    if (existing) {
      const existingAllocs = await ExpenseAllocation.find({
        farm_id: actor.farmId,
        expense_id: existing._id
      })
        .session(session)
        .lean();
      return {
        created: false,
        expense: {
          ...existing,
          id: existing._id.toString(),
          allocations: existingAllocs.map((a) => ({ ...a, id: a._id.toString() }))
        }
      };
    }
  }

  if (!mongoose.Types.ObjectId.isValid(body.cycle_id)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  const cycle = await CropCycle.findOne({
    _id: body.cycle_id,
    farm_id: actor.farmId
  }).session(session);
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  if (cycle.status === 'settled' || (cycle.status as string) === 'void') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot post expenses to a settled or void cycle');
  }

  if (!mongoose.Types.ObjectId.isValid(body.category_id)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid expense category ID', {
      category_id: 'Invalid category ID'
    });
  }
  const category = await ExpenseCategory.findById(body.category_id).session(session).lean();
  if (!category) {
    throw new AppError(404, 'NOT_FOUND', 'Expense category not found');
  }

  const farm = await Farm.findById(actor.farmId)
    .select('owner_user_id settings.orchard_year_start_month')
    .session(session)
    .lean();
  const farmerUserId = farm?.owner_user_id?.toString() ?? actor.userId;
  const startMonth = farm?.settings?.orchard_year_start_month ?? 4;

  const expenseDate = parseDateInput(body.expense_date);
  const cropYear = resolveCropYear(expenseDate, startMonth);
  const isLabour = Boolean(category.is_labour || category.group === 'labour');
  const linkedAttendanceIds = isLabour
    ? body.attendance_ids.filter((aid) => mongoose.Types.ObjectId.isValid(aid))
    : [];

  const expense = new Expense({
    farm_id: actor.farmId,
    cycle_id: cycle._id,
    plot_id: body.plot_id ?? cycle.plot_id ?? null,
    category_id: category._id,
    description: body.description,
    amount_paise: body.amount_paise,
    quantity: body.quantity,
    unit: body.unit,
    rate_paise: body.rate_paise,
    vendor_name: body.vendor_name,
    paid_by_user_id: body.paid_by_user_id,
    paid_from: body.paid_from,
    payment_ref: body.payment_ref,
    bill_no: body.bill_no,
    bill_photo_url: body.bill_photo_url,
    expense_date: expenseDate,
    crop_year: cropYear,
    is_labour: isLabour,
    attendance_ids: linkedAttendanceIds,
    source: body.source,
    replaces_expense_id: body.replaces_expense_id ?? null,
    ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
    created_by: actor.userId,
    status: body.status
  });
  await expense.save({ session });

  const allocationsToCreate: Array<{
    farm_id: string;
    expense_id: mongoose.Types.ObjectId;
    party_type: 'farmer' | 'partner';
    party_user_id: string;
    share_pct: number;
    amount_paise: number;
    rule_snapshot: { farmer_pct: number; partner_pct: number; effective_from: Date };
  }> = [];

  if (cycle.has_partnership) {
    const partnerships = await Partnership.find({
      farm_id: actor.farmId,
      cycle_id: cycle._id,
      status: { $in: ['draft', 'active'] }
    })
      .sort({ created_at: 1 })
      .session(session)
      .lean();

    if (partnerships.length > 0) {
      let totalPartnerPaise = 0;
      let totalPartnerPct = 0;
      let primaryEffectiveFrom = expenseDate;

      for (const partnership of partnerships) {
        const rule = await resolveRuleInSession(
          partnership._id,
          category._id,
          expenseDate,
          category,
          session
        );
        primaryEffectiveFrom = rule.effective_from;

        const split = splitAmount(body.amount_paise, rule);
        totalPartnerPaise += split.partnerPaise;
        totalPartnerPct += rule.partner_pct;

        allocationsToCreate.push({
          farm_id: actor.farmId,
          expense_id: expense._id,
          party_type: 'partner',
          party_user_id: partnership.partner_user_id.toString(),
          share_pct: rule.partner_pct,
          amount_paise: split.partnerPaise,
          rule_snapshot: {
            farmer_pct: rule.farmer_pct,
            partner_pct: rule.partner_pct,
            effective_from: rule.effective_from
          }
        });

        const narrationLabel = body.description.trim()
          ? `${category.name} (${body.description.trim()})`
          : category.name;

        const ledgerLines = buildExpenseLedgerLines({
          farmId: actor.farmId,
          partnershipId: partnership._id,
          partnerUserId: partnership.partner_user_id.toString(),
          paidByUserId: body.paid_by_user_id,
          amountPaise: body.amount_paise,
          partnerSharePaise: split.partnerPaise,
          expenseId: expense._id,
          expenseDate,
          narrationLabel,
          createdBy: actor.userId
        });

        await postLedgerLines(partnership._id.toString(), ledgerLines, session);
      }

      const farmerSharePct = Math.max(0, 100 - totalPartnerPct);
      const farmerAmountPaise = Math.max(0, body.amount_paise - totalPartnerPaise);
      allocationsToCreate.unshift({
        farm_id: actor.farmId,
        expense_id: expense._id,
        party_type: 'farmer',
        party_user_id: farmerUserId,
        share_pct: farmerSharePct,
        amount_paise: farmerAmountPaise,
        rule_snapshot: {
          farmer_pct: farmerSharePct,
          partner_pct: totalPartnerPct,
          effective_from: primaryEffectiveFrom
        }
      });
    } else {
      allocationsToCreate.push({
        farm_id: actor.farmId,
        expense_id: expense._id,
        party_type: 'farmer',
        party_user_id: farmerUserId,
        share_pct: 100,
        amount_paise: body.amount_paise,
        rule_snapshot: {
          farmer_pct: 100,
          partner_pct: 0,
          effective_from: cycle.planting_date
        }
      });
    }
  } else {
    allocationsToCreate.push({
      farm_id: actor.farmId,
      expense_id: expense._id,
      party_type: 'farmer',
      party_user_id: farmerUserId,
      share_pct: 100,
      amount_paise: body.amount_paise,
      rule_snapshot: {
        farmer_pct: 100,
        partner_pct: 0,
        effective_from: cycle.planting_date
      }
    });
  }

  const createdAllocs = await ExpenseAllocation.create(allocationsToCreate, {
    session,
    ordered: true
  });

  return {
    created: true,
    expense: {
      ...expense.toObject(),
      id: expense._id.toString(),
      allocations: createdAllocs.map((a) => ({ ...a.toObject(), id: a._id.toString() }))
    }
  };
}

export async function createExpenseWithSession(
  rawInput: unknown,
  actor: ServiceActor,
  session: ClientSession
) {
  const body = createExpenseInputSchema.parse(rawInput);
  return createExpenseInsideSession(body, actor, session);
}

export async function createExpense(rawInput: unknown, actor: ServiceActor) {
  const parsed = createExpenseInputSchema.parse(rawInput);
  const billPhotoUrl = await normalizeStoredPhotoUrl(parsed.bill_photo_url, {
    kind: 'bill',
    farmId: actor.farmId,
    requestOrigin: actor.requestOrigin
  });
  const body = { ...parsed, bill_photo_url: billPhotoUrl };

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const result = await createExpenseInsideSession(body, actor, session);
    await session.commitTransaction();

    if (result.created) {
      await recordAudit({
        farmId: actor.farmId,
        userId: actor.userId,
        action: 'CREATE_EXPENSE',
        entity: 'expenses',
        entityId: result.expense.id,
        after: result.expense,
        source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
        ip: actor.ip,
        userAgent: actor.userAgent
      });
      await recordPushInteraction(actor.userId).catch(() => undefined);
    }

    return result;
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

async function voidExpenseInsideSession(
  id: string,
  reason: string,
  actor: ServiceActor,
  session: ClientSession
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  const expense = await Expense.findOne({ _id: id, farm_id: actor.farmId }).session(session);
  if (!expense) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  if (expense.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Expense is already voided');
  }

  const cycle = await CropCycle.findOne({ _id: expense.cycle_id, farm_id: actor.farmId })
    .select('status')
    .session(session)
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot void expense on a settled cycle');
  }

  const before = expense.toObject();
  expense.status = 'void';
  expense.void_reason = reason;
  expense.set('voided_by', actor.userId);
  expense.voided_at = new Date();
  await expense.save({ session });

  const originalLedgerLines = await PartnerLedger.find({
    farm_id: actor.farmId,
    ref_type: 'expense',
    ref_id: expense._id,
    status: { $ne: 'void' },
    is_reversal: { $ne: true }
  })
    .session(session)
    .lean();

  if (originalLedgerLines.length > 0) {
    const byPartnership = new Map<string, typeof originalLedgerLines>();
    for (const line of originalLedgerLines) {
      const pid = line.partnership_id.toString();
      const bucket = byPartnership.get(pid) ?? [];
      bucket.push(line);
      byPartnership.set(pid, bucket);
    }

    for (const [pid, lines] of byPartnership.entries()) {
      const reversals = buildReversalLines(lines, reason, actor.userId);
      await postLedgerLines(pid, reversals, session);
    }
  }

  return {
    before,
    expense
  };
}

export async function voidExpense(id: string, reason: string, actor: ServiceActor) {
  if (!reason.trim()) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Void reason is required', {
      reason: 'Void reason is required'
    });
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const { before, expense } = await voidExpenseInsideSession(id, reason.trim(), actor, session);
    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'VOID_EXPENSE',
      entity: 'expenses',
      entityId: expense._id.toString(),
      before,
      after: expense.toObject(),
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return { ...expense.toObject(), id: expense._id.toString() };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function updateExpense(id: string, rawPatch: unknown, actor: ServiceActor) {
  const parsedPatch = updateExpenseInputSchema.parse(rawPatch);
  const patch =
    parsedPatch.bill_photo_url !== undefined
      ? {
          ...parsedPatch,
          bill_photo_url: await normalizeStoredPhotoUrl(parsedPatch.bill_photo_url, {
            kind: 'bill',
            farmId: actor.farmId,
            requestOrigin: actor.requestOrigin
          })
        }
      : parsedPatch;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const existing = await Expense.findOne({ _id: id, farm_id: actor.farmId }).session(session);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Expense not found');
    }
    if (existing.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot modify a voided expense');
    }

    const cycle = await CropCycle.findOne({ _id: existing.cycle_id, farm_id: actor.farmId })
      .select('status')
      .session(session)
      .lean();
    if (cycle?.status === 'settled') {
      throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only');
    }

    const amountChanged =
      patch.amount_paise !== undefined && patch.amount_paise !== existing.amount_paise;
    const categoryChanged =
      patch.category_id !== undefined && patch.category_id !== existing.category_id.toString();
    const dateChanged =
      patch.expense_date !== undefined &&
      parseDateInput(patch.expense_date).getTime() !== existing.expense_date.getTime();
    const payerChanged =
      patch.paid_by_user_id !== undefined &&
      patch.paid_by_user_id !== existing.paid_by_user_id.toString();

    if (amountChanged || categoryChanged || dateChanged || payerChanged) {
      await voidExpenseInsideSession(id, 'Replaced by corrected expense entry', actor, session);

      const correctedInput: CreateExpenseInput = {
        cycle_id: patch.cycle_id ?? existing.cycle_id.toString(),
        plot_id:
          patch.plot_id !== undefined
            ? patch.plot_id
            : existing.plot_id
              ? existing.plot_id.toString()
              : null,
        category_id: patch.category_id ?? existing.category_id.toString(),
        description: patch.description ?? existing.description,
        amount_paise: patch.amount_paise ?? existing.amount_paise,
        quantity: patch.quantity ?? existing.quantity,
        unit: patch.unit ?? existing.unit,
        rate_paise: patch.rate_paise ?? existing.rate_paise,
        vendor_name: patch.vendor_name ?? existing.vendor_name,
        paid_by_user_id: patch.paid_by_user_id ?? existing.paid_by_user_id.toString(),
        paid_from: (patch.paid_from ?? existing.paid_from) as 'cash' | 'bank' | 'upi' | 'credit',
        payment_ref: patch.payment_ref ?? existing.payment_ref,
        bill_no: patch.bill_no ?? existing.bill_no,
        bill_photo_url: patch.bill_photo_url ?? existing.bill_photo_url,
        expense_date:
          patch.expense_date ?? existing.expense_date.toISOString().slice(0, 10),
        attendance_ids:
          patch.attendance_ids ?? existing.attendance_ids.map((aid) => aid.toString()),
        source: (patch.source ?? existing.source) as 'manual' | 'attendance' | 'import',
        status: (patch.status ?? existing.status) as 'draft' | 'posted',
        replaces_expense_id: existing._id.toString()
      };

      const replacement = await createExpenseInsideSession(correctedInput, actor, session);
      await session.commitTransaction();

      await Promise.all([
        recordAudit({
          farmId: actor.farmId,
          userId: actor.userId,
          action: 'VOID_FOR_CORRECTION_EXPENSE',
          entity: 'expenses',
          entityId: existing._id.toString(),
          after: { replaced_by: replacement.expense.id },
          source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
          ip: actor.ip,
          userAgent: actor.userAgent
        }),
        recordAudit({
          farmId: actor.farmId,
          userId: actor.userId,
          action: 'CREATE_CORRECTED_EXPENSE',
          entity: 'expenses',
          entityId: replacement.expense.id,
          after: replacement.expense,
          source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
          ip: actor.ip,
          userAgent: actor.userAgent
        })
      ]);

      return replacement.expense;
    }

    const before = existing.toObject();
    if (patch.description !== undefined) existing.description = patch.description;
    if (patch.vendor_name !== undefined) existing.vendor_name = patch.vendor_name;
    if (patch.bill_no !== undefined) existing.bill_no = patch.bill_no;
    if (patch.bill_photo_url !== undefined) existing.bill_photo_url = patch.bill_photo_url;
    if (patch.payment_ref !== undefined) existing.payment_ref = patch.payment_ref;
    if (patch.paid_from !== undefined) existing.paid_from = patch.paid_from;
    if (patch.quantity !== undefined) existing.quantity = patch.quantity;
    if (patch.unit !== undefined) existing.unit = patch.unit;
    if (patch.rate_paise !== undefined) existing.rate_paise = patch.rate_paise;

    await existing.save({ session });
    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'UPDATE_EXPENSE',
      entity: 'expenses',
      entityId: existing._id.toString(),
      before,
      after: existing.toObject(),
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return { ...existing.toObject(), id: existing._id.toString() };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}
