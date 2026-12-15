import crypto from 'crypto';
import type { Request } from 'express';
import mongoose, { type ClientSession } from 'mongoose';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import PartnerLedger, { type PartnerLedgerDoc } from '../db/models/PartnerLedger.js';
import PartnerAdvance from '../db/models/PartnerAdvance.js';
import Partnership from '../db/models/Partnership.js';
import Plot from '../db/models/Plot.js';
import User from '../db/models/User.js';
import WebAuthnCredential from '../db/models/WebAuthnCredential.js';
import { getScope } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { buildMeta, parseDateInput, parsePagination } from '../utils/pagination.js';
import { withTransaction } from '../utils/withTransaction.js';
import { getLastResetByUserIds, recordAudit, type LastResetInfo } from './auditService.js';
import { notify } from './notification.service.js';
import { assertDateNotPeriodLocked } from './periodLock.service.js';

export const LEDGER_HASH_GENESIS = crypto
  .createHash('sha256')
  .update('AGRIBOOK_PARTNER_LEDGER_GENESIS_V1', 'utf8')
  .digest('hex');

export const SETTLEMENT_DISPUTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type LedgerEntryType = PartnerLedgerDoc['type'];

export interface LedgerIntegrityBrokenEntry {
  id: string;
  index: number;
  entry_date: Date;
  narration: string;
  expected_prev_hash: string;
  actual_prev_hash: string;
  expected_record_hash: string;
  actual_record_hash: string;
  reason: string;
}

export interface LedgerIntegrityReport {
  partnership_id: string;
  ok: boolean;
  verified_count: number;
  total_entries: number;
  head_hash: string;
  broken_entry: LedgerIntegrityBrokenEntry | null;
}

