import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import { resolveWriteFarmId, getScope } from '../db/scope.js';
import { authenticate, authorize, requireCapability } from '../middleware/auth.js';
import { webAuthnLimiter } from '../middleware/rateLimit.js';
import { AppError } from '../utils/errors.js';
import {
  createWebAuthnSettlementConfirmationOptions,
  verifyWebAuthnSettlementAssertion
} from '../services/webauthn.service.js';
import {
  confirmPartnershipSettlement,
  disputePartnershipSettlement,
  getLedger,
  getPartnerMineOverview,
  invitePartnerDevice,
  listFarmPartnersDirectory,
  listPartnerAdvances,
  recordManualLedgerTransaction,
  recordPartnerAdvance,
  reversePartnerAdvance,
  setPartnershipOpeningBalance,
  settlePartnership,
  verifyPartnerLedgerChain
} from '../services/ledger.service.js';
import {
  closePartnership,
  getPartnershipById,
  getPartnershipFairness,
  getPartnershipRules,
  updatePartnership,
  updatePartnershipRules
} from '../services/partnership.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const ruleItemSchema = z.object({
  category_id: z.string().trim().min(1, 'Category ID is required'),
  category_name: z.string().optional(),
  farmer_pct: z.coerce.number().min(0).max(100),
  partner_pct: z.coerce.number().min(0).max(100),
  bearer: z.enum(['both', 'farmer', 'partner']).optional()
});

const patchPartnershipSchema = z.object({
  revenue_share_pct: z.coerce.number().min(0).max(100).optional(),
  approval_required: z.boolean().optional()
});

const putRulesSchema = z.object({
  effective_from: z.string().trim().min(1, 'Effective date is required'),
  reason: z.string().trim().min(1, 'Reason is required'),
  rules: z.array(ruleItemSchema).min(1, 'At least one split rule is required')
});

const closePartnershipSchema = z.object({
  settlement_note: z.string().trim().optional()
});

const manualLedgerSchema = z.object({
  type: z.enum(['cash_advance', 'cash_received', 'capital_in', 'adjustment']),
  amount_paise: z.coerce.number().int().positive('Amount must be positive integer paise'),
  entry_date: z.string().trim().min(1, 'Date is required'),
  narration: z.string().trim().optional().default(''),
  direction: z.enum(['debit', 'credit']).optional()
});

const settleSchema = z.object({
  amount_paise: z.coerce.number().int().nonnegative(),
  mode: z.enum(['cash', 'upi', 'bank']).optional().default('cash'),
  date: z.string().trim().min(1, 'Settlement date is required'),
  note: z.string().trim().optional().default(''),
  method: z.string().trim().max(40).optional()
});

const confirmSettlementSchema = z.object({
  webauthn_response: z.record(z.unknown()).optional(),
  method: z.enum(['session', 'webauthn', 'otp']).optional()
});

const disputeSettlementSchema = z.object({
  reason: z.string().trim().min(3, 'Dispute reason must be at least 3 characters').max(500),
  method: z.string().trim().max(40).optional().default('in_app')
});

const openingBalanceSchema = z.object({
  amount_paise: z.coerce.number().int().positive('Amount must be positive integer paise'),
  direction: z.enum(['farmer_owes_partner', 'partner_owes_farmer']),
  entry_date: z.string().trim().min(1, 'Opening balance date is required'),
  note: z.string().trim().min(1, 'Opening balance note is required').max(500)
});

const partnerAdvanceSchema = z.object({
  client_uuid: z.string().trim().min(1).optional(),
  kind: z.enum(['advance', 'repayment']).optional().default('advance'),
  amount_paise: z.coerce.number().int().positive('Amount must be positive integer paise'),
  advance_date: z.string().trim().min(1, 'Advance date is required'),
  mode: z.enum(['cash', 'upi', 'bank']).optional().default('cash'),
  reference: z.string().trim().max(120).optional().default(''),
  note: z.string().trim().max(500).optional().default('')
});

const reverseAdvanceSchema = z.object({
  reason: z.string().trim().min(1, 'Reversal reason is required')
});

