import crypto from 'crypto';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import AuthSession from '../db/models/AuthSession.js';
import User from '../db/models/User.js';
import { getFarmFilter, getScope, resolveWriteFarmId } from '../db/scope.js';
import { authenticate, requireCapability } from '../middleware/auth.js';
import { loginLimiter, resetLimiter, webAuthnLimiter } from '../middleware/rateLimit.js';
import { getLastResetByUserIds, recordAudit } from '../services/auditService.js';
import {
  acceptPartnerInvite,
  eraseUserPersonalData,
  getAuthContext,
  listUserSessionsAndHistory,
  loginWithPassword,
  loginWithPin,
  logoutAllDevices,
  logoutUser,
  refreshAuthSession,
  requestOtp,
  resetUserPin,
  revokeUserSession,
  setInitialPin,
  verifyOtp
} from '../services/auth.service.js';
import { ALL_CAPABILITIES, ROLE_PERMISSIONS } from '../utils/permissions.js';
import { assertStrongPin } from '../utils/pinStrength.js';
import { assertPlanLimit } from '../services/plan.service.js';
import {
  createWebAuthnAuthenticationOptions,
  createWebAuthnRegistrationOptions,
  listUserWebAuthnCredentials,
  logClientWebAuthnFailure,
  removeUserWebAuthnCredential,
  verifyWebAuthnAuthentication,
  verifyWebAuthnRegistration
} from '../services/webauthn.service.js';
import { deactivateRecord } from '../services/voidService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parsePagination } from '../utils/pagination.js';
import { ok } from '../utils/respond.js';

const router = Router();

const otpRequestSchema = z.object({
  phone: z.string().trim().min(4, 'Valid phone number is required'),
  farmSlug: z.string().trim().optional()
});

const otpVerifySchema = z.object({
  phone: z.string().trim().min(4, 'Valid phone number is required'),
  code: z.string().trim().length(6, '6-digit code is required'),
  farmSlug: z.string().trim().optional()
});

const loginSchema = z
  .object({
    phone: z.string().trim().min(4, 'Phone number is required'),
    pin: z.string().trim().regex(/^\d{4}$/, '4-digit PIN is required').optional(),
    password: z.string().min(1).optional(),
    farmSlug: z.string().trim().optional(),
    remember_me: z.boolean().optional().default(true)
  })
  .refine((data) => Boolean(data.pin || data.password), {
    message: '4-digit PIN is required',
    path: ['pin']
  });

const refreshSchema = z.object({
  refresh_token: z.string().min(1, 'Refresh token is required')
});

const setPinSchema = z.object({
  pin: z.string().trim().regex(/^\d{4}$/, 'PIN must be exactly 4 digits')
});

const createUserSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  phone: z.string().trim().min(4, 'Phone is required'),
  pin: z.string().trim().regex(/^\d{4}$/, 'PIN must be 4 digits').optional(),
  birth_year: z.coerce.number().int().min(1920).max(2020).nullable().optional(),
  role: z.enum(['superadmin', 'owner', 'partner', 'worker', 'manager']),
  language: z.enum(['mr', 'hi', 'en']).optional().default('en'),
  farm_id: z.string().trim().nullable().optional()
});

const acceptInviteSchema = z.object({
  phone: z.string().trim().min(4, 'Phone number is required'),
  invite_code: z.string().trim().min(4, 'Invite code is required'),
  pin: z.string().trim().regex(/^\d{4}$/, 'PIN must be exactly 4 digits'),
  farmSlug: z.string().trim().optional(),
  remember_me: z.boolean().optional().default(true)
});

const patchUserSchema = z.object({
  name: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(4).optional(),
  role: z.enum(['superadmin', 'owner', 'partner', 'worker', 'manager']).optional(),
  language: z.enum(['mr', 'hi', 'en']).optional(),
  is_active: z.boolean().optional()
});

const resetPinSchema = z.object({
  pin: z.string().trim().regex(/^\d{4}$/, 'PIN must be 4 digits')
});

const voidBodySchema = z.object({
  reason: z.string().trim().min(1).optional()
});

router.post(
  '/otp/request',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = otpRequestSchema.parse(req.body);
    const result = await requestOtp(body.phone, body.farmSlug);
    ok(res, result);
  })
);

router.post(
  '/otp/verify',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = otpVerifySchema.parse(req.body);
    const session = await verifyOtp(body.phone, body.code, body.farmSlug, {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, session);
  })
);

