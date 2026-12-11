import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON
} from '@simplewebauthn/server';
import mongoose from 'mongoose';
import { APP_NAME } from '../config/brand.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import User from '../db/models/User.js';
import Partnership from '../db/models/Partnership.js';
import WebAuthnChallenge from '../db/models/WebAuthnChallenge.js';
import WebAuthnCredential from '../db/models/WebAuthnCredential.js';
import { AppError } from '../utils/errors.js';
import { recordAudit } from './auditService.js';
import {
  issueSessionForUser,
  verifyRefreshTokenForUser,
  type SessionResponse
} from './auth.service.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface WebAuthnRequestMeta {
  origin?: string;
  host?: string;
  forwardedHost?: string;
  ip?: string;
  userAgent?: string;
}

function extractBareHostname(rawHost?: string): string {
  if (!rawHost) return '';
  const first = rawHost.split(',')[0]?.trim() ?? '';
  if (!first) return '';
  return first.replace(/:\d+$/, '').toLowerCase();
}

export function resolveWebAuthnContext(
  meta: WebAuthnRequestMeta,
  options: { requireMatchingHost?: boolean } = {}
): {
  origin: string;
  rpID: string;
} {
  const configuredRpId = env.WEBAUTHN_RP_ID.trim();
  if (!configuredRpId) {
    throw new AppError(
      500,
      'WEBAUTHN_CONFIG_ERROR',
      'WEBAUTHN_RP_ID is not configured on the server'
    );
  }

  const rawOrigin = meta.origin?.trim();
  let rawOriginHostname = '';
  if (rawOrigin) {
    try {
      rawOriginHostname = new URL(rawOrigin).hostname.toLowerCase();
    } catch {
      rawOriginHostname = '';
    }
  }

  let origin = rawOrigin || env.allowedOrigins[0] || `http://${configuredRpId}:5173`;

  if (rawOrigin) {
    const isExplicitlyAllowed = env.allowedOrigins.includes(rawOrigin);
    let isDevLoopback = false;
    if (env.NODE_ENV !== 'production') {
      isDevLoopback = rawOriginHostname === 'localhost' || rawOriginHostname === '127.0.0.1';
    }
    if (!isExplicitlyAllowed && !isDevLoopback) {
      origin = env.allowedOrigins[0] || rawOrigin;
    }
  } else if (meta.host && env.NODE_ENV !== 'production') {
    const host = meta.host.trim();
    if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
      origin = `http://${host}`;
    }
  }

  let fallbackOriginHostname = '';
  try {
    fallbackOriginHostname = new URL(origin).hostname.toLowerCase();
  } catch {
    fallbackOriginHostname = '';
  }

  const requestHost =
    (rawOrigin ? rawOriginHostname : '') ||
    extractBareHostname(meta.forwardedHost) ||
    extractBareHostname(meta.host) ||
    fallbackOriginHostname;

  if (
    options.requireMatchingHost &&
    requestHost &&
    requestHost !== configuredRpId.toLowerCase()
  ) {
    logger.error(
      {
        configured_rp_id: configuredRpId,
        request_host: requestHost,
        origin
      },
      'WEBAUTHN_RP_ID does not match request host at registration'
    );
    throw new AppError(
      400,
      'WEBAUTHN_RP_ID_MISMATCH',
      `WEBAUTHN_RP_ID (${configuredRpId}) does not match request host (${requestHost})`
    );
  }

  return {
    origin,
    rpID: configuredRpId
  };
}

export async function createWebAuthnRegistrationOptions(
  userId: string,
  meta: WebAuthnRequestMeta
) {
  const user = await User.findOne({ _id: userId, is_active: true }).lean();
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const { rpID } = resolveWebAuthnContext(meta, { requireMatchingHost: true });
  const existing = await WebAuthnCredential.find({ user_id: user._id }).lean();

  const options = await generateRegistrationOptions({
    rpName: APP_NAME,
    rpID,
    userName: user.phone,
    userDisplayName: user.name,
    userID: Buffer.from(user._id.toString(), 'utf8'),
    attestationType: 'none',
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      userVerification: 'preferred',
      residentKey: 'preferred'
    },
    excludeCredentials: existing.map((cred) => ({
      id: cred.credential_id,
      transports: cred.transports
    }))
  });

  await WebAuthnChallenge.create({
    user_id: user._id,
    challenge: options.challenge,
    type: 'registration',
    expires_at: new Date(Date.now() + CHALLENGE_TTL_MS)
  });

  return options;
}