router.get(
  '/template',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const rows = await ExpenseCategory.find({
      $or: [{ farm_id: null }, { farm_id: new mongoose.Types.ObjectId(farmId) }],
      is_active: true
    })
      .sort({ sort_order: 1, name: 1 })
      .lean();

    const byName = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = row.name.toLowerCase();
      const existing = byName.get(key);
      if (!existing || row.farm_id !== null) {
        byName.set(key, row);
      }
    }

    const template = Array.from(byName.values())
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((cat) => ({
        category_id: cat._id.toString(),
        category_name: cat.name,
        names: cat.names ?? { en: cat.name, mr: '', hi: '' },
        group: cat.group,
        is_labour: cat.is_labour,
        bearer: cat.default_bearer,
        farmer_pct: cat.default_farmer_pct,
        partner_pct: cat.default_partner_pct
      }));

    res.setHeader('Cache-Control', 'private, max-age=1800');
    ok(res, template);
  })
);

router.get(
  '/mine',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const data = await getPartnerMineOverview(req);
    ok(res, data);
  })
);

router.get(
  '/partners',
  requireCapability('partnership.write'),
  asyncHandler(async (req, res) => {
    const farmId = resolveWriteFarmId(req);
    const data = await listFarmPartnersDirectory(farmId);
    ok(res, data);
  })
);

router.post(
  '/partners/:userId/invite-device',
  requireCapability('partnership.write'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const data = await invitePartnerDevice(
      String(req.params.userId ?? ''),
      farmId,
      scope.userId
    );
    ok(res, data);
  })
);

router.get(
  '/advances',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const partnershipId =
      typeof req.query.partnership_id === 'string' ? req.query.partnership_id : undefined;
    const data = await listPartnerAdvances(farmId, {
      partnershipId,
      ...(scope.role === 'partner' ? { partnerUserId: scope.userId } : {}),
      page: typeof req.query.page === 'string' ? req.query.page : undefined,
      limit: typeof req.query.limit === 'string' ? req.query.limit : undefined
    });
    ok(res, data);
  })
);

router.post(
  '/advances/:advanceId/reverse',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const { reason } = reverseAdvanceSchema.parse(req.body);
    const result = await reversePartnerAdvance(String(req.params.advanceId ?? ''), reason, {
      farmId,
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result, undefined, 201);
  })
);

router.get(
  '/:id',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const data = await getPartnershipById(req, String(req.params.id ?? ''));
    ok(res, data);
  })
);

router.patch(
  '/:id',
  requireCapability('partnership.write'),
  asyncHandler(async (req, res) => {
    const body = patchPartnershipSchema.parse(req.body);
    const data = await updatePartnership(req, String(req.params.id ?? ''), body);
    ok(res, data);
  })
);

router.get(
  '/:id/rules',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const data = await getPartnershipRules(req, String(req.params.id ?? ''));
    ok(res, data);
  })
);

router.put(
  '/:id/rules',
  requireCapability('partnership.write'),
  asyncHandler(async (req, res) => {
    const body = putRulesSchema.parse(req.body);
    const data = await updatePartnershipRules(req, String(req.params.id ?? ''), body);
    ok(res, data);
  })
);

router.get(
  '/:id/fairness',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const data = await getPartnershipFairness(req, String(req.params.id ?? ''));
    ok(res, data);
  })
);

router.post(
  '/:id/close',
  requireCapability('partnership.settle'),
  asyncHandler(async (req, res) => {
    const body = closePartnershipSchema.parse(req.body ?? {});
    const data = await closePartnership(req, String(req.params.id ?? ''), body.settlement_note);
    ok(res, data);
  })
);

router.get(
  '/:id/ledger',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const data = await getLedger(String(req.params.id ?? ''), {
      from,
      to,
      farmId: scope.farmId,
      role: scope.role,
      userId: scope.userId
    });
    ok(res, data);
  })
);

router.post(
  '/:id/ledger',
  requireCapability('partnership.write'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = manualLedgerSchema.parse(req.body);
    const data = await recordManualLedgerTransaction(String(req.params.id ?? ''), body, {
      farmId: scope.farmId,
      userId: scope.userId
    });
    ok(res, data, undefined, 201);
  })
);

