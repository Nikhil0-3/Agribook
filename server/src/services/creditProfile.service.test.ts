import type http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CREDIT_PROFILE_DISCLAIMER,
  CREDIT_PROFILE_WEIGHTS
} from '../config/creditProfile.config.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { createApp } from '../index.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import { resolveCreditBand } from './creditProfile.service.js';

describe('credit profile service & GET /api/v1/farms/current/credit-profile', () => {
  const tag = Date.now().toString();
  let server: http.Server;
  let baseUrl = '';

  let readyOwnerToken = '';
  let shortOwnerToken = '';
  let partnerToken = '';
  let workerToken = '';
  let readyFarmId = '';
  let shortFarmId = '';

  beforeAll(async () => {
    const dbCfg = getTestDbConfig();
    assertTestDbName(dbCfg.dbName);
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(dbCfg.uri, { dbName: dbCfg.dbName });
    }

    const pinHash = await bcrypt.hash('4829', 10);
    const [readyFarm, shortFarm] = await Promise.all([
      Farm.create({
        name: 'Baleshwar Ready Farm',
        slug: `baleshwar-cp-ready-${tag}`,
        plan: 'pro',
        area_unit: 'guntha',
        village: 'Narayangaon',
        district: 'Pune',
        language: 'mr'
      }),
      Farm.create({
        name: 'New 40-Day Farm',
        slug: `new-cp-short-${tag}`,
        plan: 'pro',
        area_unit: 'guntha',
        village: 'Junnar',
        district: 'Pune',
        language: 'en'
      })
    ]);
    readyFarmId = readyFarm._id.toString();
    shortFarmId = shortFarm._id.toString();

    const [readyOwner, partner, worker, shortOwner] = await Promise.all([
      User.create({
        farm_id: readyFarm._id,
        name: 'Shivaji Patil',
        phone: `9810${tag.slice(-6)}`,
        role: 'owner',
        pin_hash: pinHash,
        language: 'en',
        is_active: true
      }),
      User.create({
        farm_id: readyFarm._id,
        name: 'Ramesh Patil',
        phone: `9811${tag.slice(-6)}`,
        role: 'partner',
        pin_hash: pinHash,
        language: 'mr',
        is_active: true
      }),
      User.create({
        farm_id: readyFarm._id,
        name: 'Ganesh Shinde',
        phone: `9812${tag.slice(-6)}`,
        role: 'worker',
        pin_hash: pinHash,
        language: 'mr',
        is_active: true
      }),
      User.create({
        farm_id: shortFarm._id,
        name: 'Asha Kale',
        phone: `9813${tag.slice(-6)}`,
        role: 'owner',
        pin_hash: pinHash,
        language: 'en',
        is_active: true
      })
    ]);

    readyFarm.set('owner_user_id', readyOwner._id);
    shortFarm.set('owner_user_id', shortOwner._id);
    await Promise.all([readyFarm.save(), shortFarm.save()]);

    const [crop, plotReady, plotShort, catReady, catShort] = await Promise.all([
      Crop.create({
        name: `Tomato Credit ${tag}`,
        names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
        default_mode: 'batch',
        sale_unit: 'kg'
      }),
      Plot.create({ farm_id: readyFarm._id, name: 'Plot R1', area: 20, area_unit: 'guntha' }),
      Plot.create({ farm_id: shortFarm._id, name: 'Plot S1', area: 15, area_unit: 'guntha' }),
      ExpenseCategory.create({
        farm_id: readyFarm._id,
        name: 'Seeds',
        names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
        group: 'seeds',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      }),
      ExpenseCategory.create({
        farm_id: shortFarm._id,
        name: 'Seeds',
        names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
        group: 'seeds',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      })
    ]);

    const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

    // Seed Ready Farm: 14 months history, 2 settled cycles with consistent cost/kg, attested settlements, collections
    const [cyc1, cyc2] = await Promise.all([
      CropCycle.create({
        farm_id: readyFarm._id,
        plot_id: plotReady._id,
        crop_id: crop._id,
        crop_name: 'Tomato',
        mode: 'batch',
        season_label: 'Rabi 2025',
        planting_date: daysAgo(420),
        expected_harvest_date: daysAgo(320),
        end_date: daysAgo(310),
        area: 20,
        has_partnership: true,
        status: 'settled'
      }),
      CropCycle.create({
        farm_id: readyFarm._id,
        plot_id: plotReady._id,
        crop_id: crop._id,
        crop_name: 'Tomato',
        mode: 'batch',
        season_label: 'Kharif 2026',
        planting_date: daysAgo(150),
        expected_harvest_date: daysAgo(50),
        end_date: daysAgo(40),
        area: 20,
        has_partnership: true,
        status: 'settled'
      })
    ]);

    await Partnership.create([
      {
        farm_id: readyFarm._id,
        cycle_id: cyc1._id,
        partner_user_id: partner._id,
        partner_name: 'Ramesh Patil',
        revenue_share_pct: 50,
        status: 'closed',
        settled_at: daysAgo(300), // 10 days after cycle close (<= 30 days)
        settlement_status: 'attested',
        settlements: [
          {
            amount_paise: 3_500_000,
            mode: 'bank',
            settled_at: daysAgo(300),
            note: 'Cycle 1 full settlement',
            balance_before_paise: 3_500_000,
            balance_after_paise: 0,
            settlement_status: 'attested'
          }
        ]
      },
      {
        farm_id: readyFarm._id,
        cycle_id: cyc2._id,
        partner_user_id: partner._id,
        partner_name: 'Ramesh Patil',
        revenue_share_pct: 50,
        status: 'closed',
        settled_at: daysAgo(30), // 10 days after cycle close (<= 30 days)
        settlement_status: 'attested',
        settlements: [
          {
            amount_paise: 4_000_000,
            mode: 'upi',
            settled_at: daysAgo(30),
            note: 'Cycle 2 full settlement',
            balance_before_paise: 4_000_000,
            balance_after_paise: 0,
            settlement_status: 'attested'
          }
        ]
      }
    ]);

    // Expenses spread across 30 distinct recent days + cycle cost/kg consistency
    const recentExpenses = Array.from({ length: 28 }, (_, i) => ({
      farm_id: readyFarm._id,
      cycle_id: cyc2._id,
      plot_id: plotReady._id,
      category_id: catReady._id,
      description: `Expense day ${i}`,
      amount_paise: 150_000,
      paid_by_user_id: readyOwner._id,
      expense_date: daysAgo(i + 2),
      status: 'posted'
    }));
    await Expense.insertMany([
      {
        farm_id: readyFarm._id,
        cycle_id: cyc1._id,
        plot_id: plotReady._id,
        category_id: catReady._id,
        description: 'Cycle 1 input cost',
        amount_paise: 4_000_000,
        paid_by_user_id: readyOwner._id,
        expense_date: daysAgo(415),
        status: 'posted'
      },
      ...recentExpenses
    ]);

    const [sale1, sale2] = await Sale.create([
      {
        farm_id: readyFarm._id,
        cycle_id: cyc1._id,
        plot_id: plotReady._id,
        sale_date: daysAgo(315),
        buyer_name: 'Pune Buyer',
        buyer_type: 'trader',
        grade: 'A',
        quantity: 8000,
        unit: 'kg',
        rate_paise: 2500,
        gross_paise: 20_000_000,
        deductions: [],
        deductions_total_paise: 0,
        net_paise: 20_000_000,
        payment_status: 'paid',
        status: 'posted'
      },
      {
        farm_id: readyFarm._id,
        cycle_id: cyc2._id,
        plot_id: plotReady._id,
        sale_date: daysAgo(45),
        buyer_name: 'Nashik Buyer',
        buyer_type: 'mandi',
        grade: 'A',
        quantity: 8200,
        unit: 'kg',
        rate_paise: 2500,
        gross_paise: 20_500_000,
        deductions: [],
        deductions_total_paise: 0,
        net_paise: 20_500_000,
        payment_status: 'paid',
        status: 'posted'
      }
    ]);

    await Receipt.create([
      {
        farm_id: readyFarm._id,
        sale_id: sale1!._id,
        amount_paise: 20_000_000,
        mode: 'bank',
        received_on: daysAgo(305),
        recorded_by: readyOwner._id,
        status: 'posted'
      },
      {
        farm_id: readyFarm._id,
        sale_id: sale2!._id,
        amount_paise: 20_500_000,
        mode: 'upi',
        received_on: daysAgo(35),
        recorded_by: readyOwner._id,
        status: 'posted'
      }
    ]);

    // Seed Short Farm: 1 closed cycle, but only 40 days of records (< 90-day guard)
    const shortCyc = await CropCycle.create({
      farm_id: shortFarm._id,
      plot_id: plotShort._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'Short 2026',
      planting_date: daysAgo(40),
      end_date: daysAgo(5),
      area: 15,
      has_partnership: false,
      status: 'settled'
    });
    await Expense.create({
      farm_id: shortFarm._id,
      cycle_id: shortCyc._id,
      plot_id: plotShort._id,
      category_id: catShort._id,
      description: 'Short farm cost',
      amount_paise: 500_000,
      paid_by_user_id: shortOwner._id,
      expense_date: daysAgo(38),
      status: 'posted'
    });

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve(s);
      });
    });

    const login = async (phone: string) => {
      const r = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: '4829' })
      });
      const json = (await r.json()) as { data: { token: string } };
      return json.data.token;
    };

    [readyOwnerToken, partnerToken, workerToken, shortOwnerToken] = await Promise.all([
      login(readyOwner.phone),
      login(partner.phone),
      login(worker.phone),
      login(shortOwner.phone)
    ]);
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('maps score bands consistently across all four boundaries', () => {
    expect(resolveCreditBand(0).labels.en).toBe('Building');
    expect(resolveCreditBand(40).labels.en).toBe('Building');
    expect(resolveCreditBand(41).labels.en).toBe('Developing');
    expect(resolveCreditBand(65).labels.en).toBe('Developing');
    expect(resolveCreditBand(66).labels.en).toBe('Strong');
    expect(resolveCreditBand(85).labels.en).toBe('Strong');
    expect(resolveCreditBand(86).labels.en).toBe('Well documented');
    expect(resolveCreditBand(100).labels.en).toBe('Well documented');
  });

  it('computes full 6-factor profile for seeded farm, includes band & disclaimer, audits, and restricts to owner', async () => {
    // Non-owners rejected with 403
    const partnerRes = await fetch(`${baseUrl}/api/v1/farms/current/credit-profile`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    expect(partnerRes.status).toBe(403);

    const workerRes = await fetch(`${baseUrl}/api/v1/farms/current/credit-profile`, {
      headers: { Authorization: `Bearer ${workerToken}` }
    });
    expect(workerRes.status).toBe(403);

    // Owner gets complete breakdown in English
    const notifBefore = await Notification.countDocuments({ farm_id: readyFarmId });
    const res = await fetch(`${baseUrl}/api/v1/farms/current/credit-profile?lang=en`, {
      headers: { Authorization: `Bearer ${readyOwnerToken}` }
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        status: string;
        score: number;
        max_score: number;
        band: { key: string; label: string; range: string };
        score_with_band: string;
        factors: Array<{
          key: string;
          name: string;
          raw_value: number | string;
          points: number;
          max_points: number;
          explanation: string;
        }>;
        disclaimer: string;
        disclaimer_all: { en: string; mr: string; hi: string };
      };
    };

    const profile = json.data;
    expect(profile.status).toBe('ready');
    expect(profile.factors).toHaveLength(6);

    const maxSum = profile.factors.reduce((sum, f) => sum + f.max_points, 0);
    const ptSum = profile.factors.reduce((sum, f) => sum + f.points, 0);
    expect(maxSum).toBe(100);
    expect(ptSum).toBe(profile.score);
    expect(profile.score_with_band).toContain(profile.band.label);
    expect(profile.disclaimer).toBe(CREDIT_PROFILE_DISCLAIMER.en);
    expect(profile.disclaimer_all).toEqual(CREDIT_PROFILE_DISCLAIMER);

    // Every weight matches config & every factor has a plain sentence
    for (const f of profile.factors) {
      expect(f.max_points).toBe(
        CREDIT_PROFILE_WEIGHTS[f.key as keyof typeof CREDIT_PROFILE_WEIGHTS]
      );
      expect(f.explanation.trim().length).toBeGreaterThan(10);
    }

    // One-page lender PDF downloads cleanly and is strictly 1 page
    const pdfRes = await fetch(`${baseUrl}/api/v1/farms/current/credit-profile?format=pdf&lang=mr`, {
      headers: { Authorization: `Bearer ${readyOwnerToken}` }
    });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toContain('application/pdf');
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    const pdfStr = pdfBuf.toString('latin1');
    expect(pdfStr.startsWith('%PDF-')).toBe(true);
    const pageMatches = pdfStr.match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pageMatches.length).toBe(1);

    // Audited in audit_logs and nothing auto-sent as notification
    const audits = await AuditLog.find({
      farm_id: readyFarmId,
      action: 'GENERATE_CREDIT_PROFILE'
    }).lean();
    expect(audits.length).toBeGreaterThanOrEqual(2);
    const notifAfter = await Notification.countDocuments({ farm_id: readyFarmId });
    expect(notifAfter).toBe(notifBefore);
  });

  it('returns insufficient_history and blocks PDF when farm has only 40 days of records', async () => {
    const res = await fetch(`${baseUrl}/api/v1/farms/current/credit-profile?lang=en`, {
      headers: { Authorization: `Bearer ${shortOwnerToken}` }
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        status: string;
        score?: number;
        factors?: unknown[];
        guard: {
          history_days: number;
          required_history_days: number;
          days_remaining: number;
          missing: string[];
          message: string;
        };
        disclaimer: string;
      };
    };

    expect(json.data.status).toBe('insufficient_history');
    expect(json.data.score).toBeUndefined();
    expect(json.data.factors).toBeUndefined();
    expect(json.data.guard.history_days).toBe(40);
    expect(json.data.guard.required_history_days).toBe(90);
    expect(json.data.guard.days_remaining).toBe(50);
    expect(json.data.guard.missing).toEqual(['history_90_days']);
    expect(json.data.disclaimer).toBe(CREDIT_PROFILE_DISCLAIMER.en);

    const pdfBlocked = await fetch(`${baseUrl}/api/v1/farms/current/credit-profile?format=pdf&lang=en`, {
      headers: { Authorization: `Bearer ${shortOwnerToken}` }
    });
    expect(pdfBlocked.status).toBe(409);

    const audit = await AuditLog.findOne({
      farm_id: shortFarmId,
      action: 'GENERATE_CREDIT_PROFILE'
    }).lean();
    expect(audit).not.toBeNull();
  });
});