export async function verifyWebAuthnRegistration(
  userId: string,
  response: RegistrationResponseJSON,
  deviceLabel: string,
  meta: WebAuthnRequestMeta
) {
  const user = await User.findOne({ _id: userId, is_active: true }).lean();
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const challengeDoc = await WebAuthnChallenge.findOneAndDelete(
    {
      user_id: user._id,
      type: 'registration',
      expires_at: { $gt: new Date() }
    },
    { sort: { created_at: -1 } }
  ).lean();

  if (!challengeDoc) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Registration challenge missing or expired');
  }

  const { origin, rpID } = resolveWebAuthnContext(meta, { requireMatchingHost: true });

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challengeDoc.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false
    });
  } catch (err) {
    throw new AppError(
      400,
      'WEBAUTHN_FAILED',
      err instanceof Error ? err.message : 'Biometric registration verification failed'
    );
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw new AppError(400, 'WEBAUTHN_FAILED', 'Biometric registration could not be verified');
  }

  const { credential } = verification.registrationInfo;
  const saved = await WebAuthnCredential.findOneAndUpdate(
    { credential_id: credential.id },
    {
      $set: {
        user_id: user._id,
        farm_id: user.farm_id ?? null,
        credential_id: credential.id,
        public_key: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: credential.transports ?? [],
        device_label: deviceLabel.trim() || 'This device',
        user_agent: (meta.userAgent ?? '').slice(0, 300),
        last_used_at: new Date()
      }
    },
    { upsert: true, new: true }
  ).lean();

  await recordAudit({
    farmId: user.farm_id ? user.farm_id.toString() : null,
    userId: user._id.toString(),
    action: 'WEBAUTHN_REGISTER',
    entity: 'webauthn_credentials',
    entityId: saved._id.toString(),
    after: {
      credential_id: saved.credential_id,
      device_label: saved.device_label
    },
    source: user.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return {
    id: saved._id.toString(),
    credential_id: saved.credential_id,
    device_label: saved.device_label,
    created_at: saved.created_at
  };
}

export async function listUserWebAuthnCredentials(userId: string) {
  const rows = await WebAuthnCredential.find({ user_id: userId })
    .sort({ created_at: -1 })
    .lean();

  return rows.map((row) => ({
    id: row._id.toString(),
    credential_id: row.credential_id,
    device_label: row.device_label,
    last_used_at: row.last_used_at,
    created_at: row.created_at
  }));
}

export async function removeUserWebAuthnCredential(
  userId: string,
  idOrCredentialId: string,
  meta: WebAuthnRequestMeta
): Promise<{ removed: boolean }> {
  const user = await User.findById(userId).select('farm_id role').lean();
  const matchOr: Record<string, unknown>[] = [{ credential_id: idOrCredentialId }];
  if (mongoose.Types.ObjectId.isValid(idOrCredentialId)) {
    matchOr.push({ _id: idOrCredentialId });
  }

  const deleted = await WebAuthnCredential.findOneAndDelete({
    user_id: userId,
    $or: matchOr
  }).lean();

  if (!deleted) {
    throw new AppError(404, 'NOT_FOUND', 'Device credential not found');
  }

  await recordAudit({
    farmId: user?.farm_id ? user.farm_id.toString() : null,
    userId,
    action: 'WEBAUTHN_REMOVE',
    entity: 'webauthn_credentials',
    entityId: deleted._id.toString(),
    before: {
      credential_id: deleted.credential_id,
      device_label: deleted.device_label
    },
    source: user?.role ?? '',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return { removed: true };
}

function extractChallengeFromClientData(clientDataJSON?: string): string | null {
  if (!clientDataJSON) return null;
  try {
    const decoded = Buffer.from(clientDataJSON, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as { challenge?: unknown };
    return typeof parsed.challenge === 'string' && parsed.challenge ? parsed.challenge : null;
  } catch {
    return null;
  }
}

export async function createWebAuthnAuthenticationOptions(
  input: {
    credentialId?: string;
    allowCredentialIds?: string[];
    refreshToken?: string;
  },
  meta: WebAuthnRequestMeta
) {
  const candidateIds = [
    ...(input.credentialId?.trim() ? [input.credentialId.trim()] : []),
    ...(input.allowCredentialIds ?? []).map((id) => id.trim()).filter(Boolean)
  ];

  let userId = '';
  let credentials: Array<{
    credential_id: string;
    transports: NonNullable<RegistrationResponseJSON['response']['transports']>;
  }> = [];

  if (candidateIds.length > 0) {
    const matched = await WebAuthnCredential.find({
      credential_id: { $in: candidateIds }
    }).lean();
    if (matched.length === 0) {
      throw new AppError(
        404,
        'WEBAUTHN_CREDENTIAL_NOT_FOUND',
        'No registered biometric credential for this device'
      );
    }
    const resolvedUserId = matched[0]!.user_id.toString();
    const user = await User.findOne({ _id: resolvedUserId, is_active: true })
      .select('_id')
      .lean();
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'User account not found or inactive');
    }
    userId = resolvedUserId;
    credentials = matched.filter((cred) => cred.user_id.toString() === resolvedUserId);
  } else if (input.refreshToken) {
    const verified = await verifyRefreshTokenForUser(input.refreshToken);
    userId = verified.userId;
    const found = await WebAuthnCredential.find({ user_id: userId }).lean();
    if (found.length === 0) {
      throw new AppError(
        404,
        'WEBAUTHN_CREDENTIAL_NOT_FOUND',
        'No registered biometric credential for this device'
      );
    }
    credentials = found;
  } else {
    throw new AppError(400, 'VALIDATION_FAILED', 'credential_id or allowCredentials is required');
  }

  const { rpID } = resolveWebAuthnContext(meta, { requireMatchingHost: true });
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
    allowCredentials: credentials.map((cred) => ({
      id: cred.credential_id,
      transports: cred.transports
    }))
  });

  await WebAuthnChallenge.create({
    user_id: userId,
    challenge: options.challenge,
    type: 'authentication',
    expires_at: new Date(Date.now() + CHALLENGE_TTL_MS)
  });

  return options;
}