router.post(
  '/:id/settle',
  requireCapability('partnership.settle'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = settleSchema.parse(req.body);
    const data = await settlePartnership(
      String(req.params.id ?? ''),
      {
        amountPaise: body.amount_paise,
        mode: body.mode,
        date: body.date,
        note: body.note,
        method: body.method
      },
      {
        farmId: scope.farmId,
        userId: scope.userId
      }
    );
    ok(res, data);
  })
);

router.post(
  '/:id/settlement/confirm/options',
  requireCapability('partnership.read'),
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    if (scope.role !== 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the named partner can confirm this settlement. Owners cannot confirm on the partner\'s behalf.'
      );
    }
    const options = await createWebAuthnSettlementConfirmationOptions(
      String(req.params.id ?? ''),
      scope.userId,
      {
        origin: req.get('origin') ?? undefined,
        host: req.get('host') ?? undefined,
        forwardedHost: req.get('x-forwarded-host') ?? undefined,
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      }
    );
    ok(res, options);
  })
);

router.post(
  '/:id/settlement/confirm',
  requireCapability('partnership.read'),
  webAuthnLimiter,
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    if (scope.role !== 'partner') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the named partner can confirm this settlement. Owners cannot confirm on the partner\'s behalf.'
      );
    }
    const body = confirmSettlementSchema.parse(req.body ?? {});
    if (!body.webauthn_response) {
      await confirmPartnershipSettlement(String(req.params.id ?? ''), { method: 'session' }, {
        farmId: scope.farmId,
        userId: scope.userId,
        role: scope.role
      });
      return;
    }

    const assertion = await verifyWebAuthnSettlementAssertion(
      scope.userId,
      body.webauthn_response as unknown as AuthenticationResponseJSON,
      {
        origin: req.get('origin') ?? undefined,
        host: req.get('host') ?? undefined,
        forwardedHost: req.get('x-forwarded-host') ?? undefined,
        ip: req.ip,
        userAgent: req.get('user-agent') ?? ''
      }
    );

    const data = await confirmPartnershipSettlement(
      String(req.params.id ?? ''),
      { method: assertion.method },
      {
        farmId: scope.farmId,
        userId: scope.userId,
        role: scope.role
      }
    );
    ok(res, data);
  })
);

router.post(
  '/:id/settlement/dispute',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = disputeSettlementSchema.parse(req.body ?? {});
    const data = await disputePartnershipSettlement(String(req.params.id ?? ''), body, {
      farmId: scope.farmId,
      userId: scope.userId,
      role: scope.role
    });
    ok(res, data);
  })
);

router.get(
  '/:id/verify-integrity',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const data = await verifyPartnerLedgerChain(String(req.params.id ?? ''), {
      farmId: scope.farmId,
      role: scope.role,
      userId: scope.userId
    });
    ok(res, data);
  })
);

router.post(
  '/:id/opening-balance',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = openingBalanceSchema.parse(req.body);
    const data = await setPartnershipOpeningBalance(String(req.params.id ?? ''), body, {
      farmId: scope.farmId,
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, data, undefined, 201);
  })
);

router.get(
  '/:id/advances',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const farmId = resolveWriteFarmId(req);
    const data = await listPartnerAdvances(farmId, {
      partnershipId: String(req.params.id ?? ''),
      ...(scope.role === 'partner' ? { partnerUserId: scope.userId } : {}),
      page: typeof req.query.page === 'string' ? req.query.page : undefined,
      limit: typeof req.query.limit === 'string' ? req.query.limit : undefined
    });
    ok(res, data);
  })
);

router.post(
  '/:id/advances',
  authorize('owner'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = partnerAdvanceSchema.parse(req.body);
    const result = await recordPartnerAdvance(String(req.params.id ?? ''), body, {
      farmId: scope.farmId,
      userId: scope.userId,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? ''
    });
    ok(res, result.advance, undefined, result.created ? 201 : 200);
  })
);

export default router;
