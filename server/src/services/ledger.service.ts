import type { Request } from 'express';
import mongoose, { type ClientSession } from 'mongoose';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger, { type PartnerLedgerDoc } from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import { getScope } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import { notify } from './notification.service.js';

export type LedgerEntryType = PartnerLedgerDoc['type'];

export interface LedgerLineInput {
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
}

export interface LedgerLineWithBalance {
  id: string;
  farm_id: string;
  partnership_id: string;
  entry_date: Date;
  type: LedgerEntryType;
  ref_type: string;
  ref_id: string | null;
  debit_paise: number;
  credit_paise: number;
  running_balance_paise: number;
  narration: string;
  is_reversal: boolean;
  status: 'draft' | 'posted' | 'void';
  created_at: Date;
}

export interface LedgerStatementResult {
  partnership: {
    id: string;
    cycle_id: string;
    partner_user_id: string;
    partner_name: string;
    partner_phone: string;
    revenue_share_pct: number;
    start_date: Date;
    end_date: Date | null;
    status: 'draft' | 'active' | 'closed';
    settled_at: Date | null;
    settled_paise: number;
    settlement_note: string;
  };
  cycle: {
    id: string;
    crop_name: string;
    season_label: string;
    status: string;
    planting_date: Date;
  } | null;
  farm: {
    id: string;
    name: string;
    village: string;
    district: string;
  } | null;
  lines: LedgerLineWithBalance[];
  total_debit_paise: number;
  total_credit_paise: number;
  balance_paise: number;
  summary_sentence: string;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

export function formatRupeesFromPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return `Rs ${inrFormatter.format(Math.abs(safe) / 100)}`;
}

export function formatBalanceSentence(partnerName: string, balancePaise: number): string {
  if (balancePaise > 0) {
    return `Farmer pays ${partnerName} ${formatRupeesFromPaise(balancePaise)}`;
  }
  if (balancePaise < 0) {
    return `${partnerName} pays farmer ${formatRupeesFromPaise(balancePaise)}`;
  }
  return `Settled with ${partnerName} Rs 0`;
}

export function buildExpenseLedgerLines(params: {
  farmId: mongoose.Types.ObjectId | string;
  partnershipId: mongoose.Types.ObjectId | string;
  partnerUserId: string;
  paidByUserId: string;
  amountPaise: number;
  partnerSharePaise: number;
  expenseId: mongoose.Types.ObjectId | string;
  expenseDate: Date;
  narrationLabel: string;
  createdBy: string | null;
}): LedgerLineInput[] {
  const lines: LedgerLineInput[] = [];
  const partnerPaid = params.paidByUserId === params.partnerUserId;

  if (partnerPaid && params.amountPaise > 0) {
    lines.push({
      farm_id: params.farmId,
      partnership_id: params.partnershipId,
      entry_date: params.expenseDate,
      type: 'expense_paid',
      ref_type: 'expense',
      ref_id: params.expenseId,
      debit_paise: 0,
      credit_paise: params.amountPaise,
      narration: `Paid ${params.narrationLabel}`,
      created_by: params.createdBy,
      is_reversal: false
    });
  }

  if (params.partnerSharePaise > 0) {
    lines.push({
      farm_id: params.farmId,
      partnership_id: params.partnershipId,
      entry_date: params.expenseDate,
      type: 'expense_share',
      ref_type: 'expense',
      ref_id: params.expenseId,
      debit_paise: params.partnerSharePaise,
      credit_paise: 0,
      narration: `Share of ${params.narrationLabel}`,
      created_by: params.createdBy,
      is_reversal: false
    });
  }

  return lines;
}

export function buildSaleLedgerLines(params: {
  farmId: mongoose.Types.ObjectId | string;
  partnershipId: mongoose.Types.ObjectId | string;
  partnerUserId: string;
  receivedByUserId: string | null;
  netPaise: number;
  revenueSharePct: number;
  saleId: mongoose.Types.ObjectId | string;
  saleDate: Date;
  narrationLabel: string;
  createdBy: string | null;
}): LedgerLineInput[] {
  const lines: LedgerLineInput[] = [];
  const partnerSharePaise = Math.floor((params.netPaise * params.revenueSharePct) / 100);

  if (partnerSharePaise > 0) {
    lines.push({
      farm_id: params.farmId,
      partnership_id: params.partnershipId,
      entry_date: params.saleDate,
      type: 'revenue_share',
      ref_type: 'sale',
      ref_id: params.saleId,
      debit_paise: 0,
      credit_paise: partnerSharePaise,
      narration: `${params.revenueSharePct}% share of ${params.narrationLabel}`,
      created_by: params.createdBy,
      is_reversal: false
    });
  }

  if (params.receivedByUserId && params.receivedByUserId === params.partnerUserId && params.netPaise > 0) {
    lines.push({
      farm_id: params.farmId,
      partnership_id: params.partnershipId,
      entry_date: params.saleDate,
      type: 'revenue_received',
      ref_type: 'sale',
      ref_id: params.saleId,
      debit_paise: params.netPaise,
      credit_paise: 0,
      narration: `Received proceeds from ${params.narrationLabel}`,
      created_by: params.createdBy,
      is_reversal: false
    });
  }

  return lines;
}

