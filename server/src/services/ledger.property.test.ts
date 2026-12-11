import fc from 'fast-check';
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
import { createExpense, reverseExpense } from './expense.service.js';
import {
  recordManualLedgerTransaction,
  verifyPartnerLedgerChain
} from './ledger.service.js';
import { createSaleWithLedger, reverseSaleWithLedger } from './sale.service.js';
import { splitAmount } from './split.service.js';

type PureLedgerAction =
  | {
      kind: 'expense';
      amountPaise: number;
      farmerPct: number;
      partnerPct: number;
      paidBy: 'farmer' | 'partner';
    }
  | {
      kind: 'sale';
      netPaise: number;
      partnerSharePct: number;
      receivedBy: 'farmer' | 'partner';
    }
  | {
      kind: 'payment';
      direction: 'debit' | 'credit';
      amountPaise: number;
    }
  | {
      kind: 'reverse_previous';
      pickIndex: number;
    };

interface PureLedgerRow {
  debitPaise: number;
  creditPaise: number;
  reversed: boolean;
}

function applyPureAction(
  rows: PureLedgerRow[],
  action: PureLedgerAction
): { delta: number } {
  if (action.kind === 'expense') {
    const { farmerPaise, partnerPaise } = splitAmount(action.amountPaise, {
      farmer_pct: action.farmerPct,
      partner_pct: action.partnerPct
    });
    const debitPaise = action.paidBy === 'farmer' ? partnerPaise : 0;
    const creditPaise = action.paidBy === 'partner' ? farmerPaise : 0;
    if (debitPaise > 0 || creditPaise > 0) {
      rows.push({ debitPaise, creditPaise, reversed: false });
      return { delta: creditPaise - debitPaise };
    }
    return { delta: 0 };
  }

  if (action.kind === 'sale') {
    const partnerShare = Math.floor((action.netPaise * action.partnerSharePct) / 100);
    const farmerShare = action.netPaise - partnerShare;
    const debitPaise = action.receivedBy === 'partner' ? farmerShare : 0;
    const creditPaise = action.receivedBy === 'farmer' ? partnerShare : 0;
    if (debitPaise > 0 || creditPaise > 0) {
      rows.push({ debitPaise, creditPaise, reversed: false });
      return { delta: creditPaise - debitPaise };
    }
    return { delta: 0 };
  }

  if (action.kind === 'payment') {
    const debitPaise = action.direction === 'debit' ? action.amountPaise : 0;
    const creditPaise = action.direction === 'credit' ? action.amountPaise : 0;
    rows.push({ debitPaise, creditPaise, reversed: false });
    return { delta: creditPaise - debitPaise };
  }

  const reversibleIndices = rows
    .map((r, idx) => (!r.reversed ? idx : -1))
    .filter((idx) => idx >= 0);
  if (reversibleIndices.length === 0) {
    return { delta: 0 };
  }
  const targetIdx = reversibleIndices[action.pickIndex % reversibleIndices.length]!;
  const orig = rows[targetIdx]!;
  orig.reversed = true;
  const revDebit = orig.creditPaise;
  const revCredit = orig.debitPaise;
  rows.push({ debitPaise: revDebit, creditPaise: revCredit, reversed: true });
  return { delta: revCredit - revDebit };
}

