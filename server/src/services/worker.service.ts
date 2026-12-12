import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import mongoose from 'mongoose';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import WorkerRate from '../db/models/WorkerRate.js';
import { getAggregateFarmMatch, getScope, resolveWriteFarmId, scoped, scopedOne } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { getLastResetByUserIds, recordAudit } from './auditService.js';
import { assertPlanLimit } from './plan.service.js';
import { deactivateRecord } from './voidService.js';

export interface CreateWorkerInput {
  name: string;
  phone: string;
  pin?: string;
  language?: 'mr' | 'hi' | 'en';
  village?: string;
  wage_type?: 'daily' | 'hourly' | 'piece';
  daily_rate_paise?: number;
  hourly_rate_paise?: number;
  piece_rate_paise?: number;
  joining_date?: string | null;
}

export interface UpdateWorkerInput {
  name?: string;
  phone?: string;
  language?: 'mr' | 'hi' | 'en';
  village?: string;
  wage_type?: 'daily' | 'hourly' | 'piece';
  daily_rate_paise?: number;
  hourly_rate_paise?: number;
  piece_rate_paise?: number;
  rate_effective_from?: string;
  rate_note?: string;
  joining_date?: string | null;
  is_active?: boolean;
}

export interface AddWorkerRateInput {
  effective_from: string;
  wage_type: 'daily' | 'hourly' | 'piece';
  daily_rate_paise?: number;
  hourly_rate_paise?: number;
  piece_rate_paise?: number;
  note?: string;
}

export interface EffectiveRateSnapshot {
  rate_id: string | null;
  wage_type: 'daily' | 'hourly' | 'piece';
  daily_rate_paise: number;
  hourly_rate_paise: number;
  piece_rate_paise: number;
  effective_from: Date | null;
}

export function selectEffectiveWorkerRate(
  rates: ReadonlyArray<{
    _id?: { toString(): string } | string;
    wage_type: 'daily' | 'hourly' | 'piece';
    daily_rate_paise: number;
    hourly_rate_paise: number;
    piece_rate_paise: number;
    effective_from: Date | string;
  }>,
  workDate: Date,
  fallback: {
    wage_type?: string | null;
    daily_rate_paise?: number | null;
    hourly_rate_paise?: number | null;
    piece_rate_paise?: number | null;
  }
): EffectiveRateSnapshot {
  const targetDayMs = Date.UTC(
    workDate.getUTCFullYear(),
    workDate.getUTCMonth(),
    workDate.getUTCDate()
  );
  const matching = [...rates]
    .filter((r) => {
      const dt = new Date(r.effective_from);
      const dayMs = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
      return dayMs <= targetDayMs;
    })
    .sort((a, b) => new Date(b.effective_from).getTime() - new Date(a.effective_from).getTime());

  const best = matching[0];
  if (best) {
    return {
      rate_id: best._id ? best._id.toString() : null,
      wage_type: best.wage_type,
      daily_rate_paise: Number(best.daily_rate_paise ?? 0),
      hourly_rate_paise: Number(best.hourly_rate_paise ?? 0),
      piece_rate_paise: Number(best.piece_rate_paise ?? 0),
      effective_from: new Date(best.effective_from)
    };
  }

  return {
    rate_id: null,
    wage_type: (fallback.wage_type as 'daily' | 'hourly' | 'piece') ?? 'daily',
    daily_rate_paise: Number(fallback.daily_rate_paise ?? 0),
    hourly_rate_paise: Number(fallback.hourly_rate_paise ?? 0),
    piece_rate_paise: Number(fallback.piece_rate_paise ?? 0),
    effective_from: null
  };
}

export interface WorkerLedgerEntry {
  id: string;
  kind: 'wage' | 'payment';
  date: Date;
  description: string;
  cycle_id: string | null;
  crop_name: string | null;
  employer_type: 'farmer' | 'partner' | null;
  wage_type: string | null;
  day_fraction: number | null;
  hours_worked: number | null;
  pieces: number | null;
  rate_paise: number | null;
  payment_type: string | null;
  mode: string | null;
  covers_from: Date | null;
  covers_to: Date | null;
  earned_paise: number;
  paid_paise: number;
  running_balance_paise: number;
}

