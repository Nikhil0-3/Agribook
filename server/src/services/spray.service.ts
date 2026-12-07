import mongoose from 'mongoose';
import { z } from 'zod';
import CropCycle from '../db/models/CropCycle.js';
import SprayLog from '../db/models/SprayLog.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import type { ServiceActor } from './expense.service.js';
import { normalizeStoredPhotoUrl } from './storage.service.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function utcTodayMidnight(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Pure helper computing safe_harvest_date = applied_on (00:00 UTC) + phi_days days.
 */
export function computeSafeHarvestDate(appliedOn: Date | string, phiDays: number): Date {
  const base =
    typeof appliedOn === 'string'
      ? parseDateInput(appliedOn)
      : new Date(
          Date.UTC(
            appliedOn.getUTCFullYear(),
            appliedOn.getUTCMonth(),
            appliedOn.getUTCDate(),
            0,
            0,
            0,
            0
          )
        );
  const safeDays = Math.max(0, Math.round(phiDays));
  return new Date(base.getTime() + safeDays * MS_PER_DAY);
}

/**
 * Pure helper returning positive days remaining until safeHarvestDate from todayMidnight (0 when safe).
 */
export function computePhiCountdownDays(
  safeHarvestDate: Date,
  asOfDate = utcTodayMidnight()
): number {
  const asOfMid = utcTodayMidnight(asOfDate);
  const diff = safeHarvestDate.getTime() - asOfMid.getTime();
  if (diff <= 0) return 0;
  return Math.ceil(diff / MS_PER_DAY);
}

export const createSprayInputSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  cycle_id: z.string().trim().min(1, 'Cycle ID is required'),
  plot_id: z.string().trim().nullable().optional(),
  applied_on: z.string().trim().min(1, 'Applied date is required'),
  chemical_name: z.string().trim().min(1, 'Chemical name is required'),
  dose: z.coerce.number().nonnegative().optional().default(0),
  dose_unit: z.string().trim().optional().default('ml/L'),
  water_litres: z.coerce.number().nonnegative().optional().default(0),
  phi_days: z.coerce.number().int().min(0).max(365),
  applied_by: z.string().trim().optional().default(''),
  notes: z.string().optional().default(''),
  photo_url: z.string().optional().default('')
});

export const updateSprayInputSchema = createSprayInputSchema
  .omit({ client_uuid: true, cycle_id: true })
  .partial();

export type CreateSprayInput = z.infer<typeof createSprayInputSchema>;

export interface ActivePhiWindow {
  spray_id: string;
  chemical_name: string;
  applied_on: string;
  phi_days: number;
  safe_harvest_date: string;
  days_remaining: number;
}

export function serializeSprayLog(doc: Record<string, unknown>, asOfDate = utcTodayMidnight()) {
  const safeDate = new Date(doc.safe_harvest_date as Date | string);
  const appliedDate = new Date(doc.applied_on as Date | string);
  const isPosted = doc.status !== 'void';
  const daysRemaining = isPosted ? computePhiCountdownDays(safeDate, asOfDate) : 0;

  return {
    ...doc,
    id: String(doc._id),
    farm_id: String(doc.farm_id),
    cycle_id:
      doc.cycle_id && typeof doc.cycle_id === 'object' && '_id' in doc.cycle_id
        ? String((doc.cycle_id as { _id: unknown })._id)
        : String(doc.cycle_id),
    plot_id:
      doc.plot_id && typeof doc.plot_id === 'object' && '_id' in doc.plot_id
        ? String((doc.plot_id as { _id: unknown })._id)
        : doc.plot_id
          ? String(doc.plot_id)
          : null,
    applied_on: appliedDate.toISOString().slice(0, 10),
    safe_harvest_date: safeDate.toISOString().slice(0, 10),
    is_phi_active: isPosted && daysRemaining > 0,
    days_remaining: daysRemaining
  };
}

export async function getActivePhiWindowForCycle(
  farmId: string,
  cycleId: string,
  asOfDate = utcTodayMidnight()
): Promise<ActivePhiWindow | null> {
  if (!mongoose.Types.ObjectId.isValid(cycleId) || !mongoose.Types.ObjectId.isValid(farmId)) {
    return null;
  }
  const asOfMid = utcTodayMidnight(asOfDate);

  const blocking = await SprayLog.findOne({
    farm_id: farmId,
    cycle_id: cycleId,
    status: 'posted',
    safe_harvest_date: { $gt: asOfMid }
  })
    .sort({ safe_harvest_date: -1, applied_on: -1 })
    .lean();

  if (!blocking) return null;

  const daysRemaining = computePhiCountdownDays(blocking.safe_harvest_date, asOfMid);
  return {
    spray_id: blocking._id.toString(),
    chemical_name: blocking.chemical_name,
    applied_on: blocking.applied_on.toISOString().slice(0, 10),
    phi_days: blocking.phi_days,
    safe_harvest_date: blocking.safe_harvest_date.toISOString().slice(0, 10),
    days_remaining: daysRemaining
  };
}

export async function assertNoActivePhiWindow(
  farmId: string,
  cycleId: string,
  asOfDate = utcTodayMidnight(),
  options: { checkAppliedRangeOnly?: boolean } = {}
): Promise<void> {
  const active = await getActivePhiWindowForCycle(farmId, cycleId, asOfDate);
  if (!active) return;

  if (options.checkAppliedRangeOnly) {
    const asOfYmd = utcTodayMidnight(asOfDate).toISOString().slice(0, 10);
    if (asOfYmd < active.applied_on) {
      return;
    }
  }

  throw new AppError(
    409,
    'SPRAY_PHI_BLOCKED',
    `Harvest is blocked by an active pre-harvest interval (${active.chemical_name}, ${active.phi_days} days). Harvest becomes safe on ${active.safe_harvest_date}.`,
    {
      safe_harvest_date: active.safe_harvest_date,
      chemical_name: active.chemical_name,
      phi_days: String(active.phi_days),
      days_remaining: String(active.days_remaining)
    }
  );
}

