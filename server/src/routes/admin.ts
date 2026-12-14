import { Router } from 'express';
import { z } from 'zod';
import { getScope } from '../db/scope.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { resetLimiter } from '../middleware/rateLimit.js';
import {
  createMasterCategory,
  createMasterCrop,
  exportAdminAuditCsv,
  getAdminFarmDetail,
  getAdminMasters,
  getFarmUsage,
  getPlatformStats,
  impersonateUser,
  listAdminFarms,
  searchAdminAudit,
  searchAdminUsersByPhone,
  updateAdminFarm,
  updateMasterCategory,
  updateMasterCrop
} from '../services/admin.service.js';
import { resetUserPassword, resetUserPin } from '../services/auth.service.js';
import { createFarm } from '../services/farm.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate, authorize('superadmin'));

const adminResetPinSchema = z.object({
  pin: z.string().trim().regex(/^\d{4}$/, 'PIN must be exactly 4 digits')
});

const adminResetPasswordSchema = z.object({
  password: z.string().min(6, 'Password must be at least 6 characters')
});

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
    const data = await getAdminFarmDetail(String(req.params.id ?? ''), {
      page: typeof req.query.page === 'string' ? req.query.page : undefined,
      limit: typeof req.query.limit === 'string' ? req.query.limit : undefined
    });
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

const impersonateBodySchema = z.object({
  reason: z.string().trim().min(5, 'Reason (at least 5 characters) is required').max(500)
});

router.post(
  '/impersonate/:userId',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = impersonateBodySchema.parse(req.body ?? {});
    const data = await impersonateUser(
      scope.userId,
      String(req.params.userId ?? ''),
      { reason: body.reason },
      {
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      }
    );
    ok(res, data);
  })
);

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const data = await searchAdminUsersByPhone(String(req.query.phone ?? ''));
    ok(res, data);
  })
);

router.post(
  '/users/:id/reset-pin',
  resetLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const { pin } = adminResetPinSchema.parse(req.body);
    const data = await resetUserPin(scope, String(req.params.id ?? ''), pin, {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data);
  })
);

router.post(
  '/users/:id/reset-password',
  resetLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const { password } = adminResetPasswordSchema.parse(req.body);
    const data = await resetUserPassword(scope, String(req.params.id ?? ''), password, {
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
  '/audit/export',
  asyncHandler(async (req, res) => {
    const exported = await exportAdminAuditCsv(req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('X-Audit-Export-Count', String(exported.count));
    res.send(exported.csv);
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
