import type { Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Attendance from '../db/models/Attendance.js';
import ChangeRequest, { type ChangeRequestDoc } from '../db/models/ChangeRequest.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { getScope, scoped, scopedOne } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { notify } from './notification.service.js';
import {
  markAttendance,
  markAttendanceInputSchema,
  updateAttendanceEntry,
  updateAttendanceInputSchema,
  voidAttendanceEntry
} from './attendance.service.js';
import {
  createExpense,
  createExpenseInputSchema,
  updateExpense,
  updateExpenseInputSchema,
  voidExpense,
  type ServiceActor
} from './expense.service.js';
import {
  computeSaleTotals,
  createReceiptInputSchema,
  createSaleInputSchema,
  createSaleWithLedger,
  recordSaleReceipt,
  updateSaleInputSchema,
  updateSaleMetadata,
  voidSaleWithLedger
} from './sale.service.js';

export const REQUEST_ENTITY_TYPES = ['expense', 'sale', 'receipt', 'attendance'] as const;
export type RequestEntityType = (typeof REQUEST_ENTITY_TYPES)[number];

export const REQUEST_ACTIONS = ['create', 'update', 'void'] as const;
export type RequestAction = (typeof REQUEST_ACTIONS)[number];

export const REQUEST_EXPIRY_DAYS = 7;

const voidReasonSchema = z.object({
  reason: z.string().trim().min(1, 'Void reason is required')
});

export const createChangeRequestBodySchema = z.object({
  entity_type: z.enum(REQUEST_ENTITY_TYPES),
  entity_id: z.string().trim().nullable().optional().default(null),
  action: z.enum(REQUEST_ACTIONS),
  payload: z.record(z.string(), z.unknown())
});

interface ValidatedWriteContext {
  entityType: RequestEntityType;
  action: RequestAction;
  entityId: string | null;
  cycleId: string;
  normalizedPayload: Record<string, unknown>;
  partnership: {
    id: string;
    approval_required: boolean;
  } | null;
}

function asObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Request payload must be an object');
  }
  return input as Record<string, unknown>;
}

async function assertCycleMutableForFarm(cycleId: string, farmId: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  const cycle = await CropCycle.findOne({ _id: cycleId, farm_id: farmId })
    .select('_id status crop_name plot_id')
    .lean();
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'A settled cycle is read-only');
  }
  return cycle;
}

