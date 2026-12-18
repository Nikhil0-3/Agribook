import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env, getAssistantEnvConfig } from '../config/env.js';
import { logger } from '../config/logger.js';
import AuthSession from '../db/models/AuthSession.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import Farm from '../db/models/Farm.js';
import LoginEvent from '../db/models/LoginEvent.js';
import Notification from '../db/models/Notification.js';
import Partnership from '../db/models/Partnership.js';
import PushSubscription from '../db/models/PushSubscription.js';
import User from '../db/models/User.js';
import UserPlace from '../db/models/UserPlace.js';
import WebAuthnChallenge from '../db/models/WebAuthnChallenge.js';
import WebAuthnCredential from '../db/models/WebAuthnCredential.js';
import type { AuthTokenPayload, RequestScope, UserRole } from '../types/express.js';
import { AppError } from '../utils/errors.js';
import { getCapabilitiesForRole, type Capability } from '../utils/permissions.js';
import { assertStrongPin } from '../utils/pinStrength.js';
import { getLastResetByUserIds, recordAudit, type LastResetInfo } from './auditService.js';
import { notify } from './notification.service.js';
import { sendPushAlertToUser } from './push.service.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_WINDOW_MS = 60 * 60 * 1000;
const OTP_MAX_PER_HOUR = 3;

