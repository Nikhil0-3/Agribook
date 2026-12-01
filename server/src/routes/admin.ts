import { Router } from 'express';
import { getScope } from '../db/scope.js';
import { authenticate, authorize } from '../middleware/auth.js';
import {
  createMasterCategory,
  createMasterCrop,
  getAdminFarmDetail,
  getAdminMasters,
  getFarmUsage,
  getPlatformStats,
  impersonateUser,
  listAdminFarms,
  searchAdminAudit,
  updateAdminFarm,
  updateMasterCategory,
  updateMasterCrop
} from '../services/admin.service.js';
import { createFarm } from '../services/farm.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate, authorize('superadmin'));

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const data = await getPlatformStats();
    ok(res, data);
  })
);

router.get(
  '/farms',
  asyncHandler(async (req, res) => {
    const result = await listAdminFarms(req);
    ok(res, result.items, result.meta);
  })
);

router.post(
  '/farms',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await createFarm(req.body, {
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data, undefined, 201);
  })
);

router.get(
  '/farms/:id/usage',
  asyncHandler(async (req, res) => {
    const data = await getFarmUsage(String(req.params.id ?? ''));
    ok(res, data);
  })
);

router.get(
  '/farms/:id',
  asyncHandler(async (req, res) => {
    const data = await getAdminFarmDetail(String(req.params.id ?? ''));
    ok(res, data);
  })
);

router.patch(
  '/farms/:id',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await updateAdminFarm(String(req.params.id ?? ''), req.body, {
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data);
  })
);

router.post(
  '/impersonate/:userId',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await impersonateUser(scope.userId, String(req.params.userId ?? ''), {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data);
  })
);

router.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const result = await searchAdminAudit(req);
    ok(res, result.items, result.meta);
  })
);

router.get(
  '/masters',
  asyncHandler(async (_req, res) => {
    const data = await getAdminMasters();
    ok(res, data);
  })
);

router.post(
  '/masters/crops',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await createMasterCrop(req.body, {
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data, undefined, 201);
  })
);

router.patch(
  '/masters/crops/:id',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await updateMasterCrop(String(req.params.id ?? ''), req.body, {
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data);
  })
);

router.post(
  '/masters/categories',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await createMasterCategory(req.body, {
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data, undefined, 201);
  })
);

router.patch(
  '/masters/categories/:id',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await updateMasterCategory(String(req.params.id ?? ''), req.body, {
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data);
  })
);

export default router;
