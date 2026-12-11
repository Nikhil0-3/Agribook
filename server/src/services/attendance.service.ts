import mongoose, { type ClientSession } from 'mongoose';
import { z } from 'zod';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';
import WorkerRate from '../db/models/WorkerRate.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { createExpenseWithSession, type ServiceActor } from './expense.service.js';
import { assertDateNotPeriodLocked } from './periodLock.service.js';
import { selectEffectiveWorkerRate } from './worker.service.js';

export interface ComputeWageParams {
  wageType: 'daily' | 'hourly' | 'piece';
  dailyRatePaise: number;
  hourlyRatePaise: number;
  pieceRatePaise: number;
  dayFraction: 1 | 0.5 | 0.25;
  hoursWorked: number;
  pieces: number;
  explicitOvertimeHours: number;
  farmDayHours: number;
  overtimeMultiplier: number;
}

export interface ComputedWageResult {
  rate_paise: number;
  wage_paise: number;
  overtime_hours: number;
  overtime_rate_paise: number;
  overtime_paise: number;
}

export function computeWorkerWage(params: ComputeWageParams): ComputedWageResult {
  const dayHours = params.farmDayHours > 0 ? params.farmDayHours : 8;
  const otMult = params.overtimeMultiplier > 0 ? params.overtimeMultiplier : 1.5;

  let ratePaise = 0;
  let baseWagePaise = 0;
  let overtimeHours = params.explicitOvertimeHours > 0 ? params.explicitOvertimeHours : 0;

  if (params.wageType === 'daily') {
    ratePaise = Math.max(0, Math.round(params.dailyRatePaise));
    baseWagePaise = Math.round(ratePaise * params.dayFraction);
    if (params.hoursWorked > dayHours && overtimeHours === 0) {
      overtimeHours = params.hoursWorked - dayHours;
    }
  } else if (params.wageType === 'hourly') {
    ratePaise = Math.max(0, Math.round(params.hourlyRatePaise));
    const totalHours = Math.max(0, params.hoursWorked);
    const regularHours = Math.min(totalHours, dayHours);
    baseWagePaise = Math.round(regularHours * ratePaise);
    if (totalHours > dayHours && overtimeHours === 0) {
      overtimeHours = totalHours - dayHours;
    }
  } else {
    ratePaise = Math.max(0, Math.round(params.pieceRatePaise));
    baseWagePaise = Math.round(Math.max(0, params.pieces) * ratePaise);
  }

  let overtimeRatePaise = 0;
  let overtimePaise = 0;
  if (overtimeHours > 0) {
    const baseHourly =
      params.hourlyRatePaise > 0
        ? params.hourlyRatePaise
        : params.dailyRatePaise > 0
          ? params.dailyRatePaise / dayHours
          : 0;
    overtimeRatePaise = Math.round(baseHourly * otMult);
    overtimePaise = Math.round(overtimeHours * overtimeRatePaise);
  }

  return {
    rate_paise: ratePaise,
    wage_paise: baseWagePaise,
    overtime_hours: overtimeHours,
    overtime_rate_paise: overtimeRatePaise,
    overtime_paise: overtimePaise
  };
}

export interface MarkAttendanceInput {
  client_uuid?: string;
  worker_id: string;
  cycle_id: string;
  plot_id?: string | null;
  work_date: string;
  work_type?: string;
  employer_type?: 'farmer' | 'partner';
  employer_user_id?: string | null;
  day_fraction?: 1 | 0.5 | 0.25;
  start_time?: string;
  end_time?: string;
  break_minutes?: number;
  hours_worked?: number;
  wage_type?: 'daily' | 'hourly' | 'piece';
  pieces?: number;
  overtime_hours?: number;
  status?: 'draft' | 'submitted';
  notes?: string;
  photo_url?: string;
}