function digestRefreshToken(token: string): string {
  // Hash full JWT with SHA-256 (64 hex chars) before bcrypt so bcrypt's 72-byte limit never ignores jti/exp/sig.
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function parseDeviceLabel(userAgent?: string): string {
  const ua = (userAgent ?? '').trim();
  if (!ua) return 'Unknown device';
  let browser = 'Browser';
  if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/node|curl|postman|insomnia/i.test(ua)) browser = 'API Client';

  let os = 'Device';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} on ${os}`;
}

export function getRefreshTtlMs(role: UserRole, rememberMe = true): number {
  if (!rememberMe) return 12 * 60 * 60 * 1000;
  return (role === 'superadmin' ? 7 : 30) * 24 * 60 * 60 * 1000;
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
    use_english_numerals: boolean;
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
  assistant_enabled: boolean;
  assistant_llm_enabled?: boolean;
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
  options: {
    rememberMe?: boolean;
    sessionId?: string;
    loginMethod?: 'pin' | 'password' | 'webauthn' | 'otp' | 'invite';
    ip?: string;
    userAgent?: string;
  } = {}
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

  const rememberMe = options.rememberMe !== false;
  const refreshExpiresIn = getRefreshTokenExpiresIn(role, rememberMe);
  const expiresAt = new Date(Date.now() + getRefreshTtlMs(role, rememberMe));
  const sessionObjectId =
    options.sessionId && mongoose.Types.ObjectId.isValid(options.sessionId)
      ? new mongoose.Types.ObjectId(options.sessionId)
      : new mongoose.Types.ObjectId();
  const sid = sessionObjectId.toString();

  const payload: AuthTokenPayload = {
    id: user._id.toString(),
    phone: user.phone,
    role,
    name: user.name,
    farm_id: farmId,
    partnership_ids: partnershipIds,
    worker_id: workerId,
    sid
  };

  const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign(
    { id: payload.id, sid, type: 'refresh', jti: crypto.randomUUID(), remember_me: rememberMe },
    env.JWT_REFRESH_SECRET,
    { expiresIn: refreshExpiresIn }
  );

  const refreshHash = await bcrypt.hash(digestRefreshToken(refreshToken), 10);
  const deviceLabel = parseDeviceLabel(options.userAgent);
  const ip = (options.ip ?? '').slice(0, 100);
  const ua = (options.userAgent ?? '').slice(0, 300);

  if (options.sessionId) {
    await AuthSession.updateOne(
      { _id: sessionObjectId, user_id: user._id, revoked_at: null },
      {
        $set: {
          token_hash: refreshHash,
          last_active_at: new Date(),
          expires_at: expiresAt,
          ...(ip ? { ip } : {}),
          ...(ua ? { user_agent: ua, device_label: deviceLabel } : {})
        }
      }
    );
  } else {
    await AuthSession.create({
      _id: sessionObjectId,
      user_id: user._id,
      farm_id: user.farm_id ?? null,
      token_hash: refreshHash,
      device_label: deviceLabel,
      user_agent: ua,
      ip,
      remember_me: rememberMe,
      last_active_at: new Date(),
      expires_at: expiresAt,
      revoked_at: null
    });

    await LoginEvent.create({
      user_id: user._id,
      farm_id: user.farm_id ?? null,
      method: options.loginMethod ?? 'pin',
      device_label: deviceLabel,
      user_agent: ua,
      ip
    });
  }

  user.refresh_token_hash = refreshHash;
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
      language: user.language || 'en',
      use_english_numerals: Boolean(user.use_english_numerals),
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
    market_enabled: Boolean(
      (env.MANDI_PROXY_URL && env.MANDI_PROXY_URL.trim()) ||
        (env.MANDI_API_KEY && env.MANDI_API_KEY.trim()) ||
        (env.APMC_API_KEY && env.APMC_API_KEY.trim())
    ),
    weather_api_enabled: Boolean(env.WEATHER_API_KEY && env.WEATHER_API_KEY.trim()),
    assistant_enabled: role === 'owner' || role === 'partner',
    assistant_llm_enabled:
      getAssistantEnvConfig().enabled && (role === 'owner' || role === 'partner')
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
  rememberMe = true,
  meta: { ip?: string; userAgent?: string } = {}
): Promise<SessionResponse> {
  const user = await findActiveUserByPhone(phone, farmSlug);
  if (!user || !user.pin_hash) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
  }

  const valid = await bcrypt.compare(pin, user.pin_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
  }

  return issueSessionForUser(user._id.toString(), {
    rememberMe,
    loginMethod: 'pin',
    ip: meta.ip,
    userAgent: meta.userAgent
  });
}

export async function loginWithPassword(
  phone: string,
  password: string,
  farmSlug?: string,
  rememberMe = true,
  meta: { ip?: string; userAgent?: string } = {}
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

  return issueSessionForUser(user._id.toString(), {
    rememberMe,
    loginMethod: 'password',
    ip: meta.ip,
    userAgent: meta.userAgent
  });
}

export async function acceptPartnerInvite(
  input: {
    phone: string;
    inviteCode: string;
    pin: string;
    farmSlug?: string;
    rememberMe?: boolean;
  },
  meta: { ip?: string; userAgent?: string } = {}
): Promise<SessionResponse> {
  const user = await findActiveUserByPhone(input.phone, input.farmSlug);
  if (!user || !user.invite_code_hash || user.invite_used_at) {
    throw new AppError(401, 'INVALID_INVITE', 'Invalid or already used invite code');
  }

  if (user.invite_expires_at && user.invite_expires_at.getTime() < Date.now()) {
    throw new AppError(401, 'INVITE_EXPIRED', 'Invite code has expired. Ask the owner to re-issue it.');
  }

  const matches = await bcrypt.compare(input.inviteCode.trim(), user.invite_code_hash);
  if (!matches) {
    throw new AppError(401, 'INVALID_INVITE', 'Invalid or expired invite code');
  }

  assertStrongPin(input.pin, { birthYear: user.birth_year ?? null });

  user.pin_hash = await bcrypt.hash(input.pin.trim(), 10);
  user.must_change_pin = false;
  user.invite_code_hash = '';
  user.invite_used_at = new Date();
  await user.save();

  await recordAudit({
    farmId: user.farm_id ? user.farm_id.toString() : null,
    userId: user._id.toString(),
    action: 'ACCEPT_INVITE',
    entity: 'users',
    entityId: user._id.toString(),
    after: { role: user.role, invite_accepted: true },
    source: user.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return issueSessionForUser(user._id.toString(), {
    rememberMe: input.rememberMe !== false,
    loginMethod: 'invite',
    ip: meta.ip,
    userAgent: meta.userAgent
  });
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
  farmSlug?: string,
  meta: { ip?: string; userAgent?: string } = {}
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

  return issueSessionForUser(user._id.toString(), {
    loginMethod: 'otp',
    ip: meta.ip,
    userAgent: meta.userAgent
  });
}

export async function verifyRefreshTokenForUser(refreshToken: string): Promise<{
  userId: string;
  rememberMe: boolean;
  sessionId?: string;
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
  const sidRaw = (decoded as Record<string, unknown>).sid;
  const sessionId = typeof sidRaw === 'string' && sidRaw ? sidRaw : undefined;

  const user = await User.findOne({ _id: userId, is_active: true });
  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh session revoked or inactive');
  }

  const digest = digestRefreshToken(refreshToken);

  if (sessionId && mongoose.Types.ObjectId.isValid(sessionId)) {
    const sessionDoc = await AuthSession.findOne({
      _id: sessionId,
      user_id: userId,
      revoked_at: null,
      expires_at: { $gt: new Date() }
    });
    if (!sessionDoc) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Refresh session revoked or expired');
    }
    const matches = await bcrypt.compare(digest, sessionDoc.token_hash);
    if (!matches) {
      await AuthSession.updateMany(
        { user_id: userId, revoked_at: null },
        { $set: { revoked_at: new Date() } }
      );
      user.refresh_token_hash = '';
      await user.save();
      throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token reuse detected');
    }
    return { userId: user._id.toString(), rememberMe, sessionId };
  }

  if (!user.refresh_token_hash) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh session revoked or inactive');
  }

  const matches = await bcrypt.compare(digest, user.refresh_token_hash);
  if (!matches) {
    user.refresh_token_hash = '';
    await user.save();
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token reuse detected');
  }

  return { userId: user._id.toString(), rememberMe };
}

export async function refreshAuthSession(
  refreshToken: string,
  meta: { ip?: string; userAgent?: string } = {}
): Promise<SessionResponse> {
  const { userId, rememberMe, sessionId } = await verifyRefreshTokenForUser(refreshToken);
  return issueSessionForUser(userId, {
    rememberMe,
    sessionId,
    ip: meta.ip,
    userAgent: meta.userAgent
  });
}

export async function logoutUser(userId: string, sessionId?: string | null): Promise<void> {
  if (sessionId && mongoose.Types.ObjectId.isValid(sessionId)) {
    await AuthSession.updateOne(
      { _id: sessionId, user_id: userId, revoked_at: null },
      { $set: { revoked_at: new Date() } }
    );
  } else {
    await AuthSession.updateMany(
      { user_id: userId, revoked_at: null },
      { $set: { revoked_at: new Date() } }
    );
  }
  await User.updateOne({ _id: userId }, { $set: { refresh_token_hash: '' } });
}

export async function logoutAllDevices(
  userId: string,
  meta: { farmId?: string | null; role?: string; ip?: string; userAgent?: string } = {}
): Promise<{ revoked_count: number }> {
  const res = await AuthSession.updateMany(
    { user_id: userId, revoked_at: null },
    { $set: { revoked_at: new Date() } }
  );
  await User.updateOne({ _id: userId }, { $set: { refresh_token_hash: '' } });

  await recordAudit({
    farmId: meta.farmId ?? null,
    userId,
    action: 'FORCE_LOGOUT_ALL',
    entity: 'auth_sessions',
    entityId: userId,
    after: { revoked_count: res.modifiedCount },
    source: meta.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return { revoked_count: res.modifiedCount };
}

export async function listUserSessionsAndHistory(
  userId: string,
  currentSessionId?: string | null
) {
  const now = new Date();
  const [sessions, events] = await Promise.all([
    AuthSession.find({
      user_id: userId,
      revoked_at: null,
      expires_at: { $gt: now }
    })
      .sort({ last_active_at: -1 })
      .limit(20)
      .lean(),
    LoginEvent.find({ user_id: userId }).sort({ created_at: -1 }).limit(5).lean()
  ]);

  return {
    sessions: sessions.map((s) => ({
      id: s._id.toString(),
      device_label: s.device_label || parseDeviceLabel(s.user_agent),
      ip: s.ip || '-',
      remember_me: s.remember_me,
      last_active_at: s.last_active_at,
      expires_at: s.expires_at,
      created_at: s.created_at,
      is_current: Boolean(currentSessionId && s._id.toString() === currentSessionId)
    })),
    login_history: events.map((ev) => ({
      id: ev._id.toString(),
      method: ev.method,
      device_label: ev.device_label || parseDeviceLabel(ev.user_agent),
      ip: ev.ip || '-',
      at: ev.created_at
    }))
  };
}

export async function revokeUserSession(
  userId: string,
  sessionId: string,
  meta: { farmId?: string | null; role?: string; ip?: string; userAgent?: string } = {}
): Promise<{ revoked: boolean }> {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    throw new AppError(404, 'NOT_FOUND', 'Device session not found');
  }
  const sessionDoc = await AuthSession.findOneAndUpdate(
    { _id: sessionId, user_id: userId, revoked_at: null },
    { $set: { revoked_at: new Date() } },
    { new: true }
  ).lean();

  if (!sessionDoc) {
    throw new AppError(404, 'NOT_FOUND', 'Active device session not found');
  }

  await recordAudit({
    farmId: meta.farmId ?? null,
    userId,
    action: 'REVOKE_DEVICE_SESSION',
    entity: 'auth_sessions',
    entityId: sessionId,
    before: { device_label: sessionDoc.device_label, ip: sessionDoc.ip },
    after: { revoked_at: sessionDoc.revoked_at },
    source: meta.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return { revoked: true };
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
  assertStrongPin(pin, { birthYear: user.birth_year ?? null });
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
  push_delivered?: boolean;
  manual_notification_required?: boolean;
  reset_at?: string;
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
    assertStrongPin(secret, { birthYear: target.birth_year ?? null });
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
  await AuthSession.updateMany(
    { user_id: targetId, revoked_at: null },
    { $set: { revoked_at: new Date() } }
  );

  const action = kind === 'pin' ? 'RESET_PIN' : 'RESET_PASSWORD';
  const effectiveActorId = actorScope.impersonatedBy ?? actorScope.userId;
  const resetAt = new Date();
  const actorDoc = await User.findById(effectiveActorId).select('name role').lean();

  let pushDelivered = false;
  let manualNotificationRequired = false;
  let notificationError = '';

  // Hostile-owner defense: silent PIN resets on another account are never allowed.
  if (kind === 'pin' && targetId !== actorScope.userId) {
    const actorLabel = actorDoc?.name ? `${actorDoc.name} (${actorScope.role})` : actorScope.role;
    const resetTimeStr = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata'
    }).format(resetAt);
    const alertTitle = 'Security alert: Your PIN was reset';
    const alertBody = `Your AgriBook PIN was reset by ${actorLabel} at ${resetTimeStr} IST. Sign in and choose your own new PIN immediately.`;
    try {
      await notify(targetId, {
        farmId: targetFarmId,
        type: 'pin_reset_alert',
        title: alertTitle,
        body: alertBody,
        link: '/change-pin'
      });
      const pushSubCount = await PushSubscription.countDocuments({ user_id: targetId });
      if (pushSubCount > 0) {
        const pushRes = await sendPushAlertToUser(targetId, {
          title: alertTitle,
          body: alertBody,
          url: '/change-pin',
          tag: `pin-reset-${targetId}`
        });
        pushDelivered = pushRes.sent > 0;
      }
    } catch (err) {
      notificationError = err instanceof Error ? err.message : String(err);
      logger.warn(
        {
          err,
          target_user_id: targetId,
          target_farm_id: targetFarmId,
          actor_id: actorScope.userId
        },
        'Failed to deliver PIN reset alert notification'
      );
    }
    manualNotificationRequired = !pushDelivered;
  }

  await recordAudit({
    farmId: targetFarmId,
    userId: actorScope.userId,
    impersonatedBy: actorScope.impersonatedBy ?? null,
    impersonationReason: actorScope.impersonationReason ?? null,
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
      must_change_pin: Boolean(target.must_change_pin),
      reset_at: resetAt.toISOString(),
      ...(kind === 'pin' && targetId !== actorScope.userId
        ? {
            push_delivered: pushDelivered,
            manual_notification: manualNotificationRequired,
            notification_delivery: notificationError
              ? 'failed'
              : pushDelivered
                ? 'in_app_and_push'
                : 'manual_whatsapp',
            ...(notificationError ? { notification_error: notificationError } : {})
          }
        : {})
    },
    source: actorScope.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return {
    id: targetId,
    ...(kind === 'pin' ? { pin_reset: true } : { password_reset: true }),
    must_change_pin: Boolean(target.must_change_pin),
    push_delivered: pushDelivered,
    manual_notification_required: manualNotificationRequired,
    reset_at: resetAt.toISOString(),
    last_reset: {
      action,
      actor_id: effectiveActorId,
      actor_name: actorDoc?.name ?? null,
      actor_role: String(actorDoc?.role ?? actorScope.role),
      at: resetAt.toISOString()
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
      language: user.language || 'en',
      use_english_numerals: Boolean(user.use_english_numerals),
      farm_id: farmId,
      must_change_pin: Boolean(user.must_change_pin),
      last_reset: resetMap.get(id) ?? null
    },
    farm,
    capabilities,
    pending_requests_count: pendingRequestsCount,
    market_enabled: Boolean(
      (env.MANDI_PROXY_URL && env.MANDI_PROXY_URL.trim()) ||
        (env.MANDI_API_KEY && env.MANDI_API_KEY.trim()) ||
        (env.APMC_API_KEY && env.APMC_API_KEY.trim())
    ),
    weather_api_enabled: Boolean(env.WEATHER_API_KEY && env.WEATHER_API_KEY.trim()),
    assistant_enabled: role === 'owner' || role === 'partner',
    assistant_llm_enabled:
      getAssistantEnvConfig().enabled && (role === 'owner' || role === 'partner')
  };
}

export async function eraseUserPersonalData(
  actorScope: RequestScope,
  targetUserId: string,
  meta: { reason?: string; ip?: string; userAgent?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const target = await User.findById(targetUserId);
  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const targetFarmId = target.farm_id ? target.farm_id.toString() : null;
  const isSelf = actorScope.userId === target._id.toString();

  if (actorScope.role === 'owner') {
    if (!actorScope.farmId || targetFarmId !== actorScope.farmId) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }
    if (target.role === 'owner' || target.role === 'superadmin') {
      throw new AppError(403, 'FORBIDDEN', 'Owner cannot delete an owner or superadmin account here');
    }
  } else if (actorScope.role !== 'superadmin') {
    if (!isSelf || target.role === 'owner' || target.role === 'superadmin') {
      throw new AppError(403, 'FORBIDDEN', 'You can only request deletion of your own member profile');
    }
  } else if (target.role === 'superadmin' && !isSelf) {
    throw new AppError(403, 'FORBIDDEN', 'Cannot erase another superadmin account');
  }

  const [
    authSessionRes,
    webauthnCredRes,
    webauthnChalRes,
    pushSubRes,
    loginEvtRes,
    notifRes,
    placeRes
  ] = await Promise.all([
    AuthSession.deleteMany({ user_id: target._id }),
    WebAuthnCredential.deleteMany({ user_id: target._id }),
    WebAuthnChallenge.deleteMany({ user_id: target._id }),
    PushSubscription.deleteMany({ user_id: target._id }),
    LoginEvent.deleteMany({ user_id: target._id }),
    Notification.deleteMany({ user_id: target._id }),
    UserPlace.deleteMany({ user_id: target._id })
  ]);

  const previousRole = target.role;
  target.name = `Deleted User (${target._id.toString().slice(-6)})`;
  target.phone = `deleted_${target._id.toString()}`;
  target.village = '';
  target.pin_hash = '';
  target.password_hash = '';
  target.refresh_token_hash = '';
  target.invite_code_hash = '';
  target.otp_hash = '';
  target.is_active = false;
  target.deleted_at = new Date();
  await target.save();

  const erasedCounts = {
    sessions: authSessionRes.deletedCount ?? 0,
    webauthn_credentials: webauthnCredRes.deletedCount ?? 0,
    webauthn_challenges: webauthnChalRes.deletedCount ?? 0,
    push_subscriptions: pushSubRes.deletedCount ?? 0,
    login_events: loginEvtRes.deletedCount ?? 0,
    notifications: notifRes.deletedCount ?? 0,
    saved_places: placeRes.deletedCount ?? 0
  };

  await recordAudit({
    farmId: targetFarmId,
    userId: actorScope.userId,
    action: 'USER_DATA_DELETED',
    entity: 'users',
    entityId: target._id.toString(),
    before: { role: previousRole, was_active: true },
    after: {
      anonymized: true,
      deleted_at: target.deleted_at.toISOString(),
      reason: meta.reason ?? 'Deleted on user request',
      erased_counts: erasedCounts
    },
    source: actorScope.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return {
    id: target._id.toString(),
    anonymized: true,
    is_active: false,
    deleted_at: target.deleted_at.toISOString(),
    erased_counts: erasedCounts
  };
}