router.post(
  '/accept-invite',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = acceptInviteSchema.parse(req.body);
    const session = await acceptPartnerInvite(
      {
        phone: body.phone,
        inviteCode: body.invite_code,
        pin: body.pin,
        farmSlug: body.farmSlug,
        rememberMe: body.remember_me
      },
      {
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      }
    );
    ok(res, session);
  })
);

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const meta = { ip: req.ip, userAgent: req.get('user-agent') ?? '' };
    if (body.password && !body.pin) {
      const session = await loginWithPassword(
        body.phone,
        body.password,
        body.farmSlug,
        body.remember_me,
        meta
      );
      ok(res, session);
      return;
    }
    const session = await loginWithPin(
      body.phone,
      body.pin ?? '',
      body.farmSlug,
      body.remember_me,
      meta
    );
    ok(res, session);
  })
);

const webAuthnRegisterVerifySchema = z.object({
  response: z.record(z.unknown()),
  device_label: z.string().trim().max(120).optional().default('')
});

const webAuthnLoginOptionsSchema = z
  .object({
    credential_id: z.string().trim().min(1).optional(),
    allowCredentials: z
      .array(z.object({ id: z.string().trim().min(1) }))
      .min(1)
      .optional(),
    refresh_token: z.string().min(1).optional()
  })
  .refine(
    (data) => Boolean(data.credential_id || data.allowCredentials?.length || data.refresh_token),
    {
      message: 'credential_id or allowCredentials is required'
    }
  );

const webAuthnLoginVerifySchema = z.object({
  response: z.record(z.unknown()),
  remember_me: z.boolean().optional(),
  refresh_token: z.string().min(1).optional()
});

const webAuthnFailureLogSchema = z.object({
  credential_id: z.string().trim().max(300).optional(),
  error_name: z.string().trim().max(120).optional(),
  reason: z.string().trim().min(1).max(500),
  stage: z.enum(['registration', 'authentication']).optional()
});

function getWebAuthnRequestMeta(req: {
  get(name: string): string | undefined;
  ip?: string;
}) {
  return {
    origin: req.get('origin') ?? undefined,
    host: req.get('host') ?? undefined,
    forwardedHost: req.get('x-forwarded-host') ?? undefined,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  };
}

router.get(
  '/webauthn/credentials',
  authenticate,
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const credentials = await listUserWebAuthnCredentials(scope.userId);
    ok(res, credentials);
  })
);

router.post(
  '/webauthn/register/options',
  authenticate,
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const options = await createWebAuthnRegistrationOptions(
      scope.userId,
      getWebAuthnRequestMeta(req)
    );
    ok(res, options);
  })
);

router.post(
  '/webauthn/register/verify',
  authenticate,
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = webAuthnRegisterVerifySchema.parse(req.body);
    const saved = await verifyWebAuthnRegistration(
      scope.userId,
      body.response as unknown as RegistrationResponseJSON,
      body.device_label,
      getWebAuthnRequestMeta(req)
    );
    ok(res, saved, undefined, 201);
  })
);

router.delete(
  '/webauthn/credentials/:id',
  authenticate,
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await removeUserWebAuthnCredential(
      scope.userId,
      String(req.params.id ?? ''),
      getWebAuthnRequestMeta(req)
    );
    ok(res, result);
  })
);

router.post(
  '/webauthn/login/options',
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const body = webAuthnLoginOptionsSchema.parse(req.body);
    const options = await createWebAuthnAuthenticationOptions(
      {
        credentialId: body.credential_id,
        allowCredentialIds: body.allowCredentials?.map((item) => item.id),
        refreshToken: body.refresh_token
      },
      getWebAuthnRequestMeta(req)
    );
    ok(res, options);
  })
);

router.post(
  '/webauthn/login/verify',
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const body = webAuthnLoginVerifySchema.parse(req.body);
    const session = await verifyWebAuthnAuthentication(
      {
        response: body.response as unknown as AuthenticationResponseJSON,
        rememberMe: body.remember_me,
        refreshToken: body.refresh_token
      },
      getWebAuthnRequestMeta(req)
    );
    ok(res, session);
  })
);

router.post(
  '/webauthn/failure-log',
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const body = webAuthnFailureLogSchema.parse(req.body);
    await logClientWebAuthnFailure(body, getWebAuthnRequestMeta(req));
    ok(res, { logged: true });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const { refresh_token } = refreshSchema.parse(req.body);
    const session = await refreshAuthSession(refresh_token, {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, session);
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    await logoutUser(scope.userId, scope.sessionId);
    ok(res, { logged_out: true });
  })
);

router.post(
  '/logout-all',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await logoutAllDevices(scope.userId, {
      farmId: scope.farmId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result);
  })
);

router.get(
  '/sessions',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await listUserSessionsAndHistory(scope.userId, scope.sessionId);
    ok(res, result);
  })
);

