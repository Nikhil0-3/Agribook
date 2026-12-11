import type { Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import { assertPartnerCycleAccess, getAggregateFarmMatch, getScope } from '../db/scope.js';
import { resolveCropYear } from '../utils/cropYear.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { recordAudit } from './auditService.js';
import type { ServiceActor } from './expense.service.js';
import {
  buildReversalLines,
  buildSaleLedgerLines,
  postLedgerLines
} from './ledger.service.js';
import { normalizeStoredPhotoUrl } from './storage.service.js';
import { checkPhiWarningForSale } from './spray.service.js';
import { assertDateNotPeriodLocked } from './periodLock.service.js';

export const ALLOWED_DEDUCTION_TYPES = [
  'transport',
  'commission',
  'hamali',
  'weighing_shortage',
  'market_fee',
  'grading_loss',
  'other'
] as const;

export type DeductionType = (typeof ALLOWED_DEDUCTION_TYPES)[number];

export const deductionInputSchema = z.object({
  type: z.enum(ALLOWED_DEDUCTION_TYPES, {
    message: `Deduction type must be one of: ${ALLOWED_DEDUCTION_TYPES.join(', ')}`
  }),
  amount_paise: z.coerce
    .number()
    .int('Deduction amount must be integer paise')
    .nonnegative('Deduction cannot be negative'),
  note: z.string().optional().default('')
});

export const createSaleInputSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  cycle_id: z.string().trim().min(1, 'Cycle ID is required'),
  plot_id: z.string().trim().nullable().optional(),
  sale_date: z.string().optional(),
  buyer_name: z.string().trim().optional().default(''),
  buyer_type: z.enum(['trader', 'mandi', 'direct', 'export']).optional().default('trader'),
  lot_no: z.string().trim().optional().default(''),
  grade: z.enum(['A', 'B', 'other']).optional().default('A'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero'),
  unit: z.string().trim().min(1).optional().default('kg'),
  rate_paise: z.coerce.number().int('Rate must be integer paise').nonnegative(),
  deductions: z.array(deductionInputSchema).optional().default([]),
  received_by_user_id: z.string().trim().nullable().optional(),
  payment_status: z.enum(['unpaid', 'partial', 'paid']).optional().default('unpaid'),
  receipt_photo_url: z.string().optional().default(''),
  vehicle_no: z.string().trim().optional().default(''),
  status: z.enum(['draft', 'posted']).optional().default('posted')
});

export type CreateSaleServiceInput = z.infer<typeof createSaleInputSchema>;

export const updateSaleInputSchema = createSaleInputSchema.partial();

export const createReceiptInputSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  amount_paise: z.coerce
    .number()
    .int('Receipt amount must be integer paise')
    .positive('Receipt amount must be greater than zero'),
  received_on: z.string().optional(),
  mode: z.enum(['cash', 'upi', 'bank']).optional().default('cash'),
  reference: z.string().trim().optional().default('')
});

export function computeSaleTotals(
  quantity: number,
  ratePaise: number,
  deductions: ReadonlyArray<{ type: string; amount_paise: number; note?: string }>
) {
  const grossPaise = Math.round(quantity * ratePaise);
  const deductionsTotalPaise = deductions.reduce((sum, d) => sum + d.amount_paise, 0);
  const netPaise = grossPaise - deductionsTotalPaise;

  if (netPaise <= 0) {
    const offending = [...deductions].sort((a, b) => b.amount_paise - a.amount_paise)[0];
    const offendingLabel = offending ? offending.type : 'deductions';
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      `Net sale amount must be positive; deduction "${offendingLabel}" reduces net to ${netPaise} paise`,
      {
        deductions: `Offending deduction: ${offendingLabel}`
      }
    );
  }

  return {
    gross_paise: grossPaise,
    deductions_total_paise: deductionsTotalPaise,
    net_paise: netPaise
  };
}

