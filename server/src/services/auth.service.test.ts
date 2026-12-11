import type http from 'node:http';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { getRefreshTokenExpiresIn } from './auth.service.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import Farm from '../db/models/Farm.js';
import User from '../db/models/User.js';

// Ensure loginLimiter uses the production 5-attempt threshold during this test file
vi.hoisted(() => {
  process.env.RATE_LIMIT_LOGIN = '5';
});

import { createApp } from '../index.js';

interface ApiJsonResponse {
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}

async function postJson(
  baseUrl: string,
  path: string,
  body: Record<string, unknown>,
  token?: string
): Promise<{ status: number; body: ApiJsonResponse }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  });
  const parsed = (await res.json()) as ApiJsonResponse;
  return { status: res.status, body: parsed };
}

describe('auth service & login rate-limiting integration', () => {
  const tag = Date.now().toString();
  let server: http.Server;
  let baseUrl = '';

  let farmAId = '';
  let farmASlug = '';
  let farmBId = '';
  let farmBSlug = '';

  let ownerId = '';
  let partnerId = '';
  let workerId = '';
  let otherFarmOwnerId = '';
  let otherFarmUserId = '';
  let superadminId = '';
  const ownerPhone = `9111${tag.slice(-6)}`;
  const partnerPhone = `9222${tag.slice(-6)}`;
  const workerPhone = `9333${tag.slice(-6)}`;
  const rateLimitPhone = `9444${tag.slice(-6)}`;
  const otherOwnerPhone = `9555${tag.slice(-6)}`;
  const otherUserPhone = `9666${tag.slice(-6)}`;
  const superadminPhone = `9999${tag.slice(-6)}`;

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Expected ephemeral TCP port');
    }
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    farmASlug = `auth-farm-a-${tag}`;
    farmBSlug = `auth-farm-b-${tag}`;

    const [farmA, farmB] = await Promise.all([
      Farm.create({ name: `Auth Farm A ${tag}`, slug: farmASlug, is_active: true }),
      Farm.create({ name: `Auth Farm B ${tag}`, slug: farmBSlug, is_active: true })
    ]);
    farmAId = farmA._id.toString();
    farmBId = farmB._id.toString();

    const pinHash = await bcrypt.hash('1234', 10);
    const passwordHash = await bcrypt.hash('AdminPass123', 10);
    const [owner, partner, worker, , otherOwner, otherUser, superadmin] = await Promise.all([
      User.create({
        farm_id: farmA._id,
        name: 'Auth Owner',
        phone: ownerPhone,
        role: 'owner',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Auth Partner',
        phone: partnerPhone,
        role: 'partner',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Auth Worker',
        phone: workerPhone,
        role: 'worker',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Rate Limited User',
        phone: rateLimitPhone,
        role: 'worker',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farmB._id,
        name: 'Farm B Owner',
        phone: otherOwnerPhone,
        role: 'owner',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farmB._id,
        name: 'Farm B Worker',
        phone: otherUserPhone,
        role: 'worker',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: null,
        name: 'Auth Superadmin',
        phone: superadminPhone,
        role: 'superadmin',
        password_hash: passwordHash,
        is_active: true
      })
    ]);

    ownerId = owner._id.toString();
    partnerId = partner._id.toString();
    workerId = worker._id.toString();
    otherFarmOwnerId = otherOwner._id.toString();
    otherFarmUserId = otherUser._id.toString();
    superadminId = superadmin._id.toString();
    await Promise.all([
      Farm.updateOne({ _id: farmA._id }, { $set: { owner_user_id: owner._id } }),
      Farm.updateOne({ _id: farmB._id }, { $set: { owner_user_id: otherOwner._id } })
    ]);
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
    const farmIds = [farmAId, farmBId].filter(Boolean);
    if (farmIds.length > 0) {
      await Promise.all([
        AuditLog.deleteMany({
          $or: [{ farm_id: { $in: farmIds } }, { entity_id: { $in: [superadminId, otherFarmUserId] } }]
        }),
        User.deleteMany({ $or: [{ farm_id: { $in: farmIds } }, { _id: superadminId }] }),
        Farm.deleteMany({ _id: { $in: farmIds } })
      ]);
    }
    await mongoose.disconnect();
  });

  it('logs in cleanly with valid phone and PIN', async () => {
    const res = await postJson(baseUrl, '/auth/login', {
      phone: ownerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });

    expect(res.status).toBe(200);
    expect(typeof res.body.data?.token).toBe('string');
    expect(typeof res.body.data?.refresh_token).toBe('string');
    const userObj = res.body.data?.user as { id?: string; role?: string } | undefined;
    expect(userObj?.id).toBe(ownerId);
    expect(userObj?.role).toBe('owner');
  });

  it('returns 429 after five wrong PINs for one phone while another phone still logs in', async () => {
    for (let i = 0; i < 5; i += 1) {
      const attempt = await postJson(baseUrl, '/auth/login', {
        phone: rateLimitPhone,
        pin: '9999',
        farmSlug: farmASlug
      });
      expect(attempt.status).toBe(401);
    }

    const blocked = await postJson(baseUrl, '/auth/login', {
      phone: rateLimitPhone,
      pin: '9999',
      farmSlug: farmASlug
    });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error?.code).toBe('RATE_LIMITED');

    const otherPhoneRes = await postJson(baseUrl, '/auth/login', {
      phone: ownerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(otherPhoneRes.status).toBe(200);
    expect(typeof otherPhoneRes.body.data?.token).toBe('string');
  });

  it('rejects an inactive user on the next authenticated request, not only at login', async () => {
    const loginRes = await postJson(baseUrl, '/auth/login', {
      phone: workerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(loginRes.status).toBe(200);
    const workerToken = String(loginRes.body.data?.token ?? '');

    // Confirm token works while active
    const activeMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${workerToken}` }
    });
    expect(activeMe.status).toBe(200);

    // Deactivate user mid-session
    await User.updateOne({ _id: workerId }, { $set: { is_active: false } });
    try {
      const rejectedMe = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `Bearer ${workerToken}` }
      });
      expect(rejectedMe.status).toBe(401);
    } finally {
      await User.updateOne({ _id: workerId }, { $set: { is_active: true } });
    }
  });

  it('rotates the refresh token on refresh and rejects the old refresh token', async () => {
    const loginRes = await postJson(baseUrl, '/auth/login', {
      phone: partnerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(loginRes.status).toBe(200);
    const oldRefresh = String(loginRes.body.data?.refresh_token ?? '');

    const refreshed = await postJson(baseUrl, '/auth/refresh', {
      refresh_token: oldRefresh
    });
    expect(refreshed.status).toBe(200);
    const newRefresh = String(refreshed.body.data?.refresh_token ?? '');
    expect(newRefresh).toBeTruthy();
    expect(newRefresh).not.toBe(oldRefresh);

    const replayOld = await postJson(baseUrl, '/auth/refresh', {
      refresh_token: oldRefresh
    });
    expect(replayOld.status).toBe(401);
  });

  it('prevents a partner from logging in against another farm slug', async () => {
    const res = await postJson(baseUrl, '/auth/login', {
      phone: partnerPhone,
      pin: '1234',
      farmSlug: farmBSlug
    });
    expect(res.status).toBe(401);
    expect(res.body.error?.code).toBe('INVALID_CREDENTIALS');
  });

  it('invalidates the old PIN when reset by the owner', async () => {
    const ownerLogin = await postJson(baseUrl, '/auth/login', {
      phone: ownerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    const ownerToken = String(ownerLogin.body.data?.token ?? '');

    const resetRes = await postJson(
      baseUrl,
      `/auth/users/${partnerId}/reset-pin`,
      { pin: '5924' },
      ownerToken
    );
    expect(resetRes.status).toBe(200);

    const oldPinLogin = await postJson(baseUrl, '/auth/login', {
      phone: partnerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(oldPinLogin.status).toBe(401);

    const newPinLogin = await postJson(baseUrl, '/auth/login', {
      phone: partnerPhone,
      pin: '5924',
      farmSlug: farmASlug
    });
    expect(newPinLogin.status).toBe(200);
    expect(typeof newPinLogin.body.data?.token).toBe('string');
  });

  it('owner resets his worker PIN, revokes active refresh token, marks must_change_pin, and writes RESET_PIN audit row without secret', async () => {
    const workerSession = await postJson(baseUrl, '/auth/login', {
      phone: workerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(workerSession.status).toBe(200);
    const workerRefresh = String(workerSession.body.data?.refresh_token ?? '');

    const ownerLogin = await postJson(baseUrl, '/auth/login', {
      phone: ownerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    const ownerToken = String(ownerLogin.body.data?.token ?? '');

    const resetRes = await postJson(
      baseUrl,
      `/auth/users/${workerId}/reset-pin`,
      { pin: '4927' },
      ownerToken
    );
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data?.pin_reset).toBe(true);
    expect(resetRes.body.data?.must_change_pin).toBe(true);

    // Target's existing refresh token fails immediately with 401
    const refreshAfterReset = await postJson(baseUrl, '/auth/refresh', {
      refresh_token: workerRefresh
    });
    expect(refreshAfterReset.status).toBe(401);

    // Old PIN stops working; new PIN logs in with must_change_pin: true
    const oldLogin = await postJson(baseUrl, '/auth/login', {
      phone: workerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await postJson(baseUrl, '/auth/login', {
      phone: workerPhone,
      pin: '4927',
      farmSlug: farmASlug
    });
    expect(newLogin.status).toBe(200);
    expect((newLogin.body.data?.user as { must_change_pin?: boolean })?.must_change_pin).toBe(true);

    // Worker completes mandatory change-PIN via /auth/set-pin
    const workerToken = String(newLogin.body.data?.token ?? '');
    const changeRes = await postJson(baseUrl, '/auth/set-pin', { pin: '2468' }, workerToken);
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data?.must_change_pin).toBe(false);

    // Audit row must name actor + target without exposing the PIN
    const auditRow = await AuditLog.findOne({
      entity: 'users',
      entity_id: workerId,
      action: 'RESET_PIN'
    })
      .sort({ created_at: -1 })
      .lean();
    expect(auditRow).toBeTruthy();
    expect(auditRow?.user_id?.toString()).toBe(ownerId);
    expect(auditRow?.farm_id?.toString()).toBe(farmAId);
    expect(auditRow?.source).toBe('owner');
    expect(JSON.stringify(auditRow)).not.toContain('4927');
  });

  it('returns 404 (not 403) when owner attempts to reset a user belonging to another farm', async () => {
    const ownerLogin = await postJson(baseUrl, '/auth/login', {
      phone: ownerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    const ownerToken = String(ownerLogin.body.data?.token ?? '');

    const crossFarmReset = await postJson(
      baseUrl,
      `/auth/users/${otherFarmUserId}/reset-pin`,
      { pin: '7777' },
      ownerToken
    );
    expect(crossFarmReset.status).toBe(404);
  });

  it('allows superadmin cross-farm PIN/password reset & phone lookup, and rejects partner on admin routes with 403', async () => {
    const saLogin = await postJson(baseUrl, '/auth/login', {
      phone: superadminPhone,
      password: 'AdminPass123'
    });
    expect(saLogin.status).toBe(200);
    const saToken = String(saLogin.body.data?.token ?? '');

    const partnerLogin = await postJson(baseUrl, '/auth/login', {
      phone: partnerPhone,
      pin: '5924',
      farmSlug: farmASlug
    });
    const partnerToken = String(partnerLogin.body.data?.token ?? '');

    // Partner calling admin reset endpoints gets 403
    const partnerAdminPin = await postJson(
      baseUrl,
      `/admin/users/${otherFarmUserId}/reset-pin`,
      { pin: '8888' },
      partnerToken
    );
    expect(partnerAdminPin.status).toBe(403);

    const partnerAdminPwd = await postJson(
      baseUrl,
      `/admin/users/${superadminId}/reset-password`,
      { password: 'HackedPassword1' },
      partnerToken
    );
    expect(partnerAdminPwd.status).toBe(403);

    // Partner cannot reset another farm user's or farmer's PIN via /auth either
    const partnerOtherSameFarm = await postJson(
      baseUrl,
      `/auth/users/${workerId}/reset-pin`,
      { pin: '1111' },
      partnerToken
    );
    expect(partnerOtherSameFarm.status).toBe(403);

    // Partner CAN reset his own PIN
    const partnerSelfReset = await postJson(
      baseUrl,
      `/auth/users/${partnerId}/reset-pin`,
      { pin: '3579' },
      partnerToken
    );
    expect(partnerSelfReset.status).toBe(200);

    // Superadmin resets Farm B worker PIN across farms -> 200
    const saResetPin = await postJson(
      baseUrl,
      `/admin/users/${otherFarmUserId}/reset-pin`,
      { pin: '6938' },
      saToken
    );
    expect(saResetPin.status).toBe(200);
    expect(saResetPin.body.data?.pin_reset).toBe(true);

    // Superadmin resets Farm A owner password across farms -> 200 and logs RESET_PASSWORD
    const saResetPwd = await postJson(
      baseUrl,
      `/admin/users/${ownerId}/reset-password`,
      { password: 'NewOwnerPass99' },
      saToken
    );
    expect(saResetPwd.status).toBe(200);
    expect(saResetPwd.body.data?.password_reset).toBe(true);

    const pwdAudit = await AuditLog.findOne({
      entity: 'users',
      entity_id: ownerId,
      action: 'RESET_PASSWORD'
    })
      .sort({ created_at: -1 })
      .lean();
    expect(pwdAudit).toBeTruthy();
    expect(pwdAudit?.user_id?.toString()).toBe(superadminId);
    expect(JSON.stringify(pwdAudit)).not.toContain('NewOwnerPass99');

    // Phone lookup by superadmin returns farm + last_reset
    const lookupRes = await fetch(`${baseUrl}/admin/users?phone=${encodeURIComponent(otherUserPhone)}`, {
      headers: { Authorization: `Bearer ${saToken}` }
    });
    expect(lookupRes.status).toBe(200);
    const lookupJson = (await lookupRes.json()) as {
      data?: Array<{ id?: string; farm?: { name?: string }; last_reset?: { action?: string } }>;
    };
    expect(lookupJson.data?.[0]?.id).toBe(otherFarmUserId);
    expect(lookupJson.data?.[0]?.last_reset?.action).toBe('RESET_PIN');
  });

  it('rate limits credential resets to 10 per hour per actor and returns 429 with wait time', async () => {
    const farmBOwnerLogin = await postJson(baseUrl, '/auth/login', {
      phone: otherOwnerPhone,
      pin: '1234',
      farmSlug: farmBSlug
    });
    expect(farmBOwnerLogin.status).toBe(200);
    const actorToken = String(farmBOwnerLogin.body.data?.token ?? '');

    for (let i = 0; i < 10; i += 1) {
      const okAttempt = await postJson(
        baseUrl,
        `/auth/users/${otherFarmUserId}/reset-pin`,
        { pin: String(1000 + i) },
        actorToken
      );
      expect(okAttempt.status).toBe(200);
    }

    const blocked = await postJson(
      baseUrl,
      `/auth/users/${otherFarmOwnerId}/reset-pin`,
      { pin: '9876' },
      actorToken
    );
    expect(blocked.status).toBe(429);
    expect(blocked.body.error?.code).toBe('RATE_LIMITED');
    expect(String(blocked.body.error?.message ?? '')).toMatch(/minute/i);
  });

  it('issues 30d refresh tokens for owner/partner/worker, 7d for superadmin, and 12h when remember_me is false', async () => {
    expect(getRefreshTokenExpiresIn('owner', true)).toBe('30d');
    expect(getRefreshTokenExpiresIn('partner', true)).toBe('30d');
    expect(getRefreshTokenExpiresIn('worker', true)).toBe('30d');
    expect(getRefreshTokenExpiresIn('superadmin', true)).toBe('7d');
    expect(getRefreshTokenExpiresIn('owner', false)).toBe('12h');

    const [ownerRes, workerRes, saRes, shortRes] = await Promise.all([
      postJson(baseUrl, '/auth/login', { phone: ownerPhone, pin: '1234', farmSlug: farmASlug }),
      postJson(baseUrl, '/auth/login', { phone: workerPhone, pin: '2468', farmSlug: farmASlug }),
      postJson(baseUrl, '/auth/login', { phone: superadminPhone, password: 'AdminPass123' }),
      postJson(baseUrl, '/auth/login', {
        phone: ownerPhone,
        pin: '1234',
        farmSlug: farmASlug,
        remember_me: false
      })
    ]);

    const ttlDays = (token: string) => {
      const dec = jwt.decode(token) as { exp?: number; iat?: number };
      return Math.round(((dec.exp ?? 0) - (dec.iat ?? 0)) / 86400);
    };
    const ttlHours = (token: string) => {
      const dec = jwt.decode(token) as { exp?: number; iat?: number };
      return Math.round(((dec.exp ?? 0) - (dec.iat ?? 0)) / 3600);
    };

    expect(ttlDays(String(ownerRes.body.data?.refresh_token ?? ''))).toBe(30);
    expect(ttlDays(String(workerRes.body.data?.refresh_token ?? ''))).toBe(30);
    expect(ttlDays(String(saRes.body.data?.refresh_token ?? ''))).toBe(7);

    const shortRefresh = String(shortRes.body.data?.refresh_token ?? '');
    expect(ttlHours(shortRefresh)).toBe(12);

    // Rotating a short session preserves the 12h short lifetime
    const rotatedShort = await postJson(baseUrl, '/auth/refresh', {
      refresh_token: shortRefresh
    });
    expect(rotatedShort.status).toBe(200);
    expect(ttlHours(String(rotatedShort.body.data?.refresh_token ?? ''))).toBe(12);
  });
});
