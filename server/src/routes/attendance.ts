import { Router } from 'express';
import { z } from 'zod';
import Attendance from '../db/models/Attendance.js';
import Farm from '../db/models/Farm.js';
import {
  assertPartnerCycleAccess,
  getScope,
  ownOnly,
  resolveWriteFarmId,
  scoped,
  scopedOne
} from '../db/scope.js';
import {
  authenticate,
  requireCapability,
  requireCapabilityOrPartner
} from '../middleware/auth.js';
import {
  approveAttendanceBatch,
  bulkMarkAttendance,
  markAttendance,
  markAttendanceInputSchema,
  updateAttendanceEntry,
  voidAttendanceEntry
} from '../services/attendance.service.js';
import type { ServiceActor } from '../services/expense.service.js';
import { submitPartnerWrite } from '../services/request.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { cropYearDateRange } from '../utils/cropYear.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const bulkRowSchema = markAttendanceInputSchema.omit({ cycle_id: true, work_date: true });

const bulkMarkSchema = z.object({
  cycle_id: z.string().trim().min(1, 'Cycle ID is required'),
  work_date: z.string().trim().min(1, 'Work date is required'),
  rows: z.array(bulkRowSchema).min(1, 'At least one attendance row is required')
});

const approveSchema = z.object({
  attendance_ids: z.array(z.string().trim().min(1)).optional(),
  paid_by_user_id: z.string().trim().optional(),
  expense_date: z.string().trim().optional()
});

const voidRequiredSchema = z.object({
  reason: z.string().trim().min(1, 'Void reason is required')
});

const voidOptionalSchema = z.object({
  reason: z.string().trim().min(1).optional()
});

interface PopulatedRef {
  _id: { toString(): string };
  name?: string;
  crop_name?: string;
}

function serializeAttendance(a: Record<string, unknown>) {
  const workerObj = a.worker_id as PopulatedRef | null | undefined;
  const plotObj = a.plot_id as PopulatedRef | null | undefined;
  const cycleObj = a.cycle_id as PopulatedRef | null | undefined;
  const hasWorker = Boolean(workerObj && typeof workerObj === 'object' && 'name' in workerObj);
  const hasPlot = Boolean(plotObj && typeof plotObj === 'object' && 'name' in plotObj);
  const hasCycle = Boolean(cycleObj && typeof cycleObj === 'object' && 'crop_name' in cycleObj);

  return {
    ...a,
    id: String(a._id),
    worker_name: hasWorker ? workerObj?.name ?? null : null,
    worker_id: hasWorker ? workerObj?._id.toString() : a.worker_id,
    plot_name: hasPlot ? plotObj?.name ?? null : null,
    plot_id: hasPlot ? plotObj?._id.toString() : a.plot_id,
    crop_name: hasCycle ? cycleObj?.crop_name ?? null : null,
    cycle_id: hasCycle ? cycleObj?._id.toString() : a.cycle_id
  };
}

function buildActor(req: Parameters<typeof getScope>[0]): ServiceActor {
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);
  return {
    farmId,
    userId: scope.userId,
    role: scope.role,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  };
}

router.get(
  '/',
  requireCapability('attendance.read'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req);
    const extra: Record<string, unknown> = { status: { $ne: 'void' } };

    if (req.query.worker_id) extra.worker_id = String(req.query.worker_id);
    if (req.query.plot_id) extra.plot_id = String(req.query.plot_id);
    if (req.query.cycle_id) {
      const cycleId = String(req.query.cycle_id);
      assertPartnerCycleAccess(req, cycleId);
      extra.cycle_id = cycleId;
    }
    if (req.query.status) extra.status = String(req.query.status);

    if (req.query.work_date) {
      const startDate = parseDateInput(String(req.query.work_date));
      const endDate = new Date(startDate.getTime() + 86_400_000 - 1);
      extra.work_date = { $gte: startDate, $lte: endDate };
    } else if (req.query.crop_year !== undefined && req.query.crop_year !== '') {
      const cy = Number(req.query.crop_year);
      if (!Number.isInteger(cy)) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid crop_year');
      }
      const scope = getScope(req);
      const farm = scope.farmId
        ? await Farm.findById(scope.farmId).select('settings.orchard_year_start_month').lean()
        : null;
      const { start, end } = cropYearDateRange(cy, farm?.settings?.orchard_year_start_month ?? 4);
      extra.work_date = { $gte: start, $lt: end };
    } else if (req.query.from || req.query.to || req.query.date_from || req.query.date_to) {
      const dateCond: Record<string, Date> = {};
      const fromStr = req.query.from || req.query.date_from;
      const toStr = req.query.to || req.query.date_to;
      if (fromStr) dateCond.$gte = parseDateInput(String(fromStr));
      if (toStr) {
        const end = parseDateInput(String(toStr));
        end.setUTCHours(23, 59, 59, 999);
        dateCond.$lte = end;
      }
      extra.work_date = dateCond;
    }

    const baseQuery = ownOnly(req, scoped(Attendance, req).find(extra), 'worker');

    const [rows, total] = await Promise.all([
      baseQuery
        .clone()
        .populate('worker_id', 'name phone')
        .populate('plot_id', 'name')
        .populate('cycle_id', 'crop_name')
        .sort({ work_date: -1, created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      baseQuery.clone().countDocuments()
    ]);

    ok(
      res,
      rows.map((a) => serializeAttendance(a as unknown as Record<string, unknown>)),
      buildMeta(page, limit, total)
    );
  })
);

