import { Router } from 'express';
import { z } from 'zod';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { getFarmFilter, getScope, resolveWriteFarmId, scoped, scopedOne } from '../db/scope.js';
import { authenticate, authorize, requireAnyCapability, requireCapability } from '../middleware/auth.js';
import { markAttendance } from '../services/attendance.service.js';
import { recordAudit } from '../services/auditService.js';
import { notify } from '../services/notification.service.js';
import {
  addWorkerRate,
  archiveWorker,
  createWorker,
  getWorkerBalance,
  getWorkerLedger,
  listWorkerRates,
  listWorkersWithBalances,
  serializeWorker,
  updateWorker
} from '../services/worker.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const createWorkerSchema = z.object({
  name: z.string().trim().min(1, 'Worker name is required'),
  phone: z.string().trim().min(4, 'Phone is required'),
  pin: z.string().trim().regex(/^\d{4}$/).optional().default('1234'),
  language: z.enum(['mr', 'hi', 'en']).optional().default('en'),
  village: z.string().trim().optional().default(''),
  wage_type: z.enum(['daily', 'hourly', 'piece']).optional().default('daily'),
  daily_rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  hourly_rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  piece_rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  joining_date: z.string().nullable().optional()
});

const updateWorkerSchema = createWorkerSchema.partial().extend({
  is_active: z.boolean().optional(),
  rate_effective_from: z.string().trim().optional(),
  rate_note: z.string().trim().optional()
});

const addWorkerRateSchema = z.object({
  effective_from: z.string().trim().min(1, 'Effective date is required'),
  wage_type: z.enum(['daily', 'hourly', 'piece']),
  daily_rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  hourly_rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  piece_rate_paise: z.coerce.number().int().nonnegative().optional().default(0),
  note: z.string().trim().max(300).optional().default('')
});

const voidBodySchema = z.object({
  reason: z.string().trim().min(1).optional()
});

const selfMarkSchema = z.object({
  cycle_id: z.string().trim().optional(),
  photo_url: z.string().optional().default(''),
  work_type: z.string().trim().optional().default(''),
  notes: z.string().trim().optional().default(''),
  client_uuid: z.string().trim().optional()
});

const dayQuerySchema = z.object({
  attendance_id: z.string().trim().min(1, 'Attendance ID is required'),
  work_date: z.string().trim().min(1, 'Work date is required'),
  message: z.string().trim().min(1, 'Query message is required').max(500)
});

router.get(
  '/',
  requireCapability('worker.read'),
  asyncHandler(async (req, res) => {
    const result = await listWorkersWithBalances(req);
    ok(res, result.items, result.meta);
  })
);

router.post(
  '/',
  requireCapability('worker.write'),
  asyncHandler(async (req, res) => {
    const body = createWorkerSchema.parse(req.body);
    const created = await createWorker(req, body);
    ok(res, created, undefined, 201);
  })
);

router.get(
  '/summary',
  requireCapability('worker.read'),
  asyncHandler(async (req, res) => {
    const farmFilter = getFarmFilter(req);
    const today = new Date();
    const startUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const endUtc = new Date(startUtc.getTime() + 86_399_999);

    const [activeWorkers, todaysRows, approvedWagesAgg, postedPaymentsAgg] = await Promise.all([
      scoped(User, req).where({ role: 'worker', is_active: true }).countDocuments(),
      Attendance.find({
        ...farmFilter,
        work_date: { $gte: startUtc, $lte: endUtc },
        status: { $ne: 'void' }
      }).lean(),
      Attendance.aggregate<{ total: number }>([
        { $match: { ...farmFilter, status: 'approved' } },
        { $group: { _id: null, total: { $sum: { $add: ['$wage_paise', '$overtime_paise'] } } } }
      ]),
      WorkerPayment.aggregate<{ total: number }>([
        { $match: { ...farmFilter, status: { $ne: 'void' } } },
        { $group: { _id: null, total: { $sum: '$amount_paise' } } }
      ])
    ]);

    const todaysWages = todaysRows.reduce((s, r) => s + r.wage_paise + r.overtime_paise, 0);
    const todaysHours = todaysRows.reduce((s, r) => s + (r.hours_worked || r.day_fraction * 8), 0);
    const pendingWages =
      (approvedWagesAgg[0]?.total ?? 0) - (postedPaymentsAgg[0]?.total ?? 0);

    ok(res, {
      active_workers: activeWorkers,
      todays_workers: todaysRows.length,
      todays_hours: todaysHours,
      todays_labor_cost_paise: todaysWages,
      pending_wages_paise: pendingWages
    });
  })
);