async function markOneInSession(
  input: MarkAttendanceInput,
  actor: ServiceActor,
  session: ClientSession
) {
  if (input.client_uuid) {
    const existingByUuid = await Attendance.findOne({
      farm_id: actor.farmId,
      client_uuid: input.client_uuid
    })
      .session(session)
      .lean();
    if (existingByUuid) {
      return { created: false, row: { ...existingByUuid, id: existingByUuid._id.toString() } };
    }
  }

  if (!mongoose.Types.ObjectId.isValid(input.worker_id)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid worker ID', { worker_id: 'Invalid ID' });
  }
  if (!mongoose.Types.ObjectId.isValid(input.cycle_id)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid cycle ID', { cycle_id: 'Invalid ID' });
  }

  const worker = await User.findOne({
    _id: input.worker_id,
    farm_id: actor.farmId,
    role: 'worker',
    is_active: true
  })
    .session(session)
    .lean();
  const cycle = await CropCycle.findOne({ _id: input.cycle_id, farm_id: actor.farmId })
    .session(session)
    .lean();
  const farm = await Farm.findById(actor.farmId)
    .select('settings owner_user_id')
    .session(session)
    .lean();

  if (!worker) {
    throw new AppError(404, 'NOT_FOUND', 'Active worker not found on this farm');
  }
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot mark attendance on a settled cycle');
  }

  const workDate = parseDateInput(input.work_date);
  await assertDateNotPeriodLocked(actor.farmId, workDate, session);

  const existingSameDay = await Attendance.findOne({
    worker_id: worker._id,
    work_date: workDate,
    cycle_id: cycle._id
  })
    .session(session)
    .lean();

  if (existingSameDay) {
    throw new AppError(
      409,
      'DUPLICATE_ATTENDANCE',
      `Attendance already marked for ${worker.name} on ${input.work_date} in this cycle`
    );
  }

  const workerRates = await WorkerRate.find({
    farm_id: actor.farmId,
    worker_id: worker._id
  })
    .sort({ effective_from: -1 })
    .session(session)
    .lean();

  const effectiveRate = selectEffectiveWorkerRate(workerRates, workDate, worker);
  const wageType = input.wage_type ?? effectiveRate.wage_type ?? 'daily';
  const dayFraction = input.day_fraction ?? 1;
  const hoursWorked = input.hours_worked ?? 0;
  const pieces = input.pieces ?? 0;

  const computed = computeWorkerWage({
    wageType,
    dailyRatePaise: effectiveRate.daily_rate_paise,
    hourlyRatePaise: effectiveRate.hourly_rate_paise,
    pieceRatePaise: effectiveRate.piece_rate_paise,
    dayFraction,
    hoursWorked,
    pieces,
    explicitOvertimeHours: input.overtime_hours ?? 0,
    farmDayHours: farm?.settings?.day_hours ?? 8,
    overtimeMultiplier: farm?.settings?.overtime_multiplier ?? 1.5
  });

  const employerType = input.employer_type ?? 'farmer';
  const employerUserId =
    input.employer_user_id ||
    (employerType === 'farmer' ? farm?.owner_user_id?.toString() ?? actor.userId : actor.userId);

  const row = new Attendance({
    farm_id: actor.farmId,
    worker_id: worker._id,
    cycle_id: cycle._id,
    plot_id: input.plot_id ?? cycle.plot_id ?? null,
    work_date: workDate,
    work_type: input.work_type ?? '',
    employer_type: employerType,
    employer_user_id: employerUserId,
    day_fraction: dayFraction,
    start_time: input.start_time ?? '',
    end_time: input.end_time ?? '',
    break_minutes: input.break_minutes ?? 0,
    hours_worked: hoursWorked,
    wage_type: wageType,
    rate_paise: computed.rate_paise,
    pieces,
    wage_paise: computed.wage_paise,
    overtime_hours: computed.overtime_hours,
    overtime_rate_paise: computed.overtime_rate_paise,
    overtime_paise: computed.overtime_paise,
    status: input.status ?? 'draft',
    notes: input.notes ?? '',
    photo_url: input.photo_url ?? '',
    ...(input.client_uuid ? { client_uuid: input.client_uuid } : {}),
    created_by: actor.userId
  });

  await row.save({ session });
  return { created: true, row: { ...row.toObject(), id: row._id.toString() } };
}