async function validateAndNormalizePartnerWrite(
  actor: ServiceActor,
  entityType: RequestEntityType,
  action: RequestAction,
  rawPayload: unknown,
  explicitEntityId?: string | null
): Promise<ValidatedWriteContext> {
  const payloadObj = asObject(rawPayload);
  const resolvedEntityId =
    explicitEntityId?.trim() ||
    (typeof payloadObj.entity_id === 'string' ? payloadObj.entity_id.trim() : '') ||
    (typeof payloadObj.id === 'string' ? payloadObj.id.trim() : '') ||
    null;

  let cycleId = '';
  let normalizedPayload: Record<string, unknown> = { ...payloadObj };
  let finalEntityId: string | null = resolvedEntityId;

  if (entityType === 'expense') {
    if (action === 'create') {
      const normalizedRaw = {
        ...payloadObj,
        paid_by_user_id: payloadObj.paid_by_user_id || actor.userId,
        expense_date: payloadObj.expense_date || new Date().toISOString().slice(0, 10)
      };
      const parsed = createExpenseInputSchema.parse(normalizedRaw);
      await assertCycleMutableForFarm(parsed.cycle_id, actor.farmId);
      if (!mongoose.Types.ObjectId.isValid(parsed.category_id)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid expense category', {
          category_id: 'Invalid expense category'
        });
      }
      const cat = await ExpenseCategory.findOne({
        _id: parsed.category_id,
        $or: [{ farm_id: null }, { farm_id: actor.farmId }]
      })
        .select('_id')
        .lean();
      if (!cat) {
        throw new AppError(404, 'NOT_FOUND', 'Expense category not found');
      }
      if (!mongoose.Types.ObjectId.isValid(parsed.paid_by_user_id)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid payer user ID', {
          paid_by_user_id: 'Invalid payer user ID'
        });
      }
      cycleId = parsed.cycle_id;
      normalizedPayload = { ...parsed, cycle_id: cycleId };
      finalEntityId = null;
    } else if (action === 'update') {
      if (!finalEntityId || !mongoose.Types.ObjectId.isValid(finalEntityId)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Valid expense ID is required');
      }
      const existing = await Expense.findOne({ _id: finalEntityId, farm_id: actor.farmId })
        .select('_id cycle_id status')
        .lean();
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Expense not found');
      if (existing.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Cannot modify a voided expense');
      }
      if (existing.status === 'reversed') {
        throw new AppError(409, 'ALREADY_REVERSED', 'Cannot modify a reversed expense');
      }
      if (existing.status === 'posted') {
        throw new AppError(
          409,
          'POSTED_ENTRY_IMMUTABLE',
          'Posted expenses cannot be edited. Create a reversal entry instead.'
        );
      }
      const parsedPatch = updateExpenseInputSchema.parse(payloadObj);
      cycleId = parsedPatch.cycle_id ?? existing.cycle_id.toString();
      await assertCycleMutableForFarm(cycleId, actor.farmId);
      normalizedPayload = { ...parsedPatch, cycle_id: cycleId };
    } else {
      if (!finalEntityId || !mongoose.Types.ObjectId.isValid(finalEntityId)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Valid expense ID is required');
      }
      const existing = await Expense.findOne({ _id: finalEntityId, farm_id: actor.farmId })
        .select('_id cycle_id status')
        .lean();
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Expense not found');
      if (existing.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Expense is already voided');
      }
      const parsedVoid = voidReasonSchema.parse(payloadObj);
      cycleId = existing.cycle_id.toString();
      await assertCycleMutableForFarm(cycleId, actor.farmId);
      normalizedPayload = { reason: parsedVoid.reason, cycle_id: cycleId };
    }
  } else if (entityType === 'sale') {
    if (action === 'create') {
      const parsed = createSaleInputSchema.parse(payloadObj);
      await assertCycleMutableForFarm(parsed.cycle_id, actor.farmId);
      computeSaleTotals(parsed.quantity, parsed.rate_paise, parsed.deductions);
      cycleId = parsed.cycle_id;
      normalizedPayload = { ...parsed, cycle_id: cycleId };
      finalEntityId = null;
    } else if (action === 'update') {
      if (!finalEntityId || !mongoose.Types.ObjectId.isValid(finalEntityId)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Valid sale ID is required');
      }
      const existing = await Sale.findOne({ _id: finalEntityId, farm_id: actor.farmId })
        .select('_id cycle_id status')
        .lean();
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
      if (existing.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Cannot modify a voided sale');
      }
      if (existing.status === 'reversed') {
        throw new AppError(409, 'ALREADY_REVERSED', 'Cannot modify a reversed sale');
      }
      if (existing.status === 'posted') {
        throw new AppError(
          409,
          'POSTED_ENTRY_IMMUTABLE',
          'Posted sales cannot be edited. Create a reversal entry instead.'
        );
      }
      const parsedPatch = updateSaleInputSchema.parse(payloadObj);
      cycleId = existing.cycle_id.toString();
      await assertCycleMutableForFarm(cycleId, actor.farmId);
      normalizedPayload = { ...parsedPatch, cycle_id: cycleId };
    } else {
      if (!finalEntityId || !mongoose.Types.ObjectId.isValid(finalEntityId)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Valid sale ID is required');
      }
      const existing = await Sale.findOne({ _id: finalEntityId, farm_id: actor.farmId })
        .select('_id cycle_id status')
        .lean();
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
      if (existing.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Sale record is already voided');
      }
      const parsedVoid = voidReasonSchema.parse(payloadObj);
      cycleId = existing.cycle_id.toString();
      await assertCycleMutableForFarm(cycleId, actor.farmId);
      normalizedPayload = { reason: parsedVoid.reason, cycle_id: cycleId };
    }
  } else if (entityType === 'receipt') {
    if (action !== 'create') {
      throw new AppError(400, 'VALIDATION_FAILED', 'Receipts only support create requests');
    }
    const saleId =
      finalEntityId ||
      (typeof payloadObj.sale_id === 'string' ? payloadObj.sale_id.trim() : '');
    if (!saleId || !mongoose.Types.ObjectId.isValid(saleId)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Valid sale ID is required', {
        sale_id: 'Valid sale ID is required'
      });
    }
    const sale = await Sale.findOne({ _id: saleId, farm_id: actor.farmId })
      .select('_id cycle_id net_paise status')
      .lean();
    if (!sale) throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
    if (sale.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot record receipt on a voided sale');
    }
    cycleId = sale.cycle_id.toString();
    await assertCycleMutableForFarm(cycleId, actor.farmId);

    const parsedReceipt = createReceiptInputSchema.parse(payloadObj);
    const postedReceipts = await Receipt.find({
      farm_id: actor.farmId,
      sale_id: sale._id,
      status: { $ne: 'void' }
    })
      .select('amount_paise')
      .lean();
    const receivedSoFar = postedReceipts.reduce((sum, r) => sum + r.amount_paise, 0);
    const outstanding = Math.max(0, sale.net_paise - receivedSoFar);
    if (parsedReceipt.amount_paise > outstanding) {
      throw new AppError(
        400,
        'RECEIPT_EXCEEDS_BALANCE',
        `Receipt amount (${parsedReceipt.amount_paise} paise) exceeds outstanding balance (${outstanding} paise)`,
        { amount_paise: 'Exceeds outstanding sale balance' }
      );
    }

    finalEntityId = saleId;
    normalizedPayload = { ...parsedReceipt, sale_id: saleId, cycle_id: cycleId };
  } else if (entityType === 'attendance') {
    if (action === 'create') {
      const parsed = markAttendanceInputSchema.parse(payloadObj);
      if (!mongoose.Types.ObjectId.isValid(parsed.worker_id)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid worker ID', {
          worker_id: 'Invalid ID'
        });
      }
      const worker = await User.findOne({
        _id: parsed.worker_id,
        farm_id: actor.farmId,
        role: 'worker',
        is_active: true
      })
        .select('_id name')
        .lean();
      if (!worker) {
        throw new AppError(404, 'NOT_FOUND', 'Active worker not found on this farm');
      }
      await assertCycleMutableForFarm(parsed.cycle_id, actor.farmId);
      const workDate = parseDateInput(parsed.work_date);
      const duplicate = await Attendance.findOne({
        worker_id: worker._id,
        work_date: workDate,
        cycle_id: parsed.cycle_id
      })
        .select('_id')
        .lean();
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_ATTENDANCE',
          `Attendance already marked for ${worker.name} on ${parsed.work_date} in this cycle`
        );
      }
      cycleId = parsed.cycle_id;
      normalizedPayload = { ...parsed, cycle_id: cycleId };
      finalEntityId = null;
    } else if (action === 'update') {
      if (!finalEntityId || !mongoose.Types.ObjectId.isValid(finalEntityId)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Valid attendance ID is required');
      }
      const existing = await Attendance.findOne({ _id: finalEntityId, farm_id: actor.farmId })
        .select('_id cycle_id status')
        .lean();
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
      if (existing.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Cannot modify a voided attendance record');
      }
      if (existing.status === 'approved') {
        throw new AppError(409, 'ALREADY_APPROVED', 'Approved attendance cannot be modified');
      }
      const parsedPatch = updateAttendanceInputSchema.parse(payloadObj);
      cycleId = parsedPatch.cycle_id ?? existing.cycle_id.toString();
      await assertCycleMutableForFarm(cycleId, actor.farmId);
      normalizedPayload = { ...parsedPatch, cycle_id: cycleId };
    } else {
      if (!finalEntityId || !mongoose.Types.ObjectId.isValid(finalEntityId)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Valid attendance ID is required');
      }
      const existing = await Attendance.findOne({ _id: finalEntityId, farm_id: actor.farmId })
        .select('_id cycle_id status')
        .lean();
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
      if (existing.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Attendance record is already voided');
      }
      const parsedVoid = voidReasonSchema.parse(payloadObj);
      cycleId = existing.cycle_id.toString();
      await assertCycleMutableForFarm(cycleId, actor.farmId);
      normalizedPayload = { reason: parsedVoid.reason, cycle_id: cycleId };
    }
  }

  let partnershipInfo: { id: string; approval_required: boolean } | null = null;
  if (actor.role === 'partner') {
    const partnership = await Partnership.findOne({
      farm_id: actor.farmId,
      cycle_id: cycleId,
      partner_user_id: actor.userId
    })
      .select('_id approval_required status')
      .lean();
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
    }
    partnershipInfo = {
      id: partnership._id.toString(),
      approval_required: Boolean(partnership.approval_required)
    };
  } else {
    const partnership = await Partnership.findOne({
      farm_id: actor.farmId,
      cycle_id: cycleId
    })
      .select('_id approval_required')
      .lean();
    if (partnership) {
      partnershipInfo = {
        id: partnership._id.toString(),
        approval_required: Boolean(partnership.approval_required)
      };
    }
  }

  return {
    entityType,
    action,
    entityId: finalEntityId,
    cycleId,
    normalizedPayload,
    partnership: partnershipInfo
  };
}