router.post(
  '/',
  requireCapabilityOrPartner('attendance.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = markAttendanceInputSchema.parse(req.body);
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(actor, 'attendance', 'create', body);
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data, undefined, 201);
      return;
    }
    const result = await markAttendance(body, actor);
    ok(res, result.row, undefined, result.created ? 201 : 200);
  })
);

router.post(
  '/bulk',
  requireCapability('attendance.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = bulkMarkSchema.parse(req.body);
    const rows = await bulkMarkAttendance(body.cycle_id, body.work_date, body.rows, actor);
    ok(res, rows, undefined, 201);
  })
);

router.post(
  '/approve',
  requireCapability('attendance.approve'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = approveSchema.parse(req.body);
    const result = await approveAttendanceBatch(
      {
        attendanceIds: body.attendance_ids ?? [],
        paidByUserId: body.paid_by_user_id,
        expenseDate: body.expense_date
      },
      actor
    );
    ok(res, result);
  })
);

router.post(
  '/:id/approve',
  requireCapability('attendance.approve'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const body = approveSchema.parse(req.body ?? {});
    const ids =
      body.attendance_ids && body.attendance_ids.length > 0
        ? body.attendance_ids
        : [String(req.params.id ?? '')];
    const result = await approveAttendanceBatch(
      {
        attendanceIds: ids,
        paidByUserId: body.paid_by_user_id,
        expenseDate: body.expense_date
      },
      actor
    );
    ok(res, result);
  })
);

router.get(
  '/:id',
  requireCapability('attendance.read'),
  asyncHandler(async (req, res) => {
    const row = await ownOnly(req, scopedOne(Attendance, req, { _id: req.params.id }), 'worker')
      .populate('worker_id', 'name phone')
      .populate('plot_id', 'name')
      .populate('cycle_id', 'crop_name')
      .lean();

    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
    }

    ok(res, serializeAttendance(row as unknown as Record<string, unknown>));
  })
);

router.patch(
  '/:id',
  requireCapabilityOrPartner('attendance.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const attendanceId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'attendance',
        'update',
        req.body,
        attendanceId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const updated = await updateAttendanceEntry(attendanceId, req.body, actor);
    ok(res, updated);
  })
);

router.put(
  '/:id',
  requireCapabilityOrPartner('attendance.write'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const attendanceId = String(req.params.id ?? '');
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'attendance',
        'update',
        req.body,
        attendanceId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const updated = await updateAttendanceEntry(attendanceId, req.body, actor);
    ok(res, updated);
  })
);

router.post(
  '/:id/void',
  requireCapabilityOrPartner('attendance.approve'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const attendanceId = String(req.params.id ?? '');
    const { reason } = voidRequiredSchema.parse(req.body);
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'attendance',
        'void',
        { reason },
        attendanceId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const row = await voidAttendanceEntry(attendanceId, reason, actor);
    ok(res, row);
  })
);

router.delete(
  '/:id',
  requireCapabilityOrPartner('attendance.approve'),
  asyncHandler(async (req, res) => {
    const actor = buildActor(req);
    const attendanceId = String(req.params.id ?? '');
    const body = voidOptionalSchema.parse(req.body ?? {});
    const reason = body.reason ?? 'Voided by user';
    if (actor.role === 'partner') {
      const outcome = await submitPartnerWrite(
        actor,
        'attendance',
        'void',
        { reason },
        attendanceId
      );
      if (outcome.mode === 'pending') {
        ok(res, { mode: 'pending', change_request: outcome.request }, undefined, 202);
        return;
      }
      ok(res, outcome.data);
      return;
    }
    const row = await voidAttendanceEntry(attendanceId, reason, actor);
    ok(res, row);
  })
);

export default router;
