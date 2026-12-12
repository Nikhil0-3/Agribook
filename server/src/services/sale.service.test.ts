import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import User from '../db/models/User.js';
import { getLedger } from './ledger.service.js';
import {
  compareCyclePrices,
  computeSaleTotals,
  convertRateToPerQuintalPaise,
  createSaleWithLedger,
  getReceivables,
  recordSaleReceipt,
  voidSaleWithLedger
} from './sale.service.js';

describe('sales, deductions, receipts, receivables & price compare (real test DB)', () => {
  const tag = `sale-test-${Date.now()}`;
  let farmId = '';
  let farmerId = '';
  let partnerId = '';
  let cycleId = '';
  let partnershipId = '';
  let mandiDocId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({ name: `Sale Farm ${tag}` });
    farmId = farm._id.toString();

    const [farmer, partner] = await Promise.all([
      User.create({
        farm_id: farm._id,
        name: 'Farmer',
        phone: `91800${Date.now().toString().slice(-5)}`,
        role: 'owner'
      }),
      User.create({
        farm_id: farm._id,
        name: 'Partner',
        phone: `92800${Date.now().toString().slice(-5)}`,
        role: 'partner'
      })
    ]);
    farmerId = farmer._id.toString();
    partnerId = partner._id.toString();
    farm.set('owner_user_id', farmer._id);
    await farm.save();

    const crop = await Crop.create({
      name: `Tomato-${tag}`,
      names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
      default_mode: 'batch',
      sale_unit: 'kg'
    });
    const plot = await Plot.create({ farm_id: farm._id, name: `Plot ${tag}`, area: 20 });

    const start = new Date('2026-06-01T00:00:00.000Z');
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: `Tomato-${tag}`,
      mode: 'batch',
      planting_date: start,
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      has_partnership: true
    });
    cycleId = cycle._id.toString();

    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Partner',
      revenue_share_pct: 50,
      start_date: start,
      status: 'active'
    });
    partnershipId = partnership._id.toString();

    const mandi = await MandiPrice.create({
      commodity: `Tomato-${tag}`,
      commodity_key: `tomato-${tag}`.toLowerCase(),
      market: `Nashik-${tag}`,
      arrival_date: new Date('2026-08-18T00:00:00.000Z'),
      modal_paise: 220_000, // Rs 2,200 / quintal
      unit: 'quintal'
    });
    mandiDocId = mandi._id.toString();
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        Receipt.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        MandiPrice.deleteOne({ _id: mandiDocId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        Crop.deleteMany({ name: `Tomato-${tag}` }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('validates unit conversion and rejects non-positive net naming offending deduction', () => {
    const converted = convertRateToPerQuintalPaise(2500, 'kg');
    expect(converted.rate_per_quintal_paise).toBe(250_000); // Rs 25/kg = Rs 2,500/qtl

    expect(() =>
      computeSaleTotals(100, 1000, [
        { type: 'transport', amount_paise: 30_000 },
        { type: 'commission', amount_paise: 90_000 }
      ])
    ).toThrow(/commission/i);
  });

  it('creates sale with deductions, computes partner share on net, records receipts, converts price, and voids cleanly', async () => {
    const actor = { farmId, userId: farmerId, role: 'owner' };

    // 8,000 kg at Rs 25/kg (2500 paise) with transport Rs 3,000, commission Rs 4,000, hamali Rs 800
    const created = await createSaleWithLedger(
      {
        cycle_id: cycleId,
        sale_date: '2026-08-18',
        buyer_name: 'Nashik Trader',
        buyer_type: 'trader',
        grade: 'A',
        quantity: 8000,
        unit: 'kg',
        rate_paise: 2500,
        deductions: [
          { type: 'transport', amount_paise: 300_000 },
          { type: 'commission', amount_paise: 400_000 },
          { type: 'hamali', amount_paise: 80_000 }
        ],
        received_by_user_id: farmerId
      },
      actor
    );

    expect(created.sale.gross_paise).toBe(20_000_000); // Rs 2,00,000
    expect(created.sale.deductions_total_paise).toBe(780_000); // Rs 7,800
    expect(created.sale.net_paise).toBe(19_220_000); // Rs 1,92,200

    // Partner revenue share is 50% of NET (Rs 96,100 = 9,610,000 paise), NOT gross!
    const ledger = await getLedger(partnershipId, { farmId });
    expect(ledger.balance_paise).toBe(9_610_000);

    // Receipt of Rs 50,000 leaves Rs 1,42,200 receivable and status partial
    const rec1 = await recordSaleReceipt(
      created.sale.id,
      { amount_paise: 5_000_000, mode: 'bank', received_on: '2026-08-20' },
      actor
    );
    expect(rec1.outstanding_paise).toBe(14_220_000);
    expect(rec1.sale.payment_status).toBe('partial');

    // Receipt larger than outstanding balance (14,220,000) returns 400
    await expect(
      recordSaleReceipt(
        created.sale.id,
        { amount_paise: 15_000_000, mode: 'cash' },
        actor
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    // Price comparison: Rs 25/kg == Rs 2,500/qtl vs mandi Rs 2,200/qtl -> +Rs 300/qtl
    const fakeReq = {
      scope: { userId: farmerId, farmId, role: 'owner', capabilities: [], partnerIds: [], partnershipIds: [partnershipId], cycleIds: [cycleId], workerId: null }
    } as never;
    const priceCmp = await compareCyclePrices(fakeReq, cycleId);
    expect(priceCmp.farm_realised_rate_per_quintal_paise).toBe(250_000);
    expect(priceCmp.mandi_modal_rate_per_quintal_paise).toBe(220_000);
    expect(priceCmp.difference_per_quintal_paise).toBe(30_000);

    // Receivables includes Nashik Trader Rs 1,42,200
    const recBeforeVoid = await getReceivables(fakeReq);
    expect(recBeforeVoid.summary.total_outstanding_paise).toBe(14_220_000);

    // Void sale -> reverses ledger line to 0 and removes from receivables
    await voidSaleWithLedger(created.sale.id, 'Cancelled lot', actor);
    const ledgerAfterVoid = await getLedger(partnershipId, { farmId });
    expect(ledgerAfterVoid.balance_paise).toBe(0);

    const recAfterVoid = await getReceivables(fakeReq);
    expect(recAfterVoid.summary.total_outstanding_paise).toBe(0);

    // Verify partnerId is unused-safe by creating a second sale received by partner
    const s2 = await createSaleWithLedger(
      {
        cycle_id: cycleId,
        sale_date: '2026-08-22',
        buyer_name: 'Direct Buyer',
        quantity: 1000,
        unit: 'kg',
        rate_paise: 2000,
        received_by_user_id: partnerId
      },
      actor
    );
    // Partner received Rs 20,000 full proceeds, owns 50% (Rs 10,000) -> partner owes farmer Rs 10,000 (-1,000,000)
    const ledgerAfterPartnerReceived = await getLedger(partnershipId, { farmId });
    expect(ledgerAfterPartnerReceived.balance_paise).toBe(-1_000_000);
    await voidSaleWithLedger(s2.sale.id, 'Cleanup', actor);
  });
});
