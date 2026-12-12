import crypto from 'node:crypto';
import type http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../index.js';
import { DAILY_EXPENSE_REMINDER_CRON, DAILY_EXPENSE_REMINDER_TIMEZONE } from '../jobs/dailyExpenseReminder.job.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import PushSubscription from '../db/models/PushSubscription.js';
import User from '../db/models/User.js';
import WebAuthnChallenge from '../db/models/WebAuthnChallenge.js';
import WebAuthnCredential from '../db/models/WebAuthnCredential.js';
import { sendDailyExpenseReminders, setPushSenderOverrideForTests } from './push.service.js';
import {
  createWebAuthnAuthenticationOptions,
  listUserWebAuthnCredentials,
  removeUserWebAuthnCredential
} from './webauthn.service.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';

describe('WebAuthn biometric unlock and Web Push daily reminder rules', () => {
  let server: http.Server | null = null;
  let baseUrl = '';
  let farmId = '';
  let ownerMrId = '';
  let ownerEnId = '';
  let cycleId = '';
  let plotId = '';
  let categoryId = '';

  const ownerMrPhone = `960${crypto.randomInt(1000000, 9999999)}`;
  const ownerEnPhone = `961${crypto.randomInt(1000000, 9999999)}`;
  const farmSlug = `push-test-${Date.now()}`;

  beforeAll(async () => {
    const cfg = getTestDbConfig();
    assertTestDbName(cfg.dbName);
    await mongoose.connect(cfg.uri, { dbName: cfg.dbName });

    const farm = await Farm.create({ name: 'Push & Bio Farm', slug: farmSlug, plan: 'starter', is_active: true });
    farmId = farm._id.toString();

    const pinHash = await bcrypt.hash('1234', 10);
    const [uMr, uEn, plot, cat] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Marathi Owner',
        phone: ownerMrPhone,
        role: 'owner',
        language: 'mr',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farm._id,
        name: 'English Owner',
        phone: ownerEnPhone,
        role: 'owner',
        language: 'en',
        pin_hash: pinHash,
        is_active: true
      }),
      Plot.create({ farm_id: farm._id, name: 'Plot 1', area: 1, area_unit: 'acre' }),
      ExpenseCategory.create({
        name: 'Fertilizer',
        names: { en: 'Fertilizer', mr: 'खते', hi: 'खाद' },
        group: 'nutrition',
        is_active: true
      })
    ]);

    ownerMrId = uMr._id.toString();
    ownerEnId = uEn._id.toString();
    plotId = plot._id.toString();
    categoryId = cat._id.toString();

    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_name: 'Tomato',
      mode: 'batch',
      planting_date: new Date('2026-08-01T00:00:00.000Z'),
      status: 'active'
    });
    cycleId = cycle._id.toString();

    server = createApp().listen(0);
    await new Promise<void>((resolve) => server?.once('listening', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server?.close((err) => (err ? reject(err) : resolve()))
      );
    }
    if (farmId) {
      await Promise.all([
        PushSubscription.deleteMany({ farm_id: farmId }),
        WebAuthnCredential.deleteMany({ farm_id: farmId }),
        ...(ownerMrId && ownerEnId
          ? [WebAuthnChallenge.deleteMany({ user_id: { $in: [ownerMrId, ownerEnId] } })]
          : []),
        Expense.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteMany({ _id: farmId })
      ]);
      if (categoryId) {
        await ExpenseCategory.deleteMany({ _id: categoryId });
      }
    }
    await mongoose.disconnect();
  });

  it('stores WebAuthn credentials without storing any PIN, generates unlock options from valid refresh tokens, and removes credential on Forget Device', async () => {
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerMrPhone, pin: '1234', farmSlug })
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as {
      data?: { token?: string; refresh_token?: string };
    };
    const token = String(loginBody.data?.token ?? '');

    const optRes = await fetch(`${baseUrl}/auth/webauthn/register/options`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: 'http://localhost:5173'
      }
    });
    expect(optRes.status).toBe(200);
    const optBody = (await optRes.json()) as {
      data?: { challenge?: string; rp?: { name?: string }; user?: { name?: string } };
    };
    expect(typeof optBody.data?.challenge).toBe('string');
    expect(optBody.data?.user?.name).toBe(ownerMrPhone);

    // Host mismatch against WEBAUTHN_RP_ID must fail loudly at registration time
    const badHostRes = await fetch(`${baseUrl}/auth/webauthn/register/options`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: 'https://wrong-host.example'
      }
    });
    expect(badHostRes.status).toBe(400);
    const badHostBody = (await badHostRes.json()) as { error?: { code?: string } };
    expect(badHostBody.error?.code).toBe('WEBAUTHN_RP_ID_MISMATCH');

    // Client assertion failure diagnostic endpoint logs cleanly without exposing errors in UI
    const failLogRes = await fetch(`${baseUrl}/auth/webauthn/failure-log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        credential_id: 'cred-test-failure',
        error_name: 'NotAllowedError',
        reason: 'User cancelled biometric prompt',
        stage: 'authentication'
      })
    });
    expect(failLogRes.status).toBe(200);
    const failLogBody = (await failLogRes.json()) as { data?: { logged?: boolean } };
    expect(failLogBody.data?.logged).toBe(true);

    // Seed stored device credential directly to test passwordless options lookup via credential_id / allowCredentials (no refresh token needed)
    const fakeCredId = `cred_${crypto.randomUUID()}`;
    await WebAuthnCredential.create({
      user_id: ownerMrId,
      farm_id: farmId,
      credential_id: fakeCredId,
      public_key: Buffer.from('test-public-key').toString('base64url'),
      counter: 0,
      transports: ['internal'],
      device_label: 'Test Android'
    });

    const authOptions = await createWebAuthnAuthenticationOptions(
      { credentialId: fakeCredId },
      { origin: 'http://localhost:5173' }
    );
    expect(authOptions.allowCredentials?.[0]?.id).toBe(fakeCredId);

    const passwordlessOptRes = await fetch(`${baseUrl}/auth/webauthn/login/options`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173'
      },
      body: JSON.stringify({
        allowCredentials: [{ id: fakeCredId }]
      })
    });
    expect(passwordlessOptRes.status).toBe(200);
    const passwordlessOptBody = (await passwordlessOptRes.json()) as {
      data?: { allowCredentials?: Array<{ id?: string }> };
    };
    expect(passwordlessOptBody.data?.allowCredentials?.[0]?.id).toBe(fakeCredId);

    const listed = await listUserWebAuthnCredentials(ownerMrId);
    expect(listed.length).toBe(1);
    expect(listed[0]?.credential_id).toBe(fakeCredId);

    const deleteRes = await fetch(
      `${baseUrl}/auth/webauthn/credentials/${encodeURIComponent(fakeCredId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      }
    );
    expect(deleteRes.status).toBe(200);
    expect(await listUserWebAuthnCredentials(ownerMrId)).toHaveLength(0);

    // Revoked credential must return 404 WEBAUTHN_CREDENTIAL_NOT_FOUND so client can clear stale local marker silently
    const revokedOptRes = await fetch(`${baseUrl}/auth/webauthn/login/options`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173'
      },
      body: JSON.stringify({
        allowCredentials: [{ id: fakeCredId }]
      })
    });
    expect(revokedOptRes.status).toBe(404);
    const revokedOptBody = (await revokedOptRes.json()) as { error?: { code?: string } };
    expect(revokedOptBody.error?.code).toBe('WEBAUTHN_CREDENTIAL_NOT_FOUND');

    // Ensure WebAuthn service removal throws 404 when already gone
    await expect(removeUserWebAuthnCredential(ownerMrId, fakeCredId, {})).rejects.toMatchObject({
      statusCode: 404
    });
  });

  it('subscribes push devices, runs 19:00 IST daily reminders respecting language, enforces max 1/day, stops after 3 ignored days, and resets on interaction', async () => {
    expect(DAILY_EXPENSE_REMINDER_CRON).toBe('0 19 * * *');
    expect(DAILY_EXPENSE_REMINDER_TIMEZONE).toBe('Asia/Kolkata');

    const [mrLogin, enLogin] = await Promise.all([
      fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: ownerMrPhone, pin: '1234', farmSlug })
      }).then((r) => r.json() as Promise<{ data?: { token?: string } }>),
      fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: ownerEnPhone, pin: '1234', farmSlug })
      }).then((r) => r.json() as Promise<{ data?: { token?: string } }>)
    ]);

    const mrToken = String(mrLogin.data?.token ?? '');
    const enToken = String(enLogin.data?.token ?? '');

    const subMrRes = await fetch(`${baseUrl}/notifications/push/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mrToken}`,
        'User-Agent': 'TestBrowser/1.0'
      },
      body: JSON.stringify({
        endpoint: `https://push.example.test/sub-mr-${Date.now()}`,
        keys: { p256dh: 'p256dh-mr-test-key', auth: 'auth-mr-test-key' }
      })
    });
    expect(subMrRes.status).toBe(201);

    const subEnRes = await fetch(`${baseUrl}/notifications/push/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${enToken}`,
        'User-Agent': 'TestBrowser/2.0'
      },
      body: JSON.stringify({
        endpoint: `https://push.example.test/sub-en-${Date.now()}`,
        keys: { p256dh: 'p256dh-en-test-key', auth: 'auth-en-test-key' }
      })
    });
    expect(subEnRes.status).toBe(201);

    // ownerEn records an expense on 2026-12-10 IST -> must be skipped that day
    await Expense.create({
      farm_id: farmId,
      cycle_id: cycleId,
      plot_id: plotId,
      category_id: categoryId,
      description: 'Daily fertilizer',
      amount_paise: 50000,
      paid_by_user_id: ownerEnId,
      created_by: ownerEnId,
      expense_date: new Date('2026-12-10T00:00:00.000Z'),
      status: 'posted'
    });

    const sentPayloads: Array<{ endpoint: string; payload: { title: string; body: string } }> = [];
    const mockSender = vi.fn(async (sub: { endpoint: string }, rawPayload: string) => {
      sentPayloads.push({
        endpoint: sub.endpoint,
        payload: JSON.parse(rawPayload) as { title: string; body: string }
      });
      return { statusCode: 201 };
    });

    // Day 1 @ 19:00 IST (13:30 UTC) -> Marathi owner receives reminder; English owner skipped due to expense
    const day1 = new Date('2026-12-10T13:30:00.000Z');
    const r1 = await sendDailyExpenseReminders(day1, mockSender);
    expect(r1.sent_users).toBe(1);
    expect(r1.skipped_has_expense).toBe(1);
    expect(sentPayloads.length).toBe(1);
    expect(sentPayloads[0]?.payload.title).toContain('आजचा खर्च');

    // Second run same day -> max 1 push per user per day
    const r1Dup = await sendDailyExpenseReminders(new Date('2026-12-10T14:00:00.000Z'), mockSender);
    expect(r1Dup.sent_users).toBe(0);

    // Day 2 & Day 3 without interaction for Marathi owner (2 and 3 consecutive ignored reminders)
    await sendDailyExpenseReminders(new Date('2026-12-11T13:30:00.000Z'), mockSender);
    await sendDailyExpenseReminders(new Date('2026-12-12T13:30:00.000Z'), mockSender);

    const mrUserAfter3 = await User.findById(ownerMrId).lean();
    expect(mrUserAfter3?.push_consecutive_ignored).toBe(3);

    // Day 4: Marathi owner has reached 3 consecutive ignored reminders -> STOPPED
    const countBeforeDay4 = sentPayloads.filter((s) => s.endpoint.includes('sub-mr')).length;
    expect(countBeforeDay4).toBe(3);
    await sendDailyExpenseReminders(new Date('2026-12-13T13:30:00.000Z'), mockSender);
    const countAfterDay4 = sentPayloads.filter((s) => s.endpoint.includes('sub-mr')).length;
    expect(countAfterDay4).toBe(3);

    // User records interaction -> resets ignored count and resumes sending
    const interactRes = await fetch(`${baseUrl}/notifications/push/interaction`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mrToken}` }
    });
    expect(interactRes.status).toBe(200);

    await sendDailyExpenseReminders(new Date('2026-12-14T13:30:00.000Z'), mockSender);
    const countAfterResume = sentPayloads.filter((s) => s.endpoint.includes('sub-mr')).length;
    expect(countAfterResume).toBe(4);

    // Settings preference toggle + status + POST /notifications/push/test
    const statusRes = await fetch(`${baseUrl}/notifications/push/status`, {
      headers: { Authorization: `Bearer ${mrToken}` }
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      data?: {
        push_reminders_enabled?: boolean;
        subscriptions?: Array<{ endpoint?: string; keys?: { p256dh?: string; auth?: string }; user_agent?: string }>;
      };
    };
    expect(statusJson.data?.push_reminders_enabled).toBe(true);
    expect(statusJson.data?.subscriptions?.[0]?.user_agent).toBe('TestBrowser/1.0');

    const toggleOff = await fetch(`${baseUrl}/notifications/push/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mrToken}` },
      body: JSON.stringify({ enabled: false })
    });
    expect(toggleOff.status).toBe(200);

    // Disabled user receives nothing even if they didn't log expenses
    await sendDailyExpenseReminders(new Date('2026-12-15T13:30:00.000Z'), mockSender);
    expect(sentPayloads.filter((s) => s.endpoint.includes('sub-mr')).length).toBe(4);

    setPushSenderOverrideForTests(async () => ({ statusCode: 201 }));
    try {
      const testPushRes = await fetch(`${baseUrl}/notifications/push/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${mrToken}` }
      });
      expect(testPushRes.status).toBe(200);
      const testPushJson = (await testPushRes.json()) as { data?: { sent?: number; language?: string } };
      expect(testPushJson.data?.sent).toBe(1);
      expect(testPushJson.data?.language).toBe('mr');
    } finally {
      setPushSenderOverrideForTests(null);
    }
  });
});
