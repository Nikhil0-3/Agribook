import { Router } from 'express';
import { getScope, resolveWriteFarmId } from '../db/scope.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { attachScope } from '../middleware/scope.js';
import {
  getMarketCommodities,
  getMarketDistricts,
  getMarketPrices,
  getMarketTrend,
  getYourCropsToday,
  syncFarmMandiPrices
} from '../services/mandi.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate, attachScope);

router.get(
  '/prices',
  asyncHandler(async (req, res) => {
    const data = await getMarketPrices(req);
    ok(
      res,
      {
        items: data.items,
        arrival_date: data.arrival_date,
        fetched_at: data.fetched_at,
        is_fallback_date: data.is_fallback_date
      },
      data.meta
    );
  })
);

router.get(
  '/commodities',
  asyncHandler(async (_req, res) => {
    const data = await getMarketCommodities();
    ok(res, data);
  })
);

router.get(
  '/districts',
  asyncHandler(async (req, res) => {
    const commodity =
      typeof req.query.commodity === 'string' ? req.query.commodity : undefined;
    const data = await getMarketDistricts(commodity);
    ok(res, data);
  })
);

router.get(
  '/trend',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const commodity =
      typeof req.query.commodity === 'string' ? req.query.commodity.trim() : '';
    if (!commodity) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Commodity is required', {
        commodity: 'Commodity is required'
      });
    }
    const market = typeof req.query.market === 'string' ? req.query.market : undefined;
    const days = req.query.days ? Number(req.query.days) : 30;
    const data = await getMarketTrend({
      farmId: scope.farmId,
      commodity,
      market,
      days: Number.isFinite(days) ? days : 30
    });
    ok(res, data);
  })
);

router.get(
  '/your-crops',
  asyncHandler(async (req, res) => {
    const data = await getYourCropsToday(req);
    ok(res, data);
  })
);

router.post(
  '/refresh',
  authorize('owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const summary = await syncFarmMandiPrices(farmId, {
      force: true,
      enforceCooldown60s: true,
      actorUserId: scope.userId
    });
    ok(res, summary);
  })
);

// Compatibility alias for existing dashboard hook
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const data = await getYourCropsToday(req);
    ok(res, { prices: data.items, arrival_date: data.arrival_date, fetched_at: data.fetched_at });
  })
);

export default router;