router.delete(
  '/sessions/:sessionId',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await revokeUserSession(scope.userId, String(req.params.sessionId ?? ''), {
      farmId: scope.farmId,
      role: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result);
  })
);

router.get(
  '/permissions',
  authenticate,
  asyncHandler(async (_req, res) => {
    ok(res, {
      capabilities: [...ALL_CAPABILITIES],
      roles: ROLE_PERMISSIONS
    });
  })
);

router.post(
  '/set-pin',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const { pin } = setPinSchema.parse(req.body);
    await setInitialPin(scope.userId, pin, {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, { pin_set: true, must_change_pin: false });
  })
);

const patchSelfProfileSchema = z.object({
  phone: z.string().trim().min(4, 'Valid phone is required').optional(),
  language: z.enum(['mr', 'hi', 'en']).optional(),
  use_english_numerals: z.boolean().optional()
});

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const context = await getAuthContext(scope.userId);
    ok(res, context);
  })
);

router.patch(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = patchSelfProfileSchema.parse(req.body);
    const target = await User.findOne({ _id: scope.userId, is_active: true });
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    const before = {
      phone: target.phone,
      language: target.language,
      use_english_numerals: Boolean(target.use_english_numerals)
    };
    if (body.phone !== undefined && body.phone !== target.phone) {
      const conflict = await User.findOne({
        farm_id: target.farm_id,
        phone: body.phone,
        _id: { $ne: target._id }
      })
        .select('_id')
        .lean();
      if (conflict) {
        throw new AppError(409, 'DUPLICATE_PHONE', 'Phone number already exists on this farm', {
          phone: 'Phone number already exists on this farm'
        });
      }
      target.phone = body.phone;
    }
    if (body.language !== undefined) {
      target.language = body.language;
    }
    if (body.use_english_numerals !== undefined) {
      target.use_english_numerals = body.use_english_numerals;
    }

    await target.save();
    await recordAudit({
      farmId: scope.farmId,
      userId: scope.userId,
      action: 'UPDATE_OWN_PROFILE',
      entity: 'users',
      entityId: target._id.toString(),
      before,
      after: {
        phone: target.phone,
        language: target.language,
        use_english_numerals: Boolean(target.use_english_numerals)
      },
      source: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });

    const context = await getAuthContext(scope.userId);
    ok(res, context);
  })
);

router.post(
  '/users',
  authenticate,
  requireCapability('user.manage'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = createUserSchema.parse(req.body);

    if (scope.role === 'owner' && !['partner', 'worker', 'manager'].includes(body.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Owners can only create partner, worker, or manager accounts');
    }

    const targetFarmId =
      scope.role === 'superadmin' ? (body.farm_id ?? null) : resolveWriteFarmId(req);

    await assertPlanLimit({ farmId: targetFarmId, limitName: 'users' });

    // Hostile-owner defense: partners always onboard via a one-time invite code, never owner-chosen PIN.
    if (body.role === 'partner') {
      const inviteCode = String(crypto.randomInt(100000, 1000000));
      const inviteHash = await bcrypt.hash(inviteCode, 10);
      const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const created = await User.create({
        farm_id: targetFarmId,
        name: body.name,
        phone: body.phone,
        role: body.role,
        pin_hash: '',
        invite_code_hash: inviteHash,
        invite_expires_at: inviteExpiresAt,
        birth_year: body.birth_year ?? null,
        language: body.language,
        created_by: scope.userId
      });

      await recordAudit({
        farmId: targetFarmId,
        userId: scope.userId,
        action: 'USER_CREATED',
        entity: 'users',
        entityId: created._id.toString(),
        after: { name: created.name, role: created.role, onboarded_via: 'invite' },
        source: scope.role,
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      });

      ok(
        res,
        {
          id: created._id.toString(),
          name: created.name,
          phone: created.phone,
          role: created.role,
          language: created.language,
          farm_id: created.farm_id ? created.farm_id.toString() : null,
          invite: {
            code: inviteCode,
            expires_at: inviteExpiresAt.toISOString()
          }
        },
        undefined,
        201
      );
      return;
    }

    if (!body.pin) {
      throw new AppError(400, 'VALIDATION_FAILED', 'PIN must be 4 digits', {
        pin: '4-digit PIN is required'
      });
    }
    assertStrongPin(body.pin, { birthYear: body.birth_year ?? null });
    const pinHash = await bcrypt.hash(body.pin, 10);

    const created = await User.create({
      farm_id: targetFarmId,
      name: body.name,
      phone: body.phone,
      role: body.role,
      pin_hash: pinHash,
      birth_year: body.birth_year ?? null,
      language: body.language,
      created_by: scope.userId
    });

    await recordAudit({
      farmId: targetFarmId,
      userId: scope.userId,
      action: 'USER_CREATED',
      entity: 'users',
      entityId: created._id.toString(),
      after: { name: created.name, role: created.role },
      source: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });

    ok(
      res,
      {
        id: created._id.toString(),
        name: created.name,
        phone: created.phone,
        role: created.role,
        language: created.language,
        farm_id: created.farm_id ? created.farm_id.toString() : null
      },
      undefined,
      201
    );
  })
);

