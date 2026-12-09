import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import User from '../db/models/User.js';
import type { AuthTokenPayload, RequestScope, UserRole } from '../types/express.js';
import { AppError } from '../utils/errors.js';
import { getCapabilitiesForRole, type Capability } from '../utils/permissions.js';
import { getLastResetByUserIds, recordAudit, type LastResetInfo } from './auditService.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_WINDOW_MS = 60 * 60 * 1000;
const OTP_MAX_PER_HOUR = 3;

function digestRefreshToken(token: string): string {
  // Hash full JWT with SHA-256 (64 hex chars) before bcrypt so bcrypt's 72-byte limit never ignores jti/exp/sig.
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export interface SessionResponse {
  token: string;
  refresh_token: string;
  needs_pin: boolean;
  user: {
    id: string;
    phone: string;
    role: UserRole;
    name: string;
    language: string;
    farm_id: string | null;
    must_change_pin: boolean;
    village?: string;
    wage_type?: string;
    daily_rate_paise?: number;
    hourly_rate_paise?: number;
    piece_rate_paise?: number;
  };
  farm: Record<string, unknown> | null;
  capabilities: Capability[];
  pending_requests_count: number;
  market_enabled: boolean;
  weather_api_enabled: boolean;
}

async function countPendingRequestsForUser(
  userId: string,
  role: UserRole,
  farmId: string | null
): Promise<number> {
  if (!farmId) return 0;
  if (role === 'partner') {
    return ChangeRequest.countDocuments({
      farm_id: farmId,
      requested_by: userId,
      status: 'pending'
    });
  }
  if (role === 'owner' || role === 'superadmin') {
    return ChangeRequest.countDocuments({
      farm_id: farmId,
      status: 'pending'
    });
  }
  return 0;
}

async function resolveFarmScopeClaims(userId: string, role: UserRole, farmId: string | null) {
  let partnershipIds: string[] = [];
  if (role === 'partner' && farmId) {
    const rows = await Partnership.find({ farm_id: farmId, partner_user_id: userId })
      .select('_id')
      .lean();
    partnershipIds = rows.map((r) => r._id.toString());
  }
  const workerId = role === 'worker' ? userId : null;
  return { partnershipIds, workerId };
}

export function getRefreshTokenExpiresIn(role: UserRole, rememberMe = true): '12h' | '7d' | '30d' {
  if (!rememberMe) {
    return '12h';
  }
  return role === 'superadmin' ? '7d' : '30d';
}

export async function issueSessionForUser(
  userId: string,
  options: { rememberMe?: boolean } = {}
): Promise<SessionResponse> {
  const user = await User.findOne({ _id: userId, is_active: true });
  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'User account not found or inactive');
  }

  const role = user.role as UserRole;
  const farmId = user.farm_id ? user.farm_id.toString() : null;
  const farmDoc = farmId ? await Farm.findById(farmId).lean() : null;
  if (role !== 'superadmin' && farmDoc && !farmDoc.is_active) {
    throw new AppError(
      403,
      'FARM_SUSPENDED',
      'Your farm account has been suspended. Please contact support.'
    );
  }

  const { partnershipIds, workerId } = await resolveFarmScopeClaims(
    user._id.toString(),
    role,
    farmId
  );

  const payload: AuthTokenPayload = {
    id: user._id.toString(),
    phone: user.phone,
    role,
    name: user.name,
    farm_id: farmId,
    partnership_ids: partnershipIds,
    worker_id: workerId
  };

  const rememberMe = options.rememberMe !== false;
  const refreshExpiresIn = getRefreshTokenExpiresIn(role, rememberMe);

  const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign(
    { id: payload.id, type: 'refresh', jti: crypto.randomUUID(), remember_me: rememberMe },
    env.JWT_REFRESH_SECRET,
    { expiresIn: refreshExpiresIn }
  );

  user.refresh_token_hash = await bcrypt.hash(digestRefreshToken(refreshToken), 10);
  user.last_login_at = new Date();
  await user.save();

  const farm = farmDoc ? { ...farmDoc, id: farmDoc._id.toString() } : null;
  const capabilities = getCapabilitiesForRole(role);
  const pendingRequestsCount = await countPendingRequestsForUser(payload.id, role, farmId);

  return {
    token,
    refresh_token: refreshToken,
    needs_pin: !user.pin_hash,
    user: {
      id: payload.id,
      phone: user.phone,
      role,
      name: user.name,
      language: user.language,
      farm_id: farmId,
      must_change_pin: Boolean(user.must_change_pin),
      village: user.village,
      wage_type: user.wage_type,
      daily_rate_paise: user.daily_rate_paise,
      hourly_rate_paise: user.hourly_rate_paise,
      piece_rate_paise: user.piece_rate_paise
    },
    farm,
    capabilities,
    pending_requests_count: pendingRequestsCount,
    market_enabled: Boolean(env.APMC_API_KEY && env.APMC_API_KEY.trim()),
    weather_api_enabled: Boolean(env.WEATHER_API_KEY && env.WEATHER_API_KEY.trim())
  };
}

