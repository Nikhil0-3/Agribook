import crypto from 'crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { z } from 'zod';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseAnomaly from '../db/models/ExpenseAnomaly.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import { AppError } from '../utils/errors.js';
import { resolveCropYear } from '../utils/cropYear.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { parseExpenseImportCsv } from './csvImport.service.js';
import {
  buildExpenseLedgerLines,
  buildReversalLines,
  formatRupeesFromPaise,
  postLedgerLines
} from './ledger.service.js';
import { notify } from './notification.service.js';
import { assertDateNotPeriodLocked } from './periodLock.service.js';
import {
  allocateAmountByArea,
  splitAmount,
  type AreaUnit,
  type EffectiveSplitRule,
  type SplitBearer
} from './split.service.js';
import { normalizeStoredPhotoUpload } from './storage.service.js';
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
  bill_photo_key: z.string().optional().default(''),
  expense_date: z.string().trim().min(1, 'Expense date is required'),
  attendance_ids: z.array(z.string().trim()).optional().default([]),
  source: z.enum(['manual', 'attendance', 'import']).optional().default('manual'),
  status: z.enum(['draft', 'pending', 'posted']).optional().default('posted'),
  replaces_expense_id: z.string().trim().nullable().optional().default(null),
  applied_split_mode: z.enum(['standard', 'area', 'farmer_only']).optional().default('standard'),
  applied_split_label: z.string().optional().default(''),
  shared_batch_id: z.string().optional().default(''),
  skip_approval_threshold: z.boolean().optional().default(false)
});

export type CreateExpenseInput = z.infer<typeof createExpenseInputSchema>;

export const updateExpenseInputSchema = createExpenseInputSchema.partial().extend({
  expected_updated_at: z.string().trim().min(1).optional(),
  force_overwrite: z.boolean().optional(),
  conflict_loser_snapshot: z.record(z.unknown()).optional()
});
export type UpdateExpenseInput = z.infer<typeof updateExpenseInputSchema>;

export const conflictResolveInputSchema = z.object({
  resolution: z.enum(['keep_server', 'keep_mine']),
  loser_payload: z.record(z.unknown()).optional(),
  expected_updated_at: z.string().trim().optional(),
  note: z.string().trim().max(500).optional()
});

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
    .sort({ effective_from: -1, version: -1 })
    .session(session)
    .lean();

  if (rule) {
    return {
      rule_id: rule._id.toString(),
      version: rule.version ?? 1,
      bearer: rule.bearer as SplitBearer,
      farmer_pct: rule.farmer_pct,
      partner_pct: rule.partner_pct,
      effective_from: rule.effective_from
    };
  }

  return {
    rule_id: null,
    version: 0,
    bearer: categoryFallback.default_bearer as SplitBearer,
    farmer_pct: categoryFallback.default_farmer_pct,
    partner_pct: categoryFallback.default_partner_pct,
    effective_from: date
  };
}

export async function findDuplicateExpenseMatches(params: {
  farmId: string;
  cycleId: string;
  categoryId: string;
  amountPaise: number;
  expenseDate: Date;
  excludeId?: string;
  session?: ClientSession | null;
}) {
  if (
    !mongoose.Types.ObjectId.isValid(params.cycleId) ||
    !mongoose.Types.ObjectId.isValid(params.categoryId) ||
    !Number.isInteger(params.amountPaise) ||
    params.amountPaise <= 0
  ) {
    return [];
  }

  const dayStart = new Date(
    Date.UTC(
      params.expenseDate.getUTCFullYear(),
      params.expenseDate.getUTCMonth(),
      params.expenseDate.getUTCDate()
    )
  );
  const dayEnd = new Date(dayStart.getTime() + 86_399_999);

  const filter: Record<string, unknown> = {
    farm_id: params.farmId,
    cycle_id: params.cycleId,
    category_id: params.categoryId,
    amount_paise: params.amountPaise,
    expense_date: { $gte: dayStart, $lte: dayEnd },
    status: { $in: ['draft', 'pending', 'posted'] },
    is_reversal: { $ne: true }
  };
  if (params.excludeId && mongoose.Types.ObjectId.isValid(params.excludeId)) {
    filter._id = { $ne: params.excludeId };
  }

  let q = Expense.find(filter)
    .select('_id expense_date amount_paise description status created_at')
    .sort({ created_at: -1 })
    .limit(5)
    .lean();
  if (params.session) q = q.session(params.session);
  const docs = await q;
  return docs.map((d) => ({
    id: d._id.toString(),
    expense_date: d.expense_date,
    amount_paise: d.amount_paise,
    description: d.description ?? '',
    status: d.status
  }));
}

