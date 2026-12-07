import type http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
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
  const ownerPhone = `9111${tag.slice(-6)}`;
  const partnerPhone = `9222${tag.slice(-6)}`;
  const workerPhone = `9333${tag.slice(-6)}`;
  const rateLimitPhone = `9444${tag.slice(-6)}`;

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
    const [owner, partner, worker] = await Promise.all([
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
      })
    ]);

    ownerId = owner._id.toString();
    partnerId = partner._id.toString();
    workerId = worker._id.toString();
    await Farm.updateOne({ _id: farmA._id }, { $set: { owner_user_id: owner._id } });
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
        User.deleteMany({ farm_id: { $in: farmIds } }),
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
      { pin: '5678' },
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
      pin: '5678',
      farmSlug: farmASlug
    });
    expect(newPinLogin.status).toBe(200);
    expect(typeof newPinLogin.body.data?.token).toBe('string');
  });
});