export async function createSprayLog(rawInput: unknown, actor: ServiceActor) {
  const body = createSprayInputSchema.parse(rawInput);

  if (body.client_uuid) {
    const existing = await SprayLog.findOne({
      farm_id: actor.farmId,
      client_uuid: body.client_uuid
    }).lean();
    if (existing) {
      return {
        created: false,
        spray: serializeSprayLog(existing as unknown as Record<string, unknown>)
      };
    }
  }

  if (!mongoose.Types.ObjectId.isValid(body.cycle_id)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  const cycle = await CropCycle.findOne({
    _id: body.cycle_id,
    farm_id: actor.farmId
  }).lean();
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot add spray logs to a settled cycle');
  }

  const appliedOn = parseDateInput(body.applied_on);
  const safeHarvestDate = computeSafeHarvestDate(appliedOn, body.phi_days);
  const photoUrl = await normalizeStoredPhotoUrl(body.photo_url, {
    kind: 'crop',
    farmId: actor.farmId,
    requestOrigin: actor.requestOrigin
  });

  const spray = await SprayLog.create({
    farm_id: actor.farmId,
    cycle_id: cycle._id,
    plot_id: body.plot_id ?? cycle.plot_id ?? null,
    applied_on: appliedOn,
    chemical_name: body.chemical_name,
    dose: body.dose,
    dose_unit: body.dose_unit,
    water_litres: body.water_litres,
    phi_days: body.phi_days,
    safe_harvest_date: safeHarvestDate,
    applied_by: body.applied_by,
    notes: body.notes,
    photo_url: photoUrl,
    ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
    created_by: actor.userId,
    status: 'posted'
  });

  const serialized = serializeSprayLog(spray.toObject() as unknown as Record<string, unknown>);
  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'CREATE_SPRAY_LOG',
    entity: 'spray_logs',
    entityId: serialized.id,
    after: serialized,
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { created: true, spray: serialized };
}

export async function updateSprayLog(id: string, rawPatch: unknown, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Spray log not found');
  }
  const patch = updateSprayInputSchema.parse(rawPatch);

  const spray = await SprayLog.findOne({ _id: id, farm_id: actor.farmId });
  if (!spray) {
    throw new AppError(404, 'NOT_FOUND', 'Spray log not found');
  }
  if (spray.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Cannot edit a voided spray log');
  }

  const cycle = await CropCycle.findOne({ _id: spray.cycle_id, farm_id: actor.farmId })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot edit spray logs on a settled cycle');
  }

  const before = spray.toObject();
  if (patch.plot_id !== undefined) {
    spray.plot_id = patch.plot_id ? new mongoose.Types.ObjectId(patch.plot_id) : null;
  }
  if (patch.applied_on !== undefined) spray.applied_on = parseDateInput(patch.applied_on);
  if (patch.chemical_name !== undefined) spray.chemical_name = patch.chemical_name;
  if (patch.dose !== undefined) spray.dose = patch.dose;
  if (patch.dose_unit !== undefined) spray.dose_unit = patch.dose_unit;
  if (patch.water_litres !== undefined) spray.water_litres = patch.water_litres;
  if (patch.phi_days !== undefined) spray.phi_days = patch.phi_days;
  if (patch.applied_by !== undefined) spray.applied_by = patch.applied_by;
  if (patch.notes !== undefined) spray.notes = patch.notes;
  if (patch.photo_url !== undefined) {
    spray.photo_url = await normalizeStoredPhotoUrl(patch.photo_url, {
      kind: 'crop',
      farmId: actor.farmId,
      requestOrigin: actor.requestOrigin
    });
  }

  spray.safe_harvest_date = computeSafeHarvestDate(spray.applied_on, spray.phi_days);
  await spray.save();

  const serialized = serializeSprayLog(spray.toObject() as unknown as Record<string, unknown>);
  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'UPDATE_SPRAY_LOG',
    entity: 'spray_logs',
    entityId: serialized.id,
    before,
    after: serialized,
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return serialized;
}

export async function voidSprayLog(id: string, reason: string, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Spray log not found');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Void reason is required', {
      reason: 'Void reason is required'
    });
  }

  const spray = await SprayLog.findOne({ _id: id, farm_id: actor.farmId });
  if (!spray) {
    throw new AppError(404, 'NOT_FOUND', 'Spray log not found');
  }
  if (spray.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Spray log is already voided');
  }

  const cycle = await CropCycle.findOne({ _id: spray.cycle_id, farm_id: actor.farmId })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot void spray logs on a settled cycle');
  }

  const before = spray.toObject();
  spray.status = 'void';
  spray.void_reason = cleanReason;
  spray.voided_by = new mongoose.Types.ObjectId(actor.userId);
  spray.voided_at = new Date();
  await spray.save();

  const serialized = serializeSprayLog(spray.toObject() as unknown as Record<string, unknown>);
  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'VOID_SPRAY_LOG',
    entity: 'spray_logs',
    entityId: serialized.id,
    before,
    after: serialized,
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return serialized;
}