export async function markAttendance(input: MarkAttendanceInput, actor: ServiceActor) {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const result = await markOneInSession(input, actor, session);
    await session.commitTransaction();

    if (result.created) {
      await recordAudit({
        farmId: actor.farmId,
        userId: actor.userId,
        action: 'MARK_ATTENDANCE',
        entity: 'attendance',
        entityId: result.row.id,
        after: result.row,
        source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
        ip: actor.ip,
        userAgent: actor.userAgent
      });
    }
    return result;
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function bulkMarkAttendance(
  cycleId: string,
  workDate: string,
  rows: readonly Omit<MarkAttendanceInput, 'cycle_id' | 'work_date'>[],
  actor: ServiceActor
) {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const results = [];
    for (const row of rows) {
      const res = await markOneInSession(
        {
          ...row,
          cycle_id: cycleId,
          work_date: workDate
        },
        actor,
        session
      );
      results.push(res.row);
    }
    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'BULK_MARK_ATTENDANCE',
      entity: 'attendance',
      entityId: cycleId,
      after: { count: results.length, work_date: workDate },
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return results;
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function approveAttendanceBatch(
  params: {
    attendanceIds: string[];
    paidByUserId?: string;
    expenseDate?: string;
  },
  actor: ServiceActor
) {
  if (params.attendanceIds.length === 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'At least one attendance ID is required');
  }
  for (const id of params.attendanceIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError(400, 'VALIDATION_FAILED', `Invalid attendance ID: ${id}`);
    }
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const rows = await Attendance.find({
      _id: { $in: params.attendanceIds },
      farm_id: actor.farmId
    }).session(session);

    if (rows.length !== params.attendanceIds.length) {
      throw new AppError(404, 'NOT_FOUND', 'One or more attendance records not found');
    }

    const cycleIds = new Set(rows.map((r) => r.cycle_id.toString()));
    if (cycleIds.size > 1) {
      throw new AppError(
        400,
        'VALIDATION_FAILED',
        'All approved attendance records in a batch must belong to the same crop cycle'
      );
    }

    for (const row of rows) {
      if (row.status === 'void') {
        throw new AppError(409, 'ALREADY_VOID', 'Cannot approve a voided attendance record');
      }
      if (row.status === 'approved') {
        throw new AppError(409, 'ALREADY_APPROVED', 'Attendance record is already approved');
      }
    }

    const cycleId = rows[0]!.cycle_id.toString();
    const cycle = await CropCycle.findOne({ _id: cycleId, farm_id: actor.farmId })
      .session(session)
      .lean();
    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }
    if (cycle.status === 'settled') {
      throw new AppError(409, 'CYCLE_SETTLED', 'Cannot approve attendance on a settled cycle');
    }

    const totalWagePaise = rows.reduce((sum, r) => sum + r.wage_paise + r.overtime_paise, 0);
    const hasPiece = rows.every((r) => r.wage_type === 'piece');
    const targetCategoryName = hasPiece ? 'Piece Rate Labour' : 'Daily Labour';

    const category =
      (await ExpenseCategory.findOne({ farm_id: actor.farmId, name: targetCategoryName })
        .session(session)
        .lean()) ??
      (await ExpenseCategory.findOne({ farm_id: null, name: targetCategoryName })
        .session(session)
        .lean()) ??
      (await ExpenseCategory.findOne({ is_labour: true }).session(session).lean());

    if (!category) {
      throw new AppError(500, 'MISSING_CATEGORY', 'Labour expense category not found');
    }

    for (const row of rows) {
      row.status = 'approved';
      await row.save({ session });
    }

    const latestWorkDate = rows
      .map((r) => r.work_date)
      .sort((a, b) => b.getTime() - a.getTime())[0]!;
    await assertDateNotPeriodLocked(actor.farmId, latestWorkDate, session);
    const expenseDateStr =
      params.expenseDate ?? latestWorkDate.toISOString().slice(0, 10);
    const paidBy =
      params.paidByUserId ||
      rows[0]!.employer_user_id?.toString() ||
      actor.userId;

    let expenseResult: Record<string, unknown> | null = null;
    if (totalWagePaise > 0) {
      const createdExpense = await createExpenseWithSession(
        {
          cycle_id: cycleId,
          plot_id: cycle.plot_id.toString(),
          category_id: category._id.toString(),
          description: `Approved labour (${rows.length} ${rows.length === 1 ? 'entry' : 'entries'})`,
          amount_paise: totalWagePaise,
          paid_by_user_id: paidBy,
          expense_date: expenseDateStr,
          attendance_ids: rows.map((r) => r._id.toString()),
          source: 'attendance',
          status: 'posted'
        },
        actor,
        session
      );
      expenseResult = createdExpense.expense;
    }

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'APPROVE_ATTENDANCE',
      entity: 'attendance',
      entityId: rows[0]!._id.toString(),
      after: {
        approved_ids: rows.map((r) => r._id.toString()),
        total_wage_paise: totalWagePaise,
        expense_id: expenseResult ? (expenseResult as { id?: string }).id : null
      },
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return {
      approved_count: rows.length,
      total_wage_paise: totalWagePaise,
      attendance: rows.map((r) => ({ ...r.toObject(), id: r._id.toString() })),
      expense: expenseResult
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export const markAttendanceInputSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  worker_id: z.string().trim().min(1, 'Worker ID is required'),
  cycle_id: z.string().trim().min(1, 'Cycle ID is required'),
  plot_id: z.string().trim().nullable().optional().default(null),
  work_date: z.string().trim().min(1, 'Work date is required'),
  work_type: z.string().optional().default(''),
  employer_type: z.enum(['farmer', 'partner']).optional().default('farmer'),
  employer_user_id: z.string().trim().nullable().optional().default(null),
  day_fraction: z.union([z.literal(1), z.literal(0.5), z.literal(0.25)]).optional().default(1),
  start_time: z.string().optional().default(''),
  end_time: z.string().optional().default(''),
  break_minutes: z.coerce.number().int().nonnegative().optional().default(0),
  hours_worked: z.coerce.number().nonnegative().optional().default(0),
  wage_type: z.enum(['daily', 'hourly', 'piece']).optional(),
  pieces: z.coerce.number().nonnegative().optional().default(0),
  overtime_hours: z.coerce.number().nonnegative().optional().default(0),
  status: z.enum(['draft', 'submitted']).optional().default('draft'),
  notes: z.string().optional().default(''),
  photo_url: z.string().optional().default('')
});