export async function verifyWebAuthnAuthentication(
  input: {
    response: AuthenticationResponseJSON;
    rememberMe?: boolean;
    refreshToken?: string;
  },
  meta: WebAuthnRequestMeta
): Promise<SessionResponse> {
  const { response } = input;
  const credential = await WebAuthnCredential.findOne({
    credential_id: response.id
  });
  if (!credential) {
    throw new AppError(
      404,
      'WEBAUTHN_CREDENTIAL_NOT_FOUND',
      'Registered device credential not found or revoked'
    );
  }

  const userId = credential.user_id.toString();
  let effectiveRememberMe = input.rememberMe !== false;
  if (input.rememberMe === undefined && input.refreshToken) {
    const verified = await verifyRefreshTokenForUser(input.refreshToken);
    effectiveRememberMe = verified.rememberMe;
  }

  const clientChallenge = extractChallengeFromClientData(response.response?.clientDataJSON);
  const challengeDoc = await WebAuthnChallenge.findOneAndDelete(
    {
      user_id: userId,
      type: 'authentication',
      ...(clientChallenge ? { challenge: clientChallenge } : {}),
      expires_at: { $gt: new Date() }
    },
    { sort: { created_at: -1 } }
  ).lean();

  if (!challengeDoc) {
    throw new AppError(401, 'WEBAUTHN_FAILED', 'Biometric unlock challenge missing or expired');
  }

  const { origin, rpID } = resolveWebAuthnContext(meta, { requireMatchingHost: true });

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeDoc.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: credential.credential_id,
        publicKey: new Uint8Array(Buffer.from(credential.public_key, 'base64url')),
        counter: credential.counter,
        transports: credential.transports
      },
      requireUserVerification: false
    });
  } catch (err) {
    logger.warn(
      {
        user_id: userId,
        credential_id: response.id,
        rp_id: rpID,
        origin,
        reason: err instanceof Error ? err.message : 'verification_exception'
      },
      'WebAuthn assertion verification failed'
    );
    throw new AppError(401, 'WEBAUTHN_FAILED', 'Biometric verification failed');
  }

  if (!verification.verified) {
    logger.warn(
      {
        user_id: userId,
        credential_id: response.id,
        rp_id: rpID,
        origin,
        reason: 'verified_false'
      },
      'WebAuthn assertion verification failed'
    );
    throw new AppError(401, 'WEBAUTHN_FAILED', 'Biometric verification failed');
  }

  credential.counter = verification.authenticationInfo.newCounter;
  credential.last_used_at = new Date();
  await credential.save();

  const session = await issueSessionForUser(userId, {
    rememberMe: effectiveRememberMe,
    loginMethod: 'webauthn',
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  logger.info(
    {
      user_id: userId,
      farm_id: session.user.farm_id,
      role: session.user.role,
      credential_id: credential.credential_id,
      remember_me: effectiveRememberMe,
      rp_id: rpID,
      origin
    },
    'WebAuthn assertion verified and session issued'
  );

  await recordAudit({
    farmId: session.user.farm_id,
    userId,
    action: 'WEBAUTHN_LOGIN',
    entity: 'webauthn_credentials',
    entityId: credential._id.toString(),
    after: {
      credential_id: credential.credential_id,
      device_label: credential.device_label
    },
    source: session.user.role,
    ip: meta.ip,
    userAgent: meta.userAgent
  });

  return session;
}

export async function logClientWebAuthnFailure(
  input: {
    credential_id?: string;
    error_name?: string;
    reason: string;
    stage?: 'registration' | 'authentication';
  },
  meta: WebAuthnRequestMeta
): Promise<void> {
  const credentialId = input.credential_id?.trim() ?? '';
  let userId: string | null = null;
  let farmId: string | null = null;

  if (credentialId) {
    const cred = await WebAuthnCredential.findOne({ credential_id: credentialId })
      .select('user_id farm_id')
      .lean();
    if (cred) {
      userId = cred.user_id.toString();
      farmId = cred.farm_id ? cred.farm_id.toString() : null;
    }
  }

  logger.warn(
    {
      user_id: userId,
      farm_id: farmId,
      credential_id: credentialId || null,
      error_name: input.error_name || 'UnknownError',
      stage: input.stage || 'authentication',
      reason: input.reason,
      origin: meta.origin ?? null,
      rp_id: env.WEBAUTHN_RP_ID,
      ip: meta.ip,
      user_agent: meta.userAgent
    },
    'WebAuthn client prompt failed'
  );
}

export async function createWebAuthnSettlementConfirmationOptions(
  partnershipId: string,
  userId: string,
  meta: WebAuthnRequestMeta
) {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const partnership = await Partnership.findById(partnershipId).lean();
  if (!partnership) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  if (partnership.partner_user_id.toString() !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'Only the named partner can attest this settlement');
  }
  if (
    partnership.settlement_status !== 'pending' &&
    partnership.settled_at === null &&
    partnership.settled_paise <= 0
  ) {
    throw new AppError(409, 'NO_PENDING_SETTLEMENT', 'No proposed settlement is awaiting confirmation');
  }

  const credentials = await WebAuthnCredential.find({ user_id: userId }).lean();
  if (credentials.length === 0) {
    throw new AppError(
      403,
      'WEBAUTHN_CREDENTIAL_REQUIRED',
      'Fingerprint registration is required before confirming this settlement. Settlement remains awaiting partner confirmation.'
    );
  }

  const { rpID } = resolveWebAuthnContext(meta, { requireMatchingHost: true });
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
    allowCredentials: credentials.map((cred) => ({
      id: cred.credential_id,
      transports: cred.transports
    }))
  });

  await WebAuthnChallenge.create({
    user_id: userId,
    challenge: options.challenge,
    type: 'settlement_confirm',
    expires_at: new Date(Date.now() + CHALLENGE_TTL_MS)
  });

  return options;
}

