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
import PartnerAdvance from '../db/models/PartnerAdvance.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import { createExpense, reverseExpense } from './expense.service.js';
import {
  LEDGER_HASH_GENESIS,
  type LedgerEntryType,
  buildExpenseLedgerLines,
  buildReversalLines,
  buildSaleLedgerLines,
  computePartnerLedgerEntryHash,
  confirmPartnershipSettlement,
  recordManualLedgerTransaction,
  recordPartnerAdvance,
  settlePartnership,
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
        PartnerAdvance.deleteMany({ farm_id: farmId }),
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

  it('invariant holds across 1,000 sequences of 20 operations (expense, sale, payment, reverse expense, settle, advance) with verifyPartnerLedgerChain', async () => {
    const PROPERTY_SEED = 20261214;
    type SeqOp =
      | { kind: 'expense'; amountPaise: number; sharePct: number; preferFarmerPay: boolean; day: number }
      | { kind: 'sale'; netPaise: number; sharePct: number; preferPartnerReceive: boolean; day: number }
      | { kind: 'payment'; amountPaise: number; txType: 'capital_in' | 'cash_received'; day: number }
      | { kind: 'reverse_expense'; pick: number }
      | { kind: 'settle'; shareOfPositiveBps: number; day: number }
      | { kind: 'advance'; amountPaise: number; day: number };

    const seqOpArb: fc.Arbitrary<SeqOp> = fc.oneof(
      fc.record({
        kind: fc.constant('expense' as const),
        amountPaise: fc.integer({ min: 1000, max: 500_000 }),
        sharePct: fc.constantFrom(25, 40, 50, 60),
        preferFarmerPay: fc.boolean(),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('sale' as const),
        netPaise: fc.integer({ min: 2000, max: 1_000_000 }),
        sharePct: fc.constantFrom(25, 40, 50, 60),
        preferPartnerReceive: fc.boolean(),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('payment' as const),
        amountPaise: fc.integer({ min: 500, max: 300_000 }),
        txType: fc.constantFrom('capital_in' as const, 'cash_received' as const),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('reverse_expense' as const),
        pick: fc.integer({ min: 0, max: 100 })
      }),
      fc.record({
        kind: fc.constant('settle' as const),
        shareOfPositiveBps: fc.integer({ min: 1000, max: 9500 }),
        day: fc.integer({ min: 1, max: 25 })
      }),
      fc.record({
        kind: fc.constant('advance' as const),
        amountPaise: fc.integer({ min: 500, max: 250_000 }),
        day: fc.integer({ min: 1, max: 25 })
      })
    );

    const farmObjId = new mongoose.Types.ObjectId(farmId);
    const partnerObjId = new mongoose.Types.ObjectId(partnerId);
    let seqIndex = 0;

    try {
      await fc.assert(
        fc.asyncProperty(fc.array(seqOpArb, { minLength: 20, maxLength: 20 }), async (ops) => {
          seqIndex += 1;
          const seqPartnershipObjId = new mongoose.Types.ObjectId();
          const seqPartnershipId = seqPartnershipObjId.toString();
          const seqCycleObjId = new mongoose.Types.ObjectId();

          let runningPrevHash = LEDGER_HASH_GENESIS;
          let storedBalance = 0;
          let advanceBackingPaise = 0;
          let baseMs = 1_780_000_000_000 + seqIndex * 10_000;

          interface PostedRow {
            _id: mongoose.Types.ObjectId;
            farm_id: mongoose.Types.ObjectId;
            partnership_id: mongoose.Types.ObjectId;
            entry_date: Date;
            type: LedgerEntryType;
            ref_type: string;
            ref_id: mongoose.Types.ObjectId | null;
            debit_paise: number;
            credit_paise: number;
            narration: string;
            created_by: mongoose.Types.ObjectId;
            is_reversal: boolean;
            reversal_of?: mongoose.Types.ObjectId;
            status: 'posted';
            prev_hash: string;
            record_hash: string;
            created_at: Date;
          }

          const ledgerDocs: PostedRow[] = [];
          const reversibleExpenses: PostedRow[] = [];

          const appendInputs = (
            inputs: Array<{
              farm_id: mongoose.Types.ObjectId | string;
              partnership_id: mongoose.Types.ObjectId | string;
              entry_date: Date;
              type: LedgerEntryType;
              ref_type?: string;
              ref_id?: mongoose.Types.ObjectId | string | null;
              debit_paise: number;
              credit_paise: number;
              narration: string;
              created_by?: mongoose.Types.ObjectId | string | null;
              is_reversal?: boolean;
              reversal_of?: mongoose.Types.ObjectId | string | null;
            }>
          ): PostedRow[] => {
            const added: PostedRow[] = [];
            for (const line of inputs) {
              baseMs += 1;
              const prevHash = runningPrevHash;
              const recordHash = computePartnerLedgerEntryHash(line, prevHash);
              runningPrevHash = recordHash;
              storedBalance += line.credit_paise - line.debit_paise;
              const doc: PostedRow = {
                _id: new mongoose.Types.ObjectId(),
                farm_id: farmObjId,
                partnership_id: seqPartnershipObjId,
                entry_date: line.entry_date,
                type: line.type,
                ref_type: line.ref_type ?? '',
                ref_id: line.ref_id ? new mongoose.Types.ObjectId(line.ref_id.toString()) : null,
                debit_paise: line.debit_paise,
                credit_paise: line.credit_paise,
                narration: line.narration,
                created_by: new mongoose.Types.ObjectId(farmerId),
                is_reversal: Boolean(line.is_reversal),
                ...(line.reversal_of
                  ? { reversal_of: new mongoose.Types.ObjectId(line.reversal_of.toString()) }
                  : {}),
                status: 'posted',
                prev_hash: prevHash,
                record_hash: recordHash,
                created_at: new Date(baseMs)
              };
              ledgerDocs.push(doc);
              added.push(doc);
            }
            return added;
          };

          const utcDate = (d: number) => new Date(Date.UTC(2026, 5, d));

          for (let step = 0; step < ops.length; step += 1) {
            const op = ops[step]!;
            if (op.kind === 'expense') {
              const { partnerPaise } = splitAmount(op.amountPaise, {
                farmer_pct: 100 - op.sharePct,
                partner_pct: op.sharePct
              });
              // Only let farmer bear partner's share when positive cushion keeps balance >= -advanceBackingPaise
              const canFarmerPay = storedBalance - partnerPaise >= -advanceBackingPaise;
              const paidByPartner = !op.preferFarmerPay || !canFarmerPay;
              const lines = buildExpenseLedgerLines({
                farmId,
                partnershipId: seqPartnershipObjId,
                partnerUserId: partnerId,
                paidByUserId: paidByPartner ? partnerId : farmerId,
                amountPaise: op.amountPaise,
                partnerSharePaise: partnerPaise,
                expenseId: new mongoose.Types.ObjectId(),
                expenseDate: utcDate(op.day),
                narrationLabel: `Seq ${seqIndex} exp ${step}`,
                createdBy: farmerId
              });
              const created = appendInputs(lines);
              for (const c of created) {
                // Only add if reversing this entry later will not violate advance backing
                reversibleExpenses.push(c);
              }
            } else if (op.kind === 'sale') {
              const partnerShare = Math.floor((op.netPaise * op.sharePct) / 100);
              const farmerShare = op.netPaise - partnerShare;
              const canPartnerReceive = storedBalance - farmerShare >= -advanceBackingPaise;
              const receivedByPartner = op.preferPartnerReceive && canPartnerReceive;
              const lines = buildSaleLedgerLines({
                farmId,
                partnershipId: seqPartnershipObjId,
                partnerUserId: partnerId,
                receivedByUserId: receivedByPartner ? partnerId : farmerId,
                netPaise: op.netPaise,
                revenueSharePct: op.sharePct,
                saleId: new mongoose.Types.ObjectId(),
                saleDate: utcDate(op.day),
                narrationLabel: `Seq ${seqIndex} sale ${step}`,
                createdBy: farmerId
              });
              appendInputs(lines);
            } else if (op.kind === 'payment') {
              appendInputs([
                {
                  farm_id: farmObjId,
                  partnership_id: seqPartnershipObjId,
                  entry_date: utcDate(op.day),
                  type: op.txType,
                  ref_type: 'manual',
                  ref_id: null,
                  debit_paise: 0,
                  credit_paise: op.amountPaise,
                  narration: `Seq ${seqIndex} payment ${step}`,
                  created_by: farmerId,
                  is_reversal: false
                }
              ]);
            } else if (op.kind === 'reverse_expense') {
              const safeCandidates = reversibleExpenses.filter((cand) => {
                const revDelta = cand.debit_paise - cand.credit_paise; // net change when reversed
                return storedBalance + revDelta >= -advanceBackingPaise;
              });
              if (safeCandidates.length > 0) {
                const picked = safeCandidates[op.pick % safeCandidates.length]!;
                const idx = reversibleExpenses.indexOf(picked);
                if (idx >= 0) reversibleExpenses.splice(idx, 1);
                const revLines = buildReversalLines(
                  [picked],
                  `Reverse seq ${seqIndex} step ${step}`,
                  farmerId
                );
                appendInputs(revLines);
              }
            } else if (op.kind === 'settle') {
              if (storedBalance > 0) {
                const payPaise = Math.max(
                  1,
                  Math.floor((storedBalance * op.shareOfPositiveBps) / 10_000)
                );
                appendInputs([
                  {
                    farm_id: farmObjId,
                    partnership_id: seqPartnershipObjId,
                    entry_date: utcDate(op.day),
                    type: 'settlement',
                    ref_type: 'settlement',
                    ref_id: seqPartnershipObjId,
                    debit_paise: payPaise,
                    credit_paise: 0,
                    narration: `Seq ${seqIndex} settle ${step}`,
                    created_by: farmerId,
                    is_reversal: false
                  }
                ]);
              }
            } else if (op.kind === 'advance') {
              advanceBackingPaise += op.amountPaise;
              appendInputs([
                {
                  farm_id: farmObjId,
                  partnership_id: seqPartnershipObjId,
                  entry_date: utcDate(op.day),
                  type: 'cash_advance',
                  ref_type: 'partner_advance',
                  ref_id: new mongoose.Types.ObjectId(),
                  debit_paise: op.amountPaise,
                  credit_paise: 0,
                  narration: `Seq ${seqIndex} advance ${step}`,
                  created_by: farmerId,
                  is_reversal: false
                }
              ]);
            }

            if (storedBalance < 0) {
              expect(advanceBackingPaise).toBeGreaterThanOrEqual(-storedBalance);
            }
          }

          await Promise.all([
            Partnership.create({
              _id: seqPartnershipObjId,
              farm_id: farmObjId,
              cycle_id: seqCycleObjId,
              partner_user_id: partnerObjId,
              partner_name: `Prop Partner ${seqIndex}`,
              revenue_share_pct: 50,
              start_date: utcDate(1),
              status: 'active',
              balance_paise: storedBalance
            }),
            ledgerDocs.length > 0
              ? PartnerLedger.collection.insertMany(ledgerDocs, { ordered: true })
              : Promise.resolve(null)
          ]);

          const [persistedRows, persistedPartnership, chainReport] = await Promise.all([
            PartnerLedger.find({ partnership_id: seqPartnershipId, status: 'posted' }).lean(),
            Partnership.findById(seqPartnershipId).lean(),
            verifyPartnerLedgerChain(seqPartnershipId, { farmId })
          ]);

          const totalCredits = persistedRows.reduce((s, r) => s + r.credit_paise, 0);
          const totalDebits = persistedRows.reduce((s, r) => s + r.debit_paise, 0);
          expect(totalCredits - totalDebits).toBe(persistedPartnership?.balance_paise ?? 0);
          if (!chainReport.ok) {
            throw new Error(
              `Hash chain broken at index=${chainReport.broken_entry?.index}: ${chainReport.broken_entry?.reason}`
            );
          }
          expect(chainReport.ok).toBe(true);
          expect(chainReport.broken_entry).toBeNull();
          if ((persistedPartnership?.balance_paise ?? 0) < 0) {
            expect(advanceBackingPaise).toBeGreaterThanOrEqual(
              -(persistedPartnership?.balance_paise ?? 0)
            );
          }
        }),
        { numRuns: 1000, seed: PROPERTY_SEED }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const causeMsg =
        err instanceof Error && 'cause' in err && err.cause instanceof Error
          ? ` | cause: ${err.cause.message}`
          : '';
      throw new Error(
        `Property test failed (seed=${PROPERTY_SEED}, sequence=${seqIndex}): ${msg}${causeMsg}`
      );
    }

    // Verify full transactional service flow for settlePartnership and recordPartnerAdvance cleanly too
    const settleAdvPartnership = await Partnership.create({
      farm_id: farmObjId,
      cycle_id: new mongoose.Types.ObjectId(),
      partner_user_id: partnerObjId,
      partner_name: 'Transactional Settle & Advance Partner',
      revenue_share_pct: 50,
      start_date: new Date('2026-06-01T00:00:00Z'),
      status: 'active',
      balance_paise: 0
    });
    const spId = settleAdvPartnership._id.toString();
    const txActor = { farmId, userId: farmerId, role: 'owner' as const };
    await recordManualLedgerTransaction(
      spId,
      { type: 'capital_in', amount_paise: 100_000, entry_date: '2026-06-05', narration: 'Seed capital' },
      { farmId, userId: farmerId }
    );
    await recordPartnerAdvance(
      spId,
      { kind: 'advance', amount_paise: 150_000, advance_date: '2026-06-06', mode: 'cash' },
      txActor
    );
    const afterAdv = await Partnership.findById(spId).lean();
    expect(afterAdv?.balance_paise).toBe(-50_000);
    await settlePartnership(
      spId,
      { amountPaise: 50_000, mode: 'cash', date: '2026-06-10', note: 'Repay settle', method: 'session' },
      { farmId, userId: farmerId }
    );
    const afterConfirmTx = await confirmPartnershipSettlement(
      spId,
      { method: 'webauthn' },
      { farmId, userId: partnerId, role: 'partner' }
    );
    expect(afterConfirmTx.balance_paise).toBe(0);
    expect(afterConfirmTx.partnership.status).toBe('closed');
    const chainCheck = await verifyPartnerLedgerChain(spId, { farmId });
    expect(chainCheck.ok).toBe(true);
  }, 180_000);
});