async function applyValidatedAction(
  entityType: RequestEntityType,
  action: RequestAction,
  payload: Record<string, unknown>,
  entityId: string | null,
  actor: ServiceActor
): Promise<{ appliedRecordId: string | null; result: unknown }> {
  if (entityType === 'expense') {
    if (action === 'create') {
      const res = await createExpense(payload, actor);
      return { appliedRecordId: res.expense.id, result: res.expense };
    }
    if (action === 'update') {
      if (!entityId) throw new AppError(400, 'VALIDATION_FAILED', 'Expense ID is required');
      const res = await updateExpense(entityId, payload, actor);
      return { appliedRecordId: res.id, result: res };
    }
    if (!entityId) throw new AppError(400, 'VALIDATION_FAILED', 'Expense ID is required');
    const reason = String(payload.reason ?? 'Voided by request');
    const res = await voidExpense(entityId, reason, actor);
    return { appliedRecordId: res.id, result: res };
  }

  if (entityType === 'sale') {
    if (action === 'create') {
      const res = await createSaleWithLedger(payload, actor);
      return { appliedRecordId: res.sale.id, result: res.sale };
    }
    if (action === 'update') {
      if (!entityId) throw new AppError(400, 'VALIDATION_FAILED', 'Sale ID is required');
      const res = await updateSaleMetadata(entityId, payload, actor);
      return { appliedRecordId: res.id, result: res };
    }
    if (!entityId) throw new AppError(400, 'VALIDATION_FAILED', 'Sale ID is required');
    const reason = String(payload.reason ?? 'Voided by request');
    const res = await voidSaleWithLedger(entityId, reason, actor);
    return { appliedRecordId: res.id, result: res };
  }

  if (entityType === 'receipt') {
    const saleId = entityId ?? String(payload.sale_id ?? '');
    if (!saleId) throw new AppError(400, 'VALIDATION_FAILED', 'Sale ID is required');
    const res = await recordSaleReceipt(saleId, payload, actor);
    return { appliedRecordId: res.receipt.id, result: res };
  }

  if (action === 'create') {
    const parsed = markAttendanceInputSchema.parse(payload);
    const res = await markAttendance(parsed, actor);
    return { appliedRecordId: res.row.id, result: res.row };
  }
  if (action === 'update') {
    if (!entityId) throw new AppError(400, 'VALIDATION_FAILED', 'Attendance ID is required');
    const res = await updateAttendanceEntry(entityId, payload, actor);
    return { appliedRecordId: res.id, result: res };
  }
  if (!entityId) throw new AppError(400, 'VALIDATION_FAILED', 'Attendance ID is required');
  const reason = String(payload.reason ?? 'Voided by request');
  const res = await voidAttendanceEntry(entityId, reason, actor);
  return { appliedRecordId: res.id, result: res };
}