export async function verifyWebAuthnSettlementAssertion(
  userId: string,
  response: AuthenticationResponseJSON,
  meta: WebAuthnRequestMeta
): Promise<{ verified: true; method: 'webauthn'; credential_id: string }> {
  const credential = await WebAuthnCredential.findOne({
    credential_id: response.id,
    user_id: userId
  });
  if (!credential) {
    throw new AppError(
      403,
      'WEBAUTHN_CREDENTIAL_REQUIRED',
      'Settlement attestation must come from a fingerprint credential registered to the confirming partner.'
    );
  }

  const clientChallenge = extractChallengeFromClientData(response.response?.clientDataJSON);
  const challengeDoc = await WebAuthnChallenge.findOneAndDelete(
    {
      user_id: userId,
      type: 'settlement_confirm',
      ...(clientChallenge ? { challenge: clientChallenge } : {}),
      expires_at: { $gt: new Date() }
    },
    { sort: { created_at: -1 } }
  ).lean();

  if (!challengeDoc) {
    throw new AppError(401, 'WEBAUTHN_FAILED', 'Settlement attestation challenge missing or expired');
  }

  const { origin, rpID } = resolveWebAuthnContext(meta, { requireMatchingHost: true });
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeDoc.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: credential.credential_id,
        publicKey: new Uint8Array(Buffer.from(credential.public_key, 'base64url')),
        counter: credential.counter,
        transports: credential.transports
      },
      requireUserVerification: false
    });
  } catch {
    throw new AppError(401, 'WEBAUTHN_FAILED', 'Biometric settlement verification failed');
  }

  if (!verification.verified) {
    throw new AppError(401, 'WEBAUTHN_FAILED', 'Biometric settlement verification failed');
  }

  credential.counter = verification.authenticationInfo.newCounter;
  credential.last_used_at = new Date();
  await credential.save();

  return {
    verified: true,
    method: 'webauthn',
    credential_id: credential.credential_id
  };
}