export function computePartnerLedgerEntryHash(
  entry: {
    farm_id: { toString(): string } | string;
    partnership_id: { toString(): string } | string;
    entry_date: Date | string;
    type: string;
    ref_type?: string;
    ref_id?: { toString(): string } | string | null;
    debit_paise: number;
    credit_paise: number;
    narration: string;
    is_reversal?: boolean;
  },
  prevHash: string
): string {
  const canonical = JSON.stringify({
    credit_paise: Number(entry.credit_paise ?? 0),
    debit_paise: Number(entry.debit_paise ?? 0),
    entry_date: new Date(entry.entry_date).toISOString(),
    farm_id: entry.farm_id.toString(),
    is_reversal: Boolean(entry.is_reversal),
    narration: entry.narration ?? '',
    partnership_id: entry.partnership_id.toString(),
    prev_hash: prevHash,
    ref_id: entry.ref_id ? entry.ref_id.toString() : null,
    ref_type: entry.ref_type ?? '',
    type: entry.type
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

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
  reversal_of?: mongoose.Types.ObjectId | string | null;
}

export interface PartnershipSettlementHistoryItem {
  id: string;
  amount_paise: number;
  mode: 'cash' | 'upi' | 'bank';
  settled_at: Date;
  note: string;
  balance_before_paise: number;
  balance_after_paise: number;
  settlement_status: 'pending' | 'attested' | 'disputed';
  owner_attested_at: Date | null;
  partner_attested_at: Date | null;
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
    balance_paise: number;
    settlement_status: '' | 'pending' | 'attested' | 'disputed';
    settlement_proposed_at: Date | null;
    settlement_dispute_deadline_at: Date | null;
    settlement_dispute_reason: string;
    settlement_disputed_at: Date | null;
    owner_attested_at: Date | null;
    owner_attested_by: string | null;
    owner_attested_method: string;
    partner_attested_at: Date | null;
    partner_attested_by: string | null;
    partner_attested_method: string;
    opening_balance_set: boolean;
    opening_balance_paise: number;
    opening_balance_note: string;
    opening_balance_date: Date | null;
    advance_outstanding_paise: number;
    settlements: PartnershipSettlementHistoryItem[];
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
  integrity: LedgerIntegrityReport;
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
    return `Farmer owes ${partnerName} ${formatRupeesFromPaise(balancePaise)}`;
  }
  if (balancePaise < 0) {
    return `${partnerName} owes the farmer ${formatRupeesFromPaise(balancePaise)}`;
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
    _id?: mongoose.Types.ObjectId | string;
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
    is_reversal: true,
    reversal_of: orig._id ?? null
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

  let tipQuery = PartnerLedger.findOne({ partnership_id: partnershipId })
    .sort({ created_at: -1, _id: -1 })
    .select('record_hash created_at')
    .lean();
  if (session) {
    tipQuery = tipQuery.session(session);
  }
  const latestEntry = await tipQuery;
  let runningPrevHash = latestEntry?.record_hash ? latestEntry.record_hash : LEDGER_HASH_GENESIS;
  const baseMs = Math.max(Date.now(), (latestEntry?.created_at?.getTime() ?? 0) + 1);

  let netDeltaPaise = 0;
  const docs = lines.map((l, idx) => {
    const createdAt = new Date(baseMs + idx);
    const prevHash = runningPrevHash;
    const recordHash = computePartnerLedgerEntryHash(l, prevHash);
    runningPrevHash = recordHash;
    netDeltaPaise += l.credit_paise - l.debit_paise;

    return {
      _id: new mongoose.Types.ObjectId(),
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
      ...(l.reversal_of ? { reversal_of: l.reversal_of } : {}),
      status: 'posted' as const,
      prev_hash: prevHash,
      record_hash: recordHash,
      created_at: createdAt
    };
  });

  const created = await PartnerLedger.create(
    docs,
    session ? { session, ordered: true } : { ordered: true }
  );

  if (netDeltaPaise !== 0) {
    await Partnership.updateOne(
      { _id: partnershipId },
      { $inc: { balance_paise: netDeltaPaise } },
      session ? { session } : undefined
    );
  }

  return created;
}

export function verifyLedgerEntriesChain(
  partnershipId: string,
  rows: ReadonlyArray<{
    _id: { toString(): string };
    farm_id: { toString(): string } | string;
    partnership_id: { toString(): string } | string;
    entry_date: Date;
    type: string;
    ref_type?: string;
    ref_id?: { toString(): string } | string | null;
    debit_paise: number;
    credit_paise: number;
    narration: string;
    is_reversal?: boolean;
    prev_hash?: string;
    record_hash?: string;
    created_at?: Date;
  }>
): LedgerIntegrityReport {
  const ordered = [...rows].sort((a, b) => {
    const tA = new Date(a.created_at ?? a.entry_date).getTime();
    const tB = new Date(b.created_at ?? b.entry_date).getTime();
    if (tA !== tB) return tA - tB;
    return a._id.toString().localeCompare(b._id.toString());
  });

  let expectedPrevHash = LEDGER_HASH_GENESIS;
  for (let i = 0; i < ordered.length; i += 1) {
    const row = ordered[i]!;
    const actualPrevHash = row.prev_hash ?? '';
    const actualRecordHash = row.record_hash ?? '';
    const expectedRecordHash = computePartnerLedgerEntryHash(row, expectedPrevHash);

    if (actualPrevHash !== expectedPrevHash || actualRecordHash !== expectedRecordHash) {
      return {
        partnership_id: partnershipId,
        ok: false,
        verified_count: i,
        total_entries: ordered.length,
        head_hash: expectedPrevHash,
        broken_entry: {
          id: row._id.toString(),
          index: i,
          entry_date: row.entry_date,
          narration: row.narration,
          expected_prev_hash: expectedPrevHash,
          actual_prev_hash: actualPrevHash,
          expected_record_hash: expectedRecordHash,
          actual_record_hash: actualRecordHash,
          reason:
            actualPrevHash !== expectedPrevHash
              ? 'prev_hash link mismatch'
              : 'record_hash content digest mismatch'
        }
      };
    }

    expectedPrevHash = actualRecordHash;
  }

  return {
    partnership_id: partnershipId,
    ok: true,
    verified_count: ordered.length,
    total_entries: ordered.length,
    head_hash: expectedPrevHash,
    broken_entry: null
  };
}

export async function verifyPartnerLedgerChain(
  partnershipId: string,
  options: { farmId?: string | null; role?: string; userId?: string } = {}
): Promise<LedgerIntegrityReport> {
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
  if (
    options.role === 'partner' &&
    options.userId &&
    partnership.partner_user_id.toString() !== options.userId
  ) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const rows = await PartnerLedger.find({
    farm_id: partnership.farm_id,
    partnership_id: partnership._id
  })
    .sort({ created_at: 1, _id: 1 })
    .lean();

  return verifyLedgerEntriesChain(partnership._id.toString(), rows);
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

  const fromBound = options.from ? parseDateInput(options.from) : null;
  const toBound = options.to
    ? (() => {
        const end = parseDateInput(options.to);
        end.setUTCHours(23, 59, 59, 999);
        return end;
      })()
    : null;

  const [allChainRows, partnerUser, cycle, farm, advanceAgg] = await Promise.all([
    PartnerLedger.find({
      farm_id: partnership.farm_id,
      partnership_id: partnership._id
    })
      .sort({ entry_date: 1, created_at: 1, _id: 1 })
      .lean(),
    User.findById(partnership.partner_user_id).select('phone name').lean(),
    CropCycle.findOne({ _id: partnership.cycle_id, farm_id: partnership.farm_id })
      .select('crop_name season_label status planting_date')
      .lean(),
    Farm.findById(partnership.farm_id).select('name village district').lean(),
    PartnerAdvance.aggregate<{ _id: string; total_paise: number }>([
      {
        $match: {
          farm_id: partnership.farm_id,
          partnership_id: partnership._id,
          status: { $in: ['posted', 'reversed'] }
        }
      },
      { $group: { _id: '$kind', total_paise: { $sum: '$amount_paise' } } }
    ])
  ]);

  const integrity = verifyLedgerEntriesChain(partnership._id.toString(), allChainRows);
  const rows = allChainRows.filter((row) => {
    if (row.status === 'void') return false;
    if (fromBound && row.entry_date < fromBound) return false;
    if (toBound && row.entry_date > toBound) return false;
    return true;
  });

  const totalAdvGiven = advanceAgg.find((a) => a._id === 'advance')?.total_paise ?? 0;
  const totalAdvRepaid = advanceAgg.find((a) => a._id === 'repayment')?.total_paise ?? 0;
  const advanceOutstandingPaise = Math.max(0, totalAdvGiven - totalAdvRepaid);

  const computed = computeLedgerRunningBalances(rows, partnership.partner_name);
  const settlementHistory: PartnershipSettlementHistoryItem[] = (partnership.settlements ?? []).map(
    (s) => ({
      id: s._id?.toString() ?? '',
      amount_paise: s.amount_paise,
      mode: s.mode,
      settled_at: s.settled_at,
      note: s.note ?? '',
      balance_before_paise: s.balance_before_paise,
      balance_after_paise: s.balance_after_paise,
      settlement_status: s.settlement_status,
      owner_attested_at: s.owner_attested_at ?? null,
      partner_attested_at: s.partner_attested_at ?? null
    })
  );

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
      settlement_note: partnership.settlement_note,
      balance_paise: computed.balance_paise,
      settlement_status: partnership.settlement_status ?? '',
      settlement_proposed_at: partnership.settlement_proposed_at ?? null,
      settlement_dispute_deadline_at: partnership.settlement_dispute_deadline_at ?? null,
      settlement_dispute_reason: partnership.settlement_dispute_reason ?? '',
      settlement_disputed_at: partnership.settlement_disputed_at ?? null,
      owner_attested_at: partnership.owner_attested_at ?? null,
      owner_attested_by: partnership.owner_attested_by
        ? partnership.owner_attested_by.toString()
        : null,
      owner_attested_method: partnership.owner_attested_method ?? '',
      partner_attested_at: partnership.partner_attested_at ?? null,
      partner_attested_by: partnership.partner_attested_by
        ? partnership.partner_attested_by.toString()
        : null,
      partner_attested_method: partnership.partner_attested_method ?? '',
      opening_balance_set: Boolean(partnership.opening_balance_set),
      opening_balance_paise: partnership.opening_balance_paise ?? 0,
      opening_balance_note: partnership.opening_balance_note ?? '',
      opening_balance_date: partnership.opening_balance_date ?? null,
      advance_outstanding_paise: advanceOutstandingPaise,
      settlements: settlementHistory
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
    ...computed,
    integrity
  };
}

export async function getCycleLedgers(
  req: Request,
  cycleId: string,
  options: { from?: string; to?: string } = {}
): Promise<LedgerStatementResult[]> {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  const scope = getScope(req);
  const filter: Record<string, unknown> = { cycle_id: cycleId };
  if (scope.farmId) filter.farm_id = scope.farmId;
  if (scope.role === 'partner') filter.partner_user_id = scope.userId;

  const partnerships = await Partnership.find(filter).sort({ created_at: 1 }).lean();
  if (partnerships.length === 0) return [];

  const farmObjectId = partnerships[0]!.farm_id;
  const partnershipIds = partnerships.map((p) => p._id);
  const partnerUserIds = partnerships.map((p) => p.partner_user_id);

  const fromBound = options.from ? parseDateInput(options.from) : null;
  const toBound = options.to
    ? (() => {
        const end = parseDateInput(options.to);
        end.setUTCHours(23, 59, 59, 999);
        return end;
      })()
    : null;

  const [allLedgerRows, partnerUsers, cycleDoc, farmDoc, advanceAgg] = await Promise.all([
    PartnerLedger.find({
      farm_id: farmObjectId,
      partnership_id: { $in: partnershipIds }
    })
      .sort({ entry_date: 1, created_at: 1, _id: 1 })
      .lean(),
    User.find({ _id: { $in: partnerUserIds } }).select('phone name').lean(),
    CropCycle.findOne({ _id: cycleId, farm_id: farmObjectId })
      .select('crop_name season_label status planting_date')
      .lean(),
    Farm.findById(farmObjectId).select('name village district').lean(),
    PartnerAdvance.aggregate<{
      _id: { partnership_id: mongoose.Types.ObjectId; kind: string };
      total_paise: number;
    }>([
      {
        $match: {
          farm_id: farmObjectId,
          partnership_id: { $in: partnershipIds },
          status: { $in: ['posted', 'reversed'] }
        }
      },
      {
        $group: {
          _id: { partnership_id: '$partnership_id', kind: '$kind' },
          total_paise: { $sum: '$amount_paise' }
        }
      }
    ])
  ]);

  const userById = new Map(partnerUsers.map((u) => [u._id.toString(), u]));
  const rowsByPartnership = new Map<string, typeof allLedgerRows>();
  for (const r of allLedgerRows) {
    const pid = r.partnership_id.toString();
    const arr = rowsByPartnership.get(pid) ?? [];
    arr.push(r);
    rowsByPartnership.set(pid, arr);
  }
  const advByPartnership = new Map<string, { advance: number; repayment: number }>();
  for (const a of advanceAgg) {
    const pid = a._id.partnership_id.toString();
    const cur = advByPartnership.get(pid) ?? { advance: 0, repayment: 0 };
    if (a._id.kind === 'repayment') cur.repayment = a.total_paise;
    else cur.advance = a.total_paise;
    advByPartnership.set(pid, cur);
  }

  return partnerships.map((partnership) => {
    const pid = partnership._id.toString();
    const chainRows = rowsByPartnership.get(pid) ?? [];
    const integrity = verifyLedgerEntriesChain(pid, chainRows);
    const filteredRows = chainRows.filter((row) => {
      if (row.status === 'void') return false;
      if (fromBound && row.entry_date < fromBound) return false;
      if (toBound && row.entry_date > toBound) return false;
      return true;
    });
    const computed = computeLedgerRunningBalances(filteredRows, partnership.partner_name);
    const partnerUser = userById.get(partnership.partner_user_id.toString());
    const adv = advByPartnership.get(pid) ?? { advance: 0, repayment: 0 };
    const advanceOutstandingPaise = Math.max(0, adv.advance - adv.repayment);
    const settlementHistory: PartnershipSettlementHistoryItem[] = (
      partnership.settlements ?? []
    ).map((s) => ({
      id: s._id?.toString() ?? '',
      amount_paise: s.amount_paise,
      mode: s.mode,
      settled_at: s.settled_at,
      note: s.note ?? '',
      balance_before_paise: s.balance_before_paise,
      balance_after_paise: s.balance_after_paise,
      settlement_status: s.settlement_status,
      owner_attested_at: s.owner_attested_at ?? null,
      partner_attested_at: s.partner_attested_at ?? null
    }));

    return {
      partnership: {
        id: pid,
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
        settlement_note: partnership.settlement_note,
        balance_paise: computed.balance_paise,
        settlement_status: partnership.settlement_status ?? '',
        settlement_proposed_at: partnership.settlement_proposed_at ?? null,
        settlement_dispute_deadline_at: partnership.settlement_dispute_deadline_at ?? null,
        settlement_dispute_reason: partnership.settlement_dispute_reason ?? '',
        settlement_disputed_at: partnership.settlement_disputed_at ?? null,
        owner_attested_at: partnership.owner_attested_at ?? null,
        owner_attested_by: partnership.owner_attested_by
          ? partnership.owner_attested_by.toString()
          : null,
        owner_attested_method: partnership.owner_attested_method ?? '',
        partner_attested_at: partnership.partner_attested_at ?? null,
        partner_attested_by: partnership.partner_attested_by
          ? partnership.partner_attested_by.toString()
          : null,
        partner_attested_method: partnership.partner_attested_method ?? '',
        opening_balance_set: Boolean(partnership.opening_balance_set),
        opening_balance_paise: partnership.opening_balance_paise ?? 0,
        opening_balance_note: partnership.opening_balance_note ?? '',
        opening_balance_date: partnership.opening_balance_date ?? null,
        advance_outstanding_paise: advanceOutstandingPaise,
        settlements: settlementHistory
      },
      cycle: cycleDoc
        ? {
            id: cycleDoc._id.toString(),
            crop_name: cycleDoc.crop_name,
            season_label: cycleDoc.season_label,
            status: cycleDoc.status,
            planting_date: cycleDoc.planting_date
          }
        : null,
      farm: farmDoc
        ? {
            id: farmDoc._id.toString(),
            name: farmDoc.name,
            village: farmDoc.village,
            district: farmDoc.district
          }
        : null,
      ...computed,
      integrity
    };
  });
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

  const [cycles, ledgerAgg, advanceAgg] = await Promise.all([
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
    ]),
    PartnerAdvance.aggregate<{
      _id: { partnership_id: mongoose.Types.ObjectId; kind: string };
      total_paise: number;
    }>([
      {
        $match: {
          partnership_id: { $in: partnershipIds },
          status: { $in: ['posted', 'reversed'] }
        }
      },
      {
        $group: {
          _id: { partnership_id: '$partnership_id', kind: '$kind' },
          total_paise: { $sum: '$amount_paise' }
        }
      }
    ])
  ]);

  const advOutByPartnership = new Map<string, number>();
  for (const pid of partnershipIds) {
    const pidStr = pid.toString();
    const given =
      advanceAgg.find((a) => a._id.partnership_id.toString() === pidStr && a._id.kind === 'advance')
        ?.total_paise ?? 0;
    const repaid =
      advanceAgg.find(
        (a) => a._id.partnership_id.toString() === pidStr && a._id.kind === 'repayment'
      )?.total_paise ?? 0;
    advOutByPartnership.set(pidStr, Math.max(0, given - repaid));
  }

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
  let totalAdvanceOutstanding = 0;

  const items = partnerships.map((p) => {
    const agg = ledgerMap.get(p._id.toString());
    const creditPaise = agg?.credit_paise ?? 0;
    const debitPaise = agg?.debit_paise ?? 0;
    const balancePaise = creditPaise - debitPaise;
    const advOutstanding = advOutByPartnership.get(p._id.toString()) ?? 0;
    totalCredit += creditPaise;
    totalDebit += debitPaise;
    totalAdvanceOutstanding += advOutstanding;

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
      settlement_status: p.settlement_status ?? '',
      settlement_dispute_deadline_at: p.settlement_dispute_deadline_at ?? null,
      settlement_dispute_reason: p.settlement_dispute_reason ?? '',
      credit_paise: creditPaise,
      debit_paise: debitPaise,
      balance_paise: balancePaise,
      advance_outstanding_paise: advOutstanding,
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
    total_advance_outstanding_paise: totalAdvanceOutstanding,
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

  const { farmIdStr, entryObj } = await withTransaction(async (session) => {
    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;
    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.status === 'closed') {
      throw new AppError(409, 'PARTNERSHIP_CLOSED', 'Closed partnership is read-only');
    }

    const entryDate = parseDateInput(input.entry_date);
    await assertDateNotPeriodLocked(partnership.farm_id.toString(), entryDate, session);

    const isCredit =
      input.type === 'capital_in' ||
      (input.type === 'adjustment' && input.direction === 'credit');

    const line: LedgerLineInput = {
      farm_id: partnership.farm_id,
      partnership_id: partnership._id,
      entry_date: entryDate,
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

    return {
      farmIdStr: partnership.farm_id.toString(),
      entryObj: { ...created.toObject(), id: created._id.toString() }
    };
  });

  await recordAudit({
    farmId: farmIdStr,
    userId: actor.userId,
    action: 'CREATE_PARTNER_LEDGER',
    entity: 'partner_ledger',
    entityId: entryObj.id,
    after: entryObj
  });

  return entryObj;
}

export async function settlePartnership(
  partnershipId: string,
  input: {
    amountPaise: number;
    mode: 'cash' | 'upi' | 'bank';
    date: string;
    note?: string;
    method?: string;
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

  const txData = await withTransaction(async (session) => {
    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;

    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.status === 'closed') {
      throw new AppError(409, 'ALREADY_SETTLED', 'Partnership is already settled and closed');
    }
    const txFarmIdStr = partnership.farm_id.toString();
    await assertDateNotPeriodLocked(txFarmIdStr, settleDate, session);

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

    const now = new Date();
    const isFullSettlement = input.amountPaise === maxSettlePaise;
    const resolvedOwnerMethod =
      input.method === 'webauthn' || input.method === 'otp' ? input.method : 'session';

    // Propose only: do NOT post ledger lines, increment settled_paise, close partnership, or reduce balance_paise.
    // Replace any superseded prior unconfirmed pending proposal so only one proposal awaits confirmation.
    const existingSettlements = partnership.settlements ?? [];
    for (let i = existingSettlements.length - 1; i >= 0; i--) {
      if (existingSettlements[i]?.settlement_status === 'pending') {
        existingSettlements.splice(i, 1);
      }
    }
    if (input.amountPaise > 0) {
      partnership.settlements.push({
        amount_paise: input.amountPaise,
        mode: input.mode,
        settled_at: settleDate,
        note: input.note?.trim() ?? '',
        recorded_by: new mongoose.Types.ObjectId(actor.userId),
        balance_before_paise: currentBalance,
        balance_after_paise: currentBalance,
        settlement_status: 'pending',
        owner_attested_at: now,
        owner_attested_method: resolvedOwnerMethod,
        partner_attested_at: null,
        partner_attested_method: ''
      });
    }

    partnership.settlement_note = input.note?.trim() ?? '';
    partnership.settlement_status = 'pending';
    partnership.settlement_proposed_at = now;
    partnership.settlement_dispute_deadline_at = new Date(
      now.getTime() + SETTLEMENT_DISPUTE_WINDOW_MS
    );
    partnership.settlement_expired_notified_at = null;
    partnership.settlement_dispute_reason = '';
    partnership.settlement_disputed_at = null;
    partnership.settlement_disputed_by = null;
    partnership.owner_attested_at = now;
    partnership.owner_attested_by = new mongoose.Types.ObjectId(actor.userId);
    partnership.owner_attested_method = resolvedOwnerMethod;
    partnership.partner_attested_at = null;
    partnership.partner_attested_by = null;
    partnership.partner_attested_method = '';
    await partnership.save({ session });

    return {
      farmIdStr: txFarmIdStr,
      partnershipObjId: partnership._id.toString(),
      partnerUserId: partnership.partner_user_id.toString(),
      totalSettledPaise: partnership.settled_paise ?? 0,
      settlementNote: partnership.settlement_note,
      isFullSettlement,
      maxSettlePaise
    };
  });

  await recordAudit({
    farmId: txData.farmIdStr,
    userId: actor.userId,
    action: 'SETTLE_PARTNERSHIP',
    entity: 'partnerships',
    entityId: txData.partnershipObjId,
    after: {
      proposed_paise: input.amountPaise,
      settled_paise: txData.totalSettledPaise,
      partial: !txData.isFullSettlement,
      mode: input.mode,
      date: settleDate,
      note: txData.settlementNote,
      settlement_status: 'pending'
    }
  });

  await notify(txData.partnerUserId, {
    farmId: txData.farmIdStr,
    type: 'settlement_ready',
    title: 'Settlement proposed — awaiting your confirmation',
    body: `Settlement of ${formatRupeesFromPaise(input.amountPaise)} proposed on ${input.date} - awaiting your confirmation`,
    link: `/statements/partner/${txData.partnershipObjId}`
  });

  return getLedger(partnershipId, { farmId: actor.farmId });
}

export async function confirmPartnershipSettlement(
  partnershipId: string,
  input: { method?: string },
  actor: { farmId: string | null; userId: string; role: string }
): Promise<LedgerStatementResult> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  if (actor.role !== 'partner') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the named partner can confirm this settlement. Owners cannot confirm on the partner\'s behalf.'
    );
  }

  const rawMethod = input.method?.trim();
  if (rawMethod !== 'webauthn' && rawMethod !== 'otp') {
    throw new AppError(
      403,
      'WEBAUTHN_ASSERTION_REQUIRED',
      'Settlement confirmation requires a verified WebAuthn fingerprint assertion from the partner. A login session alone is insufficient.'
    );
  }
  const method = rawMethod;
  const now = new Date();

  const txResult = await withTransaction(async (session) => {
    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;

    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.partner_user_id.toString() !== actor.userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the named partner can attest this settlement'
      );
    }
    if (partnership.settlement_status === 'attested') {
      throw new AppError(
        409,
        'ALREADY_ATTESTED',
        'This settlement has already been confirmed by the partner'
      );
    }
    if (partnership.settlement_status !== 'pending') {
      throw new AppError(409, 'NO_PENDING_SETTLEMENT', 'No proposed settlement is awaiting confirmation');
    }

    const txFarmIdStr = partnership.farm_id.toString();
    const currentRows = await PartnerLedger.find({
      farm_id: partnership.farm_id,
      partnership_id: partnership._id,
      status: { $ne: 'void' }
    })
      .session(session)
      .lean();

    let runningBalance = currentRows.reduce(
      (bal, r) => bal + r.credit_paise - r.debit_paise,
      0
    );

    const pendingItems = (partnership.settlements ?? []).filter(
      (s) => s.settlement_status === 'pending'
    );
    let confirmedAmountPaise = 0;
    let lastConfirmedDate: Date | null = null;

    for (const s of pendingItems) {
      if (s.amount_paise > 0) {
        const maxPermitted = Math.abs(runningBalance);
        if (s.amount_paise > maxPermitted) {
          throw new AppError(
            400,
            'SETTLEMENT_EXCEEDS_BALANCE',
            `Proposed settlement amount exceeds current balance. Maximum permitted: ${formatRupeesFromPaise(maxPermitted)} (${maxPermitted} paise)`,
            {
              amount_paise: `Maximum permitted is ${formatRupeesFromPaise(maxPermitted)}`,
              max_amount_paise: String(maxPermitted)
            }
          );
        }

        await assertDateNotPeriodLocked(txFarmIdStr, s.settled_at, session);

        // Positive balance: farmer pays partner (debit). Negative balance: partner pays farmer (credit).
        const farmerPays = runningBalance >= 0;
        const narrationParts = [
          farmerPays
            ? `Settlement paid to ${partnership.partner_name}`
            : `Settlement received from ${partnership.partner_name}`,
          `(${s.mode.toUpperCase()})`,
          s.note?.trim() ? `- ${s.note.trim()}` : ''
        ].filter(Boolean);

        await postLedgerLines(
          partnership._id.toString(),
          [
            {
              farm_id: partnership.farm_id,
              partnership_id: partnership._id,
              entry_date: s.settled_at,
              type: 'settlement',
              ref_type: 'settlement',
              ref_id: partnership._id,
              debit_paise: farmerPays ? s.amount_paise : 0,
              credit_paise: farmerPays ? 0 : s.amount_paise,
              narration: narrationParts.join(' '),
              created_by: actor.userId,
              is_reversal: false
            }
          ],
          session
        );

        const nextBalance = farmerPays
          ? runningBalance - s.amount_paise
          : runningBalance + s.amount_paise;
        s.balance_before_paise = runningBalance;
        s.balance_after_paise = nextBalance;
        runningBalance = nextBalance;
        confirmedAmountPaise += s.amount_paise;
        lastConfirmedDate = s.settled_at;
        partnership.settled_paise = (partnership.settled_paise ?? 0) + s.amount_paise;
      }

      s.settlement_status = 'attested';
      s.partner_attested_at = now;
      s.partner_attested_method = method;
    }

    partnership.balance_paise = runningBalance;
    if (confirmedAmountPaise > 0) {
      partnership.settled_at = lastConfirmedDate ?? now;
      if (runningBalance === 0) {
        partnership.status = 'closed';
        partnership.end_date = lastConfirmedDate ?? now;
      }
    }

    partnership.settlement_status = 'attested';
    partnership.settlement_expired_notified_at = null;
    partnership.partner_attested_at = now;
    partnership.partner_attested_by = new mongoose.Types.ObjectId(actor.userId);
    partnership.partner_attested_method = method;
    await partnership.save({ session });

    return {
      farmIdStr: txFarmIdStr,
      partnershipObjId: partnership._id.toString(),
      partnerName: partnership.partner_name,
      confirmedAmountPaise,
      newBalancePaise: runningBalance,
      newStatus: partnership.status
    };
  });

  await recordAudit({
    farmId: txResult.farmIdStr,
    userId: actor.userId,
    action: 'ATTEST_SETTLEMENT',
    entity: 'partnerships',
    entityId: txResult.partnershipObjId,
    after: {
      settlement_status: 'attested',
      confirmed_amount_paise: txResult.confirmedAmountPaise,
      balance_paise: txResult.newBalancePaise,
      partnership_status: txResult.newStatus,
      partner_attested_at: now,
      partner_attested_method: method
    },
    source: actor.role
  });

  const owner = await User.findOne({ farm_id: txResult.farmIdStr, role: 'owner', is_active: true })
    .select('_id')
    .lean();
  if (owner) {
    await notify(owner._id.toString(), {
      farmId: txResult.farmIdStr,
      type: 'settlement_attested',
      title: 'Partner confirmed settlement',
      body: `${txResult.partnerName} confirmed the settlement statement.`,
      link: `/partnerships/${txResult.partnershipObjId}/statement`
    });
  }

  return getLedger(partnershipId, {
    farmId: actor.farmId,
    role: actor.role,
    userId: actor.userId
  });
}

