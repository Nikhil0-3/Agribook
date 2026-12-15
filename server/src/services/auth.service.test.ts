import type http from 'node:http';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { getRefreshTokenExpiresIn } from './auth.service.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { generatePartnerStatementPdfBuffer } from './pdf.service.js';
import { renderPartnerStatementPrintHtml } from './printView.service.js';
import { confirmPartnershipSettlement } from './ledger.service.js';
import { partnerStatement } from './report.service.js';
import { assertStrongPin } from '../utils/pinStrength.js';

// Ensure loginLimiter uses the production 5-attempt threshold during this test file
vi.hoisted(() => {
  process.env.RATE_LIMIT_LOGIN = '5';
});

import { createApp } from '../index.js';

interface ApiJsonResponse {
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string; fields?: Record<string, string> };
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
      Farm.create({ name: `Auth Farm A ${tag}`, slug: farmASlug, is_active: true, plan: 'pro' }),
      Farm.create({ name: `Auth Farm B ${tag}`, slug: farmBSlug, is_active: true, plan: 'pro' })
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

  it('locks out after five wrong PINs on the sixth attempt per phone number (not IP) with remaining seconds and auto-unlock time', async () => {
    for (let i = 0; i < 5; i += 1) {
      const attempt = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `10.0.0.${i + 10}`
        },
        body: JSON.stringify({
          phone: rateLimitPhone,
          pin: '9999',
          farmSlug: farmASlug
        })
      });
      expect(attempt.status).toBe(401);
    }

    const blocked = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '10.0.0.99'
      },
      body: JSON.stringify({
        phone: rateLimitPhone,
        pin: '9999',
        farmSlug: farmASlug
      })
    });
    const blockedBody = (await blocked.json()) as {
      error?: { code?: string; message?: string; fields?: Record<string, string> };
    };
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(blockedBody.error?.code).toBe('RATE_LIMITED');
    expect(Number(blockedBody.error?.fields?.retry_after_seconds)).toBeGreaterThan(0);
    expect(blockedBody.error?.fields?.auto_unlock).toBe('true');
    expect(Date.parse(blockedBody.error?.fields?.unlock_at ?? '')).toBeGreaterThan(Date.now());
    expect(blockedBody.error?.message).toContain('auto-unlocks at');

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

  it('onboards partners via single-use 7-day invite code without owner knowing PIN, and logs manual WhatsApp alert on owner PIN reset', async () => {
    const ownerLogin = await postJson(baseUrl, '/auth/login', {
      phone: ownerPhone,
      pin: '1234',
      farmSlug: farmASlug
    });
    expect(ownerLogin.status).toBe(200);
    const ownerToken = String(ownerLogin.body.data?.token ?? '');

    const invitedPhone = `9777${tag.slice(-6)}`;
    const createRes = await postJson(
      baseUrl,
      '/auth/users',
      {
        name: 'Invite Partner',
        phone: invitedPhone,
        role: 'partner',
        birth_year: 1994
      },
      ownerToken
    );
    expect(createRes.status).toBe(201);
    const createdId = String(createRes.body.data?.id ?? '');
    const inviteObj = createRes.body.data?.invite as { code?: string; expires_at?: string } | undefined;
    expect(inviteObj?.code).toMatch(/^\d{6}$/);
    expect(createRes.body.data?.pin).toBeUndefined();

    // Weak PINs, repeated digits, sequential runs, and birth year rejected with WEAK_PIN
    for (const weakPin of ['1234', '0000', '7777', '4321', '1994']) {
      expect(() => assertStrongPin(weakPin, { birthYear: 1994 })).toThrowError(
        expect.objectContaining({ statusCode: 400, code: 'WEAK_PIN' })
      );
    }
    for (const weakPin of ['1234', '0000']) {
      const weakRes = await postJson(baseUrl, '/auth/accept-invite', {
        phone: invitedPhone,
        invite_code: String(inviteObj?.code ?? ''),
        pin: weakPin,
        farmSlug: farmASlug
      });
      expect(weakRes.status).toBe(400);
      expect(weakRes.body.error?.code).toBe('WEAK_PIN');
    }

    // Partner activates with own strong PIN -> gets full session, invite cannot be reused
    const acceptRes = await postJson(baseUrl, '/auth/accept-invite', {
      phone: invitedPhone,
      invite_code: String(inviteObj?.code ?? ''),
      pin: '7492',
      farmSlug: farmASlug
    });
    expect(acceptRes.status).toBe(200);
    expect(typeof acceptRes.body.data?.token).toBe('string');

    const reuseRes = await postJson(baseUrl, '/auth/accept-invite', {
      phone: invitedPhone,
      invite_code: String(inviteObj?.code ?? ''),
      pin: '8391',
      farmSlug: farmASlug
    });
    expect(reuseRes.status).toBe(401);

    // Owner reset on partner with no push subscription notifies partner with actor + time and audits manual delivery
    const resetRes = await postJson(
      baseUrl,
      `/auth/users/${createdId}/reset-pin`,
      { pin: '6842' },
      ownerToken
    );
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data?.manual_notification_required).toBe(true);
    expect(resetRes.body.data?.push_delivered).toBe(false);

    const notif = await Notification.findOne({
      user_id: createdId,
      type: 'pin_reset_alert'
    })
      .sort({ created_at: -1 })
      .lean();
    expect(notif).toBeTruthy();
    expect(notif?.body).toContain('Auth Owner');
    expect(notif?.body).toContain('IST');

    const audit = await AuditLog.findOne({
      entity: 'users',
      entity_id: createdId,
      action: 'RESET_PIN'
    })
      .sort({ created_at: -1 })
      .lean();
    expect((audit?.after as Record<string, unknown> | null)?.manual_notification).toBe(true);
    expect((audit?.after as Record<string, unknown> | null)?.notification_delivery).toBe('manual_whatsapp');
  });

  it('lists active devices and login history, revokes a specific device session, and rejects its refresh with 401', async () => {
    const [sess1, sess2] = await Promise.all([
      postJson(baseUrl, '/auth/login', { phone: ownerPhone, pin: '1234', farmSlug: farmASlug }),
      postJson(baseUrl, '/auth/login', { phone: ownerPhone, pin: '1234', farmSlug: farmASlug })
    ]);
    expect(sess1.status).toBe(200);
    expect(sess2.status).toBe(200);

    const token1 = String(sess1.body.data?.token ?? '');
    const refresh1 = String(sess1.body.data?.refresh_token ?? '');
    const token2 = String(sess2.body.data?.token ?? '');

    const listRes = await fetch(`${baseUrl}/auth/sessions`, {
      headers: { Authorization: `Bearer ${token2}` }
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      data?: {
        sessions: Array<{ id: string; is_current: boolean; device_label: string }>;
        login_history: Array<{ id: string; method: string; ip: string; device_label: string }>;
      };
    };
    const nonCurrent = listJson.data?.sessions.find((s) => !s.is_current);
    expect(nonCurrent).toBeTruthy();
    expect((listJson.data?.login_history.length ?? 0)).toBeGreaterThan(0);

    const revokeRes = await fetch(`${baseUrl}/auth/sessions/${nonCurrent!.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token2}` }
    });
    expect(revokeRes.status).toBe(200);

    const refreshAfterRevoke = await postJson(baseUrl, '/auth/refresh', {
      refresh_token: refresh1
    });
    expect(refreshAfterRevoke.status).toBe(401);

    const meRevoked = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token1}` }
    });
    expect(meRevoked.status).toBe(401);
  });

  it('includes remaining seconds in 429 timed lockout response, enforces impersonation expiry & audit reason, and sets CSP + prod-only HSTS', async () => {
    // 1. Check timed lockout response fields
    const lockedRes = await postJson(baseUrl, '/auth/login', {
      phone: rateLimitPhone,
      pin: '9999',
      farmSlug: farmASlug
    });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.error?.code).toBe('RATE_LIMITED');
    expect(Number(lockedRes.body.error?.fields?.retry_after_seconds ?? 0)).toBeGreaterThan(0);
    expect(lockedRes.body.error?.fields?.auto_unlock).toBe('true');

    // 2. CSP & HSTS headers (HSTS omitted in test env, enabled in production)
    const healthRes = await fetch(`${baseUrl}/health`);
    const csp = healthRes.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(healthRes.headers.get('strict-transport-security')).toBeNull();

    const prevNodeEnv = env.NODE_ENV;
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    const prodApp = createApp();
    const prodServer = await new Promise<http.Server>((resolve) => {
      const s = prodApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const pAddr = prodServer.address();
      if (!pAddr || typeof pAddr === 'string') throw new Error('Expected port');
      const prodRes = await fetch(`http://127.0.0.1:${pAddr.port}/health`);
      const hsts = prodRes.headers.get('strict-transport-security') ?? '';
      expect(hsts).toContain('max-age=31536000');
      expect(hsts).toContain('includeSubDomains');
    } finally {
      (env as { NODE_ENV: string }).NODE_ENV = prevNodeEnv;
      await new Promise<void>((resolve, reject) => prodServer.close((e) => (e ? reject(e) : resolve())));
    }

    // 3. Impersonation requires reason, propagates reason to every audit row, and rejects after 30m expiry
    const saLogin = await postJson(baseUrl, '/auth/login', {
      phone: superadminPhone,
      password: 'AdminPass123'
    });
    const saToken = String(saLogin.body.data?.token ?? '');
    const impReason = 'Investigating owner ledger ticket #4821';
    const impRes = await postJson(
      baseUrl,
      `/admin/impersonate/${ownerId}`,
      { reason: impReason },
      saToken
    );
    expect(impRes.status).toBe(200);
    const impToken = String(impRes.body.data?.token ?? '');

    // Perform a write while impersonating -> audit row records impersonated_by + impersonation_reason
    const patchRes = await fetch(`${baseUrl}/auth/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${impToken}`
      },
      body: JSON.stringify({ language: 'en' })
    });
    expect(patchRes.status).toBe(200);

    const actionAudit = await AuditLog.findOne({
      farm_id: farmAId,
      action: 'UPDATE_OWN_PROFILE',
      impersonated_by: superadminId
    })
      .sort({ created_at: -1 })
      .lean();
    expect(actionAudit?.impersonation_reason).toBe(impReason);

    const expiredImpToken = jwt.sign(
      {
        id: ownerId,
        phone: ownerPhone,
        role: 'owner',
        name: 'Auth Owner',
        farm_id: farmAId,
        partnership_ids: [],
        worker_id: null,
        impersonated_by: superadminId,
        impersonation_reason: impReason,
        impersonation_expires_at: Date.now() - 1000
      },
      env.JWT_SECRET,
      { expiresIn: '5m' }
    );
    const expiredCall = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${expiredImpToken}` }
    });
    expect(expiredCall.status).toBe(401);
    const expiredBody = (await expiredCall.json()) as ApiJsonResponse;
    expect(expiredBody.error?.code).toBe('IMPERSONATION_EXPIRED');

    // 4. Settlement requires WebAuthn assertion (session alone leaves pending) & statement PDF prints method + timestamp
    const plot = await Plot.create({ farm_id: farmAId, name: 'Attest Plot', area: 10, area_unit: 'guntha' });
    const cycle = await CropCycle.create({
      farm_id: farmAId,
      plot_id: plot._id,
      crop_id: new mongoose.Types.ObjectId(),
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'rabi2026',
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      area: 10,
      has_partnership: true
    });
    const partnership = await Partnership.create({
      farm_id: farmAId,
      cycle_id: cycle._id,
      partner_user_id: partnerId,
      partner_name: 'Auth Partner',
      revenue_share_pct: 50,
      start_date: new Date('2026-06-01T00:00:00.000Z'),
      status: 'active',
      settlement_status: 'pending',
      settled_paise: 1_000_000,
      owner_attested_at: new Date(),
      owner_attested_by: ownerId,
      owner_attested_method: 'session'
    });

    await expect(
      confirmPartnershipSettlement(partnership._id.toString(), { method: 'session' }, {
        farmId: farmAId,
        userId: partnerId,
        role: 'partner'
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'WEBAUTHN_ASSERTION_REQUIRED'
    });

    const stillPending = await Partnership.findById(partnership._id).lean();
    expect(stillPending?.settlement_status).toBe('pending');

    await confirmPartnershipSettlement(partnership._id.toString(), { method: 'webauthn' }, {
      farmId: farmAId,
      userId: partnerId,
      role: 'partner'
    });

    const stmtReport = await partnerStatement(
      { scope: { farmId: farmAId, userId: ownerId, role: 'owner', partnerIds: [], partnershipIds: [], cycleIds: [], plotIds: [], workerId: null } } as unknown as import('express').Request,
      partnership._id.toString()
    );
    expect(stmtReport.partnership.settlement_status).toBe('attested');
    expect(stmtReport.partnership.partner_attested_method).toBe('webauthn');
    expect(stmtReport.partnership.partner_attested_at).toBeTruthy();

    const pdfBuf = await generatePartnerStatementPdfBuffer(stmtReport, 'en');
    expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');
    const htmlView = await renderPartnerStatementPrintHtml(stmtReport, 'en');
    expect(htmlView).toContain('webauthn');
    expect(htmlView).toContain('session');
    await Promise.all([
      PartnerLedger.deleteMany({ partnership_id: partnership._id }),
      Partnership.deleteOne({ _id: partnership._id }),
      CropCycle.deleteOne({ _id: cycle._id }),
      Plot.deleteOne({ _id: plot._id })
    ]);
  });

  it('returns 429 once repeated GET /api/v1/auth/webauthn/credentials trips the WebAuthn limiter', async () => {
    const pinHash = await bcrypt.hash('6942', 10);
    const limiterUser = await User.create({
      farm_id: farmAId,
      name: 'WebAuthn Limit User',
      phone: `9888${tag.slice(-6)}`,
      role: 'worker',
      pin_hash: pinHash,
      is_active: true
    });

    try {
      const loginRes = await postJson(baseUrl, '/auth/login', {
        phone: limiterUser.phone,
        pin: '6942',
        farmSlug: farmASlug
      });
      expect(loginRes.status).toBe(200);
      const token = String(loginRes.body.data?.token ?? '');

      for (let i = 0; i < 20; i += 1) {
        const res = await fetch(`${baseUrl}/auth/webauthn/credentials`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        expect(res.status).toBe(200);
      }

      const throttled = await fetch(`${baseUrl}/auth/webauthn/credentials`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(throttled.status).toBe(429);
      const body = (await throttled.json()) as ApiJsonResponse;
      expect(body.error?.code).toBe('RATE_LIMITED');
    } finally {
      await User.deleteOne({ _id: limiterUser._id });
    }
  });
});