export function convertRateToPerQuintalPaise(
  ratePaise: number,
  unit: string
): { rate_per_quintal_paise: number; convertible: boolean } {
  const normalized = unit.trim().toLowerCase();
  if (normalized === 'kg' || normalized === 'kgs' || normalized === 'kilogram') {
    return { rate_per_quintal_paise: Math.round(ratePaise * 100), convertible: true };
  }
  if (normalized === 'quintal' || normalized === 'qtl') {
    return { rate_per_quintal_paise: Math.round(ratePaise), convertible: true };
  }
  if (normalized === 'tonne' || normalized === 'ton' || normalized === 'mt') {
    return { rate_per_quintal_paise: Math.round(ratePaise / 10), convertible: true };
  }
  return { rate_per_quintal_paise: Math.round(ratePaise), convertible: false };
}

export async function createSaleWithLedger(rawInput: unknown, actor: ServiceActor) {
  const parsed = createSaleInputSchema.parse(rawInput);
  const receiptPhotoUrl = await normalizeStoredPhotoUrl(parsed.receipt_photo_url, {
    kind: 'receipt',
    farmId: actor.farmId,
    requestOrigin: actor.requestOrigin
  });
  const body = { ...parsed, receipt_photo_url: receiptPhotoUrl };

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    if (body.client_uuid) {
      const existing = await Sale.findOne({
        farm_id: actor.farmId,
        client_uuid: body.client_uuid
      })
        .session(session)
        .lean();
      if (existing) {
        await session.commitTransaction();
        return { created: false, sale: { ...existing, id: existing._id.toString() } };
      }
    }

    if (!mongoose.Types.ObjectId.isValid(body.cycle_id)) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }
    const cycle = await CropCycle.findOne({
      _id: body.cycle_id,
      farm_id: actor.farmId
    }).session(session);
    if (!cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
    }
    if (cycle.status === 'settled' || (cycle.status as string) === 'void') {
      throw new AppError(409, 'CYCLE_SETTLED', 'Cannot post sales to a settled or void cycle');
    }

    const totals = computeSaleTotals(body.quantity, body.rate_paise, body.deductions);
    const saleDate = body.sale_date ? parseDateInput(body.sale_date) : new Date();
    await assertDateNotPeriodLocked(actor.farmId, saleDate, session);
    const phiWarning = await checkPhiWarningForSale(
      actor.farmId,
      cycle._id.toString(),
      saleDate
    );
    const farm = await Farm.findById(actor.farmId)
      .select('settings.orchard_year_start_month')
      .session(session)
      .lean();
    const cropYear = resolveCropYear(saleDate, farm?.settings?.orchard_year_start_month ?? 4);
    const receivedByUserId = body.received_by_user_id || actor.userId;

    const sale = new Sale({
      farm_id: actor.farmId,
      ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
      cycle_id: cycle._id,
      plot_id: body.plot_id ?? cycle.plot_id ?? null,
      sale_date: saleDate,
      crop_year: cropYear,
      buyer_name: body.buyer_name,
      buyer_type: body.buyer_type,
      lot_no: body.lot_no,
      grade: body.grade,
      quantity: body.quantity,
      unit: body.unit,
      rate_paise: body.rate_paise,
      gross_paise: totals.gross_paise,
      deductions: body.deductions,
      deductions_total_paise: totals.deductions_total_paise,
      net_paise: totals.net_paise,
      received_by_user_id: receivedByUserId,
      payment_status: body.payment_status,
      receipt_photo_url: body.receipt_photo_url,
      vehicle_no: body.vehicle_no,
      status: body.status
    });
    await sale.save({ session });

    if (cycle.has_partnership) {
      const partnerships = await Partnership.find({
        farm_id: actor.farmId,
        cycle_id: cycle._id,
        status: { $in: ['draft', 'active'] }
      })
        .session(session)
        .lean();

      const narrationLabel = body.buyer_name.trim()
        ? `${cycle.crop_name} sale (${body.buyer_name.trim()})`
        : `${cycle.crop_name} sale`;

      for (const partnership of partnerships) {
        const lines = buildSaleLedgerLines({
          farmId: actor.farmId,
          partnershipId: partnership._id,
          partnerUserId: partnership.partner_user_id.toString(),
          receivedByUserId,
          netPaise: totals.net_paise,
          revenueSharePct: partnership.revenue_share_pct,
          saleId: sale._id,
          saleDate,
          narrationLabel,
          createdBy: actor.userId
        });
        await postLedgerLines(partnership._id.toString(), lines, session);
      }
    }

    await session.commitTransaction();

    const serialized = { ...sale.toObject(), id: sale._id.toString() };
    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'CREATE_SALE',
      entity: 'sales',
      entityId: serialized.id,
      after: serialized,
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return { created: true, sale: serialized, phi_warning: phiWarning };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function voidSaleWithLedger(id: string, reason: string, actor: ServiceActor) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
  }
  if (!reason.trim()) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Void reason is required', {
      reason: 'Void reason is required'
    });
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const sale = await Sale.findOne({ _id: id, farm_id: actor.farmId }).session(session);
    if (!sale) {
      throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
    }
    if (sale.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Sale record is already voided');
    }

    const before = sale.toObject();
    sale.status = 'void';
    sale.void_reason = reason.trim();
    sale.set('voided_by', actor.userId);
    sale.voided_at = new Date();
    await sale.save({ session });

    const originalLines = await PartnerLedger.find({
      farm_id: actor.farmId,
      ref_type: 'sale',
      ref_id: sale._id,
      status: { $ne: 'void' },
      is_reversal: { $ne: true }
    })
      .session(session)
      .lean();

    if (originalLines.length > 0) {
      const byPartnership = new Map<string, typeof originalLines>();
      for (const line of originalLines) {
        const pid = line.partnership_id.toString();
        const bucket = byPartnership.get(pid) ?? [];
        bucket.push(line);
        byPartnership.set(pid, bucket);
      }
      for (const [pid, lines] of byPartnership.entries()) {
        await postLedgerLines(pid, buildReversalLines(lines, reason.trim(), actor.userId), session);
      }
    }

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'VOID_SALE',
      entity: 'sales',
      entityId: sale._id.toString(),
      before,
      after: sale.toObject(),
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return { ...sale.toObject(), id: sale._id.toString() };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function reverseSaleWithLedger(
  id: string,
  reason: string,
  actor: ServiceActor,
  options: { reversal_date?: string } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Reversal reason is required', {
      reason: 'Reversal reason is required'
    });
  }

  const now = new Date();
  const reversalDate = options.reversal_date
    ? parseDateInput(options.reversal_date)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const original = await Sale.findOne({ _id: id, farm_id: actor.farmId }).session(session);
    if (!original) {
      throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
    }
    if (original.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot reverse a voided sale');
    }
    if (original.status === 'reversed' || original.is_reversal || original.reversed_by_id) {
      throw new AppError(409, 'ALREADY_REVERSED', 'Sale record has already been reversed');
    }

    const cycle = await CropCycle.findOne({ _id: original.cycle_id, farm_id: actor.farmId })
      .select('status')
      .session(session)
      .lean();
    if (cycle?.status === 'settled') {
      throw new AppError(409, 'CYCLE_SETTLED', 'Cannot reverse sale on a settled cycle');
    }

    await assertDateNotPeriodLocked(actor.farmId, reversalDate, session);

    const farm = await Farm.findById(actor.farmId)
      .select('settings.orchard_year_start_month')
      .session(session)
      .lean();
    const cropYear = resolveCropYear(reversalDate, farm?.settings?.orchard_year_start_month ?? 4);

    const reversalSale = new Sale({
      farm_id: original.farm_id,
      cycle_id: original.cycle_id,
      plot_id: original.plot_id,
      sale_date: reversalDate,
      crop_year: cropYear,
      buyer_name: original.buyer_name
        ? `Reversal: ${original.buyer_name} (${cleanReason})`
        : `Reversal (${cleanReason})`,
      buyer_type: original.buyer_type,
      lot_no: original.lot_no,
      grade: original.grade,
      quantity: -original.quantity,
      unit: original.unit,
      rate_paise: original.rate_paise,
      gross_paise: -original.gross_paise,
      deductions: [],
      deductions_total_paise: -original.deductions_total_paise,
      net_paise: -original.net_paise,
      received_by_user_id: original.received_by_user_id,
      payment_status: original.payment_status,
      receipt_photo_url: '',
      vehicle_no: original.vehicle_no,
      status: 'posted',
      is_reversal: true,
      reversal_of: original._id,
      reversal_reason: cleanReason
    });
    await reversalSale.save({ session });

    const originalLines = await PartnerLedger.find({
      farm_id: actor.farmId,
      ref_type: 'sale',
      ref_id: original._id,
      status: { $ne: 'void' },
      is_reversal: { $ne: true }
    })
      .session(session)
      .lean();

    if (originalLines.length > 0) {
      const byPartnership = new Map<string, typeof originalLines>();
      for (const line of originalLines) {
        const pid = line.partnership_id.toString();
        const bucket = byPartnership.get(pid) ?? [];
        bucket.push(line);
        byPartnership.set(pid, bucket);
      }
      for (const [pid, lines] of byPartnership.entries()) {
        const revLines = buildReversalLines(lines, cleanReason, actor.userId).map((l) => ({
          ...l,
          entry_date: reversalDate
        }));
        await postLedgerLines(pid, revLines, session);
      }
    }

    const beforeOriginal = original.toObject();
    original.status = 'reversed';
    original.set('reversed_by_id', reversalSale._id);
    original.reversed_at = new Date();
    original.reversal_reason = cleanReason;
    await original.save({ session });

    await session.commitTransaction();

    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'REVERSE_SALE',
      entity: 'sales',
      entityId: original._id.toString(),
      before: beforeOriginal,
      after: {
        original_id: original._id.toString(),
        reversal_id: reversalSale._id.toString(),
        net_paise: reversalSale.net_paise,
        reason: cleanReason
      },
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return {
      original: { ...original.toObject(), id: original._id.toString() },
      reversal: { ...reversalSale.toObject(), id: reversalSale._id.toString() }
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function updateSaleMetadata(id: string, rawPatch: unknown, actor: ServiceActor) {
  const body = updateSaleInputSchema.parse(rawPatch);
  const normalizedReceiptUrl =
    body.receipt_photo_url !== undefined
      ? await normalizeStoredPhotoUrl(body.receipt_photo_url, {
          kind: 'receipt',
          farmId: actor.farmId,
          requestOrigin: actor.requestOrigin
        })
      : undefined;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
  }
  const sale = await Sale.findOne({ _id: id, farm_id: actor.farmId });
  if (!sale) {
    throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
  }
  if (sale.status === 'void') {
    throw new AppError(409, 'ALREADY_VOID', 'Cannot modify a voided sale');
  }
  if (sale.status === 'reversed') {
    throw new AppError(409, 'ALREADY_REVERSED', 'Cannot modify a reversed sale');
  }
  if (sale.status === 'posted') {
    throw new AppError(
      409,
      'POSTED_ENTRY_IMMUTABLE',
      'Posted sales cannot be edited. Create a reversal entry instead.'
    );
  }
  const cycle = await CropCycle.findOne({ _id: sale.cycle_id, farm_id: actor.farmId })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot modify a sale on a settled cycle');
  }

  const before = sale.toObject();
  if (body.buyer_name !== undefined) sale.buyer_name = body.buyer_name;
  if (body.buyer_type !== undefined) sale.buyer_type = body.buyer_type;
  if (body.lot_no !== undefined) sale.lot_no = body.lot_no;
  if (body.grade !== undefined) sale.grade = body.grade;
  if (body.vehicle_no !== undefined) sale.vehicle_no = body.vehicle_no;
  if (normalizedReceiptUrl !== undefined) sale.receipt_photo_url = normalizedReceiptUrl;

  await sale.save();

  await recordAudit({
    farmId: actor.farmId,
    userId: actor.userId,
    action: 'UPDATE_SALE',
    entity: 'sales',
    entityId: sale._id.toString(),
    before,
    after: sale.toObject(),
    source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
    ip: actor.ip,
    userAgent: actor.userAgent
  });

  return { ...sale.toObject(), id: sale._id.toString() };
}