interface WorkerSummaryAgg {
  _id: mongoose.Types.ObjectId;
  wages_earned_paise: number;
}

interface PaymentSummaryAgg {
  _id: mongoose.Types.ObjectId;
  payments_made_paise: number;
  last_paid_date: Date | null;
}

export function serializeWorker(u: Record<string, unknown>) {
  return {
    id: String(u._id),
    farm_id: u.farm_id ? String(u.farm_id) : null,
    name: String(u.name ?? ''),
    phone: String(u.phone ?? ''),
    role: String(u.role ?? 'worker'),
    language: String(u.language ?? 'en'),
    village: String(u.village ?? ''),
    wage_type: u.wage_type ?? 'daily',
    daily_rate_paise: Number(u.daily_rate_paise ?? 0),
    hourly_rate_paise: Number(u.hourly_rate_paise ?? 0),
    piece_rate_paise: Number(u.piece_rate_paise ?? 0),
    joining_date: u.joining_date ?? null,
    is_active: u.is_active !== false
  };
}

export async function listWorkersWithBalances(req: Request) {
  const { page, limit, skip } = parsePagination(req);
  const extra: Record<string, unknown> = { role: 'worker' };
  if (req.query.is_active !== undefined) {
    extra.is_active = req.query.is_active === 'true';
  } else {
    extra.is_active = { $ne: false };
  }

  const baseQuery = scoped(User, req).find(extra);
  const [workers, total] = await Promise.all([
    baseQuery
      .clone()
      .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    baseQuery.clone().countDocuments()
  ]);

  const workerIds = workers.map((w) => w._id);
  const wageMap = new Map<string, number>();
  const payMap = new Map<string, { total: number; lastDate: Date | null }>();
  let resetMap = new Map();

  if (workerIds.length > 0) {
    const farmMatch = getAggregateFarmMatch(req);
    const [wageRows, payRows, loadedResetMap] = await Promise.all([
      Attendance.aggregate<WorkerSummaryAgg>([
        {
          $match: {
            ...farmMatch,
            worker_id: { $in: workerIds },
            status: 'approved'
          }
        },
        {
          $group: {
            _id: '$worker_id',
            wages_earned_paise: { $sum: { $add: ['$wage_paise', '$overtime_paise'] } }
          }
        }
      ]),
      WorkerPayment.aggregate<PaymentSummaryAgg>([
        {
          $match: {
            ...farmMatch,
            worker_id: { $in: workerIds },
            status: { $ne: 'void' }
          }
        },
        {
          $group: {
            _id: '$worker_id',
            payments_made_paise: { $sum: '$amount_paise' },
            last_paid_date: { $max: '$payment_date' }
          }
        }
      ]),
      getLastResetByUserIds(workerIds.map((id) => id.toString()))
    ]);

    resetMap = loadedResetMap;
    for (const row of wageRows) {
      wageMap.set(row._id.toString(), row.wages_earned_paise);
    }
    for (const row of payRows) {
      payMap.set(row._id.toString(), {
        total: row.payments_made_paise,
        lastDate: row.last_paid_date ?? null
      });
    }
  }

  const items = workers
    .map((w) => {
      const id = w._id.toString();
      const earned = wageMap.get(id) ?? 0;
      const paidInfo = payMap.get(id);
      const paid = paidInfo?.total ?? 0;
      const balance = earned - paid;
      return {
        ...serializeWorker(w as unknown as Record<string, unknown>),
        wages_earned_paise: earned,
        payments_made_paise: paid,
        balance_paise: balance,
        advances_outstanding_paise: balance < 0 ? Math.abs(balance) : 0,
        last_paid_date: paidInfo?.lastDate ?? null,
        last_reset: resetMap.get(id) ?? null
      };
    })
    .sort((a, b) => b.balance_paise - a.balance_paise || a.name.localeCompare(b.name));

  return { items, meta: buildMeta(page, limit, total) };
}