export function buildReversalLines(
  originals: ReadonlyArray<{
    farm_id: mongoose.Types.ObjectId | string;
    partnership_id: mongoose.Types.ObjectId | string;
    entry_date: Date;
    type: LedgerEntryType;
    ref_type?: string;
    ref_id?: mongoose.Types.ObjectId | string | null;
    debit_paise: number;
    credit_paise: number;
    narration: string;
  }>,
  reason: string,
  actorUserId: string | null
): LedgerLineInput[] {
  return originals.map((orig) => ({
    farm_id: orig.farm_id,
    partnership_id: orig.partnership_id,
    entry_date: orig.entry_date,
    type: orig.type,
    ref_type: orig.ref_type ?? '',
    ref_id: orig.ref_id ?? null,
    debit_paise: orig.credit_paise,
    credit_paise: orig.debit_paise,
    narration: `Reversal: ${orig.narration} (${reason})`,
    created_by: actorUserId,
    is_reversal: true
  }));
}

export async function postLedgerLines(
  partnershipId: string,
  lines: readonly LedgerLineInput[],
  session?: ClientSession | null
) {
  if (lines.length === 0) return [];

  for (const line of lines) {
    if (
      !Number.isInteger(line.debit_paise) ||
      line.debit_paise < 0 ||
      !Number.isInteger(line.credit_paise) ||
      line.credit_paise < 0
    ) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Ledger debit/credit must be non-negative integers');
    }
    if (line.debit_paise === 0 && line.credit_paise === 0) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Ledger line must have non-zero debit or credit');
    }
    if (line.partnership_id.toString() !== partnershipId.toString()) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Mismatched partnership_id on ledger line');
    }
  }

  const docs = lines.map((l) => ({
    farm_id: l.farm_id,
    partnership_id: l.partnership_id,
    entry_date: l.entry_date,
    type: l.type,
    ref_type: l.ref_type ?? '',
    ref_id: l.ref_id ?? null,
    debit_paise: l.debit_paise,
    credit_paise: l.credit_paise,
    narration: l.narration,
    created_by: l.created_by ?? null,
    is_reversal: Boolean(l.is_reversal),
    status: 'posted' as const
  }));

  return PartnerLedger.create(docs, session ? { session, ordered: true } : { ordered: true });
}

export function computeLedgerRunningBalances(
  rows: ReadonlyArray<{
    _id: mongoose.Types.ObjectId;
    farm_id: mongoose.Types.ObjectId;
    partnership_id: mongoose.Types.ObjectId;
    entry_date: Date;
    type: LedgerEntryType;
    ref_type: string;
    ref_id?: mongoose.Types.ObjectId | null;
    debit_paise: number;
    credit_paise: number;
    narration: string;
    is_reversal: boolean;
    status: 'draft' | 'posted' | 'void';
    created_at?: Date;
  }>,
  partnerName: string
) {
  let running = 0;
  let totalDebit = 0;
  let totalCredit = 0;

  const lines: LedgerLineWithBalance[] = rows.map((row) => {
    totalDebit += row.debit_paise;
    totalCredit += row.credit_paise;
    running += row.credit_paise - row.debit_paise;

    return {
      id: row._id.toString(),
      farm_id: row.farm_id.toString(),
      partnership_id: row.partnership_id.toString(),
      entry_date: row.entry_date,
      type: row.type,
      ref_type: row.ref_type,
      ref_id: row.ref_id ? row.ref_id.toString() : null,
      debit_paise: row.debit_paise,
      credit_paise: row.credit_paise,
      running_balance_paise: running,
      narration: row.narration,
      is_reversal: row.is_reversal,
      status: row.status,
      created_at: row.created_at ?? row.entry_date
    };
  });

  return {
    lines,
    total_debit_paise: totalDebit,
    total_credit_paise: totalCredit,
    balance_paise: running,
    summary_sentence: formatBalanceSentence(partnerName, running)
  };
}