describe('ledger property-based invariants', () => {
  const testTag = `prop-ledger-${Date.now()}`;
  let farmId = '';
  let farmerId = '';
  let partnerId = '';
  let plotId = '';
  let cycleId = '';
  let partnershipId = '';
  let seedsCatId = '';
  let labourCatId = '';

  beforeAll(async () => {
    const { uri, dbName } = getTestDbConfig();
    await mongoose.connect(uri, { dbName, autoIndex: false });
    assertTestDbName(mongoose.connection.db?.databaseName);

    const farm = await Farm.create({
      name: `Prop Test Farm ${testTag}`,
      area_unit: 'guntha',
      language: 'en'
    });
    farmId = farm._id.toString();

    const farmer = await User.create({
      farm_id: farm._id,
      name: 'Prop Owner',
      phone: `93000${Date.now().toString().slice(-5)}`,
      role: 'owner'
    });
    farmerId = farmer._id.toString();
    farm.set('owner_user_id', farmer._id);
    await farm.save();

    const partner = await User.create({
      farm_id: farm._id,
      name: 'Prop Partner',
      phone: `94000${Date.now().toString().slice(-5)}`,
      role: 'partner'
    });
    partnerId = partner._id.toString();

    const [seedsCat, labourCat] = await Promise.all([
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `PropSeeds-${testTag}`,
        group: 'seeds',
        default_bearer: 'both',
        default_farmer_pct: 50,
        default_partner_pct: 50,
        is_labour: false
      }),
      ExpenseCategory.create({
        farm_id: farm._id,
        name: `PropLabour-${testTag}`,
        group: 'labour',
        default_bearer: 'partner',
        default_farmer_pct: 0,
        default_partner_pct: 100,
        is_labour: true
      })
    ]);
    seedsCatId = seedsCat._id.toString();
    labourCatId = labourCat._id.toString();

    const crop = await Crop.create({
      name: `PropTomato-${testTag}`,
      name_mr: `टोमॅटो-${testTag}`,
      mode: 'batch',
      category: 'vegetable',
      typical_duration_days: 90
    });

    const plot = await Plot.create({
      farm_id: farm._id,
      name: `PropPlot-${testTag}`,
      area: 40,
      crop_history: []
    });
    plotId = plot._id.toString();

    const plantingDate = new Date('2026-06-01T00:00:00Z');
    const cycle = await CropCycle.create({
      farm_id: farm._id,
      plot_id: plot._id,
      crop_id: crop._id,
      crop_name: crop.name,
      season_label: `Kharif 2026 (${testTag})`,
      mode: 'batch',
      status: 'active',
      planting_date: plantingDate,
      area: 40,
      has_partnership: true
    });
    cycleId = cycle._id.toString();

    const partnership = await Partnership.create({
      farm_id: farm._id,
      cycle_id: cycle._id,
      partner_user_id: partner._id,
      partner_name: 'Prop Partner',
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
        category_id: labourCat._id,
        bearer: 'partner',
        farmer_pct: 0,
        partner_pct: 100,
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
        Crop.deleteMany({ name: `PropTomato-${testTag}` }),
        User.deleteMany({ farm_id: farmId }),
        Farm.deleteOne({ _id: farmId })
      ]);
    }
    await mongoose.disconnect();
  });

  it('invariant holds across 500 random algebraic sequences of expenses, sales, payments, and reversals', () => {
    const splitPairArb = fc.constantFrom(
      { farmerPct: 50, partnerPct: 50 },
      { farmerPct: 0, partnerPct: 100 },
      { farmerPct: 100, partnerPct: 0 },
      { farmerPct: 33.33, partnerPct: 66.67 },
      { farmerPct: 60, partnerPct: 40 }
    );

    const actionArb: fc.Arbitrary<PureLedgerAction> = fc.oneof(
      fc.record({
        kind: fc.constant('expense' as const),
        amountPaise: fc.integer({ min: 100, max: 5_000_000 }),
        farmerPct: splitPairArb.map((p) => p.farmerPct),
        partnerPct: fc.constant(0)
      }).chain((partial) =>
        fc.record({
          kind: fc.constant('expense' as const),
          amountPaise: fc.constant(partial.amountPaise),
          farmerPct: fc.constant(partial.farmerPct),
          partnerPct: fc.constant(Number((100 - partial.farmerPct).toFixed(2))),
          paidBy: fc.constantFrom('farmer' as const, 'partner' as const)
        })
      ),
      fc.record({
        kind: fc.constant('sale' as const),
        netPaise: fc.integer({ min: 100, max: 10_000_000 }),
        partnerSharePct: fc.constantFrom(25, 40, 50, 60),
        receivedBy: fc.constantFrom('farmer' as const, 'partner' as const)
      }),
      fc.record({
        kind: fc.constant('payment' as const),
        direction: fc.constantFrom('debit' as const, 'credit' as const),
        amountPaise: fc.integer({ min: 100, max: 2_000_000 })
      }),
      fc.record({
        kind: fc.constant('reverse_previous' as const),
        pickIndex: fc.integer({ min: 0, max: 100 })
      })
    );

    fc.assert(
      fc.property(fc.array(actionArb, { minLength: 1, maxLength: 40 }), (sequence) => {
        const rows: PureLedgerRow[] = [];
        let storedBalance = 0;

        for (const action of sequence) {
          const { delta } = applyPureAction(rows, action);
          storedBalance += delta;
          const totalCredits = rows.reduce((s, r) => s + r.creditPaise, 0);
          const totalDebits = rows.reduce((s, r) => s + r.debitPaise, 0);
          expect(totalCredits - totalDebits).toBe(storedBalance);
        }

        // Reversing every unreversed line must bring balance back to zero
        const unreversedCount = rows.filter((r) => !r.reversed).length;
        for (let i = 0; i < unreversedCount; i += 1) {
          const { delta } = applyPureAction(rows, { kind: 'reverse_previous', pickIndex: 0 });
          storedBalance += delta;
        }
        const finalCredits = rows.reduce((s, r) => s + r.creditPaise, 0);
        const finalDebits = rows.reduce((s, r) => s + r.debitPaise, 0);
        expect(finalCredits - finalDebits).toBe(storedBalance);
        expect(storedBalance).toBe(0);
      }),
      { numRuns: 500, seed: 20261211 }
    );
  });

  it('invariant holds in MongoDB across 12 random sequences of expenses, sales, payments, and reversals', async () => {
    type DbOp =
      | { kind: 'expense'; amount: number; category: 'seeds' | 'labour'; paidByPartner: boolean; day: number }
      | { kind: 'sale'; qty: number; rate: number; receivedByPartner: boolean; day: number }
      | { kind: 'payment'; amount: number; txType: 'cash_received' | 'capital_in'; day: number }
      | { kind: 'reverse_expense'; pick: number }
      | { kind: 'reverse_sale'; pick: number };

    const opArb: fc.Arbitrary<DbOp> = fc.oneof(
      fc.record({
        kind: fc.constant('expense' as const),
        amount: fc.integer({ min: 100, max: 400_000 }),
        category: fc.constantFrom('seeds' as const, 'labour' as const),
        paidByPartner: fc.boolean(),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('sale' as const),
        qty: fc.integer({ min: 10, max: 300 }),
        rate: fc.integer({ min: 500, max: 5000 }),
        receivedByPartner: fc.boolean(),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('payment' as const),
        amount: fc.integer({ min: 100, max: 250_000 }),
        txType: fc.constantFrom('cash_received' as const, 'capital_in' as const),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('reverse_expense' as const),
        pick: fc.integer({ min: 0, max: 50 })
      }),
      fc.record({
        kind: fc.constant('reverse_sale' as const),
        pick: fc.integer({ min: 0, max: 50 })
      })
    );

    const actor = { farmId, userId: farmerId, role: 'owner' };
    let seqRun = 0;

    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 4, maxLength: 8 }), async (ops) => {
        seqRun += 1;
        // Reset ledger/tx state cleanly per sequence run while keeping master farm/cycle/rules
        await Promise.all([
          PartnerLedger.deleteMany({ partnership_id: partnershipId }),
          ExpenseAllocation.deleteMany({ farm_id: farmId }),
          Expense.deleteMany({ farm_id: farmId }),
          Sale.deleteMany({ farm_id: farmId }),
          Partnership.updateOne({ _id: partnershipId }, { $set: { balance_paise: 0, settled_paise: 0, status: 'active' } })
        ]);

        const postedExpenseIds: string[] = [];
        const postedSaleIds: string[] = [];

        for (let stepIdx = 0; stepIdx < ops.length; stepIdx += 1) {
          const op = ops[stepIdx]!;
          const padDay = (d: number) => `2026-06-${String(d).padStart(2, '0')}`;

          if (op.kind === 'expense') {
            const res = await createExpense(
              {
                client_uuid: `prop-exp-${seqRun}-${stepIdx}-${Date.now()}`,
                cycle_id: cycleId,
                plot_id: plotId,
                category_id: op.category === 'seeds' ? seedsCatId : labourCatId,
                amount_paise: op.amount,
                paid_by_user_id: op.paidByPartner ? partnerId : farmerId,
                expense_date: padDay(op.day),
                description: `Prop exp ${seqRun}-${stepIdx}`
              },
              actor
            );
            postedExpenseIds.push(res.expense.id);
          } else if (op.kind === 'sale') {
            const res = await createSaleWithLedger(
              {
                client_uuid: `prop-sale-${seqRun}-${stepIdx}-${Date.now()}`,
                cycle_id: cycleId,
                plot_id: plotId,
                sale_date: padDay(op.day),
                buyer_name: `Prop Buyer ${stepIdx}`,
                buyer_type: 'mandi',
                quantity: op.qty,
                rate_paise: op.rate,
                received_by_user_id: op.receivedByPartner ? partnerId : farmerId,
                payment_status: 'paid'
              },
              actor
            );
            postedSaleIds.push(res.sale.id);
          } else if (op.kind === 'payment') {
            await recordManualLedgerTransaction(
              partnershipId,
              {
                type: op.txType,
                amount_paise: op.amount,
                entry_date: padDay(op.day),
                narration: `Prop payment ${seqRun}-${stepIdx}`
              },
              { farmId, userId: farmerId }
            );
          } else if (op.kind === 'reverse_expense' && postedExpenseIds.length > 0) {
            const idx = op.pick % postedExpenseIds.length;
            const [targetId] = postedExpenseIds.splice(idx, 1);
            await reverseExpense(targetId!, 'Property test reversal', actor, {
              reversal_date: '2026-06-27'
            });
          } else if (op.kind === 'reverse_sale' && postedSaleIds.length > 0) {
            const idx = op.pick % postedSaleIds.length;
            const [targetId] = postedSaleIds.splice(idx, 1);
            await reverseSaleWithLedger(targetId!, 'Property test sale reversal', actor, {
              reversal_date: '2026-06-27'
            });
          }

          const [ledgerRows, partnershipDoc] = await Promise.all([
            PartnerLedger.find({ partnership_id: partnershipId, status: 'posted' }).lean(),
            Partnership.findById(partnershipId).lean()
          ]);
          const sumCredit = ledgerRows.reduce((s, r) => s + r.credit_paise, 0);
          const sumDebit = ledgerRows.reduce((s, r) => s + r.debit_paise, 0);
          expect(sumCredit - sumDebit).toBe(partnershipDoc?.balance_paise ?? 0);
        }

        const chainReport = await verifyPartnerLedgerChain(partnershipId, { farmId });
        expect(chainReport.ok).toBe(true);
        expect(chainReport.broken_entry).toBeNull();
      }),
      { numRuns: 12, seed: 20261211 }
    );
  }, 60_000);
});