router.get(
  '/me/active-cycles',
  authorize('worker'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const farm = await Farm.findById(farmId).select('settings').lean();
    if (!farm?.settings?.worker_self_mark) {
      ok(res, []);
      return;
    }
    const cycles = await CropCycle.find({
      farm_id: farmId,
      status: { $in: ['active', 'harvested'] }
    })
      .select('crop_name season_label plot_id')
      .populate('plot_id', 'name')
      .sort({ planting_date: -1 })
      .lean();

    ok(
      res,
      cycles.map((c) => {
        const plotObj = c.plot_id as unknown as { _id?: unknown; name?: string } | null;
        return {
          id: c._id.toString(),
          crop_name: c.crop_name,
          season_label: c.season_label,
          plot_name: plotObj && typeof plotObj === 'object' && 'name' in plotObj ? plotObj.name ?? '' : ''
        };
      })
    );
  })
);

router.post(
  '/me/self-mark',
  authorize('worker'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const body = selfMarkSchema.parse(req.body ?? {});

    const farm = await Farm.findById(farmId).select('settings owner_user_id').lean();
    if (!farm?.settings?.worker_self_mark) {
      throw new AppError(403, 'FORBIDDEN', 'Self-marking attendance is disabled on this farm');
    }

    let cycleId = body.cycle_id;
    if (!cycleId) {
      const latestActive = await CropCycle.findOne({
        farm_id: farmId,
        status: 'active'
      })
        .sort({ planting_date: -1 })
        .select('_id')
        .lean();
      if (!latestActive) {
        throw new AppError(400, 'VALIDATION_FAILED', 'No active crop cycle found for today');
      }
      cycleId = latestActive._id.toString();
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const result = await markAttendance(
      {
        client_uuid: body.client_uuid,
        worker_id: scope.userId,
        cycle_id: cycleId,
        work_date: todayStr,
        day_fraction: 1,
        work_type: body.work_type,
        notes: body.notes,
        photo_url: body.photo_url,
        status: 'draft'
      },
      {
        farmId,
        userId: scope.userId,
        role: scope.role,
        source: 'worker',
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      }
    );

    if (result.created && farm.owner_user_id) {
      const worker = await User.findById(scope.userId).select('name').lean();
      await notify(farm.owner_user_id.toString(), {
        farmId,
        type: 'worker_self_mark',
        title: `Self-marked attendance (${todayStr})`,
        body: `${worker?.name ?? 'Worker'} marked today as worked (draft awaiting approval).`,
        link: `/attendance?work_date=${todayStr}`
      });
    }

    ok(res, result.row, undefined, result.created ? 201 : 200);
  })
);

router.post(
  '/me/query',
  authorize('worker'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const body = dayQuerySchema.parse(req.body);

    const attendance = await Attendance.findOne({
      _id: body.attendance_id,
      farm_id: farmId,
      worker_id: scope.userId
    })
      .populate('cycle_id', 'crop_name')
      .lean();

    if (!attendance) {
      throw new AppError(404, 'NOT_FOUND', 'Attendance record not found');
    }

    const [farm, worker] = await Promise.all([
      Farm.findById(farmId).select('owner_user_id').lean(),
      User.findById(scope.userId).select('name').lean()
    ]);

    if (!farm?.owner_user_id) {
      throw new AppError(404, 'NOT_FOUND', 'Farm owner not found');
    }

    const cycleObj = attendance.cycle_id as unknown as { crop_name?: string } | null;
    const cropLabel =
      cycleObj && typeof cycleObj === 'object' && 'crop_name' in cycleObj
        ? cycleObj.crop_name ?? ''
        : '';

    const notif = await notify(farm.owner_user_id.toString(), {
      farmId,
      type: 'worker_day_query',
      title: `Worker query for ${body.work_date}`,
      body: `${worker?.name ?? 'Worker'} (${body.work_date}${cropLabel ? ` • ${cropLabel}` : ''}): ${body.message}`,
      link: `/attendance?work_date=${body.work_date}`
    });

    await recordAudit({
      farmId,
      userId: scope.userId,
      action: 'CREATE_WORKER_QUERY',
      entity: 'attendance',
      entityId: attendance._id.toString(),
      after: { work_date: body.work_date, message: body.message, notification_id: notif.id },
      source: 'worker',
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });

    ok(res, { sent: true, id: notif.id }, undefined, 201);
  })
);