export async function recordSaleReceipt(saleId: string, rawInput: unknown, actor: ServiceActor) {
  const body = createReceiptInputSchema.parse(rawInput);

  if (!mongoose.Types.ObjectId.isValid(saleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    if (body.client_uuid) {
      const existingRec = await Receipt.findOne({
        farm_id: actor.farmId,
        client_uuid: body.client_uuid
      })
        .session(session)
        .lean();
      if (existingRec) {
        const saleDoc = await Sale.findOne({ _id: existingRec.sale_id, farm_id: actor.farmId })
          .session(session)
          .lean();
        if (!saleDoc) {
          throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
        }
        const allRecs = await Receipt.find({
          farm_id: actor.farmId,
          sale_id: existingRec.sale_id,
          status: { $ne: 'void' }
        })
          .session(session)
          .lean();
        const totalRec = allRecs.reduce((s, r) => s + r.amount_paise, 0);
        await session.commitTransaction();
        return {
          created: false,
          receipt: { ...existingRec, id: existingRec._id.toString() },
          sale: { ...saleDoc, id: saleDoc._id.toString() },
          received_paise: totalRec,
          outstanding_paise: Math.max(0, saleDoc.net_paise - totalRec)
        };
      }
    }

    const sale = await Sale.findOne({ _id: saleId, farm_id: actor.farmId }).session(session);
    if (!sale) {
      throw new AppError(404, 'NOT_FOUND', 'Sale record not found');
    }
    if (sale.status === 'void') {
      throw new AppError(409, 'ALREADY_VOID', 'Cannot record receipt on a voided sale');
    }

    const existingReceipts = await Receipt.find({
      farm_id: actor.farmId,
      sale_id: sale._id,
      status: { $ne: 'void' }
    })
      .session(session)
      .lean();

    const receivedSoFar = existingReceipts.reduce((sum, r) => sum + r.amount_paise, 0);
    const outstandingBefore = sale.net_paise - receivedSoFar;

    if (body.amount_paise > outstandingBefore) {
      throw new AppError(
        400,
        'RECEIPT_EXCEEDS_BALANCE',
        `Receipt amount (${body.amount_paise} paise) exceeds outstanding sale balance (${outstandingBefore} paise)`,
        {
          amount_paise: 'Exceeds outstanding sale balance'
        }
      );
    }

    const receivedOn = body.received_on ? parseDateInput(body.received_on) : new Date();
    await assertDateNotPeriodLocked(actor.farmId, receivedOn, session);

    const receipt = new Receipt({
      farm_id: actor.farmId,
      ...(body.client_uuid ? { client_uuid: body.client_uuid } : {}),
      sale_id: sale._id,
      amount_paise: body.amount_paise,
      received_on: receivedOn,
      mode: body.mode,
      reference: body.reference,
      recorded_by: actor.userId,
      status: 'posted'
    });
    await receipt.save({ session });

    const totalReceived = receivedSoFar + body.amount_paise;
    const outstandingAfter = sale.net_paise - totalReceived;
    sale.payment_status = outstandingAfter <= 0 ? 'paid' : 'partial';
    await sale.save({ session });

    await session.commitTransaction();

    const receiptSerialized = { ...receipt.toObject(), id: receipt._id.toString() };
    await recordAudit({
      farmId: actor.farmId,
      userId: actor.userId,
      action: 'CREATE_RECEIPT',
      entity: 'receipts',
      entityId: receiptSerialized.id,
      after: {
        ...receiptSerialized,
        sale_id: sale._id.toString(),
        payment_status: sale.payment_status,
        outstanding_paise: outstandingAfter
      },
      source: actor.source ?? (actor.role === 'partner' ? 'partner' : 'farmer'),
      ip: actor.ip,
      userAgent: actor.userAgent
    });

    return {
      created: true,
      receipt: receiptSerialized,
      sale: { ...sale.toObject(), id: sale._id.toString() },
      received_paise: totalReceived,
      outstanding_paise: Math.max(0, outstandingAfter)
    };
  } catch (err) {
    if (session.inTransaction()) await session.abortTransaction();
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function getReceivables(req: Request) {
  const scope = getScope(req);
  const farmMatch = getAggregateFarmMatch(req);

  const matchFilter: Record<string, unknown> = {
    ...farmMatch,
    status: { $ne: 'void' },
    payment_status: { $ne: 'paid' }
  };
  if (scope.role === 'partner') {
    matchFilter.cycle_id = {
      $in: scope.cycleIds.map((cid) => new mongoose.Types.ObjectId(cid))
    };
  }

  const rows = await Sale.aggregate<{
    _id: mongoose.Types.ObjectId;
    buyer_name: string;
    buyer_type: string;
    sale_date: Date;
    crop_name: string | null;
    net_paise: number;
    received_paise: number;
    payment_status: string;
  }>([
    { $match: matchFilter },
    {
      $lookup: {
        from: 'receipts',
        let: { sid: '$_id', fid: '$farm_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$sale_id', '$$sid'] },
                  { $ne: ['$status', 'void'] }
                ]
              }
            }
          },
          { $group: { _id: null, total: { $sum: '$amount_paise' } } }
        ],
        as: '_rec'
      }
    },
    {
      $lookup: {
        from: 'crop_cycles',
        localField: 'cycle_id',
        foreignField: '_id',
        as: '_cycle'
      }
    },
    {
      $project: {
        _id: 1,
        buyer_name: 1,
        buyer_type: 1,
        sale_date: 1,
        crop_name: { $ifNull: [{ $arrayElemAt: ['$_cycle.crop_name', 0] }, null] },
        net_paise: 1,
        received_paise: { $ifNull: [{ $arrayElemAt: ['$_rec.total', 0] }, 0] },
        payment_status: 1
      }
    }
  ]);

  const nowMs = Date.now();
  const bucketsSummary = {
    bucket_0_15_paise: 0,
    bucket_16_30_paise: 0,
    bucket_31_60_paise: 0,
    bucket_60_plus_paise: 0,
    total_outstanding_paise: 0
  };

  interface BuyerBucket {
    buyer_name: string;
    buyer_type: string;
    outstanding_paise: number;
    oldest_sale_date: Date;
    oldest_age_days: number;
    bucket_0_15_paise: number;
    bucket_16_30_paise: number;
    bucket_31_60_paise: number;
    bucket_60_plus_paise: number;
    sales: Array<{
      id: string;
      sale_date: Date;
      crop_name: string | null;
      net_paise: number;
      received_paise: number;
      outstanding_paise: number;
      age_days: number;
      payment_status: string;
    }>;
  }

  const byBuyer = new Map<string, BuyerBucket>();

  for (const row of rows) {
    const outstanding = row.net_paise - row.received_paise;
    if (outstanding <= 0) continue;

    const ageDays = Math.max(
      0,
      Math.floor((nowMs - new Date(row.sale_date).getTime()) / 86_400_000)
    );
    const buyerKey = (row.buyer_name || 'Walk-in Buyer').trim();
    let bucket = byBuyer.get(buyerKey);
    if (!bucket) {
      bucket = {
        buyer_name: buyerKey,
        buyer_type: row.buyer_type,
        outstanding_paise: 0,
        oldest_sale_date: row.sale_date,
        oldest_age_days: ageDays,
        bucket_0_15_paise: 0,
        bucket_16_30_paise: 0,
        bucket_31_60_paise: 0,
        bucket_60_plus_paise: 0,
        sales: []
      };
      byBuyer.set(buyerKey, bucket);
    }

    bucket.outstanding_paise += outstanding;
    bucketsSummary.total_outstanding_paise += outstanding;

    if (new Date(row.sale_date).getTime() < new Date(bucket.oldest_sale_date).getTime()) {
      bucket.oldest_sale_date = row.sale_date;
      bucket.oldest_age_days = ageDays;
    }

    if (ageDays <= 15) {
      bucket.bucket_0_15_paise += outstanding;
      bucketsSummary.bucket_0_15_paise += outstanding;
    } else if (ageDays <= 30) {
      bucket.bucket_16_30_paise += outstanding;
      bucketsSummary.bucket_16_30_paise += outstanding;
    } else if (ageDays <= 60) {
      bucket.bucket_31_60_paise += outstanding;
      bucketsSummary.bucket_31_60_paise += outstanding;
    } else {
      bucket.bucket_60_plus_paise += outstanding;
      bucketsSummary.bucket_60_plus_paise += outstanding;
    }

    bucket.sales.push({
      id: row._id.toString(),
      sale_date: row.sale_date,
      crop_name: row.crop_name,
      net_paise: row.net_paise,
      received_paise: row.received_paise,
      outstanding_paise: outstanding,
      age_days: ageDays,
      payment_status: row.payment_status
    });
  }

  const buyers = Array.from(byBuyer.values()).sort(
    (a, b) => b.outstanding_paise - a.outstanding_paise
  );

  return {
    summary: bucketsSummary,
    buyers
  };
}