async function resolveCycleIdForRequest(reqDoc: ChangeRequestDoc): Promise<string | null> {
  const payloadObj =
    reqDoc.payload && typeof reqDoc.payload === 'object'
      ? (reqDoc.payload as Record<string, unknown>)
      : null;
  if (payloadObj && typeof payloadObj.cycle_id === 'string' && payloadObj.cycle_id) {
    return payloadObj.cycle_id;
  }
  if (!reqDoc.entity_id) return null;

  if (reqDoc.entity_type === 'expense') {
    const doc = await Expense.findOne({ _id: reqDoc.entity_id, farm_id: reqDoc.farm_id })
      .select('cycle_id')
      .lean();
    return doc?.cycle_id ? doc.cycle_id.toString() : null;
  }
  if (reqDoc.entity_type === 'sale' || reqDoc.entity_type === 'receipt') {
    const doc = await Sale.findOne({ _id: reqDoc.entity_id, farm_id: reqDoc.farm_id })
      .select('cycle_id')
      .lean();
    return doc?.cycle_id ? doc.cycle_id.toString() : null;
  }
  if (reqDoc.entity_type === 'attendance') {
    const doc = await Attendance.findOne({ _id: reqDoc.entity_id, farm_id: reqDoc.farm_id })
      .select('cycle_id')
      .lean();
    return doc?.cycle_id ? doc.cycle_id.toString() : null;
  }
  return null;
}