async function findActiveUserByPhone(phone: string, farmSlug?: string) {
  const cleanPhone = phone.trim();
  if (farmSlug && farmSlug.trim()) {
    const farm = await Farm.findOne({ slug: farmSlug.trim().toLowerCase() }).lean();
    if (!farm) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
    }
    if (!farm.is_active) {
      throw new AppError(
        403,
        'FARM_SUSPENDED',
        'Your farm account has been suspended. Please contact support.'
      );
    }
    return User.findOne({ farm_id: farm._id, phone: cleanPhone, is_active: true });
  }

  const users = await User.find({ phone: cleanPhone, is_active: true }).limit(2);
  if (users.length > 1) {
    throw new AppError(
      400,
      'FARM_SELECTION_REQUIRED',
      'Multiple farms match this phone; specify farmSlug'
    );
  }
  return users[0] ?? null;
}

export async function loginWithPin(
  phone: string,
  pin: string,
  farmSlug?: string,
  rememberMe = true
): Promise<SessionResponse> {
  const user = await findActiveUserByPhone(phone, farmSlug);
  if (!user || !user.pin_hash) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
  }

  const valid = await bcrypt.compare(pin, user.pin_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
  }

  return issueSessionForUser(user._id.toString(), { rememberMe });
}

export async function loginWithPassword(
  phone: string,
  password: string,
  farmSlug?: string,
  rememberMe = true
): Promise<SessionResponse> {
  const cleanPhone = phone.trim();
  let user = await User.findOne({ phone: cleanPhone, role: 'superadmin', is_active: true });
  if (!user) {
    if (farmSlug && farmSlug.trim()) {
      const farm = await Farm.findOne({ slug: farmSlug.trim().toLowerCase(), is_active: true }).lean();
      if (farm) {
        user = await User.findOne({ farm_id: farm._id, phone: cleanPhone, is_active: true });
      }
    } else {
      const matches = await User.find({
        phone: cleanPhone,
        is_active: true,
        password_hash: { $ne: '' }
      }).limit(2);
      if (matches.length === 1) {
        user = matches[0] ?? null;
      }
    }
  }
  if (!user || !user.password_hash) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  return issueSessionForUser(user._id.toString(), { rememberMe });
}

export async function requestOtp(
  phone: string,
  farmSlug?: string
): Promise<{ sent: boolean; expires_in_seconds: number; code?: string }> {
  const user = await findActiveUserByPhone(phone, farmSlug);
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'No active account found for this phone number');
  }

  const now = new Date();
  const windowStart = user.otp_window_start;
  const inWindow = windowStart && now.getTime() - windowStart.getTime() < OTP_WINDOW_MS;

  if (inWindow && user.otp_sent_count >= OTP_MAX_PER_HOUR) {
    throw new AppError(429, 'RATE_LIMITED', 'Maximum 3 OTP requests allowed per hour');
  }

  const code = String(crypto.randomInt(100000, 1000000));
  user.otp_hash = await bcrypt.hash(code, 10);
  user.otp_expires_at = new Date(now.getTime() + OTP_TTL_MS);
  user.otp_sent_count = inWindow ? user.otp_sent_count + 1 : 1;
  user.otp_window_start = inWindow ? windowStart : now;
  await user.save();

  if (env.NODE_ENV !== 'production') {
    logger.info({ phone: user.phone, code }, 'Development OTP generated');
    return { sent: true, expires_in_seconds: 600, code };
  }

  return { sent: true, expires_in_seconds: 600 };
}

