import type http from 'node:http';
import zlib from 'node:zlib';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import StatementVerification from '../db/models/StatementVerification.js';
import User from '../db/models/User.js';
import YieldEstimate from '../db/models/YieldEstimate.js';
import { createApp } from '../index.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';

function countPdfPages(pdfBuffer: Buffer): number {
  const latin1 = pdfBuffer.toString('latin1');
  const matches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

function extractPdfContentAndText(pdfBuffer: Buffer): { text: string; rawStreams: string } {
  const pdfLatin1 = pdfBuffer.toString('latin1');
  const inflateObjStream = (objId: string): string => {
    const objRegex = new RegExp(`(?:^|\\r?\\n)${objId} 0 obj\\b([\\s\\S]*?)endobj`, 'm');
    const m = objRegex.exec(pdfLatin1);
    if (!m) return '';
    const body = m[1]!;
    const sIdx = body.indexOf('stream');
    const eIdx = body.indexOf('endstream');
    if (sIdx === -1 || eIdx === -1) return body;
    let dataStart = sIdx + 6;
    if (body[dataStart] === '\r' && body[dataStart + 1] === '\n') dataStart += 2;
    else if (body[dataStart] === '\n') dataStart += 1;
    let dataEnd = eIdx;
    while (dataEnd > dataStart && (body[dataEnd - 1] === '\n' || body[dataEnd - 1] === '\r')) {
      dataEnd -= 1;
    }
    const objStartOffset = m.index + m[0]!.indexOf(body);
    const raw = pdfBuffer.subarray(objStartOffset + dataStart, objStartOffset + dataEnd);
    try {
      return zlib.inflateSync(raw).toString('latin1');
    } catch {
      return raw.toString('latin1');
    }
  };

  const parseCMap = (cmapText: string): Map<string, string> => {
    const map = new Map<string, string>();
    for (const sec of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const line of sec[1]!.matchAll(/<([0-9a-fA-F]+)>\s+<([0-9a-fA-F]+)>/g)) {
        const cp = parseInt(line[2]!.slice(0, 4), 16);
        if (!Number.isNaN(cp)) map.set(line[1]!.toUpperCase(), String.fromCodePoint(cp));
      }
    }
    for (const sec of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const line of sec[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/g)) {
        const start = parseInt(line[1]!, 16);
        const hexLen = line[1]!.length;
        let idx = 0;
        for (const entry of line[3]!.matchAll(/<([^>]+)>/g)) {
          const key = (start + idx).toString(16).toUpperCase().padStart(hexLen, '0');
          const str = entry[1]!
            .trim()
            .split(/\s+/)
            .map((h) => String.fromCodePoint(parseInt(h, 16)))
            .join('');
          map.set(key, str);
          idx += 1;
        }
      }
      for (const line of sec[1]!.matchAll(/^\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*$/gm)) {
        const start = parseInt(line[1]!, 16);
        const end = parseInt(line[2]!, 16);
        let dst = parseInt(line[3]!, 16);
        const hexLen = line[1]!.length;
        for (let g = start; g <= end; g++, dst++) {
          map.set(g.toString(16).toUpperCase().padStart(hexLen, '0'), String.fromCodePoint(dst));
        }
      }
    }
    return map;
  };

  const fontObjMap = new Map<string, Map<string, string>>();
  for (const m of pdfLatin1.matchAll(/\/(F\d+)\s+(\d+)\s+0\s+R/g)) {
    const fontBody = new RegExp(`(?:^|\\r?\\n)${m[2]!} 0 obj\\b([\\s\\S]*?)endobj`, 'm').exec(pdfLatin1)?.[1] ?? '';
    const toUni = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(fontBody)?.[1];
    if (toUni) fontObjMap.set(m[1]!, parseCMap(inflateObjStream(toUni)));
  }

  const decodeHex = (hexRaw: string, cmap?: Map<string, string>): string => {
    if (!cmap || cmap.size === 0) return '';
    const hex = hexRaw.toUpperCase();
    let out = '';
    for (let i = 0; i < hex.length; i += 4) out += cmap.get(hex.slice(i, i + 4)) ?? '';
    return out;
  };

  const outLines: string[] = [];
  const rawChunks: string[] = [];
  for (const pageMatch of pdfLatin1.matchAll(/\/Contents\s+(\d+)\s+0\s+R/g)) {
    const streamText = inflateObjStream(pageMatch[1]!);
    rawChunks.push(streamText);
    for (const bt of streamText.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
      let activeFont = 'F1';
      let lineBuf = '';
      for (const op of bt[1]!.matchAll(/\/(F\d+)\s+[\d.]+\s+Tf|\[([\s\S]*?)\]\s*TJ|<([0-9a-fA-F]+)>\s*Tj/g)) {
        if (op[1]) activeFont = op[1];
        else if (op[2]) {
          const cmap = fontObjMap.get(activeFont);
          for (const sub of op[2].matchAll(/<([0-9a-fA-F]+)>/g)) lineBuf += decodeHex(sub[1]!, cmap);
        } else if (op[3]) {
          lineBuf += decodeHex(op[3], fontObjMap.get(activeFont));
        }
      }
      if (lineBuf.trim()) outLines.push(lineBuf);
    }
  }
  return { text: outLines.join('\n'), rawStreams: rawChunks.join('\n') };
}