router.get(
  '/:id/ledger',
  requireAnyCapability('worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    if (scope.role === 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Partners cannot access worker advances or worker payment records'
      );
    }
    const workerId = String(req.params.id ?? '');
    if (scope.role === 'worker' && scope.userId !== workerId) {
      throw new AppError(404, 'NOT_FOUND', 'Worker not found');
    }
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const ledger = await getWorkerLedger(scope.farmId, workerId, { from, to });
    ok(res, ledger);
  })
);

router.get(
  '/:id/statement',
  requireAnyCapability('worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    if (scope.role === 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Partners cannot access worker advances or worker payment records'
      );
    }
    const workerId = String(req.params.id ?? '');
    if (scope.role === 'worker' && scope.userId !== workerId) {
      throw new AppError(404, 'NOT_FOUND', 'Worker not found');
    }
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const statement = await getWorkerLedger(scope.farmId, workerId, { from, to });
    ok(res, statement);
  })
);

router.get(
  '/:id/rates',
  requireAnyCapability('worker.read', 'attendance.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    if (scope.role === 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Partners cannot access worker rate or wage records'
      );
    }
    const workerId = String(req.params.id ?? '');
    if (scope.role === 'worker' && scope.userId !== workerId) {
      throw new AppError(404, 'NOT_FOUND', 'Worker not found');
    }
    const farmId = resolveWriteFarmId(req);
    const rates = await listWorkerRates(farmId, workerId);
    ok(res, rates);
  })
);

router.post(
  '/:id/rates',
  requireCapability('worker.write'),
  asyncHandler(async (req, res) => {
    const body = addWorkerRateSchema.parse(req.body);
    const created = await addWorkerRate(req, String(req.params.id ?? ''), body);
    ok(res, created, undefined, 201);
  })
);

router.get(
  '/:id',
  requireCapability('worker.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const worker = await scopedOne(User, req, { _id: req.params.id, role: 'worker' })
      .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
      .lean();
    if (!worker) {
      throw new AppError(404, 'NOT_FOUND', 'Worker not found');
    }
    const balance = scope.farmId
      ? await getWorkerBalance(scope.farmId, worker._id.toString())
      : { wages_earned_paise: 0, payments_made_paise: 0, balance_paise: 0, advances_outstanding_paise: 0 };

    ok(res, {
      ...serializeWorker(worker as unknown as Record<string, unknown>),
      ...balance
    });
  })
);

router.patch(
  '/:id',
  requireCapability('worker.write'),
  asyncHandler(async (req, res) => {
    const body = updateWorkerSchema.parse(req.body);
    const updated = await updateWorker(req, String(req.params.id ?? ''), body);
    ok(res, updated);
  })
);

router.put(
  '/:id',
  requireCapability('worker.write'),
  asyncHandler(async (req, res) => {
    const body = updateWorkerSchema.parse(req.body);
    const updated = await updateWorker(req, String(req.params.id ?? ''), body);
    ok(res, updated);
  })
);

router.delete(
  '/:id',
  requireCapability('worker.write'),
  asyncHandler(async (req, res) => {
    const body = voidBodySchema.parse(req.body ?? {});
    const archived = await archiveWorker(
      req,
      String(req.params.id ?? ''),
      body.reason ?? 'Deactivated by user'
    );
    ok(res, archived);
  })
);

export default router;