function formatActionLabel(entityType: string, action: string): string {
  return `${entityType} ${action}`;
}

export async function createRequest(
  actor: ServiceActor,
  entityType: RequestEntityType,
  action: RequestAction,
  payload: unknown,
  entityId?: string | null
) {
  const ctx = await validateAndNormalizePartnerWrite(actor, entityType, action, payload, entityId);

  const reqDoc = await ChangeRequest.create({
    farm_id: actor.farmId,
    entity_type: ctx.entityType,
    entity_id: ctx.entityId,
    action: ctx.action,
    payload: ctx.normalizedPayload,
    requested_by: actor.userId,
    requested_at: new Date(),
    status: 'pending'
  });

  const [farm, requester] = await Promise.all([
    Farm.findById(actor.farmId).select('owner_user_id name').lean(),
    User.findById(actor.userId).select('name').lean()
  ]);

  if (farm?.owner_user_id && farm.owner_user_id.toString() !== actor.userId) {
    await notify(farm.owner_user_id.toString(), {
      farmId: actor.farmId,
      type: 'change_request_created',
      title: `New ${formatActionLabel(ctx.entityType, ctx.action)} request`,
      body: `${requester?.name ?? 'Partner'} requested ${formatActionLabel(ctx.entityType, ctx.action)} for approval.`,
      link: `/requests?id=${reqDoc._id.toString()}`
    });
  }

  const serialized = { ...reqDoc.toObject(), id: reqDoc._id.toString() };
  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'CREATE_CHANGE_REQUEST',
    entity: 'change_requests',
    entityId: serialized.id,
    after: serialized,
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return serialized;
}

export async function submitPartnerWrite(
  actor: ServiceActor,
  entityType: RequestEntityType,
  action: RequestAction,
  payload: unknown,
  entityId?: string | null
) {
  const ctx = await validateAndNormalizePartnerWrite(actor, entityType, action, payload, entityId);

  if (ctx.partnership && !ctx.partnership.approval_required) {
    const partnerActor: ServiceActor = {
      ...actor,
      source: 'partner'
    };
    const applied = await applyValidatedAction(
      ctx.entityType,
      ctx.action,
      ctx.normalizedPayload,
      ctx.entityId,
      partnerActor
    );
    return {
      mode: 'applied' as const,
      data: applied.result,
      request: null
    };
  }

  const request = await createRequest(actor, entityType, action, payload, entityId);
  return {
    mode: 'pending' as const,
    data: null,
    request
  };
}