export async function disputePartnershipSettlement(
  partnershipId: string,
  input: { reason: string; method?: string; now?: Date },
  actor: { farmId: string | null; userId: string; role: string }
): Promise<LedgerStatementResult> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 3) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Dispute reason must be at least 3 characters', {
      reason: 'Please enter a reason'
    });
  }

  const now = input.now ?? new Date();

  const { farmIdStr, partnerName, partnershipObjId } = await withTransaction(async (session) => {
    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;

    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.partner_user_id.toString() !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the named partner can dispute this settlement');
    }
    if (
      partnership.settlement_status === 'disputed' ||
      (!partnership.settlement_status &&
        !partnership.settled_at &&
        (partnership.settled_paise ?? 0) === 0)
    ) {
      throw new AppError(409, 'NO_ACTIVE_SETTLEMENT', 'No active settlement proposal to dispute');
    }

    const deadline =
      partnership.settlement_dispute_deadline_at ??
      (partnership.settlement_proposed_at
        ? new Date(partnership.settlement_proposed_at.getTime() + SETTLEMENT_DISPUTE_WINDOW_MS)
        : partnership.settled_at
          ? new Date(partnership.settled_at.getTime() + SETTLEMENT_DISPUTE_WINDOW_MS)
          : null);

    if (deadline && now.getTime() > deadline.getTime()) {
      throw new AppError(
        409,
        'DISPUTE_WINDOW_EXPIRED',
        'The 7-day dispute window has closed for this settlement'
      );
    }

    const txFarmIdStr = partnership.farm_id.toString();
    const txPartnerName = partnership.partner_name;

    // Pending proposals never posted ledger lines or closed the partnership, so balance & ledger remain untouched.
    if (partnership.settlement_status === 'attested') {
      const settleLinesFilter: Record<string, unknown> = {
        farm_id: partnership.farm_id,
        partnership_id: partnership._id,
        type: 'settlement',
        is_reversal: false,
        status: { $ne: 'void' }
      };
      if (partnership.settlement_proposed_at) {
        settleLinesFilter.created_at = { $gte: partnership.settlement_proposed_at };
      }
      const linesToReverse = await PartnerLedger.find(settleLinesFilter).session(session).lean();
      if (linesToReverse.length > 0) {
        const reversedPaise = linesToReverse.reduce(
          (sum, row) => sum + row.debit_paise + row.credit_paise,
          0
        );
        const reversalInputs = buildReversalLines(
          linesToReverse,
          `Disputed by partner: ${cleanReason}`,
          actor.userId
        );
        await postLedgerLines(partnership._id.toString(), reversalInputs, session);
        partnership.settled_paise = Math.max(0, (partnership.settled_paise ?? 0) - reversedPaise);
      }
      partnership.status = 'active';
      partnership.settled_at = null;
      partnership.end_date = null;
    }

    partnership.settlement_status = 'disputed';
    partnership.settlement_expired_notified_at = null;
    partnership.settlement_dispute_reason = cleanReason;
    partnership.settlement_disputed_at = now;
    partnership.settlement_disputed_by = new mongoose.Types.ObjectId(actor.userId);
    partnership.partner_attested_at = null;
    partnership.partner_attested_by = null;
    partnership.partner_attested_method = '';
    for (const s of partnership.settlements ?? []) {
      if (s.settlement_status === 'pending') {
        s.settlement_status = 'disputed';
      }
    }
    await partnership.save({ session });

    return {
      farmIdStr: txFarmIdStr,
      partnerName: txPartnerName,
      partnershipObjId: partnership._id.toString()
    };
  });

  await recordAudit({
    farmId: farmIdStr,
    userId: actor.userId,
    action: 'DISPUTE_SETTLEMENT',
    entity: 'partnerships',
    entityId: partnershipObjId,
    after: {
      settlement_status: 'disputed',
      reason: cleanReason,
      disputed_at: now
    },
    source: actor.role
  });

  const owner = await User.findOne({ farm_id: farmIdStr, role: 'owner', is_active: true })
    .select('_id')
    .lean();
  if (owner) {
    await notify(owner._id.toString(), {
      farmId: farmIdStr,
      type: 'settlement_disputed',
      title: 'Partner disputed settlement',
      body: `${partnerName} rejected the settlement proposal: "${cleanReason}"`,
      link: `/partnerships/${partnershipObjId}/statement`
    });
  }

  return getLedger(partnershipId, {
    farmId: actor.farmId,
    role: actor.role,
    userId: actor.userId
  });
}

