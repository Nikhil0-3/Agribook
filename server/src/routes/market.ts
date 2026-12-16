import { Router } from 'express';
import { z } from 'zod';
import { logger } from '../config/logger.js';
import { getScope, resolveWriteFarmId } from '../db/scope.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { attachScope } from '../middleware/scope.js';
import {
  getMarketCommodities,
  getMarketCommodityDetail,
  getMarketDistricts,
  getMarketForecast,
  getMarketPrices,
  getMarketTrend,
  getRecentMarketPrices,
  getYourCropsToday,
  listCommoditiesMaster,
  listMarketMandis,
  listMarketSyncRuns,
  MarketSyncBudgetExhaustedError,
  searchMarketCommodities,
  syncFarmMandiPrices,
  updateCommodityMaster
} from '../services/mandi.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/respond.js';

const recentQuerySchema = z.object({
  commodity: z.string().trim().min(1, 'Commodity is required'),
  market: z.string().trim().optional(),
  days: z.coerce.number().int().min(1).max(30).optional().default(3)
});

const forecastQuerySchema = z.object({
  commodity: z.string().trim().min(1, 'Commodity is required'),
  market: z.string().trim().optional()
});

const refreshBodySchema = z
  .object({
    mode: z.enum(['live', 'manual']).optional().default('manual')
  })
  .optional()
  .default({ mode: 'manual' });

const router = Router();
router.use(authenticate, attachScope);

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await searchMarketCommodities({
      farmId: scope.farmId,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      district: typeof req.query.district === 'string' ? req.query.district : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined
    });
    ok(res, data);
  })
);

router.get(
  '/commodity/:key',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const key = String(req.params.key ?? '').trim();
    if (!key) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Commodity key is required');
    }
    const daysRaw = req.query.days ? Number(req.query.days) : 30;
    const radiusRaw =
      typeof req.query.radius_km === 'string' ? req.query.radius_km.trim() : undefined;
    const data = await getMarketCommodityDetail({
      farmId: scope.farmId,
      key,
      district: typeof req.query.district === 'string' ? req.query.district : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      days: Number.isFinite(daysRaw) ? daysRaw : 30,
      radius_km: radiusRaw
    });
    ok(res, data);
  })
);

router.get(
  '/mandis',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await listMarketMandis({
      farmId: scope.farmId,
      district: typeof req.query.district === 'string' ? req.query.district : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined
    });
    ok(res, data);
  })
);

router.get(
  '/commodities-master',
  asyncHandler(async (req, res) => {
    const items = await listCommoditiesMaster({
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined
    });
    res.setHeader('Cache-Control', 'private, max-age=1800');
    ok(res, { items: items.slice(0, 200) });
  })
);

router.patch(
  '/commodities-master/:key',
  authorize('owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const key = String(req.params.key ?? '').trim();
    const updated = await updateCommodityMaster(key, req.body);
    ok(res, updated);
  })
);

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
        last_sync_at: data.last_sync_at,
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
    res.setHeader('Cache-Control', 'private, max-age=1800');
    ok(res, data);
  })
);

router.get(
  '/districts',
  asyncHandler(async (req, res) => {
    const commodity =
      typeof req.query.commodity === 'string' ? req.query.commodity : undefined;
    const data = await getMarketDistricts(commodity);
    res.setHeader('Cache-Control', 'private, max-age=1800');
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

router.get(
  '/recent',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const parsed = recentQuerySchema.parse(req.query);
    const data = await getRecentMarketPrices({
      farmId: scope.farmId,
      commodity: parsed.commodity,
      market: parsed.market || undefined,
      days: parsed.days
    });
    ok(res, data);
  })
);

router.get(
  '/forecast',
  asyncHandler(async (req, res) => {
    const parsed = forecastQuerySchema.parse(req.query);
    const data = await getMarketForecast({
      commodity: parsed.commodity,
      market: parsed.market || undefined
    });
    ok(res, data);
  })
);

router.get(
  '/sync-runs',
  asyncHandler(async (req, res) => {
    const rawLimit = req.query.limit ? Number(req.query.limit) : 20;
    const bounded = Math.min(200, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 20));
    const runs = await listMarketSyncRuns(bounded);
    ok(res, runs);
  })
);

router.post(
  '/refresh',
  authorize('owner', 'superadmin'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const body = refreshBodySchema.parse(req.body);
    const mode =
      req.query.mode === 'live' ? 'live' : req.query.mode === 'manual' ? 'manual' : body.mode;

    try {
      const summary = await syncFarmMandiPrices(farmId, {
        force: true,
        enforceCooldown60s: true,
        enforceDailyBudget: true,
        mode,
        actorUserId: scope.userId
      });

      logger.info(
        {
          who: scope.userId,
          role: scope.role,
          farm_id: farmId,
          mode,
          source: summary.source,
          status: summary.status,
          duration_ms: summary.duration_ms,
          rows: summary.rows_upserted,
          pages_fetched: summary.pages_fetched,
          upstream_status: summary.upstream_status,
          upstream_body_snippet: summary.upstream_body_snippet,
          cooldown_active: summary.cooldown_active,
          cooldown_remaining_seconds: summary.cooldown_remaining_seconds,
          budget_used: summary.budget_used,
          budget_limit: summary.budget_limit
        },
        'Market refresh handled'
      );

      ok(res, { ...summary, mode });
    } catch (err) {
      if (err instanceof MarketSyncBudgetExhaustedError) {
        logger.warn(
          {
            who: scope.userId,
            role: scope.role,
            farm_id: farmId,
            mode,
            duration_ms: 0,
            rows: 0,
            budget_used: err.budgetUsed,
            budget_limit: err.budgetLimit,
            code: err.code
          },
          'Market refresh rejected: daily sync budget exhausted'
        );

        res.status(429).json({
          error: {
            code: err.code,
            message: err.message,
            fields: {
              budget_used: String(err.budgetUsed),
              budget_limit: String(err.budgetLimit),
              ...(err.cached.last_sync_at ? { last_sync_at: err.cached.last_sync_at } : {})
            }
          },
          data: err.cached
        });
        return;
      }
      throw err;
    }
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