export async function createWorker(req: Request, input: CreateWorkerInput) {
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);

  const duplicate = await User.findOne({ farm_id: farmId, phone: input.phone }).lean();
  if (duplicate) {
    throw new AppError(
      409,
      'DUPLICATE_PHONE',
      `A user with phone ${input.phone} already exists on this farm`,
      { phone: 'Phone number already registered' }
    );
  }

  await assertPlanLimit({ farmId, limitName: 'users' });

  const pinHash = await bcrypt.hash(input.pin ?? '1234', 10);
  const worker = await User.create({
    farm_id: farmId,
    name: input.name,
    phone: input.phone,
    role: 'worker',
    pin_hash: pinHash,
    language: input.language ?? 'en',
    village: input.village ?? '',
    wage_type: input.wage_type ?? 'daily',
    daily_rate_paise: input.daily_rate_paise ?? 0,
    hourly_rate_paise: input.hourly_rate_paise ?? 0,
    piece_rate_paise: input.piece_rate_paise ?? 0,
    joining_date: input.joining_date ? parseDateInput(input.joining_date) : null,
    created_by: scope.userId
  });

  await WorkerRate.create({
    farm_id: farmId,
    worker_id: worker._id,
    wage_type: worker.wage_type,
    daily_rate_paise: worker.daily_rate_paise,
    hourly_rate_paise: worker.hourly_rate_paise,
    piece_rate_paise: worker.piece_rate_paise,
    effective_from: worker.joining_date ?? new Date(Date.UTC(2000, 0, 1)),
    note: 'Initial worker rate',
    created_by: scope.userId
  });

  const serialized = serializeWorker(worker.toObject() as unknown as Record<string, unknown>);
  await recordAudit({
    farmId,
    userId: scope.userId,
    action: 'CREATE_WORKER',
    entity: 'workers',
    entityId: serialized.id,
    after: serialized,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return serialized;
}

export async function updateWorker(req: Request, workerId: string, input: UpdateWorkerInput) {
  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }
  const scope = getScope(req);
  const worker = await scopedOne(User, req, { _id: workerId, role: 'worker' });
  if (!worker) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }

  const rateChanged =
    (input.wage_type !== undefined && input.wage_type !== worker.wage_type) ||
    (input.daily_rate_paise !== undefined && input.daily_rate_paise !== worker.daily_rate_paise) ||
    (input.hourly_rate_paise !== undefined && input.hourly_rate_paise !== worker.hourly_rate_paise) ||
    (input.piece_rate_paise !== undefined && input.piece_rate_paise !== worker.piece_rate_paise);

  const before = worker.toObject();
  if (input.name !== undefined) worker.name = input.name;
  if (input.phone !== undefined) worker.phone = input.phone;
  if (input.language !== undefined) worker.language = input.language;
  if (input.village !== undefined) worker.village = input.village;
  if (input.wage_type !== undefined) worker.wage_type = input.wage_type;
  if (input.daily_rate_paise !== undefined) worker.daily_rate_paise = input.daily_rate_paise;
  if (input.hourly_rate_paise !== undefined) worker.hourly_rate_paise = input.hourly_rate_paise;
  if (input.piece_rate_paise !== undefined) worker.piece_rate_paise = input.piece_rate_paise;
  if (input.joining_date !== undefined) {
    worker.joining_date = input.joining_date ? parseDateInput(input.joining_date) : null;
  }
  if (input.is_active !== undefined) worker.is_active = input.is_active;

  await worker.save();

  if (rateChanged) {
    const now = new Date();
    const effDate = input.rate_effective_from
      ? parseDateInput(input.rate_effective_from)
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const existingCount = await WorkerRate.countDocuments({
      farm_id: scope.farmId,
      worker_id: worker._id
    });
    if (existingCount === 0) {
      await WorkerRate.create({
        farm_id: scope.farmId,
        worker_id: worker._id,
        wage_type: before.wage_type,
        daily_rate_paise: before.daily_rate_paise ?? 0,
        hourly_rate_paise: before.hourly_rate_paise ?? 0,
        piece_rate_paise: before.piece_rate_paise ?? 0,
        effective_from: before.joining_date ?? new Date(Date.UTC(2000, 0, 1)),
        note: 'Baseline rate prior to rate update',
        created_by: scope.userId
      });
    }

    await WorkerRate.findOneAndUpdate(
      { farm_id: scope.farmId, worker_id: worker._id, effective_from: effDate },
      {
        $set: {
          wage_type: worker.wage_type,
          daily_rate_paise: worker.daily_rate_paise,
          hourly_rate_paise: worker.hourly_rate_paise,
          piece_rate_paise: worker.piece_rate_paise,
          note: input.rate_note?.trim() ?? 'Updated rate',
          created_by: scope.userId
        }
      },
      { upsert: true, new: true }
    );
  }

  const serialized = serializeWorker(worker.toObject() as unknown as Record<string, unknown>);

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    action: 'UPDATE_WORKER',
    entity: 'workers',
    entityId: serialized.id,
    before,
    after: serialized,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return serialized;
}