/**
 * Checks for pending settlement proposals whose 7-day response window has elapsed without partner action.
 * Never auto-attests and never applies ledger entries — leaves status pending and notifies the owner once.
 */
export async function notifyExpiredPendingSettlements(
  now = new Date()
): Promise<{ notified_count: number }> {
  const overdue = await Partnership.find({
    settlement_status: 'pending',
    settlement_dispute_deadline_at: { $lt: now },
    $or: [
      { settlement_expired_notified_at: null },
      { settlement_expired_notified_at: { $exists: false } }
    ]
  })
    .select('_id farm_id partner_name settlement_dispute_deadline_at')
    .lean();

  let notifiedCount = 0;
  for (const p of overdue) {
    const claimed = await Partnership.findOneAndUpdate(
      {
        _id: p._id,
        settlement_status: 'pending',
        $or: [
          { settlement_expired_notified_at: null },
          { settlement_expired_notified_at: { $exists: false } }
        ]
      },
      { $set: { settlement_expired_notified_at: now } },
      { new: true }
    ).lean();
    if (!claimed) continue;

    const farmIdStr = p.farm_id.toString();
    const owner = await User.findOne({ farm_id: p.farm_id, role: 'owner', is_active: true })
      .select('_id')
      .lean();
    if (owner) {
      await notify(owner._id.toString(), {
        farmId: farmIdStr,
        type: 'settlement_unconfirmed_expired',
        title: 'Pending settlement unconfirmed after 7 days',
        body: `${p.partner_name} has not confirmed the proposed settlement after 7 days. The settlement remains pending and balances are unchanged.`,
        link: `/partnerships/${p._id.toString()}/statement`
      });
      notifiedCount += 1;
    }
  }

  return { notified_count: notifiedCount };
}

