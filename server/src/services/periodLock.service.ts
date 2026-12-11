import mongoose, { type ClientSession } from 'mongoose';
import PeriodLock from '../db/models/PeriodLock.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';

export function normalizeUtcDayStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Verifies that an entry date is strictly after any active farm period lock.
 * Entries dated on or before `lock_date` are rejected with HTTP 409 PERIOD_LOCKED.
 */
export async function assertDateNotPeriodLocked(
  farmId: string,
  entryDate: Date,
  session?: ClientSession | null
): Promise<void> {
  const entryDay = normalizeUtcDayStart(entryDate);
  let query = PeriodLock.findOne({
    farm_id: farmId,
    is_active: true,
    lock_date: { $gte: entryDay }
  })
    .sort({ lock_date: -1 })
    .lean();

  if (session) {
    query = query.session(session);
  }

  const activeLock = await query;
  if (activeLock) {
    const lockYmd = new Date(activeLock.lock_date).toISOString().slice(0, 10);
    const entryYmd = entryDay.toISOString().slice(0, 10);
    throw new AppError(
      409,
      'PERIOD_LOCKED',
      `Period "${activeLock.label}" is locked through ${lockYmd}. Entries dated on or before ${lockYmd} (received ${entryYmd}) are refused.`,
      {
        lock_id: activeLock._id.toString(),
        lock_date: lockYmd,
        entry_date: entryYmd,
        label: activeLock.label,
        scope_type: activeLock.scope_type
      }
    );
  }
}

export async function listPeriodLocks(farmId: string) {
  const rows = await PeriodLock.find({ farm_id: farmId })
    .populate('locked_by', 'name phone')
    .populate('unlocked_by', 'name phone')
    .sort({ is_active: -1, lock_date: -1, created_at: -1 })
    .lean();

  return rows.map((row) => {
    const lockedByObj = row.locked_by as unknown as { _id?: unknown; name?: string } | null;
    const unlockedByObj = row.unlocked_by as unknown as { _id?: unknown; name?: string } | null;
    return {
      id: row._id.toString(),
      farm_id: row.farm_id.toString(),
      scope_type: row.scope_type,
      label: row.label,
      lock_date: row.lock_date,
      crop_year: row.crop_year ?? null,
      note: row.note ?? '',
      is_active: Boolean(row.is_active),
      locked_by_name:
        lockedByObj && typeof lockedByObj === 'object' && 'name' in lockedByObj
          ? lockedByObj.name ?? ''
          : '',
      locked_at: row.locked_at,
      unlocked_by_name:
        unlockedByObj && typeof unlockedByObj === 'object' && 'name' in unlockedByObj
          ? unlockedByObj.name ?? ''
          : '',
      unlocked_at: row.unlocked_at ?? null,
      unlock_reason: row.unlock_reason ?? ''
    };
  });
}

export async function createPeriodLock(
  input: {
    scope_type: 'month' | 'season' | 'year';
    label: string;
    lock_date: string;
    crop_year?: number | null;
    note?: string;
  },
  actor: {
    farmId: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  },
  session?: ClientSession | null
) {
  const lockDate = parseDateInput(input.lock_date);
  const label = input.label.trim();
  if (!label) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Period lock label is required', {
      label: 'Label is required'
    });
  }

  const doc = new PeriodLock({
    farm_id: actor.farmId,
    scope_type: input.scope_type,
    label,
    lock_date: lockDate,
    crop_year: input.crop_year ?? null,
    note: input.note?.trim() ?? '',
    is_active: true,
    locked_by: actor.userId,
    locked_at: new Date()
  });
  await doc.save(session ? { session } : undefined);

  if (!session) {
    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'LOCK_PERIOD',
      entity: 'period_locks',
      entityId: doc._id.toString(),
      after: {
        scope_type: doc.scope_type,
        label: doc.label,
        lock_date: lockDate.toISOString().slice(0, 10),
        crop_year: doc.crop_year ?? null,
        note: doc.note
      },
      source: 'farmer',
      ip: actor.ip,
      userAgent: actor.userAgent
    });
  }

  return {
    id: doc._id.toString(),
    farm_id: doc.farm_id.toString(),
    scope_type: doc.scope_type,
    label: doc.label,
    lock_date: doc.lock_date,
    crop_year: doc.crop_year ?? null,
    note: doc.note,
    is_active: doc.is_active,
    locked_at: doc.locked_at
  };
}

export async function unlockPeriodLock(
  lockId: string,
  reason: string,
  actor: {
    farmId: string;
    userId: string;
    ip?: string;
    userAgent?: string;
  }
) {
  if (!mongoose.Types.ObjectId.isValid(lockId)) {
    throw new AppError(404, 'NOT_FOUND', 'Period lock not found');
  }
  const cleanReason = reason.trim();
  if (cleanReason.length < 3) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Unlock reason must be at least 3 characters', {
      reason: 'Please enter a reason for unlocking'
    });
  }

  const lock = await PeriodLock.findOne({ _id: lockId, farm_id: actor.farmId });
  if (!lock) {
    throw new AppError(404, 'NOT_FOUND', 'Period lock not found');
  }
  if (!lock.is_active) {
    throw new AppError(409, 'ALREADY_UNLOCKED', 'This period lock is already unlocked');
  }

  const before = {
    is_active: lock.is_active,
    lock_date: lock.lock_date,
    label: lock.label
  };

  const now = new Date();
  lock.is_active = false;
  lock.unlocked_by = new mongoose.Types.ObjectId(actor.userId);
  lock.unlocked_at = now;
  lock.unlock_reason = cleanReason;
  await lock.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'UNLOCK_PERIOD',
    entity: 'period_locks',
    entityId: lock._id.toString(),
    before,
    after: {
      is_active: false,
      label: lock.label,
      lock_date: new Date(lock.lock_date).toISOString().slice(0, 10),
      unlocked_at: now,
      unlock_reason: cleanReason
    },
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return {
    id: lock._id.toString(),
    farm_id: lock.farm_id.toString(),
    scope_type: lock.scope_type,
    label: lock.label,
    lock_date: lock.lock_date,
    crop_year: lock.crop_year ?? null,
    is_active: lock.is_active,
    unlocked_at: lock.unlocked_at,
    unlock_reason: lock.unlock_reason
  };
}