describe('bank-ready income statement & crop insurance claim documents (EN/MR/HI + QR)', () => {
  const tag = Date.now().toString();
  let server: http.Server;
  let baseUrl = '';
  let farmAId = '';
  let farmBId = '';
  let ownerAToken = '';
  let ownerBToken = '';
  let cycleAId = '';
  let unattestedCycleId = '';

  const ownerAPhone = `9822${tag.slice(-6)}`;
  const ownerBPhone = `9833${tag.slice(-6)}`;

  beforeAll(async () => {
    const dbCfg = getTestDbConfig();
    assertTestDbName(dbCfg.dbName);
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(dbCfg.uri, { dbName: dbCfg.dbName });
    }

    const pinHash = await bcrypt.hash('4829', 10);
    const [farmA, farmB] = await Promise.all([
      Farm.create({
        name: `Sahyadri Agro Farm ${tag}`,
        slug: `sahyadri-bank-${tag}`,
        plan: 'pro',
        area_unit: 'acre',
        village: 'Narayangaon',
        district: 'Pune',
        language: 'en'
      }),
      Farm.create({
        name: `Secret Rival Farm ${tag}`,
        slug: `secret-rival-${tag}`,
        plan: 'pro',
        area_unit: 'acre',
        village: 'Satara',
        district: 'Satara',
        language: 'en'
      })
    ]);
    farmAId = farmA._id.toString();
    farmBId = farmB._id.toString();

    const [ownerA, partnerA] = await Promise.all([
      User.create({
        farm_id: farmA._id,
        name: 'Vitthalrao Deshmukh',
        phone: ownerAPhone,
        role: 'owner',
        pin_hash: pinHash,
        language: 'en',
        is_active: true
      }),
      User.create({
        farm_id: farmA._id,
        name: 'Suresh Kulkarni',
        phone: `9844${tag.slice(-6)}`,
        role: 'partner',
        pin_hash: pinHash,
        language: 'mr',
        is_active: true
      }),
      User.create({
        farm_id: farmB._id,
        name: 'Rival Farmer',
        phone: ownerBPhone,
        role: 'owner',
        pin_hash: pinHash,
        language: 'en',
        is_active: true
      })
    ]);

    const [crop, plot, fertCat, seedCat] = await Promise.all([
      Crop.create({
        name: `TomatoDocs_${tag}`,
        names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
        local_name: 'टोमॅटो',
        category: 'vegetable',
        typical_duration_days: 90,
        is_global: false,
        farm_id: farmA._id
      }),
      Plot.create({
        farm_id: farmA._id,
        name: 'Riverbank Plot',
        area: 2.5,
        area_unit: 'acre',
        ownership: 'owned',
        is_active: true
      }),
      ExpenseCategory.create({
        farm_id: farmA._id,
        name: 'Fertilizer',
        names: { en: 'Fertilizer', mr: 'खते', hi: 'उर्वरक' },
        group: 'nutrition',
        is_active: true,
        sort_order: 1
      }),
      ExpenseCategory.create({
        farm_id: farmA._id,
        name: 'Seeds & Planting',
        names: { en: 'Seeds & Planting', mr: 'बियाणे आणि लागवड', hi: 'बीज और रोपाई' },
        group: 'seeds',
        is_active: true,
        sort_order: 2
      })
    ]);

    const daysAgo = (n: number): Date => new Date(Date.now() - n * 86_400_000);
    const closedCycle = await CropCycle.create({
      farm_id: farmA._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'Kharif 2025',
      planting_date: daysAgo(120),
      expected_harvest_date: daysAgo(30),
      end_date: daysAgo(25),
      area: 2.5,
      has_partnership: true,
      status: 'settled',
      damage_description: 'Initial storm hail damage observed.'
    });
    cycleAId = closedCycle._id.toString();

    const activeUnattestedCycle = await CropCycle.create({
      farm_id: farmA._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'Rabi 2026',
      planting_date: new Date('2026-01-10T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-04-10T00:00:00.000Z'),
      area: 2.5,
      has_partnership: true,
      status: 'active'
    });
    unattestedCycleId = activeUnattestedCycle._id.toString();

    await Promise.all([
      Partnership.create({
        farm_id: farmA._id,
        cycle_id: closedCycle._id,
        partner_user_id: partnerA._id,
        partner_name: 'Suresh Kulkarni',
        revenue_share_pct: 50,
        status: 'closed',
        settled_at: daysAgo(20),
        settled_paise: 8_500_000,
        settlement_status: 'attested',
        owner_attested_at: daysAgo(20),
        owner_attested_by: ownerA._id,
        owner_attested_method: 'session',
        partner_attested_at: daysAgo(20),
        partner_attested_by: partnerA._id,
        partner_attested_method: 'webauthn',
        settlements: [
          {
            amount_paise: 8_500_000,
            mode: 'bank',
            settled_at: daysAgo(20),
            note: 'Cycle full settlement',
            recorded_by: ownerA._id,
            balance_before_paise: 8_500_000,
            balance_after_paise: 0,
            settlement_status: 'attested',
            owner_attested_at: daysAgo(20),
            owner_attested_method: 'session',
            partner_attested_at: daysAgo(20),
            partner_attested_method: 'webauthn'
          }
        ]
      }),
      Partnership.create({
        farm_id: farmA._id,
        cycle_id: activeUnattestedCycle._id,
        partner_user_id: partnerA._id,
        partner_name: 'Suresh Kulkarni',
        revenue_share_pct: 50,
        status: 'active',
        settlement_status: 'pending'
      }),
      Expense.create({
        farm_id: farmA._id,
        cycle_id: closedCycle._id,
        plot_id: plot._id,
        category_id: fertCat._id,
        amount_paise: 1_800_000,
        paid_by_user_id: ownerA._id,
        expense_date: daysAgo(110),
        description: 'Basal fertilizer dose',
        status: 'posted',
        client_uuid: `bank-exp-1-${tag}`
      }),
      Expense.create({
        farm_id: farmA._id,
        cycle_id: closedCycle._id,
        plot_id: plot._id,
        category_id: seedCat._id,
        amount_paise: 1_200_000,
        paid_by_user_id: ownerA._id,
        expense_date: daysAgo(115),
        description: 'Hybrid tomato seedlings',
        status: 'posted',
        client_uuid: `bank-exp-2-${tag}`
      }),
      Sale.create({
        farm_id: farmA._id,
        cycle_id: closedCycle._id,
        plot_id: plot._id,
        sale_date: daysAgo(28),
        buyer_name: 'APMC Pune',
        buyer_type: 'mandi',
        grade: 'A',
        quantity: 8000,
        unit: 'kg',
        rate_paise: 2500,
        gross_paise: 20_000_000,
        deductions: [],
        deductions_total_paise: 0,
        net_paise: 20_000_000,
        payment_status: 'paid',
        status: 'posted',
        client_uuid: `bank-sale-1-${tag}`
      }),
      YieldEstimate.create({
        farm_id: farmA._id,
        cycle_id: closedCycle._id,
        plot_id: plot._id,
        crop_key: 'tomato',
        crop_name: 'Tomato',
        status: 'ready',
        source: 'own_history',
        area_acres: 2.5,
        yield_kg_per_acre: 10000,
        history_cycles_count: 3,
        low_kg: 21250,
        expected_kg: 25000,
        high_kg: 28750,
        low_qtl: 212.5,
        expected_qtl: 250,
        high_qtl: 287.5,
        basis_line_en: 'An estimate from 3 of your past seasons.',
        basis_line_mr: 'तुमच्या मागील ३ हंगामांवरील अंदाज.',
        basis_line_hi: 'आपके पिछले 3 मौसमों के आधार पर अनुमान.',
        computed_at: new Date()
      }),
      Expense.create({
        farm_id: farmA._id,
        cycle_id: activeUnattestedCycle._id,
        plot_id: plot._id,
        category_id: fertCat._id,
        amount_paise: 1_500_000,
        paid_by_user_id: ownerA._id,
        expense_date: daysAgo(15),
        description: 'Standing crop drip fertilizer',
        status: 'posted',
        client_uuid: `bank-exp-active-1-${tag}`
      }),
      Sale.create({
        farm_id: farmA._id,
        cycle_id: activeUnattestedCycle._id,
        plot_id: plot._id,
        sale_date: daysAgo(5),
        buyer_name: 'Local APMC',
        buyer_type: 'mandi',
        grade: 'A',
        quantity: 2000,
        unit: 'kg',
        rate_paise: 2500,
        gross_paise: 5_000_000,
        deductions: [],
        deductions_total_paise: 0,
        net_paise: 5_000_000,
        payment_status: 'paid',
        status: 'posted',
        client_uuid: `bank-sale-active-1-${tag}`
      }),
      YieldEstimate.create({
        farm_id: farmA._id,
        cycle_id: activeUnattestedCycle._id,
        plot_id: plot._id,
        crop_key: 'tomato',
        crop_name: 'Tomato',
        status: 'ready',
        source: 'own_history',
        area_acres: 2.5,
        yield_kg_per_acre: 10000,
        history_cycles_count: 3,
        low_kg: 21250,
        expected_kg: 25000,
        high_kg: 28750,
        low_qtl: 212.5,
        expected_qtl: 250,
        high_qtl: 287.5,
        basis_line_en: 'An estimate from 3 of your past seasons.',
        basis_line_mr: 'तुमच्या मागील ३ हंगामांवरील अंदाज.',
        basis_line_hi: 'आपके पिछले 3 मौसमों के आधार पर अनुमान.',
        computed_at: new Date()
      })
    ]);

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}/api/v1`;
        resolve(s);
      });
    });

    const loginOwner = async (phone: string): Promise<string> => {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: '4829' })
      });
      const json = (await res.json()) as { data: { token: string } };
      return json.data.token;
    };

    ownerAToken = await loginOwner(ownerAPhone);
    ownerBToken = await loginOwner(ownerBPhone);
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
    if (farmAId || farmBId) {
      const farmObjectIds = [farmAId, farmBId].filter(Boolean).map((id) => new mongoose.Types.ObjectId(id));
      await Promise.all([
        StatementVerification.deleteMany({ farm_id: { $in: farmObjectIds } }),
        YieldEstimate.deleteMany({ farm_id: { $in: farmObjectIds } }),
        Sale.deleteMany({ farm_id: { $in: farmObjectIds } }),
        Expense.deleteMany({ farm_id: { $in: farmObjectIds } }),
        CropCycle.deleteMany({ farm_id: { $in: farmObjectIds } }),
        Partnership.deleteMany({ farm_id: { $in: farmObjectIds } }),
        Plot.deleteMany({ farm_id: { $in: farmObjectIds } }),
        ExpenseCategory.deleteMany({ farm_id: { $in: farmObjectIds } }),
        Crop.deleteMany({ farm_id: { $in: farmObjectIds } }),
        User.deleteMany({ farm_id: { $in: farmObjectIds } }),
        Farm.deleteMany({ _id: { $in: farmObjectIds } })
      ]);
    }
  });

  it('generates a strict B&W single-page bank-ready income statement PDF and print HTML across en, mr, hi', async () => {
    for (const lang of ['en', 'mr', 'hi'] as const) {
      const pdfRes = await fetch(`${baseUrl}/reports/bank-income/${cycleAId}/pdf?lang=${lang}`, {
        headers: { Authorization: `Bearer ${ownerAToken}` }
      });
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers.get('content-type')).toContain('application/pdf');
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(countPdfPages(pdfBuf)).toBe(1);

      const { text, rawStreams } = extractPdfContentAndText(pdfBuf);
      // Zero green brand colour fill in content streams (strict B&W)
      expect(rawStreams).not.toMatch(/0\.12\d*\s+0\.35\d*\s+0\.22\d*\s+rg/i);
      expect(text).toContain('nikhil030304@gmail.com');
      expect(text).toContain('+91 8010661603');
      expect(text).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);

      if (lang === 'en') {
        expect(text).toContain(`Sahyadri Agro Farm ${tag}`);
        expect(text).toContain('Narayangaon');
        expect(text).toContain('Pune');
        expect(text).toContain('Vitthalrao Deshmukh');
        expect(text).toContain(ownerAPhone);
        expect(text).toContain('Riverbank Plot');
        expect(text).toContain('Tomato');
        expect(text).toContain('2.5 acres');
        expect(text).toContain('1.01 ha');
        expect(text).toContain('Rs 2,00,000');
        expect(text).toContain('Rs 30,000');
        expect(text).toContain('Rs 1,70,000');
        expect(text).toContain('Attested by both parties');
        expect(text).toContain('21,250-28,750 kg');
        expect(text).toContain('An estimate from 3 of your past seasons');
        expect(text).toContain('Credit-Readiness Band');
        expect(text).toContain('not a credit score');
        expect(text).toContain('/verify/');
        expect(text).not.toContain('undefined');
      }

      const printRes = await fetch(`${baseUrl}/reports/bank-income/${cycleAId}/print?lang=${lang}`, {
        headers: { Authorization: `Bearer ${ownerAToken}` }
      });
      expect(printRes.status).toBe(200);
      const html = await printRes.text();
      expect(html).toContain('<body class="monochrome">');
      expect(html).toContain('nikhil030304@gmail.com, +91 8010661603');
      expect(html).toContain('<svg');
      expect(html).not.toContain('rgba(31, 91, 58');
    }

    const pendingRes = await fetch(`${baseUrl}/reports/bank-income/${unattestedCycleId}?lang=en`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    expect(pendingRes.status).toBe(200);
    const pendingJson = (await pendingRes.json()) as { data: { attestation: { state: string } } };
    expect(pendingJson.data.attestation.state).toBe('pending');
    const pendingPrintRes = await fetch(`${baseUrl}/reports/bank-income/${unattestedCycleId}/print?lang=en`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    expect(pendingPrintRes.status).toBe(200);
    expect(await pendingPrintRes.text()).toContain('Awaiting partner confirmation');
  });

  it('persists damage_description on crop cycle and generates single-page insurance claim PDF & print HTML across en, mr, hi', async () => {
    // Settled cycle stays read-only per Domain Rule 11
    const settledPatchRes = await fetch(`${baseUrl}/cycles/${cycleAId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ownerAToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ damage_description: 'Blocked edit' })
    });
    expect(settledPatchRes.status).toBe(409);

    const updatedDamage = 'Unseasonal heavy wind and blight destroyed 65% of standing fruiting canopy on 24 Feb.';
    const patchRes = await fetch(`${baseUrl}/cycles/${unattestedCycleId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ownerAToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ damage_description: updatedDamage })
    });
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as { data: { damage_description: string } };
    expect(patchJson.data.damage_description).toBe(updatedDamage);

    for (const lang of ['en', 'mr', 'hi'] as const) {
      const pdfRes = await fetch(
        `${baseUrl}/reports/insurance-claim/${unattestedCycleId}/pdf?lang=${lang}&expected_revenue_paise=30000000`,
        { headers: { Authorization: `Bearer ${ownerAToken}` } }
      );
      expect(pdfRes.status).toBe(200);
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(countPdfPages(pdfBuf)).toBe(1);

      const { text } = extractPdfContentAndText(pdfBuf);
      expect(text).toContain('nikhil030304@gmail.com');
      expect(text).toContain('+91 8010661603');
      expect(text).toContain('/verify/');
      expect(text).not.toContain('undefined');
      if (lang === 'en') {
        expect(text).toContain('Riverbank Plot');
        expect(text).toContain('Tomato');
        expect(text).toContain('2.5 acres');
        expect(text).toContain('1.01 ha');
        expect(text).toContain('Unseasonal heavy wind');
        expect(text).toContain('Fertilizer');
        expect(text).toContain('Rs 3,00,000');
        expect(text).toContain('Rs 50,000');
        expect(text).toContain('21,250-28,750 kg');
        expect(text).toContain('An estimate from 3 of your past seasons');
      }

      const printRes = await fetch(`${baseUrl}/reports/insurance-claim/${unattestedCycleId}/print?lang=${lang}`, {
        headers: { Authorization: `Bearer ${ownerAToken}` }
      });
      expect(printRes.status).toBe(200);
      const html = await printRes.text();
      expect(html).toContain('<svg');
      expect(html).toContain(updatedDamage);
      expect(html).toContain('nikhil030304@gmail.com, +91 8010661603');
    }
  });

  it('verifies both document head hashes via /reports/verify/:hash without revealing other farms and enforces 404 isolation', async () => {
    const bankJsonRes = await fetch(`${baseUrl}/reports/bank-income/${cycleAId}?lang=en`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    const bankJson = (await bankJsonRes.json()) as { data: { head_hash: string } };
    expect(bankJson.data.head_hash).toMatch(/^[a-f0-9]{64}$/);

    const verifs = await StatementVerification.find({ farm_id: new mongoose.Types.ObjectId(farmAId) }).lean();
    const insVerif = verifs.find((v) => v.report_type === 'insurance_claim');
    expect(insVerif?.head_hash).toMatch(/^[a-f0-9]{64}$/);

    const verifyBankRes = await fetch(`${baseUrl}/reports/verify/${bankJson.data.head_hash}`);
    expect(verifyBankRes.status).toBe(200);
    const verifyBank = (await verifyBankRes.json()) as {
      data: { verified: boolean; status: string; farm_name: string | null };
    };
    expect(verifyBank.data.verified).toBe(true);
    expect(verifyBank.data.status).toBe('Statement verified');
    expect(verifyBank.data.farm_name).toBe(`Sahyadri Agro Farm ${tag}`);
    expect(JSON.stringify(verifyBank)).not.toContain(`Secret Rival Farm ${tag}`);

    const verifyInsRes = await fetch(`${baseUrl}/reports/verify/${insVerif!.head_hash}`);
    expect(verifyInsRes.status).toBe(200);
    const verifyIns = (await verifyInsRes.json()) as {
      data: { verified: boolean; status: string; farm_name: string | null };
    };
    expect(verifyIns.data.verified).toBe(true);
    expect(verifyIns.data.status).toBe('Statement verified');
    expect(verifyIns.data.farm_name).toBe(`Sahyadri Agro Farm ${tag}`);

    const forgedRes = await fetch(`${baseUrl}/reports/verify/${'0'.repeat(64)}`);
    expect(forgedRes.status).toBe(404);
    const forgedJson = (await forgedRes.json()) as { error: { code: string; message: string } };
    expect(forgedJson.error.code).toBe('VERIFICATION_NOT_FOUND');
    expect(forgedJson.error.message.length).toBeGreaterThan(0);

    const crossBank = await fetch(`${baseUrl}/reports/bank-income/${cycleAId}/pdf`, {
      headers: { Authorization: `Bearer ${ownerBToken}` }
    });
    expect(crossBank.status).toBe(404);
    const crossIns = await fetch(`${baseUrl}/reports/insurance-claim/${cycleAId}/pdf`, {
      headers: { Authorization: `Bearer ${ownerBToken}` }
    });
    expect(crossIns.status).toBe(404);
  });
});