export async function verifyOtp(
  phone: string,
  code: string,
  farmSlug?: string
): Promise<SessionResponse> {
  const user = await findActiveUserByPhone(phone, farmSlug);
  if (!user || !user.otp_hash || !user.otp_expires_at) {
    throw new AppError(401, 'INVALID_OTP', 'Invalid or expired OTP code');
  }

  if (user.otp_expires_at.getTime() < Date.now()) {
    throw new AppError(401, 'INVALID_OTP', 'OTP code has expired');
  }

  const valid = await bcrypt.compare(code.trim(), user.otp_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_OTP', 'Invalid or expired OTP code');
  }

  user.otp_hash = '';
  user.otp_expires_at = null;
  await user.save();

  return issueSessionForUser(user._id.toString());
}

export async function verifyRefreshTokenForUser(refreshToken: string): Promise<{
  userId: string;
  rememberMe: boolean;
}> {
  let decoded: unknown;
  try {
    decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
  } catch {
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired refresh token');
  }

  if (
    !decoded ||
    typeof decoded !== 'object' ||
    typeof (decoded as Record<string, unknown>).id !== 'string' ||
    (decoded as Record<string, unknown>).type !== 'refresh'
  ) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid refresh token payload');
  }

  const userId = String((decoded as Record<string, unknown>).id);
  const rememberMe = (decoded as Record<string, unknown>).remember_me !== false;
  const user = await User.findOne({ _id: userId, is_active: true });
  if (!user || !user.refresh_token_hash) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh session revoked or inactive');
  }

  const matches = await bcrypt.compare(digestRefreshToken(refreshToken), user.refresh_token_hash);
  if (!matches) {
    user.refresh_token_hash = '';
    await user.save();
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token reuse detected');
  }

  return { userId: user._id.toString(), rememberMe };
}

export async function refreshAuthSession(refreshToken: string): Promise<SessionResponse> {
  const { userId, rememberMe } = await verifyRefreshTokenForUser(refreshToken);
  return issueSessionForUser(userId, { rememberMe });
}

export async function logoutUser(userId: string): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { refresh_token_hash: '' } });
}

export async function setInitialPin(
  userId: string,
  pin: string,
  meta: { ip?: string; userAgent?: string } = {}
): Promise<void> {
  const user = await User.findOne({ _id: userId, is_active: true });
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }
  const hadResetFlag = Boolean(user.must_change_pin);
  user.pin_hash = await bcrypt.hash(pin, 10);
  user.must_change_pin = false;
  await user.save();

  await recordAudit({
    farmId: user.farm_id ? user.farm_id.toString() : null,
    userId: user._id.toString(),
    action: hadResetFlag ? 'CHANGE_PIN' : 'SET_PIN',
    entity: 'users',
    entityId: user._id.toString(),
    after: { must_change_pin: false },
    source: user.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });
}

