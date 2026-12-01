import type { Request } from 'express';
import type { FilterQuery, HydratedDocument, Model, Types } from 'mongoose';
import { getScope, scopedOne } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { recordAudit } from './auditService.js';

export interface VoidableFields {
  status?: string;
  is_active?: boolean;
  void_reason?: string;
  voided_by?: Types.ObjectId | string | null;
  voided_at?: Date | null;
}

export async function voidFinancialRecord<T extends VoidableFields>(
  model: Model<T>,
  entity: string,
  id: string,
  reason: string,
  req: Request
): Promise<HydratedDocument<T>> {
  const scope = getScope(req);
  const doc = await scopedOne(model, req, { _id: id } as FilterQuery<T>);
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', `${entity} record not found`);
  }
  if (doc.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', `${entity} record is already voided`);
  }

  const before = doc.toObject();
  doc.status = 'void';
  doc.void_reason = reason;
  doc.voided_by = scope.userId;
  doc.voided_at = new Date();
  await doc.save();

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: `VOID_${entity.toUpperCase()}`,
    entity,
    entityId: id,
    before,
    after: doc.toObject(),
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return doc;
}

export async function deactivateRecord<T extends VoidableFields>(
  model: Model<T>,
  entity: string,
  id: string,
  reason: string,
  req: Request
): Promise<HydratedDocument<T>> {
  const scope = getScope(req);
  const doc = await scopedOne(model, req, { _id: id } as FilterQuery<T>);
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', `${entity} record not found`);
  }
  if (doc.is_active === false) {
    throw new AppError(409, 'ALREADY_INACTIVE', `${entity} record is already deactivated`);
  }

  const before = doc.toObject();
  doc.is_active = false;
  doc.void_reason = reason;
  doc.voided_by = scope.userId;
  doc.voided_at = new Date();
  await doc.save();

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: `DEACTIVATE_${entity.toUpperCase()}`,
    entity,
    entityId: id,
    before,
    after: doc.toObject(),
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return doc;
}
