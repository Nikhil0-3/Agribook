import { Router } from 'express';
import { authenticate, requireCapability } from '../middleware/auth.js';
import { getReceivables } from '../services/sale.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requireCapability('sale.read'),
  asyncHandler(async (req, res) => {
    const data = await getReceivables(req);
    ok(res, data);
  })
);

export default router;
