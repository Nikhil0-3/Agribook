import { Router } from 'express';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import {
  getWeatherAdvisories,
  getWeatherCurrent,
  getWeatherForecast
} from '../services/weather.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

router.get(
  '/current',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const placeId = typeof req.query.place_id === 'string' ? req.query.place_id : undefined;
    const data = await getWeatherCurrent(scope.userId, scope.farmId, placeId);
    ok(res, data);
  })
);

router.get(
  '/forecast',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const placeId = typeof req.query.place_id === 'string' ? req.query.place_id : undefined;
    const days = req.query.days ? Number(req.query.days) : 7;
    const data = await getWeatherForecast(
      scope.userId,
      scope.farmId,
      placeId,
      Number.isFinite(days) ? days : 7
    );
    ok(res, data);
  })
);

router.get(
  '/advisories',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const placeId = typeof req.query.place_id === 'string' ? req.query.place_id : undefined;
    const cycleId = typeof req.query.cycle_id === 'string' ? req.query.cycle_id : undefined;
    const data = await getWeatherAdvisories({
      userId: scope.userId,
      farmId: scope.farmId,
      placeId,
      cycleId
    });
    ok(res, data);
  })
);

export default router;
