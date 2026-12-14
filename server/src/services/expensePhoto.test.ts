import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { createApp } from '../index.js';
import { migrateLocalPhotoUrls } from '../db/migrate-photo-urls.js';
import { createLocalStorageDriver } from './storage.service.js';
import { generateCyclePnlPdfBuffer } from './pdf.service.js';
import { renderCyclePnlPrintHtml } from './printView.service.js';
import { cyclePnl } from './report.service.js';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';

// Minimal valid 1x1 JPEG data URL
const TINY_JPEG_DATA_URL =
  'data:image/jpeg;base64,' +
  Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00,
    0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06,
    0x05, 0x08, 0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b,
    0x0c, 0x19, 0x12, 0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20,
    0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31,
    0x34, 0x34, 0x34, 0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff,
    0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00,
    0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xda, 0x00, 0x08,
    0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff, 0xd9
  ]).toString('base64');

describe('Expense bill photo upload, farm scoping & reporting', () => {
  const tag = `photo-test-${Date.now()}`;
  let server: http.Server | null = null;
  let baseUrl = '';
  let farmAId = '';
  let farmBId = '';
  let ownerAId = '';
  let cycleAId = '';
  let catAId = '';
  let farmASlug = '';
  let farmBSlug = '';
  let ownerAPhone = '';
  let ownerBPhone = '';
  const uploadedDiskKeys: string[] = [];

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected server port');
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const suffix = Date.now().toString().slice(-6);
    farmASlug = `photo-a-${tag}`;
    farmBSlug = `photo-b-${tag}`;
    ownerAPhone = `9610${suffix}`;
    ownerBPhone = `9620${suffix}`;

    const [farmA, farmB] = await Promise.all([
      Farm.create({ name: 'Photo Farm A', slug: farmASlug, plan: 'pro', area_unit: 'guntha' }),
      Farm.create({ name: 'Photo Farm B', slug: farmBSlug, plan: 'pro', area_unit: 'guntha' })
    ]);
    farmAId = farmA._id.toString();
    farmBId = farmB._id.toString();

    const pinHash = await bcrypt.hash('4829', 10);
    const [uA, uB] = await Promise.all([
      User.create({ farm_id: farmA._id, name: 'Owner A', phone: ownerAPhone, role: 'owner', pin_hash: pinHash, is_active: true }),
      User.create({ farm_id: farmB._id, name: 'Owner B', phone: ownerBPhone, role: 'owner', pin_hash: pinHash, is_active: true })
    ]);
    ownerAId = uA._id.toString();
    farmA.set('owner_user_id', uA._id);
    farmB.set('owner_user_id', uB._id);
    await Promise.all([farmA.save(), farmB.save()]);

    const [crop, plot, cat] = await Promise.all([
      Crop.create({ name: `Crop-${tag}`, default_mode: 'batch', sale_unit: 'kg' }),
      Plot.create({ farm_id: farmA._id, name: 'Photo Plot', area: 10, area_unit: 'guntha' }),
      ExpenseCategory.create({
        farm_id: farmA._id,
        name: 'Seeds',
        names: { en: 'Seeds', mr: 'बियाणे', hi: 'बीज' },
        group: 'seeds',
        default_bearer: 'farmer',
        default_farmer_pct: 100,
        default_partner_pct: 0
      })
    ]);
    catAId = cat._id.toString();

    const cycle = await CropCycle.create({
      farm_id: farmA._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2026',
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      area: 10,
      has_partnership: false
    });
    cycleAId = cycle._id.toString();
  });

  afterAll(async () => {
    for (const key of uploadedDiskKeys) {
      const target = path.resolve(process.env.UPLOAD_DIR || 'uploads', key);
      await fs.promises.unlink(target).catch(() => undefined);
    }
    if (server) {
      await new Promise<void>((resolve, reject) => server!.close((err) => (err ? reject(err) : resolve())));
    }
    await Promise.all([
      Expense.deleteMany({ farm_id: { $in: [farmAId, farmBId] } }),
      CropCycle.deleteMany({ farm_id: { $in: [farmAId, farmBId] } }),
      Plot.deleteMany({ farm_id: { $in: [farmAId, farmBId] } }),
      ExpenseCategory.deleteMany({ farm_id: { $in: [farmAId, farmBId] } }),
      Crop.deleteMany({ name: `Crop-${tag}` }),
      User.deleteMany({ farm_id: { $in: [farmAId, farmBId] } }),
      Farm.deleteMany({ _id: { $in: [farmAId, farmBId] } })
    ]);
    await mongoose.disconnect();
  });

  it('uploads via POST /uploads, stores bill_photo_url + bill_photo_key, blocks cross-farm with 404, attaches late photo, and notes attachment in PDF/print', async () => {
    const login = async (phone: string, farmSlug: string) => {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: '4829', farmSlug })
      });
      const json = (await res.json()) as { data?: { token?: string } };
      return String(json.data?.token ?? '');
    };

    const [tokenA, tokenB] = await Promise.all([
      login(ownerAPhone, farmASlug),
      login(ownerBPhone, farmBSlug)
    ]);

    // 1. Upload via POST /uploads -> returns relative path /api/v1/uploads/<farmId>/<kind>/<file>
    const uploadRes = await fetch(`${baseUrl}/uploads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
        'X-Forwarded-Host': 'evil-proxy.example.com',
        'X-Forwarded-Proto': 'https'
      },
      body: JSON.stringify({ data_url: TINY_JPEG_DATA_URL, kind: 'bill' })
    });
    expect(uploadRes.status).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      data?: { key?: string; url?: string; driver?: string };
    };
    const photoUrl = String(uploadJson.data?.url ?? '');
    const photoKey = String(uploadJson.data?.key ?? '');
    expect(photoKey).toMatch(new RegExp(`^${farmAId}/bill/.+\\.jpg$`));
    expect(photoUrl).toBe(`/api/v1/uploads/${photoKey}`);
    expect(photoUrl.startsWith('http')).toBe(false);
    uploadedDiskKeys.push(photoKey);

    // 2. Create expense with bill_photo_url + bill_photo_key -> stored on Expense document
    const expRes = await fetch(`${baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        cycle_id: cycleAId,
        category_id: catAId,
        description: 'Drip pipe fittings',
        amount_paise: 150000,
        paid_by_user_id: ownerAId,
        paid_from: 'cash',
        bill_photo_url: photoUrl,
        bill_photo_key: photoKey,
        expense_date: '2026-06-15'
      })
    });
    expect(expRes.status).toBe(201);
    const expJson = (await expRes.json()) as { data?: { id?: string } };
    const storedDoc = await Expense.findById(expJson.data?.id).lean();
    expect(storedDoc?.bill_photo_url).toBe(photoUrl);
    expect(storedDoc?.bill_photo_key).toBe(photoKey);

    // 3. Existing / no-photo expense stays valid with both fields empty and can attach late via POST /:id/photo
    const noPhotoRes = await fetch(`${baseUrl}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        cycle_id: cycleAId,
        category_id: catAId,
        description: 'Plain seeds',
        amount_paise: 50000,
        paid_by_user_id: ownerAId,
        paid_from: 'cash',
        expense_date: '2026-06-16'
      })
    });
    expect(noPhotoRes.status).toBe(201);
    const noPhotoJson = (await noPhotoRes.json()) as { data?: { id?: string } };
    const plainDoc = await Expense.findById(noPhotoJson.data?.id).lean();
    expect(plainDoc?.bill_photo_url).toBe('');
    expect(plainDoc?.bill_photo_key).toBe('');

    const lateAttachRes = await fetch(`${baseUrl}/expenses/${noPhotoJson.data?.id}/photo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ bill_photo_url: photoUrl, bill_photo_key: photoKey })
    });
    expect(lateAttachRes.status).toBe(200);
    const reReadDoc = await Expense.findById(noPhotoJson.data?.id).lean();
    expect(reReadDoc?.bill_photo_url).toBe(photoUrl);
    expect(reReadDoc?.bill_photo_key).toBe(photoKey);

    // 4. Own farm fetches photo -> 200; Farm B requests direct photo URL -> 404
    const apiOrigin = new URL(baseUrl).origin;
    const absoluteFetchUrl = `${apiOrigin}${photoUrl}`;
    const ownFetch = await fetch(absoluteFetchUrl, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    expect(ownFetch.status).toBe(200);
    expect(ownFetch.headers.get('content-type')).toContain('image/jpeg');

    const crossFarmFetch = await fetch(absoluteFetchUrl, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    expect(crossFarmFetch.status).toBe(404);

    // 5. Cycle P&L PDF & Print HTML contain "Bill photo attached" note (and PDF does not embed image)
    const ownerReq = {
      scope: {
        farmId: farmAId,
        userId: ownerAId,
        role: 'owner',
        partnerIds: [],
        partnershipIds: [],
        cycleIds: [],
        plotIds: [],
        workerId: null
      }
    } as unknown as import('express').Request;

    const pnl = await cyclePnl(ownerReq, cycleAId);
    expect(pnl.expense_rows.some((r) => r.has_bill_photo)).toBe(true);

    const htmlPrint = renderCyclePnlPrintHtml(pnl, 'en');
    expect(htmlPrint).toContain('Bill photo attached');
    expect(htmlPrint).not.toContain(photoUrl);

    const baselineBuf = await generateCyclePnlPdfBuffer(
      { ...pnl, expense_rows: pnl.expense_rows.map((r) => ({ ...r, has_bill_photo: false })) },
      'en'
    );
    const pdfBuf = await generateCyclePnlPdfBuffer(pnl, 'en');
    const pdfLatin1 = pdfBuf.toString('latin1');
    expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');
    // Attaching bill photos adds zero Image XObjects beyond the baseline brand header logo
    expect((pdfLatin1.match(/\/Subtype\s+\/Image\b/g) ?? []).length).toBe(
      (baselineBuf.toString('latin1').match(/\/Subtype\s+\/Image\b/g) ?? []).length
    );

    // Extract PDF text streams to confirm "Bill photo attached" appears in PDF output
    const decodeCMap = (cmapText: string) => {
      const map = new Map<string, string>();
      for (const blk of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const m of blk[1]!.matchAll(/<([0-9a-fA-F]+)>\s+<([0-9a-fA-F]+)>/g)) {
          map.set(m[1]!.toUpperCase(), String.fromCodePoint(parseInt(m[2]!, 16)));
        }
      }
      for (const blk of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
        for (const line of blk[1]!.matchAll(/^\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]\s*$/gm)) {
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
        for (const m of blk[1]!.matchAll(/^\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*$/gm)) {
          const s = parseInt(m[1]!, 16);
          const e = parseInt(m[2]!, 16);
          let t = parseInt(m[3]!, 16);
          for (let c = s; c <= e; c += 1, t += 1) {
            map.set(c.toString(16).toUpperCase().padStart(m[1]!.length, '0'), String.fromCodePoint(t));
          }
        }
      }
      return map;
    };
    const inflateObj = (id: string) => {
      const m = new RegExp(`(?:^|\\r?\\n)${id} 0 obj\\b[\\s\\S]*?stream\\r?\\n([\\s\\S]*?)\\r?\\nendstream`, 'm').exec(pdfLatin1);
      if (!m) return '';
      const raw = Buffer.from(m[1]!, 'latin1');
      try { return zlib.inflateSync(raw).toString('latin1'); } catch { return raw.toString('latin1'); }
    };
    const fonts = new Map<string, Map<string, string>>();
    for (const m of pdfLatin1.matchAll(/\/(F\d+)\s+(\d+)\s+0\s+R/g)) {
      const body = new RegExp(`(?:^|\\r?\\n)${m[2]!} 0 obj\\b([\\s\\S]*?)endobj`, 'm').exec(pdfLatin1)?.[1] ?? '';
      const u = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(body)?.[1];
      if (u) fonts.set(m[1]!, decodeCMap(inflateObj(u)));
    }
    let pdfText = '';
    for (const pm of pdfLatin1.matchAll(/\/Contents\s+(\d+)\s+0\s+R/g)) {
      const s = inflateObj(pm[1]!);
      let active = 'F1';
      for (const op of s.matchAll(/\/(F\d+)\s+[\d.]+\s+Tf|<([0-9a-fA-F]+)>\s*Tj|\[([\s\S]*?)\]\s*TJ/g)) {
        if (op[1]) active = op[1];
        else {
          const cmap = fonts.get(active);
          const hexes = op[2] ? [op[2]] : Array.from(op[3]!.matchAll(/<([0-9a-fA-F]+)>/g), (x) => x[1]!);
          for (const h of hexes) {
            if (!cmap || cmap.size === 0) {
              pdfText += Buffer.from(h, 'hex').toString('latin1');
            } else {
              for (let i = 0; i < h.length; i += 4) pdfText += cmap.get(h.slice(i, i + 4).toUpperCase()) ?? '';
            }
          }
        }
      }
      pdfText += ' ';
    }
    expect(pdfText.replace(/\s+/g, ' ')).toContain('Bill photo attached');
  });

  it('supports UPLOAD_PUBLIC_BASE_URL absolute mode and idempotently migrates localhost/127.0.0.1 photo URLs to relative paths', async () => {
    const tmpKey = `${farmAId}/bill/probe-mode.jpg`;
    uploadedDiskKeys.push(tmpKey);

    const relativeDriver = createLocalStorageDriver(undefined, '');
    const relPut = await relativeDriver.putObject({
      key: tmpKey,
      body: Buffer.from(TINY_JPEG_DATA_URL.split(',')[1]!, 'base64'),
      contentType: 'image/jpeg',
      requestOrigin: 'http://127.0.0.1:9999'
    });
    expect(relPut.url).toBe(`/api/v1/uploads/${tmpKey}`);

    const cdnDriver = createLocalStorageDriver(undefined, 'https://cdn.agribook.example');
    const absPut = await cdnDriver.putObject({
      key: tmpKey,
      body: Buffer.from(TINY_JPEG_DATA_URL.split(',')[1]!, 'base64'),
      contentType: 'image/jpeg'
    });
    expect(absPut.url).toBe(`https://cdn.agribook.example/uploads/${tmpKey}`);

    const [legacy127, legacyLocalhost, untouchedHttps] = await Promise.all([
      Expense.create({
        farm_id: farmAId,
        cycle_id: cycleAId,
        category_id: catAId,
        description: 'Legacy 127 photo',
        amount_paise: 12000,
        paid_by_user_id: ownerAId,
        bill_photo_url: `http://127.0.0.1:4201/api/v1/uploads/${farmAId}/bill/old-127.jpg`,
        bill_photo_key: `${farmAId}/bill/old-127.jpg`
      }),
      Expense.create({
        farm_id: farmAId,
        cycle_id: cycleAId,
        category_id: catAId,
        description: 'Legacy localhost photo',
        amount_paise: 13000,
        paid_by_user_id: ownerAId,
        bill_photo_url: `http://localhost:3000/uploads/${farmAId}/bill/old-local.jpg`,
        bill_photo_key: `${farmAId}/bill/old-local.jpg`
      }),
      Expense.create({
        farm_id: farmAId,
        cycle_id: cycleAId,
        category_id: catAId,
        description: 'CDN photo',
        amount_paise: 14000,
        paid_by_user_id: ownerAId,
        bill_photo_url: `https://cdn.agribook.example/uploads/${farmAId}/bill/cdn.jpg`,
        bill_photo_key: `${farmAId}/bill/cdn.jpg`
      })
    ]);

    const firstRun = await migrateLocalPhotoUrls();
    expect(firstRun.expenses_changed).toBeGreaterThanOrEqual(2);
    const updated127 = await Expense.findById(legacy127._id).lean();
    const updatedLocal = await Expense.findById(legacyLocalhost._id).lean();
    const updatedCdn = await Expense.findById(untouchedHttps._id).lean();

    expect(updated127?.bill_photo_url).toBe(`/api/v1/uploads/${farmAId}/bill/old-127.jpg`);
    expect(updatedLocal?.bill_photo_url).toBe(`/api/v1/uploads/${farmAId}/bill/old-local.jpg`);
    expect(updatedCdn?.bill_photo_url).toBe(
      `https://cdn.agribook.example/uploads/${farmAId}/bill/cdn.jpg`
    );

    const secondRun = await migrateLocalPhotoUrls();
    expect(secondRun.total_changed).toBe(0);

    await Expense.deleteMany({
      _id: { $in: [legacy127._id, legacyLocalhost._id, untouchedHttps._id] }
    });
  });
});