export async function approve(id: string, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }

  const reqDoc = await ChangeRequest.findOne({ _id: id, farm_id: actor.farmId });
  if (!reqDoc) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }

  if (actor.role === 'partner' || reqDoc.requested_by.toString() === actor.userId) {
    throw new AppError(403, 'FORBIDDEN', 'A partner cannot approve their own change request');
  }
  if (actor.role !== 'owner' && actor.role !== 'superadmin') {
    throw new AppError(403, 'FORBIDDEN', 'Only the farm owner can approve change requests');
  }
  if (reqDoc.status !== 'pending') {
    throw new AppError(
      409,
      'INVALID_REQUEST_STATE',
      `Cannot approve a request with status "${reqDoc.status}"`
    );
  }

  const cycleId = await resolveCycleIdForRequest(reqDoc);
  if (cycleId) {
    const cycle = await CropCycle.findOne({ _id: cycleId, farm_id: actor.farmId })
      .select('status')
      .lean();
    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Associated crop cycle not found');
    }
    if (cycle.status === 'settled') {
      throw new AppError(
        409,
        'CYCLE_SETTLED',
        'Cannot approve a change request because its crop cycle has been settled'
      );
    }
  }

  const entityType = reqDoc.entity_type as RequestEntityType;
  const action = reqDoc.action as RequestAction;
  const payload =
    reqDoc.payload && typeof reqDoc.payload === 'object'
      ? (reqDoc.payload as Record<string, unknown>)
      : {};

  const applyActor: ServiceActor = {
    farmId: actor.farmId,
    userId: actor.userId,
    role: actor.role,
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  };

  const { appliedRecordId, result } = await applyValidatedAction(
    entityType,
    action,
    payload,
    reqDoc.entity_id ? reqDoc.entity_id.toString() : null,
    applyActor
  );

  const before = reqDoc.toObject();
  const now = new Date();
  reqDoc.status = 'approved';
  reqDoc.set('decided_by', actor.userId);
  reqDoc.decided_at = now;
  reqDoc.applied_at = now;
  if (!reqDoc.entity_id && appliedRecordId && mongoose.Types.ObjectId.isValid(appliedRecordId)) {
    reqDoc.set('entity_id', appliedRecordId);
  }
  await reqDoc.save();

  const serialized = { ...reqDoc.toObject(), id: reqDoc._id.toString() };

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'APPROVE_CHANGE_REQUEST',
    entity: 'change_requests',
    entityId: reqDoc._id.toString(),
    before,
    after: serialized,
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  await notify(reqDoc.requested_by.toString(), {
    farmId: actor.farmId,
    type: 'change_request_approved',
    title: `${formatActionLabel(reqDoc.entity_type, reqDoc.action)} approved`,
    body: 'Your requested change was approved and posted to the crop cycle.',
    link: `/requests?id=${reqDoc._id.toString()}`
  });

  return {
    request: serialized,
    applied_result: result
  };
}

