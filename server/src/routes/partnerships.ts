import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import { resolveWriteFarmId, getScope } from '../db/scope.js';
import { authenticate, requireCapability } from '../middleware/auth.js';
import {
  confirmPartnershipSettlement,
  disputePartnershipSettlement,
  getLedger,
  getPartnerMineOverview,
  invitePartnerDevice,
  listFarmPartnersDirectory,
  recordManualLedgerTransaction,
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
  method: z.string().trim().max(40).optional().default('in_app')
});

const disputeSettlementSchema = z.object({
  reason: z.string().trim().min(3, 'Dispute reason must be at least 3 characters').max(500),
  method: z.string().trim().max(40).optional().default('in_app')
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
        local_name: cat.local_name,
        group: cat.group,
        is_labour: cat.is_labour,
        bearer: cat.default_bearer,
        farmer_pct: cat.default_farmer_pct,
        partner_pct: cat.default_partner_pct
      }));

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
  '/:id/settlement/confirm',
  requireCapability('partnership.read'),
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = confirmSettlementSchema.parse(req.body ?? {});
    const data = await confirmPartnershipSettlement(String(req.params.id ?? ''), body, {
      farmId: scope.farmId,
      userId: scope.userId,
      role: scope.role
    });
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

export default router;