export async function archiveWorker(req: Request, workerId: string, reason: string) {
  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }
  const worker = await deactivateRecord(User, 'worker', workerId, reason, req);
  return { id: worker._id.toString(), is_active: false };
}

export async function getWorkerBalance(farmId: string, workerId: string): Promise<{
  wages_earned_paise: number;
  payments_made_paise: number;
  balance_paise: number;
  advances_outstanding_paise: number;
}> {
  const fObj = new mongoose.Types.ObjectId(farmId);
  const wObj = new mongoose.Types.ObjectId(workerId);

  const [wageAgg, payAgg] = await Promise.all([
    Attendance.aggregate<{ total: number }>([
      { $match: { farm_id: fObj, worker_id: wObj, status: 'approved' } },
      { $group: { _id: null, total: { $sum: { $add: ['$wage_paise', '$overtime_paise'] } } } }
    ]),
    WorkerPayment.aggregate<{ total: number }>([
      { $match: { farm_id: fObj, worker_id: wObj, status: { $ne: 'void' } } },
      { $group: { _id: null, total: { $sum: '$amount_paise' } } }
    ])
  ]);

  const wagesEarned = wageAgg[0]?.total ?? 0;
  const paymentsMade = payAgg[0]?.total ?? 0;
  const balance = wagesEarned - paymentsMade;

  return {
    wages_earned_paise: wagesEarned,
    payments_made_paise: paymentsMade,
    balance_paise: balance,
    advances_outstanding_paise: balance < 0 ? Math.abs(balance) : 0
  };
}

export async function listWorkerRates(farmId: string, workerId: string) {
  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }
  const worker = await User.findOne({ _id: workerId, farm_id: farmId, role: 'worker' }).lean();
  if (!worker) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }

  let rows = await WorkerRate.find({ farm_id: farmId, worker_id: worker._id })
    .sort({ effective_from: -1, created_at: -1 })
    .lean();

  if (rows.length === 0) {
    const baseline = await WorkerRate.create({
      farm_id: farmId,
      worker_id: worker._id,
      wage_type: worker.wage_type,
      daily_rate_paise: worker.daily_rate_paise ?? 0,
      hourly_rate_paise: worker.hourly_rate_paise ?? 0,
      piece_rate_paise: worker.piece_rate_paise ?? 0,
      effective_from: worker.joining_date ?? new Date(Date.UTC(2000, 0, 1)),
      note: 'Initial rate'
    });
    rows = [baseline.toObject()];
  }

  return rows.map((r) => ({
    id: r._id.toString(),
    worker_id: r.worker_id.toString(),
    wage_type: r.wage_type,
    daily_rate_paise: r.daily_rate_paise,
    hourly_rate_paise: r.hourly_rate_paise,
    piece_rate_paise: r.piece_rate_paise,
    effective_from: r.effective_from,
    note: r.note ?? '',
    created_at: r.created_at
  }));
}