export async function reject(id: string, actor: ServiceActor, note = '') {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }

  const reqDoc = await ChangeRequest.findOne({ _id: id, farm_id: actor.farmId });
  if (!reqDoc) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }

  if (actor.role === 'partner' || reqDoc.requested_by.toString() === actor.userId) {
    throw new AppError(403, 'FORBIDDEN', 'A partner cannot reject change requests');
  }
  if (actor.role !== 'owner' && actor.role !== 'superadmin') {
    throw new AppError(403, 'FORBIDDEN', 'Only the farm owner can reject change requests');
  }
  if (reqDoc.status !== 'pending') {
    throw new AppError(
      409,
      'INVALID_REQUEST_STATE',
      `Cannot reject a request with status "${reqDoc.status}"`
    );
  }

  const before = reqDoc.toObject();
  reqDoc.status = 'rejected';
  reqDoc.set('decided_by', actor.userId);
  reqDoc.decided_at = new Date();
  reqDoc.decision_note = note.trim();
  await reqDoc.save();

  const serialized = { ...reqDoc.toObject(), id: reqDoc._id.toString() };

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'REJECT_CHANGE_REQUEST',
    entity: 'change_requests',
    entityId: reqDoc._id.toString(),
    before,
    after: serialized,
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  await notify(reqDoc.requested_by.toString(), {
    farmId: actor.farmId,
    type: 'change_request_rejected',
    title: `${formatActionLabel(reqDoc.entity_type, reqDoc.action)} rejected`,
    body: note.trim()
      ? `Rejected: ${note.trim()}`
      : 'Your change request was declined by the farmer.',
    link: `/requests?id=${reqDoc._id.toString()}`
  });

  return serialized;
}

export async function withdraw(id: string, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }

  const reqDoc = await ChangeRequest.findOne({ _id: id, farm_id: actor.farmId });
  if (!reqDoc) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }
  if (reqDoc.requested_by.toString() !== actor.userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the requester can withdraw a change request');
  }
  if (reqDoc.status !== 'pending') {
    throw new AppError(
      409,
      'INVALID_REQUEST_STATE',
      `Cannot withdraw a request with status "${reqDoc.status}"`
    );
  }

  const before = reqDoc.toObject();
  reqDoc.status = 'withdrawn';
  reqDoc.set('decided_by', actor.userId);
  reqDoc.decided_at = new Date();
  await reqDoc.save();

  const serialized = { ...reqDoc.toObject(), id: reqDoc._id.toString() };

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'WITHDRAW_CHANGE_REQUEST',
    entity: 'change_requests',
    entityId: reqDoc._id.toString(),
    before,
    after: serialized,
    source: actor.role === 'partner' ? 'partner' : 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  const farm = await Farm.findById(actor.farmId).select('owner_user_id').lean();
  if (farm?.owner_user_id && farm.owner_user_id.toString() !== actor.userId) {
    await notify(farm.owner_user_id.toString(), {
      farmId: actor.farmId,
      type: 'change_request_withdrawn',
      title: `${formatActionLabel(reqDoc.entity_type, reqDoc.action)} withdrawn`,
      body: 'The partner withdrew their pending change request.',
      link: `/requests?id=${reqDoc._id.toString()}`
    });
  }

  return serialized;
}

