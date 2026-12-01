import { Router } from 'express';
import mongoose from 'mongoose';
import Attendance from '../db/models/Attendance.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import Notification from '../db/models/Notification.js';
import Partnership from '../db/models/Partnership.js';
import Sale from '../db/models/Sale.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

router.get(
  '/state',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const rawSince = typeof req.query.since === 'string' ? req.query.since.trim() : '';

    let sinceDate: Date | null = null;
    if (rawSince) {
      const parsed = new Date(rawSince);
      if (Number.isNaN(parsed.getTime())) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid since timestamp', {
          since: 'Must be a valid ISO timestamp'
        });
      }
      sinceDate = parsed;
    }

    const serverTime = new Date();
    const updatedFilter = sinceDate ? { updated_at: { $gt: sinceDate } } : {};
    const farmFilter = scope.farmId ? { farm_id: new mongoose.Types.ObjectId(scope.farmId) } : {};

    const cycleObjIds = scope.cycleIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const cycleMatch =
      scope.role === 'partner'
        ? { ...farmFilter, _id: { $in: cycleObjIds }, ...updatedFilter }
        : { ...farmFilter, ...updatedFilter };

    const entityCycleMatch =
      scope.role === 'partner'
        ? { ...farmFilter, cycle_id: { $in: cycleObjIds }, ...updatedFilter }
        : { ...farmFilter, ...updatedFilter };

    const attendanceMatch =
      scope.role === 'worker'
        ? { ...farmFilter, worker_id: new mongoose.Types.ObjectId(scope.userId), ...updatedFilter }
        : entityCycleMatch;

    const paymentMatch =
      scope.role === 'worker'
        ? { ...farmFilter, worker_id: new mongoose.Types.ObjectId(scope.userId), ...updatedFilter }
        : scope.role === 'partner'
          ? null
          : { ...farmFilter, ...updatedFilter };

    const partnershipMatch =
      scope.role === 'partner'
        ? { ...farmFilter, partner_user_id: new mongoose.Types.ObjectId(scope.userId), ...updatedFilter }
        : scope.role === 'worker'
          ? null
          : { ...farmFilter, ...updatedFilter };

    const requestMatch =
      scope.role === 'partner'
        ? { ...farmFilter, requested_by: new mongoose.Types.ObjectId(scope.userId), ...updatedFilter }
        : scope.role === 'worker'
          ? null
          : { ...farmFilter, ...updatedFilter };

    const [
      cycles,
      expenses,
      sales,
      attendance,
      workerPayments,
      partnerships,
      requests,
      notifications
    ] = await Promise.all([
      scope.role === 'worker' ? Promise.resolve(0) : CropCycle.countDocuments(cycleMatch),
      scope.role === 'worker' ? Promise.resolve(0) : Expense.countDocuments(entityCycleMatch),
      scope.role === 'worker' ? Promise.resolve(0) : Sale.countDocuments(entityCycleMatch),
      Attendance.countDocuments(attendanceMatch),
      paymentMatch ? WorkerPayment.countDocuments(paymentMatch) : Promise.resolve(0),
      partnershipMatch ? Partnership.countDocuments(partnershipMatch) : Promise.resolve(0),
      requestMatch ? ChangeRequest.countDocuments(requestMatch) : Promise.resolve(0),
      Notification.countDocuments({
        user_id: new mongoose.Types.ObjectId(scope.userId),
        ...(sinceDate ? { created_at: { $gt: sinceDate } } : {})
      })
    ]);

    const counts = {
      cycles,
      expenses,
      sales,
      attendance,
      worker_payments: workerPayments,
      partnerships,
      requests,
      notifications
    };

    const totalChanged = Object.values(counts).reduce((sum, n) => sum + n, 0);

    ok(res, {
      server_time: serverTime.toISOString(),
      since: sinceDate ? sinceDate.toISOString() : null,
      counts,
      total_changed: totalChanged
    });
  })
);

export default router;
