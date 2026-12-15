import type http from 'node:http';
import zlib from 'node:zlib';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Notification from '../db/models/Notification.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { createApp } from '../index.js';
import { AppError } from '../utils/errors.js';
import {
  SETTLEMENT_DISPUTE_WINDOW_MS,
  confirmPartnershipSettlement,
  disputePartnershipSettlement,
  getLedger,
  notifyExpiredPendingSettlements,
  postLedgerLines,
  settlePartnership
} from './ledger.service.js';
import { generatePartnerStatementPdfBuffer } from './pdf.service.js';
import { renderPartnerStatementPrintHtml } from './printView.service.js';
import { partnerStatement } from './report.service.js';

function extractPdfText(pdfBuffer: Buffer): string {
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
    while (dataEnd > dataStart && (body[dataEnd - 1] === '\n' || body[dataEnd - 1] === '\r')) dataEnd -= 1;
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
  for (const pageMatch of pdfLatin1.matchAll(/\/Contents\s+(\d+)\s+0\s+R/g)) {
    const streamText = inflateObjStream(pageMatch[1]!);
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
  return outLines.join('\n');
}

describe('Partnership Settlement Ordering, Attestation & Dispute', () => {
  let farmId: mongoose.Types.ObjectId;
  let ownerId: mongoose.Types.ObjectId;
  let partnerId: mongoose.Types.ObjectId;
  let plotId: mongoose.Types.ObjectId;
  let server: http.Server;
  let baseUrl = '';
  let ownerToken = '';
  let partnerToken = '';

  const suffix = Date.now().toString();
  const ownerPhone = `9510${suffix.slice(-6)}`;
  const partnerPhone = `9520${suffix.slice(-6)}`;

  async function seedPartnershipWithBalance(initialCreditPaise: number, label: string) {
    const cycle = await CropCycle.create({
      farm_id: farmId,
      plot_id: plotId,
      crop_name: `Tomato-${label}`,
      mode: 'batch',
      season_label: `kharif-${label}`,
      planting_date: new Date('2026-06-01T00:00:00.000Z'),
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      has_partnership: true,
      status: 'active'
    });
    const partnership = await Partnership.create({
      farm_id: farmId,
      cycle_id: cycle._id,
      partner_user_id: partnerId,
      partner_name: 'Test Partner',
      revenue_share_pct: 50,
      start_date: new Date('2026-06-01T00:00:00.000Z'),
      status: 'active'
    });
    const pid = partnership._id.toString();
    await postLedgerLines(pid, [
      {
        farm_id: farmId,
        partnership_id: partnership._id,
        entry_date: new Date('2026-07-01T00:00:00.000Z'),
        type: 'revenue_share',
        ref_type: 'manual',
        debit_paise: 0,
        credit_paise: initialCreditPaise,
        narration: `Initial balance ${initialCreditPaise} paise`,
        created_by: ownerId.toString()
      }
    ]);
    return { pid, cid: cycle._id.toString() };
  }

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const pinHash = await bcrypt.hash('4829', 10);
    const farm = await Farm.create({
      name: `Settlement Test Farm ${suffix}`,
      slug: `settle-test-${suffix}`,
      district: 'Nashik',
      is_active: true
    });
    farmId = farm._id;

    const [owner, partner] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Farmer Owner',
        phone: ownerPhone,
        role: 'owner',
        pin_hash: pinHash,
        is_active: true
      }),
      User.create({
        farm_id: farm._id,
        name: 'Test Partner',
        phone: partnerPhone,
        role: 'partner',
        pin_hash: pinHash,
        is_active: true
      })
    ]);
    ownerId = owner._id;
    partnerId = partner._id;

    const plot = await Plot.create({
      farm_id: farm._id,
      name: 'Settle Plot',
      area: 1,
      area_unit: 'acre'
    });
    plotId = plot._id;

    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        const addr = s.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}/api/v1`;
        resolve(s);
      });
    });

    const login = async (phone: string): Promise<string> => {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: '4829' })
      });
      return ((await res.json()) as { data: { token: string } }).data.token;
    };
    [ownerToken, partnerToken] = await Promise.all([login(ownerPhone), login(partnerPhone)]);
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await Promise.all([
      AuditLog.deleteMany({ farm_id: farmId }),
      Notification.deleteMany({ farm_id: farmId }),
      PartnerLedger.deleteMany({ farm_id: farmId }),
      Partnership.deleteMany({ farm_id: farmId }),
      CropCycle.deleteMany({ farm_id: farmId }),
      Plot.deleteMany({ farm_id: farmId }),
      User.deleteMany({ farm_id: farmId }),
      Farm.deleteMany({ _id: farmId })
    ]);
    await mongoose.disconnect();
  });

  it('rejects over-settlement proposal with 400 SETTLEMENT_EXCEEDS_BALANCE', async () => {
    const { pid } = await seedPartnershipWithBalance(169_100, 'over');
    let caught: unknown = null;
    try {
      await settlePartnership(
        pid,
        { amountPaise: 200_000, mode: 'cash', date: '2026-08-20', note: 'Too much' },
        { farmId: farmId.toString(), userId: ownerId.toString() }
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
    expect((caught as AppError).code).toBe('SETTLEMENT_EXCEEDS_BALANCE');
    expect((caught as AppError).fields.max_amount_paise).toBe('169100');
  });

  it('propose -> balance unchanged, settled_paise unchanged, partnership status unchanged, statement & PDF never print paid/settled', async () => {
    const { pid, cid } = await seedPartnershipWithBalance(169_100, 'propose');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };
    const before = await getLedger(pid, ownerActor);
    expect(before.balance_paise).toBe(169_100);

    const afterPropose = await settlePartnership(
      pid,
      { amountPaise: 169_100, mode: 'bank', date: '2026-08-21', note: 'Full proposal' },
      ownerActor
    );
    expect(afterPropose.balance_paise).toBe(169_100);
    expect(afterPropose.partnership.balance_paise).toBe(169_100);
    expect(afterPropose.partnership.settled_paise).toBe(0);
    expect(afterPropose.partnership.status).toBe('active');
    expect(afterPropose.partnership.settlement_status).toBe('pending');
    expect(afterPropose.partnership.settled_at).toBeNull();
    expect(afterPropose.lines.some((l) => l.type === 'settlement')).toBe(false);
    expect(afterPropose.partnership.settlements[0]?.balance_after_paise).toBe(169_100);

    // Cycle Partner tab API uses the same computed balance (must not zero out)
    const cyclePartnersRes = await fetch(`${baseUrl}/cycles/${cid}/partners`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    expect(cyclePartnersRes.status).toBe(200);
    const cyclePartnersJson = (await cyclePartnersRes.json()) as {
      data: Array<{ balance_paise: number; settlement_status: string }>;
    };
    expect(cyclePartnersJson.data[0]?.balance_paise).toBe(169_100);
    expect(cyclePartnersJson.data[0]?.settlement_status).toBe('pending');

    // Notification sentence check
    const notif = await Notification.findOne({ user_id: partnerId, link: `/statements/partner/${pid}` })
      .sort({ created_at: -1 })
      .lean();
    expect(notif?.body).toContain('Settlement of Rs 1,691 proposed on 2026-08-21 - awaiting your confirmation');

    // Statement PDF & print wording check
    const stmt = await partnerStatement(
      {
        scope: {
          farmId: farmId.toString(),
          userId: ownerId.toString(),
          role: 'owner',
          partnerIds: [],
          partnershipIds: [],
          cycleIds: [],
          plotIds: [],
          workerId: null
        }
      } as unknown as import('express').Request,
      pid
    );
    expect(stmt.balance_paise).toBe(169_100);
    const pdfText = extractPdfText(await generatePartnerStatementPdfBuffer(stmt, 'en'));
    expect(pdfText).toContain('Proposed, awaiting partner confirmation');
    expect(pdfText).toContain('Rs 1,691');
    expect(pdfText).not.toMatch(/\b(paid|settled)\b/i);
    const html = await renderPartnerStatementPrintHtml(stmt, 'en');
    expect(html).toContain('Proposed, awaiting partner confirmation');
    expect(html).toContain('awaiting your confirmation');
  });

  it('partner confirm with WebAuthn -> balance moves exactly once and full settlement closes partnership', async () => {
    const { pid } = await seedPartnershipWithBalance(169_100, 'confirm-ok');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };
    const partnerActor = { farmId: farmId.toString(), userId: partnerId.toString(), role: 'partner' };

    const proposedPartial = await settlePartnership(
      pid,
      { amountPaise: 50_000, mode: 'cash', date: '2026-08-21', note: 'Installment 1' },
      ownerActor
    );
    expect(proposedPartial.balance_paise).toBe(169_100);

    const confirmedPartial = await confirmPartnershipSettlement(
      pid,
      { method: 'webauthn' },
      partnerActor
    );
    expect(confirmedPartial.balance_paise).toBe(119_100);
    expect(confirmedPartial.partnership.balance_paise).toBe(119_100);
    expect(confirmedPartial.partnership.settled_paise).toBe(50_000);
    expect(confirmedPartial.partnership.status).toBe('active');
    expect(confirmedPartial.partnership.settlement_status).toBe('attested');

    await settlePartnership(
      pid,
      { amountPaise: 119_100, mode: 'bank', date: '2026-08-25', note: 'Final installment' },
      ownerActor
    );
    const confirmedFull = await confirmPartnershipSettlement(
      pid,
      { method: 'webauthn' },
      partnerActor
    );
    expect(confirmedFull.balance_paise).toBe(0);
    expect(confirmedFull.partnership.settled_paise).toBe(169_100);
    expect(confirmedFull.partnership.status).toBe('closed');
  });

  it('partner confirm without WebAuthn -> 403 WEBAUTHN_ASSERTION_REQUIRED, nothing moves', async () => {
    const { pid } = await seedPartnershipWithBalance(100_000, 'no-webauthn');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };
    const partnerActor = { farmId: farmId.toString(), userId: partnerId.toString(), role: 'partner' };

    await settlePartnership(
      pid,
      { amountPaise: 100_000, mode: 'cash', date: '2026-08-21', note: 'Full' },
      ownerActor
    );
    await expect(
      confirmPartnershipSettlement(pid, { method: 'session' }, partnerActor)
    ).rejects.toMatchObject({ statusCode: 403, code: 'WEBAUTHN_ASSERTION_REQUIRED' });

    const httpRes = await fetch(`${baseUrl}/partnerships/${pid}/settlement/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${partnerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    expect(httpRes.status).toBe(403);

    const ledger = await getLedger(pid, ownerActor);
    expect(ledger.balance_paise).toBe(100_000);
    expect(ledger.partnership.settled_paise).toBe(0);
    expect(ledger.partnership.status).toBe('active');
    expect(ledger.partnership.settlement_status).toBe('pending');
  });

  it('owner cannot confirm on partner behalf under any code path (service or HTTP)', async () => {
    const { pid } = await seedPartnershipWithBalance(80_000, 'owner-blocked');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };

    await settlePartnership(
      pid,
      { amountPaise: 80_000, mode: 'cash', date: '2026-08-21', note: 'Full' },
      ownerActor
    );

    await expect(
      confirmPartnershipSettlement(pid, { method: 'webauthn' }, {
        farmId: farmId.toString(),
        userId: ownerId.toString(),
        role: 'owner'
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

    const [optsRes, confirmRes] = await Promise.all([
      fetch(`${baseUrl}/partnerships/${pid}/settlement/confirm/options`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` }
      }),
      fetch(`${baseUrl}/partnerships/${pid}/settlement/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      })
    ]);
    expect(optsRes.status).toBe(403);
    expect(confirmRes.status).toBe(403);

    const ledger = await getLedger(pid, ownerActor);
    expect(ledger.balance_paise).toBe(80_000);
    expect(ledger.partnership.settlement_status).toBe('pending');
  });

  it('dispute -> nothing moves, settlement marked disputed and balance untouched', async () => {
    const { pid } = await seedPartnershipWithBalance(90_000, 'dispute');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };
    const partnerActor = { farmId: farmId.toString(), userId: partnerId.toString(), role: 'partner' };

    await settlePartnership(
      pid,
      { amountPaise: 90_000, mode: 'upi', date: '2026-08-22', note: 'Proposed full' },
      ownerActor
    );

    const afterDispute = await disputePartnershipSettlement(
      pid,
      { reason: 'Expense split wrong' },
      partnerActor
    );
    expect(afterDispute.balance_paise).toBe(90_000);
    expect(afterDispute.partnership.balance_paise).toBe(90_000);
    expect(afterDispute.partnership.settled_paise).toBe(0);
    expect(afterDispute.partnership.status).toBe('active');
    expect(afterDispute.partnership.settlement_status).toBe('disputed');
    expect(afterDispute.lines.some((l) => l.type === 'settlement')).toBe(false);
  });

  it('double confirm -> second call rejected, balance moved only once', async () => {
    const { pid } = await seedPartnershipWithBalance(120_000, 'double-confirm');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };
    const partnerActor = { farmId: farmId.toString(), userId: partnerId.toString(), role: 'partner' };

    await settlePartnership(
      pid,
      { amountPaise: 50_000, mode: 'cash', date: '2026-08-22', note: 'Partial' },
      ownerActor
    );
    const firstConfirm = await confirmPartnershipSettlement(pid, { method: 'webauthn' }, partnerActor);
    expect(firstConfirm.balance_paise).toBe(70_000);

    await expect(
      confirmPartnershipSettlement(pid, { method: 'webauthn' }, partnerActor)
    ).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_ATTESTED' });

    const ledgerAfter = await getLedger(pid, ownerActor);
    expect(ledgerAfter.balance_paise).toBe(70_000);
    expect(ledgerAfter.partnership.settled_paise).toBe(50_000);
  });

  it('7-day expiry check leaves settlement pending and notifies owner without auto-attesting or moving money', async () => {
    const { pid } = await seedPartnershipWithBalance(60_000, 'expiry');
    const ownerActor = { farmId: farmId.toString(), userId: ownerId.toString() };

    await settlePartnership(
      pid,
      { amountPaise: 60_000, mode: 'cash', date: '2026-08-22', note: 'Unanswered' },
      ownerActor
    );

    const expiryRes = await notifyExpiredPendingSettlements(
      new Date(Date.now() + SETTLEMENT_DISPUTE_WINDOW_MS + 60_000)
    );
    expect(expiryRes.notified_count).toBeGreaterThanOrEqual(1);

    const ledger = await getLedger(pid, ownerActor);
    expect(ledger.balance_paise).toBe(60_000);
    expect(ledger.partnership.settled_paise).toBe(0);
    expect(ledger.partnership.status).toBe('active');
    expect(ledger.partnership.settlement_status).toBe('pending');

    const notif = await Notification.findOne({
      user_id: ownerId,
      type: 'settlement_unconfirmed_expired',
      link: `/partnerships/${pid}/statement`
    }).lean();
    expect(notif).not.toBeNull();
  });
});
