import mongoose from 'mongoose';
import { z } from 'zod';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import type { ServiceActor } from './expense.service.js';
import { notify } from './notification.service.js';
import { assertDateNotPeriodLocked } from './periodLock.service.js';
import { voidFinancialRecord } from './voidService.js';
import { getWorkerBalance } from './worker.service.js';
import type { Request } from 'express';

export const recordWorkerPaymentSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  worker_id: z.string().trim().min(1, 'Worker ID is required'),
  type: z.enum(['settlement', 'advance', 'bonus', 'deduction']),
  amount_paise: z.coerce
    .number()
    .int('Amount must be integer paise')
    .positive('Amount must be greater than zero'),
  mode: z.enum(['cash', 'upi', 'bank']).optional().default('cash'),
  payment_ref: z.string().optional().default(''),
  payment_date: z.string().optional(),
  covers_from: z.string().nullable().optional(),
  covers_to: z.string().nullable().optional(),
  paid_by_user_id: z.string().trim().optional(),
  notes: z.string().optional().default(''),
  status: z.enum(['draft', 'posted']).optional().default('posted')
});

export type RecordWorkerPaymentInput = z.infer<typeof recordWorkerPaymentSchema>;

export async function recordWorkerPayment(rawInput: unknown, actor: ServiceActor) {
  const body = recordWorkerPaymentSchema.parse(rawInput);

  if (body.client_uuid) {
    const existing = await WorkerPayment.findOne({
      farm_id: actor.farmId,
      client_uuid: body.client_uuid
    }).lean();
    if (existing) {
      return { created: false, payment: { ...existing, id: existing._id.toString() } };
    }
  }

  if (!mongoose.Types.ObjectId.isValid(body.worker_id)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid worker ID', {
      worker_id: 'Invalid worker ID'
    });
  }

  const [worker, farm] = await Promise.all([
    User.findOne({
      _id: body.worker_id,
      farm_id: actor.farmId,
      role: 'worker'
    }).lean(),
    Farm.findById(actor.farmId).select('settings').lean()
  ]);

  if (!worker) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found on this farm');
  }

  const balanceInfo = await getWorkerBalance(actor.farmId, worker._id.toString());
  const advanceLimit = farm?.settings?.labour_advance_limit_paise ?? 0;

  if (body.type === 'settlement') {
    const maxPayable = balanceInfo.balance_paise + advanceLimit;
    if (body.amount_paise > maxPayable) {
      throw new AppError(
        400,
        'ADVANCE_LIMIT_EXCEEDED',
        `Settlement amount (${body.amount_paise} paise) exceeds worker balance plus advance limit (${maxPayable} paise)`,
        {
          amount_paise: 'Exceeds worker balance plus advance limit'
        }
      );
    }
  } else if (body.type === 'advance' && advanceLimit > 0) {
    const maxPayable = balanceInfo.balance_paise + advanceLimit;
    if (body.amount_paise > maxPayable) {
      throw new AppError(
        400,
        'ADVANCE_LIMIT_EXCEEDED',
        `Advance exceeds configured farm advance limit (${maxPayable} paise)`,
        {
          amount_paise: 'Exceeds configured farm advance limit'
        }
      );
    }
  }

  const paymentDate = body.payment_date ? parseDateInput(body.payment_date) : new Date();
  await assertDateNotPeriodLocked(actor.farmId, paymentDate);

  const payment = await WorkerPayment.create({
    farm_id: actor.farmId,
    ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
    worker_id: worker._id,
    type: body.type,
    amount_paise: body.amount_paise,
    mode: body.mode,
    payment_ref: body.payment_ref,
    payment_date: paymentDate,
    covers_from: body.covers_from ? parseDateInput(body.covers_from) : null,
    covers_to: body.covers_to ? parseDateInput(body.covers_to) : null,
    paid_by_user_id: body.paid_by_user_id || actor.userId,
    notes: body.notes,
    status: body.status
  });

  const serialized = { ...payment.toObject(), id: payment._id.toString() };
  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'CREATE_WORKER_PAYMENT',
    entity: 'worker_payments',
    entityId: serialized.id,
    after: serialized,
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  const updatedBalance = await getWorkerBalance(actor.farmId, worker._id.toString());
  const rupeesPaid = Math.round(body.amount_paise / 100).toLocaleString('en-IN');
  await notify(worker._id.toString(), {
    farmId: actor.farmId,
    type: 'wage_payment_recorded',
    title: `Payment recorded (Rs ${rupeesPaid})`,
    body: `Rs ${rupeesPaid} (${body.type}, ${body.mode.toUpperCase()}) recorded on your account.`,
    link: '/worker/money'
  });

  return {
    created: true,
    payment: serialized,
    balance: updatedBalance
  };
}

export async function voidWorkerPayment(id: string, reason: string, req: Request) {
  const payment = await voidFinancialRecord(WorkerPayment, 'worker_payment', id, reason, req);
  return { ...payment.toObject(), id: payment._id.toString() };
}

export async function reverseWorkerPayment(
  id: string,
  reason: string,
  actor: ServiceActor,
  options: { reversal_date?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker payment record not found');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Reversal reason is required', {
      reason: 'Reversal reason is required'
    });
  }

  const now = new Date();
  const reversalDate = options.reversal_date
    ? parseDateInput(options.reversal_date)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const original = await WorkerPayment.findOne({ _id: id, farm_id: actor.farmId }).session(session);
    if (!original) {
      throw new AppError(404, 'NOT_FOUND', 'Worker payment record not found');
    }
    if (original.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot reverse a voided payment');
    }
    if (original.status === 'reversed' || original.is_reversal || original.reversed_by_id) {
      throw new AppError(409, 'ALREADY_REVERSED', 'Worker payment has already been reversed');
    }

    await assertDateNotPeriodLocked(actor.farmId, reversalDate, session);

    const reversalPayment = new WorkerPayment({
      farm_id: original.farm_id,
      worker_id: original.worker_id,
      type: original.type,
      amount_paise: -original.amount_paise,
      mode: original.mode,
      payment_ref: original.payment_ref,
      payment_date: reversalDate,
      covers_from: original.covers_from,
      covers_to: original.covers_to,
      paid_by_user_id: original.paid_by_user_id,
      notes: original.notes ? `Reversal: ${original.notes} (${cleanReason})` : `Reversal (${cleanReason})`,
      status: 'posted',
      is_reversal: true,
      reversal_of: original._id,
      reversal_reason: cleanReason
    });
    await reversalPayment.save({ session });

    const before = original.toObject();
    original.status = 'reversed';
    original.set('reversed_by_id', reversalPayment._id);
    original.reversed_at = new Date();
    original.reversal_reason = cleanReason;
    await original.save({ session });

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'REVERSE_WORKER_PAYMENT',
      entity: 'worker_payments',
      entityId: original._id.toString(),
      before,
      after: {
        original_id: original._id.toString(),
        reversal_id: reversalPayment._id.toString(),
        amount_paise: reversalPayment.amount_paise,
        reason: cleanReason
      },
      source: actor.source ?? 'farmer',
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    const balance = await getWorkerBalance(actor.farmId, original.worker_id.toString());
    return {
      original: { ...original.toObject(), id: original._id.toString() },
      reversal: { ...reversalPayment.toObject(), id: reversalPayment._id.toString() },
      balance
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}