async function createExpenseInsideSession(
  body: Omit<CreateExpenseInput, 'bill_photo_key'> & { bill_photo_key?: string },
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
    .select('owner_user_id settings.orchard_year_start_month settings.expense_approval_threshold_paise')
    .session(session)
    .lean();
  const farmerUserId = farm?.owner_user_id?.toString() ?? actor.userId;
  const startMonth = farm?.settings?.orchard_year_start_month ?? 4;
  const thresholdPaise = farm?.settings?.expense_approval_threshold_paise ?? 1_000_000;

  const expenseDate = parseDateInput(body.expense_date);
  await assertDateNotPeriodLocked(actor.farmId, expenseDate, session);

  const duplicateMatches = await findDuplicateExpenseMatches({
    farmId: actor.farmId,
    cycleId: cycle._id.toString(),
    categoryId: category._id.toString(),
    amountPaise: body.amount_paise,
    expenseDate,
    session
  });

  const cropYear = resolveCropYear(expenseDate, startMonth);
  const isLabour = Boolean(category.is_labour || category.group === 'labour');
  const linkedAttendanceIds = isLabour
    ? body.attendance_ids.filter((aid) => mongoose.Types.ObjectId.isValid(aid))
    : [];

  const partnerships = cycle.has_partnership
    ? await Partnership.find({
        farm_id: actor.farmId,
        cycle_id: cycle._id,
        status: { $in: ['draft', 'active'] }
      })
        .sort({ created_at: 1 })
        .session(session)
        .lean()
    : [];

  const needsSecondConfirmation =
    !body.skip_approval_threshold &&
    body.status !== 'draft' &&
    body.source !== 'attendance' &&
    thresholdPaise > 0 &&
    body.amount_paise > thresholdPaise &&
    partnerships.length > 0;

  const finalStatus = needsSecondConfirmation ? 'pending' : body.status;
  const pendingConfirmerRole: '' | 'owner' | 'partner' = needsSecondConfirmation
    ? actor.role === 'partner'
      ? 'owner'
      : 'partner'
    : '';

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
    bill_photo_key: body.bill_photo_key ?? '',
    expense_date: expenseDate,
    crop_year: cropYear,
    is_labour: isLabour,
    attendance_ids: linkedAttendanceIds,
    source: body.source,
    replaces_expense_id: body.replaces_expense_id ?? null,
    applied_split_mode: body.applied_split_mode ?? 'standard',
    applied_split_label: body.applied_split_label ?? '',
    shared_batch_id: body.shared_batch_id ?? '',
    ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
    created_by: actor.userId,
    status: finalStatus,
    requires_second_confirmation: needsSecondConfirmation,
    pending_confirmer_role: pendingConfirmerRole
  });

  let primaryRuleId: string | null = null;
  let primaryRuleVersion = 0;
  let primarySplitLabel = body.applied_split_label?.trim() || '';

  const allocationsToCreate: Array<{
    farm_id: string;
    expense_id: mongoose.Types.ObjectId;
    party_type: 'farmer' | 'partner';
    party_user_id: string;
    share_pct: number;
    amount_paise: number;
    rule_snapshot: {
      rule_id: mongoose.Types.ObjectId | null;
      version: number;
      farmer_pct: number;
      partner_pct: number;
      effective_from: Date;
    };
  }> = [];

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
      if (!primaryRuleId && rule.rule_id) {
        primaryRuleId = rule.rule_id;
        primaryRuleVersion = rule.version ?? 1;
      }
      if (!primarySplitLabel) {
        primarySplitLabel =
          rule.rule_id && (rule.version ?? 0) > 0
            ? `Split Rule v${rule.version ?? 1} (${rule.farmer_pct}/${rule.partner_pct})`
            : `Category Default (${rule.farmer_pct}/${rule.partner_pct})`;
      }

      const split = splitAmount(body.amount_paise, rule);
      totalPartnerPaise += split.partnerPaise;
      totalPartnerPct += rule.partner_pct;

      const ruleObjId =
        rule.rule_id && mongoose.Types.ObjectId.isValid(rule.rule_id)
          ? new mongoose.Types.ObjectId(rule.rule_id)
          : null;

      allocationsToCreate.push({
        farm_id: actor.farmId,
        expense_id: expense._id,
        party_type: 'partner',
        party_user_id: partnership.partner_user_id.toString(),
        share_pct: rule.partner_pct,
        amount_paise: split.partnerPaise,
        rule_snapshot: {
          rule_id: ruleObjId,
          version: rule.version ?? 0,
          farmer_pct: rule.farmer_pct,
          partner_pct: rule.partner_pct,
          effective_from: rule.effective_from
        }
      });

      if (finalStatus === 'posted') {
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
    }

    const farmerSharePct = Math.max(0, 100 - totalPartnerPct);
    const farmerAmountPaise = Math.max(0, body.amount_paise - totalPartnerPaise);
    const primaryRuleObjId =
      primaryRuleId && mongoose.Types.ObjectId.isValid(primaryRuleId)
        ? new mongoose.Types.ObjectId(primaryRuleId)
        : null;

    allocationsToCreate.unshift({
      farm_id: actor.farmId,
      expense_id: expense._id,
      party_type: 'farmer',
      party_user_id: farmerUserId,
      share_pct: farmerSharePct,
      amount_paise: farmerAmountPaise,
      rule_snapshot: {
        rule_id: primaryRuleObjId,
        version: primaryRuleVersion,
        farmer_pct: farmerSharePct,
        partner_pct: totalPartnerPct,
        effective_from: primaryEffectiveFrom
      }
    });
  } else {
    if (!primarySplitLabel) {
      primarySplitLabel =
        body.applied_split_mode === 'area' ? 'Area Split (100%)' : 'Farmer Only (100%)';
    }
    allocationsToCreate.push({
      farm_id: actor.farmId,
      expense_id: expense._id,
      party_type: 'farmer',
      party_user_id: farmerUserId,
      share_pct: 100,
      amount_paise: body.amount_paise,
      rule_snapshot: {
        rule_id: null,
        version: 0,
        farmer_pct: 100,
        partner_pct: 0,
        effective_from: cycle.planting_date
      }
    });
  }

  expense.set('applied_split_rule_id', primaryRuleId ? new mongoose.Types.ObjectId(primaryRuleId) : null);
  expense.applied_split_rule_version = primaryRuleVersion;
  expense.applied_split_label = primarySplitLabel;
  if (!cycle.has_partnership && body.applied_split_mode === 'standard') {
    expense.applied_split_mode = 'farmer_only';
  }
  await expense.save({ session });

  const createdAllocs = await ExpenseAllocation.create(allocationsToCreate, {
    session,
    ordered: true
  });

  const duplicateWarning =
    duplicateMatches.length > 0
      ? {
          count: duplicateMatches.length,
          existing_id: duplicateMatches[0]!.id,
          message: `Possible duplicate: ${duplicateMatches.length} matching ${category.name} expense(s) of ${formatRupeesFromPaise(body.amount_paise)} on ${expenseDate.toISOString().slice(0, 10)} already exist in this cycle.`
        }
      : null;

  return {
    created: true,
    pending_confirmer_user_ids: needsSecondConfirmation
      ? pendingConfirmerRole === 'owner'
        ? [farmerUserId]
        : partnerships.map((p) => p.partner_user_id.toString())
      : [],
    duplicate_warning: duplicateWarning,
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
  const storedPhoto = await normalizeStoredPhotoUpload(parsed.bill_photo_url, {
    rawKey: parsed.bill_photo_key,
    kind: 'bill',
    farmId: actor.farmId,
    requestOrigin: actor.requestOrigin
  });
  const body = {
    ...parsed,
    bill_photo_url: storedPhoto.url,
    bill_photo_key: storedPhoto.key
  };

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const result = await createExpenseInsideSession(body, actor, session);
    await session.commitTransaction();

    if (result.created) {
      await recordAudit({
        farmId: actor.farmId,
        userId: actor.userId,
        action:
          result.expense.status === 'pending'
            ? 'CREATE_PENDING_EXPENSE'
            : 'CREATE_EXPENSE',
        entity: 'expenses',
        entityId: result.expense.id,
        after: result.expense,
        source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
        ip: actor.ip,
        userAgent: actor.userAgent
      });
      await recordPushInteraction(actor.userId).catch(() => undefined);

      if (
        result.expense.status === 'pending' &&
        'pending_confirmer_user_ids' in result &&
        Array.isArray(result.pending_confirmer_user_ids)
      ) {
        for (const targetUid of result.pending_confirmer_user_ids) {
          if (targetUid === actor.userId) continue;
          await notify(targetUid, {
            farmId: actor.farmId,
            type: 'expense_confirmation_required',
            title: 'High-value expense needs confirmation',
            body: `An expense of ${formatRupeesFromPaise(result.expense.amount_paise)} is pending your confirmation before it posts to balances.`,
            link: `/cycles/${result.expense.cycle_id}`
          });
        }
      }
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
  let patch: UpdateExpenseInput = parsedPatch;
  if (parsedPatch.bill_photo_url !== undefined) {
    const storedPhoto = await normalizeStoredPhotoUpload(parsedPatch.bill_photo_url, {
      rawKey: parsedPatch.bill_photo_key,
      kind: 'bill',
      farmId: actor.farmId,
      requestOrigin: actor.requestOrigin
    });
    patch = {
      ...parsedPatch,
      bill_photo_url: storedPhoto.url,
      bill_photo_key: storedPhoto.key
    };
  }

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
    if (existing.status === 'reversed') {
      throw new AppError(409, 'ALREADY_REVERSED', 'Cannot modify a reversed expense');
    }

    const actualUpdatedAtIso = existing.updated_at ? new Date(existing.updated_at).toISOString() : '';
    if (patch.expected_updated_at && !patch.force_overwrite) {
      const parsedExpected = new Date(patch.expected_updated_at);
      const expectedIso = Number.isNaN(parsedExpected.getTime())
        ? patch.expected_updated_at
        : parsedExpected.toISOString();
      if (actualUpdatedAtIso && expectedIso !== actualUpdatedAtIso) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'This expense was edited on another device. Choose which version to keep.',
          {
            server_record: JSON.stringify({ ...existing.toObject(), id: existing._id.toString() }),
            expected_updated_at: patch.expected_updated_at,
            actual_updated_at: actualUpdatedAtIso
          }
        );
      }
    }

    if (existing.status === 'posted') {
      throw new AppError(
        409,
        'POSTED_ENTRY_IMMUTABLE',
        'Posted expenses cannot be edited. Create a reversal entry instead.'
      );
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
        bill_photo_key: patch.bill_photo_key ?? existing.bill_photo_key ?? '',
        expense_date:
          patch.expense_date ?? existing.expense_date.toISOString().slice(0, 10),
        attendance_ids:
          patch.attendance_ids ?? existing.attendance_ids.map((aid) => aid.toString()),
        source: (patch.source ?? existing.source) as 'manual' | 'attendance' | 'import',
        status: (patch.status ?? existing.status) as 'draft' | 'pending' | 'posted',
        replaces_expense_id: existing._id.toString(),
        applied_split_mode: (existing.applied_split_mode ?? 'standard') as
          | 'standard'
          | 'area'
          | 'farmer_only',
        applied_split_label: existing.applied_split_label ?? '',
        shared_batch_id: existing.shared_batch_id ?? '',
        skip_approval_threshold: true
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
    if (patch.bill_photo_key !== undefined) existing.bill_photo_key = patch.bill_photo_key;
    if (patch.payment_ref !== undefined) existing.payment_ref = patch.payment_ref;
    if (patch.paid_from !== undefined) existing.paid_from = patch.paid_from;
    if (patch.quantity !== undefined) existing.quantity = patch.quantity;
    if (patch.unit !== undefined) existing.unit = patch.unit;
    if (patch.rate_paise !== undefined) existing.rate_paise = patch.rate_paise;

    await existing.save({ session });
    await session.commitTransaction();

    const updatedObj = { ...existing.toObject(), id: existing._id.toString() };

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: patch.force_overwrite ? 'OFFLINE_CONFLICT_RESOLVED' : 'UPDATE_EXPENSE',
      entity: 'expenses',
      entityId: existing._id.toString(),
      before,
      after: patch.force_overwrite
        ? {
            winner: 'client_overwrite',
            winning_record: updatedObj,
            loser: patch.conflict_loser_snapshot ?? before
          }
        : updatedObj,
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return updatedObj;
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function resolveExpenseConflict(
  id: string,
  rawBody: unknown,
  actor: ServiceActor
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  const input = conflictResolveInputSchema.parse(rawBody ?? {});
  const existing = await Expense.findOne({ _id: id, farm_id: actor.farmId }).lean();
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }

  const serverSnapshot = { ...existing, id: existing._id.toString() };
  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'OFFLINE_CONFLICT_RESOLVED',
    entity: 'expenses',
    entityId: id,
    before: input.resolution === 'keep_mine' ? serverSnapshot : input.loser_payload ?? null,
    after: {
      winner: input.resolution,
      expected_updated_at: input.expected_updated_at ?? null,
      note: input.note ?? '',
      winning_record: input.resolution === 'keep_server' ? serverSnapshot : null,
      loser: input.loser_payload ?? (input.resolution === 'keep_mine' ? serverSnapshot : null)
    },
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return {
    resolved: true,
    resolution: input.resolution,
    expense: serverSnapshot
  };
}

function normalizeTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function reverseExpense(
  id: string,
  reason: string,
  actor: ServiceActor,
  options: { reversal_date?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Reversal reason is required', {
      reason: 'Reversal reason is required'
    });
  }

  const reversalDate = options.reversal_date
    ? parseDateInput(options.reversal_date)
    : normalizeTodayUtc();

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const original = await Expense.findOne({ _id: id, farm_id: actor.farmId }).session(session);
    if (!original) {
      throw new AppError(404, 'NOT_FOUND', 'Expense not found');
    }
    if (original.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot reverse a voided expense');
    }
    if (original.status === 'pending' || original.status === 'draft') {
      throw new AppError(409, 'NOT_POSTED', 'Only posted expenses can be reversed');
    }
    if (original.status === 'reversed' || original.is_reversal || original.reversed_by_id) {
      throw new AppError(409, 'ALREADY_REVERSED', 'Expense has already been reversed');
    }

    const cycle = await CropCycle.findOne({ _id: original.cycle_id, farm_id: actor.farmId })
      .select('status')
      .session(session)
      .lean();
    if (cycle?.status === 'settled') {
      throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only');
    }

    await assertDateNotPeriodLocked(actor.farmId, reversalDate, session);

    const farm = await Farm.findById(actor.farmId)
      .select('settings.orchard_year_start_month')
      .session(session)
      .lean();
    const cropYear = resolveCropYear(reversalDate, farm?.settings?.orchard_year_start_month ?? 4);

    const reversalExpense = new Expense({
      farm_id: original.farm_id,
      cycle_id: original.cycle_id,
      plot_id: original.plot_id,
      category_id: original.category_id,
      description: original.description
        ? `Reversal: ${original.description} (${cleanReason})`
        : `Reversal (${cleanReason})`,
      amount_paise: -original.amount_paise,
      quantity: original.quantity ? -original.quantity : 0,
      unit: original.unit,
      rate_paise: original.rate_paise,
      vendor_name: original.vendor_name,
      paid_by_user_id: original.paid_by_user_id,
      paid_from: original.paid_from,
      payment_ref: original.payment_ref,
      bill_no: original.bill_no,
      bill_photo_url: '',
      expense_date: reversalDate,
      crop_year: cropYear,
      is_labour: original.is_labour,
      attendance_ids: [],
      source: original.source,
      applied_split_rule_id: original.applied_split_rule_id ?? null,
      applied_split_rule_version: original.applied_split_rule_version ?? 0,
      applied_split_mode: original.applied_split_mode ?? 'standard',
      applied_split_label: original.applied_split_label ?? '',
      shared_batch_id: original.shared_batch_id ?? '',
      created_by: actor.userId,
      status: 'posted',
      is_reversal: true,
      reversal_of: original._id,
      reversal_reason: cleanReason
    });
    await reversalExpense.save({ session });

    const originalAllocs = await ExpenseAllocation.find({
      farm_id: actor.farmId,
      expense_id: original._id
    })
      .session(session)
      .lean();

    if (originalAllocs.length > 0) {
      await ExpenseAllocation.create(
        originalAllocs.map((a) => ({
          farm_id: a.farm_id,
          expense_id: reversalExpense._id,
          party_type: a.party_type,
          party_user_id: a.party_user_id,
          share_pct: a.share_pct,
          amount_paise: -a.amount_paise,
          rule_snapshot: a.rule_snapshot
        })),
        { session, ordered: true }
      );
    }

    const originalLedgerLines = await PartnerLedger.find({
      farm_id: actor.farmId,
      ref_type: 'expense',
      ref_id: original._id,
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
        const revLines = buildReversalLines(lines, cleanReason, actor.userId).map((l) => ({
          ...l,
          entry_date: reversalDate
        }));
        await postLedgerLines(pid, revLines, session);
      }
    }

    if (original.attendance_ids && original.attendance_ids.length > 0) {
      await Attendance.updateMany(
        {
          _id: { $in: original.attendance_ids },
          farm_id: actor.farmId,
          status: { $ne: 'void' }
        },
        {
          $set: {
            status: 'void',
            void_reason: `Expense reversed: ${cleanReason}`,
            voided_by: actor.userId,
            voided_at: new Date()
          }
        },
        { session }
      );
    }

    const beforeOriginal = original.toObject();
    original.status = 'reversed';
    original.set('reversed_by_id', reversalExpense._id);
    original.reversed_at = new Date();
    original.reversal_reason = cleanReason;
    await original.save({ session });

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'REVERSE_EXPENSE',
      entity: 'expenses',
      entityId: original._id.toString(),
      before: beforeOriginal,
      after: {
        original_id: original._id.toString(),
        reversal_id: reversalExpense._id.toString(),
        amount_paise: reversalExpense.amount_paise,
        reason: cleanReason
      },
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return {
      original: { ...original.toObject(), id: original._id.toString() },
      reversal: { ...reversalExpense.toObject(), id: reversalExpense._id.toString() }
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function confirmPendingExpense(id: string, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const expense = await Expense.findOne({ _id: id, farm_id: actor.farmId }).session(session);
    if (!expense) {
      throw new AppError(404, 'NOT_FOUND', 'Expense not found');
    }
    if (expense.status !== 'pending') {
      throw new AppError(409, 'NOT_PENDING', 'Expense is not awaiting second confirmation');
    }
    if (expense.created_by && expense.created_by.toString() === actor.userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'A second confirmation must come from the other party, not the creator'
      );
    }

    const expectedRole = expense.pending_confirmer_role;
    if (expectedRole === 'partner' && actor.role !== 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'This expense requires confirmation from the cycle partner'
      );
    }
    if (expectedRole === 'owner' && actor.role !== 'owner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'This expense requires confirmation from the farm owner'
      );
    }

    const cycle = await CropCycle.findOne({ _id: expense.cycle_id, farm_id: actor.farmId })
      .session(session)
      .lean();
    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }
    if (cycle.status === 'settled') {
      throw new AppError(409, 'CYCLE_SETTLED', 'Cannot confirm expense on a settled cycle');
    }

    await assertDateNotPeriodLocked(actor.farmId, expense.expense_date, session);

    const category = await ExpenseCategory.findById(expense.category_id).session(session).lean();
    const partnerships = cycle.has_partnership
      ? await Partnership.find({
          farm_id: actor.farmId,
          cycle_id: cycle._id,
          status: { $in: ['draft', 'active'] }
        })
          .sort({ created_at: 1 })
          .session(session)
          .lean()
      : [];

    if (
      expectedRole === 'partner' &&
      !partnerships.some((p) => p.partner_user_id.toString() === actor.userId)
    ) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a partner on this crop cycle');
    }

    const allocations = await ExpenseAllocation.find({
      farm_id: actor.farmId,
      expense_id: expense._id,
      party_type: 'partner'
    })
      .session(session)
      .lean();

    const narrationLabel = expense.description?.trim()
      ? `${category?.name ?? 'Expense'} (${expense.description.trim()})`
      : category?.name ?? 'Expense';

    for (const partnership of partnerships) {
      const alloc = allocations.find(
        (a) => a.party_user_id.toString() === partnership.partner_user_id.toString()
      );
      const partnerSharePaise = alloc?.amount_paise ?? 0;
      const lines = buildExpenseLedgerLines({
        farmId: actor.farmId,
        partnershipId: partnership._id,
        partnerUserId: partnership.partner_user_id.toString(),
        paidByUserId: expense.paid_by_user_id.toString(),
        amountPaise: expense.amount_paise,
        partnerSharePaise,
        expenseId: expense._id,
        expenseDate: expense.expense_date,
        narrationLabel,
        createdBy: actor.userId
      });
      await postLedgerLines(partnership._id.toString(), lines, session);
    }

    const before = expense.toObject();
    expense.status = 'posted';
    expense.requires_second_confirmation = false;
    expense.pending_confirmer_role = '';
    expense.set('second_confirmed_by', actor.userId);
    expense.second_confirmed_at = new Date();
    await expense.save({ session });

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'CONFIRM_EXPENSE',
      entity: 'expenses',
      entityId: expense._id.toString(),
      before,
      after: expense.toObject(),
      source: actor.role === 'partner' ? 'partner' : 'farmer',
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    if (expense.created_by) {
      await notify(expense.created_by.toString(), {
        farmId: actor.farmId,
        type: 'expense_confirmed',
        title: 'Expense confirmed and posted',
        body: `Your expense of ${formatRupeesFromPaise(expense.amount_paise)} has been confirmed and posted to balances.`,
        link: `/cycles/${expense.cycle_id.toString()}`
      });
    }

    return { ...expense.toObject(), id: expense._id.toString() };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function rejectPendingExpense(id: string, reason: string, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  const cleanReason = reason.trim() || 'Rejected by second party';

  const expense = await Expense.findOne({ _id: id, farm_id: actor.farmId });
  if (!expense) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  if (expense.status !== 'pending') {
    throw new AppError(409, 'NOT_PENDING', 'Expense is not awaiting second confirmation');
  }
  if (expense.created_by && expense.created_by.toString() === actor.userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the other party may reject this pending expense');
  }

  const before = expense.toObject();
  expense.status = 'void';
  expense.rejected_reason = cleanReason;
  expense.void_reason = cleanReason;
  expense.set('voided_by', actor.userId);
  expense.voided_at = new Date();
  await expense.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'REJECT_EXPENSE',
    entity: 'expenses',
    entityId: expense._id.toString(),
    before,
    after: expense.toObject(),
    source: actor.role === 'partner' ? 'partner' : 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  if (expense.created_by) {
    await notify(expense.created_by.toString(), {
      farmId: actor.farmId,
      type: 'expense_rejected',
      title: 'Pending expense rejected',
      body: `Your pending expense of ${formatRupeesFromPaise(expense.amount_paise)} was rejected: "${cleanReason}"`,
      link: `/cycles/${expense.cycle_id.toString()}`
    });
  }

  return { ...expense.toObject(), id: expense._id.toString() };
}