async function performCredentialReset(
  actorScope: RequestScope,
  targetUserId: string,
  kind: 'pin' | 'password',
  secret: string,
  meta: { ip?: string; userAgent?: string } = {}
): Promise<{
  id: string;
  pin_reset?: boolean;
  password_reset?: boolean;
  must_change_pin: boolean;
  last_reset: LastResetInfo;
}> {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const target = await User.findById(targetUserId);
  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const targetFarmId = target.farm_id ? target.farm_id.toString() : null;
  const targetId = target._id.toString();

  // Never disclose cross-farm existence to non-superadmin callers.
  if (actorScope.role !== 'superadmin' && targetFarmId !== actorScope.farmId) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  if (kind === 'password') {
    if (actorScope.role !== 'superadmin') {
      throw new AppError(403, 'FORBIDDEN', 'Only super admins can reset passwords');
    }
  } else {
    if (target.role === 'superadmin') {
      throw new AppError(400, 'VALIDATION_FAILED', 'Super admin accounts use password authentication');
    }
    if (actorScope.role !== 'superadmin' && actorScope.role !== 'owner') {
      if (targetId !== actorScope.userId) {
        throw new AppError(403, 'FORBIDDEN', 'You can only reset your own PIN');
      }
    }
  }

  const hashed = await bcrypt.hash(secret, 10);
  if (kind === 'pin') {
    target.pin_hash = hashed;
    target.must_change_pin = targetId !== actorScope.userId;
  } else {
    target.password_hash = hashed;
  }
  target.refresh_token_hash = '';
  await target.save();

  const action = kind === 'pin' ? 'RESET_PIN' : 'RESET_PASSWORD';
  const effectiveActorId = actorScope.impersonatedBy ?? actorScope.userId;

  await recordAudit({
    farmId: targetFarmId,
    userId: actorScope.userId,
    impersonatedBy: actorScope.impersonatedBy ?? null,
    action,
    entity: 'users',
    entityId: targetId,
    after: {
      target_user_id: targetId,
      target_user_name: target.name,
      target_role: target.role,
      target_farm_id: targetFarmId,
      actor_id: actorScope.userId,
      actor_role: actorScope.role,
      must_change_pin: Boolean(target.must_change_pin)
    },
    source: actorScope.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  const actorDoc = await User.findById(effectiveActorId).select('name role').lean();

  return {
    id: targetId,
    ...(kind === 'pin' ? { pin_reset: true } : { password_reset: true }),
    must_change_pin: Boolean(target.must_change_pin),
    last_reset: {
      action,
      actor_id: effectiveActorId,
      actor_name: actorDoc?.name ?? null,
      actor_role: String(actorDoc?.role ?? actorScope.role),
      at: new Date().toISOString()
    }
  };
}

export async function resetUserPin(
  actorScope: RequestScope,
  targetUserId: string,
  pin: string,
  meta: { ip?: string; userAgent?: string } = {}
) {
  return performCredentialReset(actorScope, targetUserId, 'pin', pin, meta);
}

export async function resetUserPassword(
  actorScope: RequestScope,
  targetUserId: string,
  password: string,
  meta: { ip?: string; userAgent?: string } = {}
) {
  return performCredentialReset(actorScope, targetUserId, 'password', password, meta);
}

export async function getAuthContext(userId: string) {
  const user = await User.findOne({ _id: userId, is_active: true })
    .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
    .lean();

  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'User account not found or inactive');
  }

  const id = user._id.toString();
  const farmId = user.farm_id ? user.farm_id.toString() : null;
  const [farmDoc, pendingRequestsCount, resetMap] = await Promise.all([
    farmId ? Farm.findById(farmId).lean() : null,
    countPendingRequestsForUser(id, user.role as UserRole, farmId),
    getLastResetByUserIds([id])
  ]);
  const farm = farmDoc ? { ...farmDoc, id: farmDoc._id.toString() } : null;
  const role = user.role as UserRole;
  const capabilities = getCapabilitiesForRole(role);

  return {
    user: {
      ...user,
      id,
      farm_id: farmId,
      must_change_pin: Boolean(user.must_change_pin),
      last_reset: resetMap.get(id) ?? null
    },
    farm,
    capabilities,
    pending_requests_count: pendingRequestsCount,
    market_enabled: Boolean(env.APMC_API_KEY && env.APMC_API_KEY.trim()),
    weather_api_enabled: Boolean(env.WEATHER_API_KEY && env.WEATHER_API_KEY.trim())
  };
}