export const updateAttendanceInputSchema = markAttendanceInputSchema.partial();

export async function updateAttendanceEntry(
  id: string,
  rawPatch: unknown,
  actor: ServiceActor
) {
  const body = updateAttendanceInputSchema.parse(rawPatch);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
  }
  const row = await Attendance.findOne({ _id: id, farm_id: actor.farmId });
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
  }
  if (row.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Cannot modify a voided attendance record');
  }
  if (row.status === 'approved') {
    throw new AppError(409, 'ALREADY_APPROVED', 'Approved attendance cannot be modified');
  }

  const targetCycleId = body.cycle_id ?? row.cycle_id.toString();
  const cycle = await CropCycle.findOne({ _id: targetCycleId, farm_id: actor.farmId })
    .select('status')
    .lean();
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot modify attendance on a settled cycle');
  }

  const before = row.toObject();
  if (body.plot_id !== undefined) row.set('plot_id', body.plot_id || null);
  if (body.cycle_id !== undefined) row.set('cycle_id', body.cycle_id);
  if (body.work_date !== undefined) row.work_date = parseDateInput(body.work_date);
  await assertDateNotPeriodLocked(actor.farmId, row.work_date);
  if (body.work_type !== undefined) row.work_type = body.work_type;
  if (body.employer_type !== undefined) row.employer_type = body.employer_type;
  if (body.employer_user_id !== undefined) row.set('employer_user_id', body.employer_user_id);
  if (body.day_fraction !== undefined) row.day_fraction = body.day_fraction;
  if (body.hours_worked !== undefined) row.hours_worked = body.hours_worked;
  if (body.wage_type !== undefined) row.wage_type = body.wage_type;
  if (body.pieces !== undefined) row.pieces = body.pieces;
  if (body.overtime_hours !== undefined) row.overtime_hours = body.overtime_hours;
  if (body.notes !== undefined) row.notes = body.notes;
  if (body.status !== undefined) row.status = body.status;

  const [worker, farm, workerRates] = await Promise.all([
    User.findById(row.worker_id)
      .select('wage_type daily_rate_paise hourly_rate_paise piece_rate_paise')
      .lean(),
    Farm.findById(row.farm_id).select('settings').lean(),
    WorkerRate.find({ farm_id: row.farm_id, worker_id: row.worker_id })
      .sort({ effective_from: -1 })
      .lean()
  ]);

  const effectiveRate = selectEffectiveWorkerRate(workerRates, row.work_date, worker ?? {});

  const computed = computeWorkerWage({
    wageType: (body.wage_type ?? effectiveRate.wage_type) as 'daily' | 'hourly' | 'piece',
    dailyRatePaise: effectiveRate.daily_rate_paise,
    hourlyRatePaise: effectiveRate.hourly_rate_paise,
    pieceRatePaise: effectiveRate.piece_rate_paise,
    dayFraction: (row.day_fraction as 1 | 0.5 | 0.25) ?? 1,
    hoursWorked: row.hours_worked,
    pieces: row.pieces,
    explicitOvertimeHours: body.overtime_hours ?? 0,
    farmDayHours: farm?.settings?.day_hours ?? 8,
    overtimeMultiplier: farm?.settings?.overtime_multiplier ?? 1.5
  });

  row.rate_paise = computed.rate_paise;
  row.wage_paise = computed.wage_paise;
  row.overtime_hours = computed.overtime_hours;
  row.overtime_rate_paise = computed.overtime_rate_paise;
  row.overtime_paise = computed.overtime_paise;

  await row.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'UPDATE_ATTENDANCE',
    entity: 'attendance',
    entityId: row._id.toString(),
    before,
    after: row.toObject(),
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...row.toObject(), id: row._id.toString() };
}

export async function voidAttendanceEntry(id: string, reason: string, actor: ServiceActor) {
  if (!reason.trim()) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Void reason is required', {
      reason: 'Void reason is required'
    });
  }
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
  }
  const row = await Attendance.findOne({ _id: id, farm_id: actor.farmId });
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
  }
  if (row.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Attendance record is already voided');
  }
  const cycle = await CropCycle.findOne({ _id: row.cycle_id, farm_id: actor.farmId })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot void attendance on a settled cycle');
  }

  const before = row.toObject();
  row.status = 'void';
  row.void_reason = reason.trim();
  row.set('voided_by', actor.userId);
  row.voided_at = new Date();
  await row.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'VOID_ATTENDANCE',
    entity: 'attendance',
    entityId: row._id.toString(),
    before,
    after: row.toObject(),
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...row.toObject(), id: row._id.toString() };
}