export async function getLedger(
  partnershipId: string,
  options: { from?: string; to?: string; farmId?: string | null; role?: string; userId?: string } = {}
): Promise<LedgerStatementResult> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const pFilter: Record<string, unknown> = { _id: partnershipId };
  if (options.farmId) {
    pFilter.farm_id = options.farmId;
  }

  const partnership = await Partnership.findOne(pFilter).lean();
  if (!partnership) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  if (options.role === 'partner' && options.userId && partnership.partner_user_id.toString() !== options.userId) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const ledgerFilter: Record<string, unknown> = {
    farm_id: partnership.farm_id,
    partnership_id: partnership._id,
    status: { $ne: 'void' }
  };

  if (options.from || options.to) {
    const dateCond: Record<string, Date> = {};
    if (options.from) {
      dateCond.$gte = parseDateInput(options.from);
    }
    if (options.to) {
      const end = parseDateInput(options.to);
      end.setUTCHours(23, 59, 59, 999);
      dateCond.$lte = end;
    }
    ledgerFilter.entry_date = dateCond;
  }

  const [rows, partnerUser, cycle, farm] = await Promise.all([
    PartnerLedger.find(ledgerFilter).sort({ entry_date: 1, created_at: 1, _id: 1 }).lean(),
    User.findById(partnership.partner_user_id).select('phone name').lean(),
    CropCycle.findOne({ _id: partnership.cycle_id, farm_id: partnership.farm_id })
      .select('crop_name season_label status planting_date')
      .lean(),
    Farm.findById(partnership.farm_id).select('name village district').lean()
  ]);

  const computed = computeLedgerRunningBalances(rows, partnership.partner_name);

  return {
    partnership: {
      id: partnership._id.toString(),
      cycle_id: partnership.cycle_id.toString(),
      partner_user_id: partnership.partner_user_id.toString(),
      partner_name: partnership.partner_name,
      partner_phone: partnerUser?.phone ?? '',
      revenue_share_pct: partnership.revenue_share_pct,
      start_date: partnership.start_date,
      end_date: partnership.end_date ?? null,
      status: partnership.status,
      settled_at: partnership.settled_at ?? null,
      settled_paise: partnership.settled_paise,
      settlement_note: partnership.settlement_note
    },
    cycle: cycle
      ? {
          id: cycle._id.toString(),
          crop_name: cycle.crop_name,
          season_label: cycle.season_label,
          status: cycle.status,
          planting_date: cycle.planting_date
        }
      : null,
    farm: farm
      ? {
          id: farm._id.toString(),
          name: farm.name,
          village: farm.village,
          district: farm.district
        }
      : null,
    ...computed
  };
}

