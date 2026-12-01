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

  const payment = await WorkerPayment.create({
    farm_id: actor.farmId,
    ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
    worker_id: worker._id,
    type: body.type,
    amount_paise: body.amount_paise,
    mode: body.mode,
    payment_ref: body.payment_ref,
    payment_date: body.payment_date ? parseDateInput(body.payment_date) : new Date(),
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
