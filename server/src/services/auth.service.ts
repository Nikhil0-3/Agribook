import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import ChangeRequest from '../db/models/ChangeRequest.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import User from '../db/models/User.js';
import type { AuthTokenPayload, UserRole } from '../types/express.js';
import { AppError } from '../utils/errors.js';
import { getCapabilitiesForRole, type Capability } from '../utils/permissions.js';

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

async function issueSessionForUser(userId: string): Promise<SessionResponse> {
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

  const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign(
    { id: payload.id, type: 'refresh', jti: crypto.randomUUID() },
    env.JWT_REFRESH_SECRET,
    { expiresIn: '30d' }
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
  farmSlug?: string
): Promise<SessionResponse> {
  const user = await findActiveUserByPhone(phone, farmSlug);
  if (!user || !user.pin_hash) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
  }

  const valid = await bcrypt.compare(pin, user.pin_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone or PIN');
  }

  return issueSessionForUser(user._id.toString());
}

export async function loginWithPassword(
  phone: string,
  password: string
): Promise<SessionResponse> {
  const user = await User.findOne({ phone: phone.trim(), role: 'superadmin', is_active: true });
  if (!user || !user.password_hash) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  return issueSessionForUser(user._id.toString());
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

export async function refreshAuthSession(refreshToken: string): Promise<SessionResponse> {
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

  return issueSessionForUser(user._id.toString());
}

export async function logoutUser(userId: string): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { refresh_token_hash: '' } });
}

export async function setInitialPin(userId: string, pin: string): Promise<void> {
  const user = await User.findOne({ _id: userId, is_active: true });
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }
  user.pin_hash = await bcrypt.hash(pin, 10);
  await user.save();
}

export async function getAuthContext(userId: string) {
  const user = await User.findOne({ _id: userId, is_active: true })
    .select('-pin_hash -password_hash -refresh_token_hash -otp_hash')
    .lean();

  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'User account not found or inactive');
  }

  const farmId = user.farm_id ? user.farm_id.toString() : null;
  const farmDoc = farmId ? await Farm.findById(farmId).lean() : null;
  const farm = farmDoc ? { ...farmDoc, id: farmDoc._id.toString() } : null;
  const role = user.role as UserRole;
  const capabilities = getCapabilitiesForRole(role);
  const pendingRequestsCount = await countPendingRequestsForUser(user._id.toString(), role, farmId);

  return {
    user: {
      ...user,
      id: user._id.toString(),
      farm_id: farmId
    },
    farm,
    capabilities,
    pending_requests_count: pendingRequestsCount,
    market_enabled: Boolean(env.APMC_API_KEY && env.APMC_API_KEY.trim()),
    weather_api_enabled: Boolean(env.WEATHER_API_KEY && env.WEATHER_API_KEY.trim())
  };
}