router.get(
  '/users',
  authenticate,
  requireCapability('user.manage'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const { page, limit, skip } = parsePagination(req);
    const filter: Record<string, unknown> =
      scope.role === 'superadmin' && !scope.farmId ? {} : getFarmFilter(req);
    if (typeof req.query.role === 'string' && req.query.role.trim()) {
      filter.role = req.query.role.trim();
    }

    const [users, total] = await Promise.all([
      User.find(filter)
        .select('-pin_hash -password_hash -refresh_token_hash -otp_hash -invite_code_hash')
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter)
    ]);

    const resetMap = await getLastResetByUserIds(users.map((u) => u._id.toString()));

    ok(
      res,
      users.map((u) => {
        const id = u._id.toString();
        return {
          ...u,
          id,
          farm_id: u.farm_id ? u.farm_id.toString() : null,
          must_change_pin: Boolean(u.must_change_pin),
          last_reset: resetMap.get(id) ?? null
        };
      }),
      buildMeta(page, limit, total)
    );
  })
);

router.patch(
  '/users/:id',
  authenticate,
  requireCapability('user.manage'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = patchUserSchema.parse(req.body);
    const target = await User.findById(req.params.id);

    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }

    const targetFarm = target.farm_id ? target.farm_id.toString() : null;
    if (scope.role !== 'superadmin' && targetFarm !== scope.farmId) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }
    if (scope.role === 'owner' && body.role && !['partner', 'worker', 'manager'].includes(body.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot promote user to this role');
    }

    const wasActive = target.is_active;
    if (!wasActive && body.is_active === true && targetFarm) {
      await assertPlanLimit({ farmId: targetFarm, limitName: 'users' });
    }
    if (body.name !== undefined) target.name = body.name;
    if (body.phone !== undefined) target.phone = body.phone;
    if (body.role !== undefined) target.role = body.role;
    if (body.language !== undefined) target.language = body.language;
    if (body.is_active !== undefined) {
      target.is_active = body.is_active;
      if (!body.is_active) {
        target.refresh_token_hash = '';
      }
    }

    await target.save();
    if (body.is_active === false) {
      await AuthSession.updateMany(
        { user_id: target._id, revoked_at: null },
        { $set: { revoked_at: new Date() } }
      );
    }

    await recordAudit({
      farmId: targetFarm,
      userId: scope.userId,
      action:
        wasActive && target.is_active === false
          ? 'USER_DEACTIVATED'
          : !wasActive && target.is_active === true
            ? 'USER_REACTIVATED'
            : 'USER_UPDATED',
      entity: 'users',
      entityId: target._id.toString(),
      after: { name: target.name, role: target.role, is_active: target.is_active },
      source: scope.role,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, {
      id: target._id.toString(),
      name: target.name,
      phone: target.phone,
      role: target.role,
      language: target.language,
      is_active: target.is_active
    });
  })
);

router.post(
  '/users/:id/reset-pin',
  authenticate,
  resetLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const { pin } = resetPinSchema.parse(req.body);
    const result = await resetUserPin(scope, String(req.params.id ?? ''), pin, {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result);
  })
);

const eraseConfirmSchema = z.object({
  confirm: z.literal('DELETE', { errorMap: () => ({ message: 'Type DELETE to confirm data erasure' }) }),
  reason: z.string().trim().max(300).optional()
});

router.post(
  '/users/:id/erase',
  authenticate,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = eraseConfirmSchema.parse(req.body ?? {});
    const targetId = String(req.params.id ?? '');
    if (scope.role !== 'owner' && scope.role !== 'superadmin' && scope.userId !== targetId) {
      throw new AppError(403, 'FORBIDDEN', 'Only owners/superadmins or the account holder can erase user data');
    }
    const result = await eraseUserPersonalData(scope, targetId, {
      reason: body.reason,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result);
  })
);

router.delete(
  '/users/:id',
  authenticate,
  requireCapability('user.manage'),
  asyncHandler(async (req, res) => {
    const body = voidBodySchema.parse(req.body ?? {});
    const doc = await deactivateRecord(
      User,
      'user',
      String(req.params.id ?? ''),
      body.reason ?? 'Deactivated by owner',
      req
    );
    ok(res, { id: doc._id.toString(), is_active: false });
  })
);

export default router;
