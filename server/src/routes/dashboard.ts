import { Router } from 'express';
import { authenticate, requireCapability } from '../middleware/auth.js';
import { getDashboardSummary } from '../services/dashboard.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate, requireCapability('report.read'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const data = await getDashboardSummary(req);
    ok(res, data);
  })
);

export default router;