export interface CsvImportPreviewRow {
  row_number: number;
  raw: {
    date: string;
    category: string;
    amount: string;
    paid_by: string;
    note: string;
  };
  valid: boolean;
  errors: string[];
  parsed?: {
    expense_date: string;
    category_id: string;
    category_name: string;
    amount_paise: number;
    paid_by_user_id: string;
    paid_by_name: string;
    description: string;
  };
}

export async function previewExpenseCsvImport(
  csvText: string,
  cycleId: string,
  actor: ServiceActor
) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  const [cycle, farm, categories, farmUsers] = await Promise.all([
    CropCycle.findOne({ _id: cycleId, farm_id: actor.farmId }).lean(),
    Farm.findById(actor.farmId).select('owner_user_id').lean(),
    ExpenseCategory.find({
      $or: [{ farm_id: null }, { farm_id: actor.farmId }],
      is_active: true
    })
      .sort({ sort_order: 1 })
      .lean(),
    User.find({
      farm_id: actor.farmId,
      is_active: true,
      role: { $in: ['owner', 'partner', 'manager'] }
    })
      .select('_id name phone role')
      .lean()
  ]);

  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot import expenses into a settled cycle');
  }

  const parsedCsv = parseExpenseImportCsv(csvText);
  if (parsedCsv.headerErrors.length > 0) {
    return {
      valid: false,
      header_errors: parsedCsv.headerErrors,
      total_rows: 0,
      valid_rows: 0,
      error_count: parsedCsv.headerErrors.length,
      total_paise: 0,
      rows: [] as CsvImportPreviewRow[]
    };
  }

  const catLookup = new Map<string, (typeof categories)[number]>();
  for (const cat of categories) {
    const names = [cat.name, cat.names?.en, cat.names?.mr, cat.names?.hi].filter(
      (n): n is string => Boolean(n && n.trim())
    );
    for (const n of names) {
      const key = n.trim().toLowerCase();
      if (!catLookup.has(key) || cat.farm_id !== null) {
        catLookup.set(key, cat);
      }
    }
  }

  const ownerUser =
    farmUsers.find((u) => u._id.toString() === farm?.owner_user_id?.toString()) ??
    farmUsers.find((u) => u.role === 'owner');
  const partnerUsers = farmUsers.filter((u) => u.role === 'partner');

  const resolvePayer = (rawPaidBy: string) => {
    const key = rawPaidBy.trim().toLowerCase();
    if (!key) return null;
    if ((key === 'farmer' || key === 'owner' || key === 'self') && ownerUser) {
      return ownerUser;
    }
    if (key === 'partner' && partnerUsers.length === 1) {
      return partnerUsers[0]!;
    }
    return (
      farmUsers.find(
        (u) => u.name.trim().toLowerCase() === key || u.phone.trim() === rawPaidBy.trim()
      ) ?? null
    );
  };

  const rows: CsvImportPreviewRow[] = [];
  let validCount = 0;
  let errorCount = 0;
  let totalPaise = 0;

  for (const rawRow of parsedCsv.rows) {
    const rowErrors: string[] = [];
    let parsedDateStr = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawRow.date)) {
      rowErrors.push(`Invalid date "${rawRow.date}" (expected YYYY-MM-DD)`);
    } else {
      try {
        const dt = parseDateInput(rawRow.date);
        parsedDateStr = dt.toISOString().slice(0, 10);
        try {
          await assertDateNotPeriodLocked(actor.farmId, dt);
        } catch (lockErr) {
          rowErrors.push(
            lockErr instanceof Error ? lockErr.message : 'Date falls inside a locked period'
          );
        }
      } catch {
        rowErrors.push(`Invalid calendar date "${rawRow.date}"`);
      }
    }

    const cat = catLookup.get(rawRow.category.trim().toLowerCase());
    if (!cat) {
      rowErrors.push(`Unknown category "${rawRow.category}"`);
    }

    const cleanAmountStr = rawRow.amount.replace(/[,\s₹]|Rs\.?/gi, '').trim();
    const numericAmount = Number(cleanAmountStr);
    const amountPaise = Number.isFinite(numericAmount) ? Math.round(numericAmount * 100) : 0;
    if (!cleanAmountStr || !Number.isFinite(numericAmount) || amountPaise <= 0) {
      rowErrors.push(`Invalid amount "${rawRow.amount}" (must be positive number)`);
    }

    const payer = resolvePayer(rawRow.paid_by);
    if (!payer) {
      rowErrors.push(`Unknown payer "${rawRow.paid_by}"`);
    }

    const rowValid = rowErrors.length === 0 && Boolean(cat) && Boolean(payer);
    if (rowValid && cat && payer) {
      validCount += 1;
      totalPaise += amountPaise;
      rows.push({
        row_number: rawRow.row_number,
        raw: {
          date: rawRow.date,
          category: rawRow.category,
          amount: rawRow.amount,
          paid_by: rawRow.paid_by,
          note: rawRow.note
        },
        valid: true,
        errors: [],
        parsed: {
          expense_date: parsedDateStr,
          category_id: cat._id.toString(),
          category_name: cat.name,
          amount_paise: amountPaise,
          paid_by_user_id: payer._id.toString(),
          paid_by_name: payer.name,
          description: rawRow.note
        }
      });
    } else {
      errorCount += 1;
      rows.push({
        row_number: rawRow.row_number,
        raw: {
          date: rawRow.date,
          category: rawRow.category,
          amount: rawRow.amount,
          paid_by: rawRow.paid_by,
          note: rawRow.note
        },
        valid: false,
        errors: rowErrors
      });
    }
  }

  return {
    valid: errorCount === 0 && validCount > 0,
    header_errors: [] as string[],
    total_rows: rows.length,
    valid_rows: validCount,
    error_count: errorCount,
    total_paise: totalPaise,
    rows
  };
}