export async function getCycleLedgers(
  req: Request,
  cycleId: string,
  options: { from?: string; to?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  const scope = getScope(req);
  const filter: Record<string, unknown> = { cycle_id: cycleId };
  if (scope.farmId) filter.farm_id = scope.farmId;
  if (scope.role === 'partner') filter.partner_user_id = scope.userId;

  const partnerships = await Partnership.find(filter).sort({ created_at: 1 }).lean();
  const ledgers = await Promise.all(
    partnerships.map((p) =>
      getLedger(p._id.toString(), {
        from: options.from,
        to: options.to,
        farmId: scope.farmId,
        role: scope.role,
        userId: scope.userId
      })
    )
  );
  return ledgers;
}

export async function getPartnerMineOverview(req: Request) {
  const scope = getScope(req);
  const filter: Record<string, unknown> = {};
  if (scope.farmId) filter.farm_id = scope.farmId;
  if (scope.role === 'partner') filter.partner_user_id = scope.userId;

  const partnerships = await Partnership.find(filter).sort({ created_at: -1 }).lean();
  if (partnerships.length === 0) {
    return {
      total_credit_paise: 0,
      total_debit_paise: 0,
      total_balance_paise: 0,
      partnerships: []
    };
  }

  const partnershipIds = partnerships.map((p) => p._id);
  const cycleIds = partnerships.map((p) => p.cycle_id);

  const [cycles, ledgerAgg] = await Promise.all([
    CropCycle.find({ _id: { $in: cycleIds } })
      .select('crop_name variety season_label status planting_date expected_harvest_date area plot_id')
      .lean(),
    PartnerLedger.aggregate<{
      _id: mongoose.Types.ObjectId;
      credit_paise: number;
      debit_paise: number;
    }>([
      {
        $match: {
          partnership_id: { $in: partnershipIds },
          status: { $ne: 'void' }
        }
      },
      {
        $group: {
          _id: '$partnership_id',
          credit_paise: { $sum: '$credit_paise' },
          debit_paise: { $sum: '$debit_paise' }
        }
      }
    ])
  ]);

  const plotIds = Array.from(
    new Set(cycles.map((c) => c.plot_id?.toString()).filter((v): v is string => Boolean(v)))
  );
  const plots =
    plotIds.length > 0
      ? await Plot.find({ _id: { $in: plotIds } })
          .select('name area_unit')
          .lean()
      : [];

  const cycleMap = new Map(cycles.map((c) => [c._id.toString(), c]));
  const plotMap = new Map(plots.map((pl) => [pl._id.toString(), pl]));
  const ledgerMap = new Map(ledgerAgg.map((l) => [l._id.toString(), l]));

  let totalCredit = 0;
  let totalDebit = 0;

  const items = partnerships.map((p) => {
    const agg = ledgerMap.get(p._id.toString());
    const creditPaise = agg?.credit_paise ?? 0;
    const debitPaise = agg?.debit_paise ?? 0;
    const balancePaise = creditPaise - debitPaise;
    totalCredit += creditPaise;
    totalDebit += debitPaise;

    const cycle = cycleMap.get(p.cycle_id.toString());
    const plot = cycle?.plot_id ? plotMap.get(cycle.plot_id.toString()) : undefined;

    return {
      id: p._id.toString(),
      cycle_id: p.cycle_id.toString(),
      partner_user_id: p.partner_user_id.toString(),
      partner_name: p.partner_name,
      revenue_share_pct: p.revenue_share_pct,
      approval_required: p.approval_required,
      status: p.status,
      settled_at: p.settled_at,
      settled_paise: p.settled_paise,
      credit_paise: creditPaise,
      debit_paise: debitPaise,
      balance_paise: balancePaise,
      crop_name: cycle?.crop_name ?? null,
      variety: cycle?.variety ?? '',
      season_label: cycle?.season_label ?? '',
      cycle_status: cycle?.status ?? null,
      planting_date: cycle?.planting_date ?? null,
      expected_harvest_date: cycle?.expected_harvest_date ?? null,
      area: cycle?.area ?? 0,
      plot_id: cycle?.plot_id ? cycle.plot_id.toString() : null,
      plot_name: plot?.name ?? null,
      plot_area_unit: plot?.area_unit ?? 'guntha'
    };
  });

  return {
    total_credit_paise: totalCredit,
    total_debit_paise: totalDebit,
    total_balance_paise: totalCredit - totalDebit,
    partnerships: items
  };
}

export async function recordManualLedgerTransaction(
  partnershipId: string,
  input: {
    type: 'cash_advance' | 'cash_received' | 'capital_in' | 'adjustment';
    amount_paise: number;
    entry_date: string;
    narration: string;
    direction?: 'debit' | 'credit';
  },
  actor: { farmId: string | null; userId: string }
) {
  if (!Number.isInteger(input.amount_paise) || input.amount_paise <= 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Amount must be a positive integer in paise');
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;
    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.status === 'closed') {
      throw new AppError(409, 'PARTNERSHIP_CLOSED', 'Closed partnership is read-only');
    }

    const isCredit =
      input.type === 'capital_in' ||
      (input.type === 'adjustment' && input.direction === 'credit');

    const line: LedgerLineInput = {
      farm_id: partnership.farm_id,
      partnership_id: partnership._id,
      entry_date: parseDateInput(input.entry_date),
      type: input.type,
      ref_type: 'manual',
      ref_id: null,
      debit_paise: isCredit ? 0 : input.amount_paise,
      credit_paise: isCredit ? input.amount_paise : 0,
      narration: input.narration.trim() || input.type.replace('_', ' '),
      created_by: actor.userId,
      is_reversal: false
    };

    const [created] = await postLedgerLines(partnership._id.toString(), [line], session);
    if (!created) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create ledger entry');
    }
    await session.commitTransaction();

    await recordAudit({
      farmId: partnership.farm_id.toString(),
      userId: actor.userId,
      action: 'CREATE_PARTNER_LEDGER',
      entity: 'partner_ledger',
      entityId: created._id.toString(),
      after: created.toObject()
    });

    return { ...created.toObject(), id: created._id.toString() };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function settlePartnership(
  partnershipId: string,
  input: {
    amountPaise: number;
    mode: 'cash' | 'upi' | 'bank';
    date: string;
    note?: string;
  },
  actor: { farmId: string | null; userId: string }
): Promise<LedgerStatementResult> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Settlement amount must be a non-negative integer');
  }

  const settleDate = parseDateInput(input.date);
  const session = await mongoose.startSession();
  let farmIdStr = '';

  try {
    session.startTransaction();

    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;

    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.status === 'closed') {
      throw new AppError(409, 'ALREADY_SETTLED', 'Partnership is already settled and closed');
    }
    farmIdStr = partnership.farm_id.toString();

    const currentRows = await PartnerLedger.find({
      farm_id: partnership.farm_id,
      partnership_id: partnership._id,
      status: { $ne: 'void' }
    })
      .session(session)
      .lean();

    const currentBalance = currentRows.reduce(
      (bal, r) => bal + r.credit_paise - r.debit_paise,
      0
    );
    const maxSettlePaise = Math.abs(currentBalance);

    if (input.amountPaise > maxSettlePaise) {
      throw new AppError(
        400,
        'SETTLEMENT_EXCEEDS_BALANCE',
        `Settlement amount exceeds current balance. Maximum permitted: ${formatRupeesFromPaise(maxSettlePaise)} (${maxSettlePaise} paise)`,
        {
          amount_paise: `Maximum permitted is ${formatRupeesFromPaise(maxSettlePaise)}`,
          max_amount_paise: String(maxSettlePaise)
        }
      );
    }

    if (input.amountPaise > 0) {
      // Positive balance: farmer pays partner (debit). Negative balance: partner pays farmer (credit).
      const farmerPays = currentBalance >= 0;
      const narrationParts = [
        farmerPays
          ? `Settlement paid to ${partnership.partner_name}`
          : `Settlement received from ${partnership.partner_name}`,
        `(${input.mode.toUpperCase()})`,
        input.note?.trim() ? `- ${input.note.trim()}` : ''
      ].filter(Boolean);

      await postLedgerLines(
        partnership._id.toString(),
        [
          {
            farm_id: partnership.farm_id,
            partnership_id: partnership._id,
            entry_date: settleDate,
            type: 'settlement',
            ref_type: 'settlement',
            ref_id: partnership._id,
            debit_paise: farmerPays ? input.amountPaise : 0,
            credit_paise: farmerPays ? 0 : input.amountPaise,
            narration: narrationParts.join(' '),
            created_by: actor.userId,
            is_reversal: false
          }
        ],
        session
      );
    }

    const isFullSettlement = input.amountPaise === maxSettlePaise;
    if (isFullSettlement) {
      partnership.status = 'closed';
      partnership.end_date = settleDate;
      partnership.settled_at = settleDate;
    }
    partnership.settled_paise = (partnership.settled_paise ?? 0) + input.amountPaise;
    partnership.settlement_note = input.note?.trim() ?? '';
    await partnership.save({ session });

    await session.commitTransaction();

    await recordAudit({
      farmId: farmIdStr,
      userId: actor.userId,
      action: 'SETTLE_PARTNERSHIP',
      entity: 'partnerships',
      entityId: partnership._id.toString(),
      after: {
        settled_paise: input.amountPaise,
        total_settled_paise: partnership.settled_paise,
        partial: !isFullSettlement,
        mode: input.mode,
        date: settleDate,
        note: partnership.settlement_note
      }
    });

    await notify(partnership.partner_user_id.toString(), {
      farmId: farmIdStr,
      type: 'settlement_ready',
      title: isFullSettlement ? 'Settlement ready to sign' : 'Partial settlement recorded',
      body: isFullSettlement
        ? `Settlement statement (${formatRupeesFromPaise(input.amountPaise)}) is ready for your review and signature.`
        : `Partial settlement (${formatRupeesFromPaise(input.amountPaise)}) recorded. Remaining balance: ${formatRupeesFromPaise(maxSettlePaise - input.amountPaise)}.`,
      link: `/statements/partner/${partnership._id.toString()}`
    });
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }

  return getLedger(partnershipId, { farmId: actor.farmId });
}