export async function addWorkerRate(
  req: Request,
  workerId: string,
  input: AddWorkerRateInput
) {
  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }
  const scope = getScope(req);
  const worker = await scopedOne(User, req, { _id: workerId, role: 'worker' });
  if (!worker) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }

  const effectiveFrom = parseDateInput(input.effective_from);
  const farmId = worker.farm_id ? worker.farm_id.toString() : scope.farmId!;

  const existingCount = await WorkerRate.countDocuments({
    farm_id: farmId,
    worker_id: worker._id
  });
  if (existingCount === 0) {
    await WorkerRate.create({
      farm_id: farmId,
      worker_id: worker._id,
      wage_type: worker.wage_type,
      daily_rate_paise: worker.daily_rate_paise ?? 0,
      hourly_rate_paise: worker.hourly_rate_paise ?? 0,
      piece_rate_paise: worker.piece_rate_paise ?? 0,
      effective_from: worker.joining_date ?? new Date(Date.UTC(2000, 0, 1)),
      note: 'Initial rate',
      created_by: scope.userId
    });
  }

  const rateDoc = await WorkerRate.findOneAndUpdate(
    { farm_id: farmId, worker_id: worker._id, effective_from: effectiveFrom },
    {
      $set: {
        wage_type: input.wage_type,
        daily_rate_paise: input.daily_rate_paise ?? 0,
        hourly_rate_paise: input.hourly_rate_paise ?? 0,
        piece_rate_paise: input.piece_rate_paise ?? 0,
        note: input.note?.trim() ?? '',
        created_by: scope.userId
      }
    },
    { upsert: true, new: true }
  );

  // Sync User's current display rates to whichever rate is currently effective today
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const allRates = await WorkerRate.find({ farm_id: farmId, worker_id: worker._id }).lean();
  const currentEffective = selectEffectiveWorkerRate(allRates, todayUtc, worker);
  worker.wage_type = currentEffective.wage_type;
  worker.daily_rate_paise = currentEffective.daily_rate_paise;
  worker.hourly_rate_paise = currentEffective.hourly_rate_paise;
  worker.piece_rate_paise = currentEffective.piece_rate_paise;
  await worker.save();

  await recordAudit({
    farmId,
    userId: scope.userId,
    action: 'CREATE_WORKER_RATE',
    entity: 'worker_rates',
    entityId: rateDoc._id.toString(),
    after: {
      worker_id: worker._id.toString(),
      effective_from: effectiveFrom.toISOString().slice(0, 10),
      wage_type: rateDoc.wage_type,
      daily_rate_paise: rateDoc.daily_rate_paise,
      hourly_rate_paise: rateDoc.hourly_rate_paise,
      piece_rate_paise: rateDoc.piece_rate_paise,
      note: rateDoc.note
    },
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return {
    id: rateDoc._id.toString(),
    worker_id: rateDoc.worker_id.toString(),
    wage_type: rateDoc.wage_type,
    daily_rate_paise: rateDoc.daily_rate_paise,
    hourly_rate_paise: rateDoc.hourly_rate_paise,
    piece_rate_paise: rateDoc.piece_rate_paise,
    effective_from: rateDoc.effective_from,
    note: rateDoc.note ?? ''
  };
}

export async function getWorkerLedger(
  farmId: string | null,
  workerId: string,
  options: { from?: string; to?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }

  const workerFilter: Record<string, unknown> = { _id: workerId, role: 'worker' };
  if (farmId) workerFilter.farm_id = farmId;

  const worker = await User.findOne(workerFilter)
    .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
    .lean();
  if (!worker) {
    throw new AppError(404, 'NOT_FOUND', 'Worker not found');
  }

  const resolvedFarmId = worker.farm_id ? worker.farm_id.toString() : farmId;
  const dateFilter: Record<string, Date> = {};
  if (options.from) {
    dateFilter.$gte = parseDateInput(options.from);
  }
  if (options.to) {
    const end = parseDateInput(options.to);
    end.setUTCHours(23, 59, 59, 999);
    dateFilter.$lte = end;
  }

  const attQuery: Record<string, unknown> = {
    farm_id: resolvedFarmId,
    worker_id: worker._id,
    status: 'approved'
  };
  const payQuery: Record<string, unknown> = {
    farm_id: resolvedFarmId,
    worker_id: worker._id,
    status: { $ne: 'void' }
  };
  if (options.from || options.to) {
    attQuery.work_date = dateFilter;
    payQuery.payment_date = dateFilter;
  }

  const [attendanceRows, paymentRows, farm, cycles] = await Promise.all([
    Attendance.find(attQuery).sort({ work_date: 1, created_at: 1 }).lean(),
    WorkerPayment.find(payQuery).sort({ payment_date: 1, created_at: 1 }).lean(),
    resolvedFarmId ? Farm.findById(resolvedFarmId).select('name village district settings').lean() : null,
    CropCycle.find({ farm_id: resolvedFarmId }).select('crop_name season_label').lean()
  ]);

  const cycleMap = new Map(cycles.map((c) => [c._id.toString(), c]));

  const daysByCycleMap = new Map<
    string,
    { cycle_id: string; crop_name: string; days: number; wage_paise: number }
  >();

  const rawEntries: Array<Omit<WorkerLedgerEntry, 'running_balance_paise'> & { sortTs: number }> = [];

  for (const att of attendanceRows) {
    const cid = att.cycle_id.toString();
    const cycleInfo = cycleMap.get(cid);
    const totalWage = att.wage_paise + att.overtime_paise;

    const cycleBucket = daysByCycleMap.get(cid) ?? {
      cycle_id: cid,
      crop_name: cycleInfo?.crop_name ?? 'Crop',
      days: 0,
      wage_paise: 0
    };
    cycleBucket.days += att.day_fraction;
    cycleBucket.wage_paise += totalWage;
    daysByCycleMap.set(cid, cycleBucket);

    rawEntries.push({
      id: att._id.toString(),
      kind: 'wage',
      date: att.work_date,
      sortTs: new Date(att.work_date).getTime(),
      description: `${cycleInfo?.crop_name ?? 'Work'}${att.work_type ? ` (${att.work_type})` : ''}`,
      cycle_id: cid,
      crop_name: cycleInfo?.crop_name ?? null,
      employer_type: att.employer_type,
      wage_type: att.wage_type,
      day_fraction: att.day_fraction,
      hours_worked: att.hours_worked,
      pieces: att.pieces,
      rate_paise: att.rate_paise,
      payment_type: null,
      mode: null,
      covers_from: null,
      covers_to: null,
      earned_paise: totalWage,
      paid_paise: 0
    });
  }

  for (const pay of paymentRows) {
    rawEntries.push({
      id: pay._id.toString(),
      kind: 'payment',
      date: pay.payment_date,
      sortTs: new Date(pay.payment_date).getTime() + 1,
      description: pay.notes || `${pay.type.charAt(0).toUpperCase()}${pay.type.slice(1)} (${pay.mode.toUpperCase()})`,
      cycle_id: null,
      crop_name: null,
      employer_type: null,
      wage_type: null,
      day_fraction: null,
      hours_worked: null,
      pieces: null,
      rate_paise: null,
      payment_type: pay.type,
      mode: pay.mode,
      covers_from: pay.covers_from ?? null,
      covers_to: pay.covers_to ?? null,
      earned_paise: 0,
      paid_paise: pay.amount_paise
    });
  }

  rawEntries.sort((a, b) => a.sortTs - b.sortTs);

  let running = 0;
  let wagesEarned = 0;
  let paymentsMade = 0;
  const entries: WorkerLedgerEntry[] = rawEntries.map(({ sortTs: _sortTs, ...entry }) => {
    wagesEarned += entry.earned_paise;
    paymentsMade += entry.paid_paise;
    running += entry.earned_paise - entry.paid_paise;
    return {
      ...entry,
      running_balance_paise: running
    };
  });

  const workerIdStr = worker._id.toString();
  const resetMap = await getLastResetByUserIds([workerIdStr]);

  return {
    worker: {
      ...serializeWorker(worker as unknown as Record<string, unknown>),
      last_reset: resetMap.get(workerIdStr) ?? null
    },
    farm: farm
      ? {
          id: farm._id.toString(),
          name: farm.name,
          village: farm.village,
          district: farm.district
        }
      : null,
    wages_earned_paise: wagesEarned,
    payments_made_paise: paymentsMade,
    balance_paise: running,
    advances_outstanding_paise: running < 0 ? Math.abs(running) : 0,
    days_by_cycle: Array.from(daysByCycleMap.values()),
    entries
  };
}