export interface PartnerDirectoryEntry {
  id: string;
  name: string;
  phone: string;
  last_reset: LastResetInfo | null;
  registered_devices_count: number;
  total_balance_paise: number;
  advance_outstanding_paise: number;
  summary_sentence: string;
  primary_partnership_id: string | null;
  cycles: Array<{
    partnership_id: string;
    cycle_id: string;
    crop_name: string;
    season_label: string;
    status: string;
    settlement_status: string;
    revenue_share_pct: number;
    balance_paise: number;
    advance_outstanding_paise: number;
    summary_sentence: string;
  }>;
}

export async function listFarmPartnersDirectory(farmId: string): Promise<PartnerDirectoryEntry[]> {
  const partnerUsers = await User.find({
    farm_id: farmId,
    role: 'partner',
    is_active: true
  })
    .select('_id name phone')
    .sort({ name: 1 })
    .lean();

  if (partnerUsers.length === 0) {
    return [];
  }

  const userIds = partnerUsers.map((u) => u._id);
  const userIdStrings = userIds.map((u) => u.toString());

  const [lastResetMap, partnerships, credCounts] = await Promise.all([
    getLastResetByUserIds(userIdStrings),
    Partnership.find({ farm_id: farmId, partner_user_id: { $in: userIds } })
      .sort({ created_at: -1 })
      .lean(),
    WebAuthnCredential.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { user_id: { $in: userIds } } },
      { $group: { _id: '$user_id', count: { $sum: 1 } } }
    ])
  ]);

  const cycleIds = partnerships.map((p) => p.cycle_id);
  const partnershipIds = partnerships.map((p) => p._id);

  const [cycles, ledgerAgg, advanceAgg] = await Promise.all([
    cycleIds.length > 0
      ? CropCycle.find({ _id: { $in: cycleIds }, farm_id: farmId })
          .select('crop_name season_label status')
          .lean()
      : Promise.resolve([]),
    partnershipIds.length > 0
      ? PartnerLedger.aggregate<{
          _id: mongoose.Types.ObjectId;
          credit_paise: number;
          debit_paise: number;
        }>([
          {
            $match: {
              farm_id: new mongoose.Types.ObjectId(farmId),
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
      : Promise.resolve([]),
    partnershipIds.length > 0
      ? PartnerAdvance.aggregate<{
          _id: { partnership_id: mongoose.Types.ObjectId; kind: string };
          total_paise: number;
        }>([
          {
            $match: {
              farm_id: new mongoose.Types.ObjectId(farmId),
              partnership_id: { $in: partnershipIds },
              status: { $in: ['posted', 'reversed'] }
            }
          },
          {
            $group: {
              _id: { partnership_id: '$partnership_id', kind: '$kind' },
              total_paise: { $sum: '$amount_paise' }
            }
          }
        ])
      : Promise.resolve([])
  ]);

  const cycleMap = new Map(cycles.map((c) => [c._id.toString(), c]));
  const ledgerMap = new Map(ledgerAgg.map((l) => [l._id.toString(), l]));
  const credMap = new Map(credCounts.map((c) => [c._id.toString(), c.count]));
  const advOutMap = new Map<string, number>();
  for (const pid of partnershipIds) {
    const pidStr = pid.toString();
    const given =
      advanceAgg.find((a) => a._id.partnership_id.toString() === pidStr && a._id.kind === 'advance')
        ?.total_paise ?? 0;
    const repaid =
      advanceAgg.find(
        (a) => a._id.partnership_id.toString() === pidStr && a._id.kind === 'repayment'
      )?.total_paise ?? 0;
    advOutMap.set(pidStr, Math.max(0, given - repaid));
  }

  return partnerUsers.map((u) => {
    const uid = u._id.toString();
    const userPartnerships = partnerships.filter((p) => p.partner_user_id.toString() === uid);
    let totalBalance = 0;
    let totalAdvanceOutstanding = 0;

    const cycleEntries = userPartnerships.map((p) => {
      const agg = ledgerMap.get(p._id.toString());
      const bal = (agg?.credit_paise ?? 0) - (agg?.debit_paise ?? 0);
      const advOut = advOutMap.get(p._id.toString()) ?? 0;
      totalBalance += bal;
      totalAdvanceOutstanding += advOut;
      const cycleDoc = cycleMap.get(p.cycle_id.toString());
      return {
        partnership_id: p._id.toString(),
        cycle_id: p.cycle_id.toString(),
        crop_name: cycleDoc?.crop_name ?? 'Crop Cycle',
        season_label: cycleDoc?.season_label ?? '',
        status: p.status,
        settlement_status: p.settlement_status ?? '',
        revenue_share_pct: p.revenue_share_pct,
        balance_paise: bal,
        advance_outstanding_paise: advOut,
        summary_sentence: formatBalanceSentence(u.name, bal)
      };
    });

    return {
      id: uid,
      name: u.name,
      phone: u.phone,
      last_reset: lastResetMap.get(uid) ?? null,
      registered_devices_count: credMap.get(uid) ?? 0,
      total_balance_paise: totalBalance,
      advance_outstanding_paise: totalAdvanceOutstanding,
      summary_sentence: formatBalanceSentence(u.name, totalBalance),
      primary_partnership_id: cycleEntries[0]?.partnership_id ?? null,
      cycles: cycleEntries
    };
  });
}

export async function invitePartnerDevice(
  partnerUserId: string,
  farmId: string,
  actorUserId: string
): Promise<{ invited: boolean; partner_name: string; partner_phone: string }> {
  if (!mongoose.Types.ObjectId.isValid(partnerUserId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partner user not found');
  }
  const partner = await User.findOne({
    _id: partnerUserId,
    farm_id: farmId,
    role: 'partner',
    is_active: true
  })
    .select('_id name phone')
    .lean();

  if (!partner) {
    throw new AppError(404, 'NOT_FOUND', 'Partner user not found');
  }

  await notify(partner._id.toString(), {
    farmId,
    type: 'device_register_invite',
    title: 'Register your device fingerprint',
    body: 'Sign in on your phone and open Profile to register fingerprint unlock for AgriBook.',
    link: '/partner/profile'
  });

  await recordAudit({
    farmId,
    userId: actorUserId,
    action: 'INVITE_PARTNER_DEVICE',
    entity: 'users',
    entityId: partner._id.toString(),
    after: {
      partner_user_id: partner._id.toString(),
      partner_name: partner.name
    }
  });

  return {
    invited: true,
    partner_name: partner.name,
    partner_phone: partner.phone
  };
}

export async function setPartnershipOpeningBalance(
  partnershipId: string,
  input: {
    amount_paise: number;
    direction: 'farmer_owes_partner' | 'partner_owes_farmer';
    entry_date: string;
    note: string;
  },
  actor: { farmId: string | null; userId: string; ip?: string; userAgent?: string }
): Promise<LedgerStatementResult> {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  if (!Number.isInteger(input.amount_paise) || input.amount_paise <= 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Opening balance must be a positive integer in paise');
  }
  const cleanNote = input.note.trim();
  if (!cleanNote) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Opening balance note is required', {
      note: 'Please enter a note describing the carried-forward balance'
    });
  }

  const entryDate = parseDateInput(input.entry_date);
  const { farmIdStr, partnershipObjId, signedPaise } = await withTransaction(async (session) => {
    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;

    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.opening_balance_set) {
      throw new AppError(
        409,
        'OPENING_BALANCE_ALREADY_SET',
        'Opening balance has already been set for this partnership'
      );
    }
    if (partnership.status === 'closed') {
      throw new AppError(409, 'PARTNERSHIP_CLOSED', 'Closed partnership is read-only');
    }

    const txFarmIdStr = partnership.farm_id.toString();
    await assertDateNotPeriodLocked(txFarmIdStr, entryDate, session);

    const isCredit = input.direction === 'farmer_owes_partner';
    const txSignedPaise = isCredit ? input.amount_paise : -input.amount_paise;
    const narration = `Opening balance: ${cleanNote}`;

    await postLedgerLines(
      partnership._id.toString(),
      [
        {
          farm_id: partnership.farm_id,
          partnership_id: partnership._id,
          entry_date: entryDate,
          type: 'opening_balance',
          ref_type: 'opening_balance',
          ref_id: partnership._id,
          debit_paise: isCredit ? 0 : input.amount_paise,
          credit_paise: isCredit ? input.amount_paise : 0,
          narration,
          created_by: actor.userId,
          is_reversal: false
        }
      ],
      session
    );

    partnership.opening_balance_set = true;
    partnership.opening_balance_paise = txSignedPaise;
    partnership.opening_balance_note = cleanNote;
    partnership.opening_balance_date = entryDate;
    await partnership.save({ session });

    return {
      farmIdStr: txFarmIdStr,
      partnershipObjId: partnership._id.toString(),
      signedPaise: txSignedPaise
    };
  });

  await recordAudit({
    farmId: farmIdStr,
    userId: actor.userId,
    action: 'SET_OPENING_BALANCE',
    entity: 'partnerships',
    entityId: partnershipObjId,
    after: {
      opening_balance_paise: signedPaise,
      direction: input.direction,
      entry_date: entryDate.toISOString().slice(0, 10),
      note: cleanNote
    },
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return getLedger(partnershipId, { farmId: actor.farmId });
}

export async function listPartnerAdvances(
  farmId: string,
  options: {
    partnershipId?: string;
    partnerUserId?: string;
    page?: number | string;
    limit?: number | string;
  } = {}
) {
  const filter: Record<string, unknown> = { farm_id: farmId };
  if (options.partnershipId) filter.partnership_id = options.partnershipId;
  if (options.partnerUserId) filter.partner_user_id = options.partnerUserId;

  const aggMatch: Record<string, unknown> = {
    farm_id: new mongoose.Types.ObjectId(farmId),
    status: { $in: ['posted', 'reversed'] }
  };
  if (options.partnershipId && mongoose.Types.ObjectId.isValid(options.partnershipId)) {
    aggMatch.partnership_id = new mongoose.Types.ObjectId(options.partnershipId);
  }
  if (options.partnerUserId && mongoose.Types.ObjectId.isValid(options.partnerUserId)) {
    aggMatch.partner_user_id = new mongoose.Types.ObjectId(options.partnerUserId);
  }

  const { page, limit, skip } = parsePagination({
    query: {
      page: options.page !== undefined ? String(options.page) : undefined,
      limit: options.limit !== undefined ? String(options.limit) : '200'
    }
  } as unknown as Request);

  const [rows, totalCount, sumGroups] = await Promise.all([
    PartnerAdvance.find(filter)
      .populate('partner_user_id', 'name phone')
      .sort({ advance_date: -1, created_at: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    PartnerAdvance.countDocuments(filter),
    PartnerAdvance.aggregate<{ _id: string; total_paise: number }>([
      { $match: aggMatch },
      { $group: { _id: '$kind', total_paise: { $sum: '$amount_paise' } } }
    ])
  ]);

  let totalAdvancePaise = 0;
  let totalRepaidPaise = 0;
  for (const g of sumGroups) {
    if (g._id === 'repayment') {
      totalRepaidPaise = g.total_paise ?? 0;
    } else if (g._id === 'advance') {
      totalAdvancePaise = g.total_paise ?? 0;
    }
  }

  const serialized = rows.map((row) => {
    const partnerObj = row.partner_user_id as unknown as { _id?: unknown; name?: string } | null;
    return {
      ...row,
      id: row._id.toString(),
      partnership_id: row.partnership_id.toString(),
      partner_user_id:
        partnerObj && typeof partnerObj === 'object' && '_id' in partnerObj
          ? String(partnerObj._id)
          : row.partner_user_id.toString(),
      partner_name:
        partnerObj && typeof partnerObj === 'object' && 'name' in partnerObj
          ? partnerObj.name ?? ''
          : '',
      cycle_id: row.cycle_id.toString(),
      reversal_of: row.reversal_of ? row.reversal_of.toString() : null,
      reversed_by_id: row.reversed_by_id ? row.reversed_by_id.toString() : null
    };
  });

  return {
    items: serialized,
    meta: buildMeta(page, limit, totalCount),
    total_advance_paise: totalAdvancePaise,
    total_repaid_paise: totalRepaidPaise,
    advance_outstanding_paise: Math.max(0, totalAdvancePaise - totalRepaidPaise)
  };
}

export async function recordPartnerAdvance(
  partnershipId: string,
  input: {
    client_uuid?: string;
    kind: 'advance' | 'repayment';
    amount_paise: number;
    advance_date: string;
    mode: 'cash' | 'upi' | 'bank';
    reference?: string;
    note?: string;
  },
  actor: { farmId: string | null; userId: string; ip?: string; userAgent?: string }
) {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }
  if (!Number.isInteger(input.amount_paise) || input.amount_paise <= 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Amount must be a positive integer in paise');
  }

  const advDate = parseDateInput(input.advance_date);
  const txResult = await withTransaction(async (session) => {
    const pFilter: Record<string, unknown> = { _id: partnershipId };
    if (actor.farmId) pFilter.farm_id = actor.farmId;
    const partnership = await Partnership.findOne(pFilter).session(session);
    if (!partnership) {
      throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
    }
    if (partnership.status === 'closed') {
      throw new AppError(409, 'PARTNERSHIP_CLOSED', 'Closed partnership is read-only');
    }

    const txFarmIdStr = partnership.farm_id.toString();
    if (input.client_uuid) {
      const existing = await PartnerAdvance.findOne({
        farm_id: txFarmIdStr,
        client_uuid: input.client_uuid
      })
        .session(session)
        .lean();
      if (existing) {
        return {
          created: false as const,
          farmIdStr: txFarmIdStr,
          advance: { ...existing, id: existing._id.toString() }
        };
      }
    }

    await assertDateNotPeriodLocked(txFarmIdStr, advDate, session);

    const advDoc = new PartnerAdvance({
      farm_id: partnership.farm_id,
      partnership_id: partnership._id,
      partner_user_id: partnership.partner_user_id,
      cycle_id: partnership.cycle_id,
      kind: input.kind,
      amount_paise: input.amount_paise,
      advance_date: advDate,
      mode: input.mode,
      reference: input.reference?.trim() ?? '',
      note: input.note?.trim() ?? '',
      status: 'posted',
      is_reversal: false,
      created_by: actor.userId,
      ...(input.client_uuid ? { client_uuid: input.client_uuid } : {})
    });

    const narration =
      input.kind === 'advance'
        ? `Partner advance (${input.mode.toUpperCase()})${input.note?.trim() ? ` - ${input.note.trim()}` : ''}`
        : `Partner advance repayment (${input.mode.toUpperCase()})${input.note?.trim() ? ` - ${input.note.trim()}` : ''}`;

    const [ledgerEntry] = await postLedgerLines(
      partnership._id.toString(),
      [
        {
          farm_id: partnership.farm_id,
          partnership_id: partnership._id,
          entry_date: advDate,
          type: input.kind === 'advance' ? 'cash_advance' : 'cash_received',
          ref_type: 'partner_advance',
          ref_id: advDoc._id,
          debit_paise: input.kind === 'advance' ? input.amount_paise : 0,
          credit_paise: input.kind === 'advance' ? 0 : input.amount_paise,
          narration,
          created_by: actor.userId,
          is_reversal: false
        }
      ],
      session
    );

    if (ledgerEntry) {
      advDoc.ledger_entry_id = ledgerEntry._id;
    }
    await advDoc.save({ session });

    return {
      created: true as const,
      farmIdStr: txFarmIdStr,
      advance: {
        ...advDoc.toObject(),
        id: advDoc._id.toString()
      }
    };
  });

  if (!txResult.created) {
    return { created: false, advance: txResult.advance };
  }

  await recordAudit({
    farmId: txResult.farmIdStr,
    userId: actor.userId,
    action: input.kind === 'advance' ? 'CREATE_PARTNER_ADVANCE' : 'REPAY_PARTNER_ADVANCE',
    entity: 'partner_advances',
    entityId: txResult.advance.id,
    after: txResult.advance,
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return {
    created: true,
    advance: txResult.advance
  };
}

export async function reversePartnerAdvance(
  advanceId: string,
  reason: string,
  actor: { farmId: string; userId: string; ip?: string; userAgent?: string }
) {
  if (!mongoose.Types.ObjectId.isValid(advanceId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partner advance not found');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Reversal reason is required', {
      reason: 'Reversal reason is required'
    });
  }

  const { originalObj, reversalObj } = await withTransaction(async (session) => {
    const original = await PartnerAdvance.findOne({
      _id: advanceId,
      farm_id: actor.farmId
    }).session(session);
    if (!original) {
      throw new AppError(404, 'NOT_FOUND', 'Partner advance not found');
    }
    if (original.status === 'reversed' || original.is_reversal) {
      throw new AppError(409, 'ALREADY_REVERSED', 'This partner advance is already reversed');
    }
    if (original.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot reverse a voided advance');
    }

    const revDate = normalizeUtcTodayDate();
    await assertDateNotPeriodLocked(actor.farmId, revDate, session);

    const reversalDoc = new PartnerAdvance({
      farm_id: original.farm_id,
      partnership_id: original.partnership_id,
      partner_user_id: original.partner_user_id,
      cycle_id: original.cycle_id,
      kind: original.kind,
      amount_paise: -original.amount_paise,
      advance_date: revDate,
      mode: original.mode,
      reference: original.reference,
      note: `Reversal: ${cleanReason}`,
      status: 'posted',
      is_reversal: true,
      reversal_of: original._id,
      created_by: actor.userId
    });

    const originalLedger = await PartnerLedger.find({
      farm_id: actor.farmId,
      ref_type: 'partner_advance',
      ref_id: original._id,
      status: { $ne: 'void' },
      is_reversal: { $ne: true }
    })
      .session(session)
      .lean();

    if (originalLedger.length > 0) {
      const revLines = buildReversalLines(originalLedger, cleanReason, actor.userId).map((l) => ({
        ...l,
        entry_date: revDate
      }));
      const [createdLedger] = await postLedgerLines(
        original.partnership_id.toString(),
        revLines,
        session
      );
      if (createdLedger) reversalDoc.ledger_entry_id = createdLedger._id;
    }

    await reversalDoc.save({ session });
    original.status = 'reversed';
    original.reversed_by_id = reversalDoc._id;
    original.reversed_at = new Date();
    original.reversal_reason = cleanReason;
    await original.save({ session });

    return {
      originalObj: { ...original.toObject(), id: original._id.toString() },
      reversalObj: { ...reversalDoc.toObject(), id: reversalDoc._id.toString() }
    };
  });

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'REVERSE_PARTNER_ADVANCE',
    entity: 'partner_advances',
    entityId: originalObj.id,
    after: {
      original_id: originalObj.id,
      reversal_id: reversalObj.id,
      reason: cleanReason
    },
    source: 'farmer',
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return {
    original: originalObj,
    reversal: reversalObj
  };
}

function normalizeUtcTodayDate(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