export async function compareCyclePrices(req: Request, cycleId: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }
  assertPartnerCycleAccess(req, cycleId);

  const scope = getScope(req);
  const cycleFilter: Record<string, unknown> = { _id: cycleId };
  if (scope.farmId) cycleFilter.farm_id = scope.farmId;

  const cycle = await CropCycle.findOne(cycleFilter).lean();
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Crop cycle not found');
  }

  const sales = await Sale.find({
    farm_id: cycle.farm_id,
    cycle_id: cycle._id,
    status: { $ne: 'void' }
  })
    .sort({ sale_date: 1 })
    .lean();

  const commodityKey = cycle.crop_name.trim().toLowerCase();
  const cachedMandiPrices = await MandiPrice.find({
    $or: [
      { commodity_key: commodityKey },
      { commodity: new RegExp(`^${cycle.crop_name.trim()}$`, 'i') }
    ]
  })
    .sort({ arrival_date: -1 })
    .lean();

  let weightedQuintalSum = 0;
  let weightedRateTimesQuintal = 0;

  const comparisons = sales.map((sale) => {
    const converted = convertRateToPerQuintalPaise(sale.rate_paise, sale.unit);
    const saleQtyQuintal =
      sale.unit.toLowerCase() === 'kg'
        ? sale.quantity / 100
        : sale.unit.toLowerCase() === 'tonne'
          ? sale.quantity * 10
          : sale.quantity;

    if (converted.convertible && saleQtyQuintal > 0) {
      weightedQuintalSum += saleQtyQuintal;
      weightedRateTimesQuintal += converted.rate_per_quintal_paise * saleQtyQuintal;
    }

    const saleTs = new Date(sale.sale_date).getTime();
    const matchedMandi =
      cachedMandiPrices.find((m) => new Date(m.arrival_date).getTime() <= saleTs) ??
      cachedMandiPrices[0] ??
      null;

    const mandiConverted = matchedMandi
      ? convertRateToPerQuintalPaise(matchedMandi.modal_paise, matchedMandi.unit || 'quintal')
      : null;

    const mandiPerQuintal = mandiConverted?.rate_per_quintal_paise ?? null;
    const difference =
      mandiPerQuintal !== null ? converted.rate_per_quintal_paise - mandiPerQuintal : null;

    return {
      sale_id: sale._id.toString(),
      sale_date: sale.sale_date,
      buyer_name: sale.buyer_name,
      quantity: sale.quantity,
      unit: sale.unit,
      sale_rate_paise: sale.rate_paise,
      farm_rate_per_quintal_paise: converted.rate_per_quintal_paise,
      mandi_modal_per_quintal_paise: mandiPerQuintal,
      difference_per_quintal_paise: difference,
      mandi_market: matchedMandi?.market ?? null,
      mandi_date: matchedMandi?.arrival_date ?? null
    };
  });

  const avgFarmPerQuintal =
    weightedQuintalSum > 0
      ? Math.round(weightedRateTimesQuintal / weightedQuintalSum)
      : sales.length > 0
        ? convertRateToPerQuintalPaise(sales[0]!.rate_paise, sales[0]!.unit)
            .rate_per_quintal_paise
        : 0;

  const latestMandi = cachedMandiPrices[0] ?? null;
  const mandiModalPerQuintal = latestMandi
    ? convertRateToPerQuintalPaise(latestMandi.modal_paise, latestMandi.unit || 'quintal')
        .rate_per_quintal_paise
    : null;

  return {
    cycle_id: cycle._id.toString(),
    crop_name: cycle.crop_name,
    farm_realised_rate_per_quintal_paise: avgFarmPerQuintal,
    mandi_modal_rate_per_quintal_paise: mandiModalPerQuintal,
    difference_per_quintal_paise:
      mandiModalPerQuintal !== null ? avgFarmPerQuintal - mandiModalPerQuintal : null,
    mandi_market: latestMandi?.market ?? null,
    mandi_date: latestMandi?.arrival_date ?? null,
    comparisons
  };
}