export async function expireStaleRequests(now = new Date()) {
  const cutoff = new Date(now.getTime() - REQUEST_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  const stale = await ChangeRequest.find({
    status: 'pending',
    requested_at: { $lt: cutoff }
  });

  let expiredCount = 0;
  for (const reqDoc of stale) {
    const before = reqDoc.toObject();
    reqDoc.status = 'expired';
    reqDoc.decided_at = now;
    reqDoc.decision_note = 'Expired after 7 days without approval';
    await reqDoc.save();
    expiredCount += 1;

    await recordAudit({
      farmId: reqDoc.farm_id.toString(),
      userId: null,
      action: 'EXPIRE_CHANGE_REQUEST',
      entity: 'change_requests',
      entityId: reqDoc._id.toString(),
      before,
      after: reqDoc.toObject(),
      source: 'system'
    });

    await notify(reqDoc.requested_by.toString(), {
      farmId: reqDoc.farm_id.toString(),
      type: 'change_request_expired',
      title: `${formatActionLabel(reqDoc.entity_type, reqDoc.action)} expired`,
      body: 'Pending request expired after 7 days without a decision.',
      link: `/requests?id=${reqDoc._id.toString()}`
    });
  }

  return { expired_count: expiredCount };
}

async function enrichRequests(rows: Array<Record<string, unknown>>) {
  const userIds = new Set<string>();
  const cycleIds = new Set<string>();
  const categoryIds = new Set<string>();

  for (const r of rows) {
    if (r.requested_by) userIds.add(String(r.requested_by));
    if (r.decided_by) userIds.add(String(r.decided_by));
    const p = (r.payload ?? {}) as Record<string, unknown>;
    if (typeof p.cycle_id === 'string' && mongoose.Types.ObjectId.isValid(p.cycle_id)) {
      cycleIds.add(p.cycle_id);
    }
    if (typeof p.category_id === 'string' && mongoose.Types.ObjectId.isValid(p.category_id)) {
      categoryIds.add(p.category_id);
    }
  }

  const [users, cycles, categories] = await Promise.all([
    userIds.size > 0
      ? User.find({ _id: { $in: Array.from(userIds) } })
          .select('name phone role')
          .lean()
      : [],
    cycleIds.size > 0
      ? CropCycle.find({ _id: { $in: Array.from(cycleIds) } })
          .select('crop_name season_label status')
          .lean()
      : [],
    categoryIds.size > 0
      ? ExpenseCategory.find({ _id: { $in: Array.from(categoryIds) } })
          .select('name local_name')
          .lean()
      : []
  ]);

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));
  const cycleMap = new Map(cycles.map((c) => [c._id.toString(), c]));
  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));

  return rows.map((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const reqUser = r.requested_by ? userMap.get(String(r.requested_by)) : undefined;
    const decUser = r.decided_by ? userMap.get(String(r.decided_by)) : undefined;
    const cid = typeof p.cycle_id === 'string' ? p.cycle_id : null;
    const cycle = cid ? cycleMap.get(cid) : undefined;
    const catId = typeof p.category_id === 'string' ? p.category_id : null;
    const cat = catId ? catMap.get(catId) : undefined;

    return {
      ...r,
      id: String(r._id),
      cycle_id: cid,
      crop_name: cycle?.crop_name ?? null,
      season_label: cycle?.season_label ?? null,
      cycle_status: cycle?.status ?? null,
      category_name: cat?.name ?? null,
      category_local_name: cat?.local_name ?? null,
      requester_name: reqUser?.name ?? null,
      requester_phone: reqUser?.phone ?? null,
      decider_name: decUser?.name ?? null
    };
  });
}

export async function listRequests(req: Request) {
  const scope = getScope(req);
  const { page, limit, skip } = parsePagination(req);

  const filter: Record<string, unknown> = {};
  if (scope.role === 'partner') {
    filter.requested_by = scope.userId;
  }

  const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  if (rawStatus && rawStatus !== 'all') {
    filter.status = rawStatus;
  }

  const rawEntity =
    typeof req.query.entity === 'string'
      ? req.query.entity.trim()
      : typeof req.query.entity_type === 'string'
        ? req.query.entity_type.trim()
        : '';
  if (rawEntity) {
    filter.entity_type = rawEntity;
  }

  const rawCycle =
    typeof req.query.cycle === 'string'
      ? req.query.cycle.trim()
      : typeof req.query.cycle_id === 'string'
        ? req.query.cycle_id.trim()
        : '';
  if (rawCycle) {
    filter['payload.cycle_id'] = rawCycle;
  }

  const baseQuery = scoped(ChangeRequest, req).find(filter);
  const [rows, total] = await Promise.all([
    baseQuery.clone().sort({ requested_at: -1, created_at: -1 }).skip(skip).limit(limit).lean(),
    baseQuery.clone().countDocuments()
  ]);

  const enriched = await enrichRequests(rows as unknown as Array<Record<string, unknown>>);
  return {
    items: enriched,
    meta: buildMeta(page, limit, total)
  };
}

export async function getRequestById(req: Request, id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }
  const scope = getScope(req);
  const filter: Record<string, unknown> = { _id: id };
  if (scope.role === 'partner') {
    filter.requested_by = scope.userId;
  }
  const doc = await scopedOne(ChangeRequest, req, filter).lean();
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Change request not found');
  }
  const [enriched] = await enrichRequests([doc as unknown as Record<string, unknown>]);
  return enriched;
}