export async function commitExpenseCsvImport(
  csvText: string,
  cycleId: string,
  actor: ServiceActor
) {
  const preview = await previewExpenseCsvImport(csvText, cycleId, actor);
  if (!preview.valid) {
    throw new AppError(
      400,
      'CSV_IMPORT_INVALID',
      `CSV import rejected: ${preview.header_errors[0] || `${preview.error_count} row(s) contain validation errors. Fix all errors and retry.`}`,
      {
        error_count: String(preview.error_count),
        errors: JSON.stringify(
          preview.rows
            .filter((r) => !r.valid)
            .map((r) => ({ row: r.row_number, errors: r.errors }))
        )
      }
    );
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const createdIds: string[] = [];
    const seenKeys = new Set<string>();
    let skippedDuplicates = 0;
    let importedTotalPaise = 0;

    for (const row of preview.rows) {
      if (!row.parsed) continue;
      const dedupeKey = [
        row.parsed.expense_date,
        row.parsed.category_id,
        row.parsed.amount_paise,
        row.parsed.paid_by_user_id,
        row.parsed.description.trim()
      ].join('|');
      if (seenKeys.has(dedupeKey)) {
        skippedDuplicates += 1;
        continue;
      }
      seenKeys.add(dedupeKey);

      const created = await createExpenseInsideSession(
        {
          cycle_id: cycleId,
          plot_id: null,
          category_id: row.parsed.category_id,
          description: row.parsed.description,
          amount_paise: row.parsed.amount_paise,
          quantity: 0,
          unit: '',
          rate_paise: 0,
          vendor_name: '',
          paid_by_user_id: row.parsed.paid_by_user_id,
          paid_from: 'cash',
          payment_ref: '',
          bill_no: '',
          bill_photo_url: '',
          expense_date: row.parsed.expense_date,
          attendance_ids: [],
          source: 'import',
          status: 'posted',
          replaces_expense_id: null,
          applied_split_mode: 'standard',
          applied_split_label: '',
          shared_batch_id: '',
          skip_approval_threshold: true
        },
        actor,
        session
      );
      createdIds.push(created.expense.id);
      importedTotalPaise += row.parsed.amount_paise;
    }

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'IMPORT_EXPENSES_CSV',
      entity: 'expenses',
      entityId: cycleId,
      after: {
        cycle_id: cycleId,
        imported_count: createdIds.length,
        skipped_duplicates: skippedDuplicates,
        total_paise: importedTotalPaise,
        expense_ids: createdIds
      },
      source: actor.source ?? 'farmer',
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return {
      imported_count: createdIds.length,
      skipped_duplicates: skippedDuplicates,
      total_paise: importedTotalPaise,
      expense_ids: createdIds
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function previewAreaSplitForFarm(
  farmId: string,
  input: {
    amount_paise: number;
    cycle_ids?: string[];
    custom_plots?: Array<{
      cycle_id?: string;
      plot_id?: string;
      plot_name: string;
      area: number;
      area_unit: AreaUnit;
    }>;
  }
) {
  if (input.custom_plots && input.custom_plots.length > 0) {
    return allocateAmountByArea(
      input.amount_paise,
      input.custom_plots.map((p, idx) => ({
        cycle_id: p.cycle_id ?? `custom-${idx}`,
        plot_id: p.plot_id ?? null,
        plot_name: p.plot_name,
        crop_name: p.plot_name,
        area: p.area,
        area_unit: p.area_unit
      }))
    );
  }

  const validCycleIds = (input.cycle_ids ?? []).filter((cid) =>
    mongoose.Types.ObjectId.isValid(cid)
  );
  if (validCycleIds.length === 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Select at least one crop cycle for area split');
  }

  const cycles = await CropCycle.find({
    _id: { $in: validCycleIds },
    farm_id: farmId
  })
    .populate('plot_id', 'name area area_unit')
    .lean();

  if (cycles.length !== validCycleIds.length) {
    throw new AppError(404, 'NOT_FOUND', 'One or more crop cycles were not found');
  }

  const items = cycles.map((c) => {
    const plotObj = c.plot_id as unknown as {
      _id?: mongoose.Types.ObjectId;
      name?: string;
      area?: number;
      area_unit?: AreaUnit;
    } | null;
    const areaVal = c.area > 0 ? c.area : Number(plotObj?.area ?? 0);
    const areaUnit: AreaUnit = plotObj?.area_unit ?? 'guntha';
    return {
      cycle_id: c._id.toString(),
      plot_id: plotObj?._id?.toString() ?? null,
      plot_name: plotObj?.name ?? c.crop_name,
      crop_name: c.crop_name,
      area: areaVal,
      area_unit: areaUnit
    };
  });

  return allocateAmountByArea(input.amount_paise, items);
}

export async function createSharedAreaExpenses(
  input: {
    client_uuid?: string;
    cycle_ids: string[];
    category_id: string;
    amount_paise: number;
    expense_date: string;
    paid_by_user_id: string;
    paid_from?: 'cash' | 'bank' | 'upi' | 'credit';
    description?: string;
    vendor_name?: string;
    bill_no?: string;
    payment_ref?: string;
  },
  actor: ServiceActor
) {
  const shares = await previewAreaSplitForFarm(actor.farmId, {
    amount_paise: input.amount_paise,
    cycle_ids: input.cycle_ids
  });

  const sharedBatchId = input.client_uuid?.trim() || crypto.randomUUID();
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const createdExpenses = [];

    for (let i = 0; i < shares.length; i += 1) {
      const share = shares[i]!;
      const label = `Area Split (${share.plot_name}: ${share.area} ${share.area_unit}, ${share.share_pct}%)`;
      const result = await createExpenseInsideSession(
        {
          client_uuid: `${sharedBatchId}:${share.cycle_id}:${i}`,
          cycle_id: share.cycle_id,
          plot_id: share.plot_id,
          category_id: input.category_id,
          description: input.description?.trim()
            ? `${input.description.trim()} [${label}]`
            : label,
          amount_paise: share.amount_paise,
          quantity: 0,
          unit: '',
          rate_paise: 0,
          vendor_name: input.vendor_name ?? '',
          paid_by_user_id: input.paid_by_user_id,
          paid_from: input.paid_from ?? 'cash',
          payment_ref: input.payment_ref ?? '',
          bill_no: input.bill_no ?? '',
          bill_photo_url: '',
          expense_date: input.expense_date,
          attendance_ids: [],
          source: 'manual',
          status: 'posted',
          replaces_expense_id: null,
          applied_split_mode: 'area',
          applied_split_label: label,
          shared_batch_id: sharedBatchId,
          skip_approval_threshold: false
        },
        actor,
        session
      );
      createdExpenses.push(result.expense);
    }

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'CREATE_SHARED_AREA_EXPENSES',
      entity: 'expenses',
      entityId: sharedBatchId,
      after: {
        shared_batch_id: sharedBatchId,
        total_paise: input.amount_paise,
        shares
      },
      source: actor.source ?? 'farmer',
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return {
      shared_batch_id: sharedBatchId,
      total_paise: input.amount_paise,
      shares,
      expenses: createdExpenses
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function getSharedPlotCount(farmId: string) {
  return Plot.countDocuments({ farm_id: farmId, is_active: { $ne: false } });
}

export async function attachExpensePhoto(
  id: string,
  input: { bill_photo_url?: string; bill_photo_key?: string },
  actor: ServiceActor
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  const stored = await normalizeStoredPhotoUpload(input.bill_photo_url, {
    rawKey: input.bill_photo_key,
    kind: 'bill',
    farmId: actor.farmId,
    requestOrigin: actor.requestOrigin
  });
  if (!stored.url) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Bill photo URL or data_url is required');
  }

  const expense = await Expense.findOne({ _id: id, farm_id: actor.farmId });
  if (!expense) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  if (expense.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Cannot attach photo to a voided expense');
  }
  const cycle = await CropCycle.findOne({ _id: expense.cycle_id, farm_id: actor.farmId })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only');
  }

  const before = expense.toObject();
  expense.bill_photo_url = stored.url;
  expense.bill_photo_key = stored.key;
  await expense.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'ATTACH_EXPENSE_PHOTO',
    entity: 'expenses',
    entityId: expense._id.toString(),
    before,
    after: { bill_photo_url: stored.url, bill_photo_key: stored.key },
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...expense.toObject(), id: expense._id.toString() };
}

export interface SerializedExpenseAnomaly {
  id: string;
  expense_id: string;
  cycle_id: string;
  direction: 'high' | 'low';
  reason: string;
  expected_range_paise: { min: number; max: number };
  actual_paise: number;
  closed_cycles_count: number;
  status: 'active' | 'dismissed';
  computed_at: Date;
}

export async function loadActiveAnomaliesByExpenseIds(
  expenseIds: mongoose.Types.ObjectId[],
  farmId?: string | null
): Promise<Map<string, SerializedExpenseAnomaly>> {
  if (expenseIds.length === 0) return new Map();

  const filter: Record<string, unknown> = {
    expense_id: { $in: expenseIds },
    status: 'active'
  };
  if (farmId) {
    filter.farm_id = farmId;
  }

  const rows = await ExpenseAnomaly.find(filter).lean();
  const map = new Map<string, SerializedExpenseAnomaly>();
  for (const row of rows) {
    map.set(row.expense_id.toString(), {
      id: row._id.toString(),
      expense_id: row.expense_id.toString(),
      cycle_id: row.cycle_id.toString(),
      direction: row.direction as 'high' | 'low',
      reason: row.reason,
      expected_range_paise: {
        min: row.expected_range_paise?.min ?? 0,
        max: row.expected_range_paise?.max ?? 0
      },
      actual_paise: row.actual_paise,
      closed_cycles_count: row.closed_cycles_count,
      status: row.status as 'active' | 'dismissed',
      computed_at: row.computed_at
    });
  }
  return map;
}

export async function dismissExpenseAnomaly(
  expenseId: string,
  reason: string,
  actor: ServiceActor
) {
  if (actor.role !== 'owner' && actor.role !== 'superadmin') {
    throw new AppError(403, 'FORBIDDEN', 'Only the farm owner can dismiss anomaly flags');
  }
  if (!mongoose.Types.ObjectId.isValid(expenseId)) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  const cleanReason = String(reason ?? '').trim();
  if (!cleanReason) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Dismissal reason is required');
  }

  const expense = await Expense.findOne({ _id: expenseId, farm_id: actor.farmId }).lean();
  if (!expense) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }

  const anomaly = await ExpenseAnomaly.findOne({
    farm_id: actor.farmId,
    expense_id: expense._id
  });
  if (!anomaly) {
    throw new AppError(404, 'NOT_FOUND', 'Anomaly flag not found for this expense');
  }
  if (anomaly.status === 'dismissed') {
    throw new AppError(409, 'ALREADY_DISMISSED', 'Anomaly flag has already been dismissed');
  }

  const before = anomaly.toObject();
  anomaly.status = 'dismissed';
  anomaly.dismissed_at = new Date();
  anomaly.dismissed_by = new mongoose.Types.ObjectId(actor.userId);
  anomaly.dismissal_reason = cleanReason;
  await anomaly.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'DISMISS_EXPENSE_ANOMALY',
    entity: 'expense_anomalies',
    entityId: anomaly._id.toString(),
    before,
    after: {
      expense_id: expense._id.toString(),
      status: 'dismissed',
      dismissed_by: actor.userId,
      dismissed_at: anomaly.dismissed_at,
      dismissal_reason: cleanReason
    },
    source: actor.source ?? 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return {
    ...anomaly.toObject(),
    id: anomaly._id.toString(),
    expense_id: anomaly.expense_id.toString(),
    cycle_id: anomaly.cycle_id.toString()
  };
}
