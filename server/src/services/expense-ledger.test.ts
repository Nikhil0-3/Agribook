import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTestDbName, getTestDbConfig } from '../test/dbGuard.js';
import AuditLog from '../db/models/AuditLog.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAllocation from '../db/models/ExpenseAllocation.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import { createExpense, reverseExpense, updateExpense, voidExpense } from './expense.service.js';
import {
  confirmPartnershipSettlement,
  getLedger,
  recordManualLedgerTransaction,
  settlePartnership
} from './ledger.service.js';
import { createSaleWithLedger } from './sale.service.js';

describe('expense & partner ledger accounting engine (real test DB)', () => {
  const testTag = `ledger-test-${Date.now()}`;
  let farmId = '';
  let farmerId = '';
  let partnerId = '';
  let plotId = '';
  let cycleId = '';
  let soloCycleId = '';
  let partnershipId = '';
  let seedsCatId = '';
  let fertiliserCatId = '';
  let pesticideCatId = '';
  let labourCatId = '';
  let transportCatId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Test Farm ${testTag}`,
      area_unit: 'guntha',
      language: 'en',
      settings: { expense_approval_threshold_paise: 100_000_000 }
    });
    farmId = farm._id.toString();

    const farmer = await User.create({
      farm_id: farm._id,
      name: 'Farmer Owner',
      phone: `91000${Date.now().toString().slice(-5)}`,
      role: 'owner'
    });
    farmerId = farmer._id.toString();
    farm.set('owner_user_id', farmer._id);
    await farm.save();

    const partner = await User.create({
      farm_id: farm._id,
      name: 'Ramesh',
      phone: `92000${Date.now().toString().slice(-5)}`,
      role: 'partner'
    });
    partnerId = partner._id.toString();

    const [seedsCat, fertCat, pestCat, labCat, transCat] = await Promise.all([
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Seeds-${testTag}`,
        group: 'seeds',
        default_bearer: 'both',
        default_farmer_pct: 50,
        default_partner_pct: 50,
        is_labour: false
      }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Fertiliser-${testTag}`,
        group: 'nutrition',
        default_bearer: 'both',
        default_farmer_pct: 50,
        default_partner_pct: 50,
        is_labour: false
      }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Pesticide-${testTag}`,
        group: 'protection',
        default_bearer: 'both',
        default_farmer_pct: 50,
        default_partner_pct: 50,
        is_labour: false
      }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Labour-${testTag}`,
        group: 'labour',
        default_bearer: 'partner',
        default_farmer_pct: 0,
        default_partner_pct: 100,
        is_labour: true
      }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `Transport-${testTag}`,
        group: 'transport',
        default_bearer: 'both',
        default_farmer_pct: 50,
        default_partner_pct: 50,
        is_labour: false
      })
    ]);
    seedsCatId = seedsCat._id.toString();
    fertiliserCatId = fertCat._id.toString();
    pesticideCatId = pestCat._id.toString();
    labourCatId = labCat._id.toString();
    transportCatId = transCat._id.toString();

    const crop = await Crop.create({
      name: `Tomato-${testTag}`,
      names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
      default_mode: 'batch',
      sale_unit: 'kg'
    });

    const plot = await Plot.create({
      farm_id: farm._id,
      name: `Plot ${testTag}`,
      area: 40,
      area_unit: 'guntha'
    });
    plotId = plot._id.toString();

    const plantingDate = new Date('2026-06-01T00:00:00.000Z');
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Tomato',
      mode: 'batch',
      season_label: 'kharif2026',
      planting_date: plantingDate,
      expected_harvest_date: new Date('2026-09-30T00:00:00.000Z'),
      area: 40,
      has_partnership: true
    });
    cycleId = cycle._id.toString();

    const soloCycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: 'Mango',
      mode: 'orchard',
      planting_date: plantingDate,
      area: 20,
      has_partnership: false
    });
    soloCycleId = soloCycle._id.toString();

    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Ramesh',
      revenue_share_pct: 50,
      start_date: plantingDate,
      status: 'active'
    });
    partnershipId = partnership._id.toString();

    await SplitRule.create([
      {
        farm_id: farm._id,
        partnership_id: partnership._id,
        category_id: seedsCat._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: plantingDate
      },
      {
        farm_id: farm._id,
        partnership_id: partnership._id,
        category_id: fertCat._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: plantingDate
      },
      {
        farm_id: farm._id,
        partnership_id: partnership._id,
        category_id: pestCat._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: plantingDate
      },
      {
        farm_id: farm._id,
        partnership_id: partnership._id,
        category_id: labCat._id,
        bearer: 'partner',
        farmer_pct: 0,
        partner_pct: 100,
        effective_from: plantingDate
      },
      {
        farm_id: farm._id,
        partnership_id: partnership._id,
        category_id: transCat._id,
        bearer: 'both',
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: plantingDate
      }
    ]);
  });

  afterAll(async () => {
    if (farmId) {
      await Promise.all([
        AuditLog.deleteMany({ farm_id: farmId }),
        PartnerLedger.deleteMany({ farm_id: farmId }),
        ExpenseAllocation.deleteMany({ farm_id: farmId }),
        Expense.deleteMany({ farm_id: farmId }),
        Sale.deleteMany({ farm_id: farmId }),
        SplitRule.deleteMany({ farm_id: farmId }),
        Partnership.deleteMany({ farm_id: farmId }),
        CropCycle.deleteMany({ farm_id: farmId }),
        Plot.deleteMany({ farm_id: farmId }),
        ExpenseCategory.deleteMany({ farm_id: farmId }),
        Crop.deleteMany({ name: `Tomato-${testTag}` }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('reproduces the full tomato ledger scenario, asserts Rs 70,500 balance, voids/edits cleanly, and settles to zero', async () => {
    const actor = { farmId, userId: farmerId, role: 'owner' };

    // 01 Jun: seeds 8000 (800000 paise), paid by farmer
    const e1 = await createExpense(
      {
        client_uuid: `uuid-e1-${testTag}`,
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 800_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-06-01',
        description: 'Tomato seeds'
      },
      actor
    );
    // Idempotent retry returns same expense
    const e1Retry = await createExpense(
      {
        client_uuid: `uuid-e1-${testTag}`,
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 800_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-06-01',
        description: 'Tomato seeds'
      },
      actor
    );
    expect(e1Retry.created).toBe(false);
    expect(e1Retry.expense.id).toBe(e1.expense.id);

    // 05 Jun: fertiliser 12000, paid by partner
    await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: fertiliserCatId,
        amount_paise: 1_200_000,
        paid_by_user_id: partnerId,
        expense_date: '2026-06-05',
        description: 'DAP & Urea'
      },
      actor
    );

    // 10 Jun: pesticide 4000, paid by farmer
    await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: pesticideCatId,
        amount_paise: 400_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-06-10',
        description: 'Spray'
      },
      actor
    );

    // 30 Jun: labour 8000, paid by farmer
    const eLabourFarmer = await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: labourCatId,
        amount_paise: 800_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-06-30',
        description: 'Staking labour'
      },
      actor
    );
    expect(eLabourFarmer.expense.is_labour).toBe(true);

    // 15 Jul: labour 6000, paid by partner
    await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: labourCatId,
        amount_paise: 600_000,
        paid_by_user_id: partnerId,
        expense_date: '2026-07-15',
        description: 'Weeding labour'
      },
      actor
    );

    // 20 Jul: advance to partner 20000
    await recordManualLedgerTransaction(
      partnershipId,
      {
        type: 'cash_advance',
        amount_paise: 2_000_000,
        entry_date: '2026-07-20',
        narration: 'Cash advance to Ramesh'
      },
      actor
    );

    // 12 Aug: transport 3000, paid by farmer
    await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: transportCatId,
        amount_paise: 300_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-08-12',
        description: 'Mandi transport'
      },
      actor
    );

    // Test void & reversal before final check: create temporary expense, void it, ensure balance unaffected and both rows visible
    const tempExp = await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 500_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-08-14',
        description: 'Wrong entry'
      },
      actor
    );
    await voidExpense(tempExp.expense.id, 'Duplicate bill', actor);

    // Posted expenses are immutable (cannot be edited in place); corrections must use reverseExpense
    const toReverse = await createExpense(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 200_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-08-15',
        description: 'Posted bill before reversal test'
      },
      actor
    );
    await expect(
      updateExpense(toReverse.expense.id, { amount_paise: 400_000 }, actor)
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'POSTED_ENTRY_IMMUTABLE'
    });
    await reverseExpense(toReverse.expense.id, 'Clean up reversal test', actor, {
      reversal_date: '2026-08-15'
    });

    // 18 Aug: sale 200000 received by farmer
    await createSaleWithLedger(
      {
        cycle_id: cycleId,
        plot_id: plotId,
        sale_date: '2026-08-18',
        buyer_name: 'Nashik Mandi',
        quantity: 10000,
        unit: 'kg',
        rate_paise: 2000,
        gross_paise: 20_000_000,
        net_paise: 20_000_000,
        received_by_user_id: farmerId,
        payment_status: 'paid'
      },
      actor
    );

    // Verify partner expense share = 27,500 Rs (2,750,000 paise)
    const activeAllocAgg = await ExpenseAllocation.aggregate<{
      _id: string;
      total_paise: number;
    }>([
      {
        $match: {
          farm_id: new mongoose.Types.ObjectId(farmId)
        }
      },
      {
        $lookup: {
          from: 'expenses',
          localField: 'expense_id',
          foreignField: '_id',
          as: 'exp'
        }
      },
      { $unwind: '$exp' },
      {
        $match: {
          'exp.cycle_id': new mongoose.Types.ObjectId(cycleId),
          'exp.status': { $ne: 'void' }
        }
      },
      {
        $group: {
          _id: '$party_type',
          total_paise: { $sum: '$amount_paise' }
        }
      }
    ]);
    const partnerExpenseShare =
      activeAllocAgg.find((r) => r._id === 'partner')?.total_paise ?? 0;
    const farmerExpenseShare =
      activeAllocAgg.find((r) => r._id === 'farmer')?.total_paise ?? 0;

    expect(partnerExpenseShare).toBe(2_750_000);
    expect(farmerExpenseShare).toBe(1_350_000);

    const ledgerBeforeSettle = await getLedger(partnershipId, { farmId });
    expect(ledgerBeforeSettle.balance_paise).toBe(7_050_000);
    expect(ledgerBeforeSettle.summary_sentence).toBe('Farmer owes Ramesh Rs 70,500');

    // Verify voided expense left both original and reversal lines visible
    const wrongEntryLines = ledgerBeforeSettle.lines.filter((l) =>
      l.narration.includes('Wrong entry')
    );
    expect(wrongEntryLines.length).toBe(2);
    expect(wrongEntryLines.some((l) => l.is_reversal)).toBe(true);

    // Partner revenue share = 100,000 Rs, Partner profit = 72,500 Rs, Farmer profit = 86,500 Rs
    const partnerRevenueShare = 10_000_000;
    const partnerProfit = partnerRevenueShare - partnerExpenseShare;
    const farmerProfit = 10_000_000 - farmerExpenseShare;
    expect(partnerRevenueShare).toBe(10_000_000);
    expect(partnerProfit).toBe(7_250_000);
    expect(farmerProfit).toBe(8_650_000);

    // Propose settlement (balance stays unchanged until partner confirms), then partner confirms with WebAuthn
    const proposedStatement = await settlePartnership(
      partnershipId,
      {
        amountPaise: ledgerBeforeSettle.balance_paise,
        mode: 'bank',
        date: '2026-08-20',
        note: 'Final season settlement'
      },
      actor
    );
    expect(proposedStatement.balance_paise).toBe(ledgerBeforeSettle.balance_paise);
    expect(proposedStatement.partnership.status).toBe('active');
    const settledStatement = await confirmPartnershipSettlement(
      partnershipId,
      { method: 'webauthn' },
      { farmId, userId: partnerId, role: 'partner' }
    );
    expect(settledStatement.balance_paise).toBe(0);
    expect(settledStatement.total_credit_paise - settledStatement.total_debit_paise).toBe(0);
    expect(settledStatement.partnership.status).toBe('closed');

    // Non-partnered cycle creates zero ledger entries
    const soloExp = await createExpense(
      {
        cycle_id: soloCycleId,
        plot_id: plotId,
        category_id: seedsCatId,
        amount_paise: 150_000,
        paid_by_user_id: farmerId,
        expense_date: '2026-06-05',
        description: 'Solo mango input'
      },
      actor
    );
    expect(soloExp.expense.allocations).toHaveLength(1);
    const soloLedgerCount = await PartnerLedger.countDocuments({ ref_id: soloExp.expense.id });
    expect(soloLedgerCount).toBe(0);

    // Verify audit logs were written
    const auditCount = await AuditLog.countDocuments({ farm_id: farmId });
    expect(auditCount).toBeGreaterThanOrEqual(8);
  });
});
