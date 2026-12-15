import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import mongoose from 'mongoose';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import SplitRule from '../db/models/SplitRule.js';
import User from '../db/models/User.js';
import { getAggregateFarmMatch, getScope, resolveWriteFarmId, scopedOne } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import { parseDateInput } from '../utils/pagination.js';
import { notify } from './notification.service.js';
import { assertPlanLimit } from './plan.service.js';
import type { SplitBearer } from './split.service.js';

export interface SplitRuleDraftInput {
  category_id: string;
  category_name?: string;
  farmer_pct: number;
  partner_pct: number;
  bearer?: SplitBearer;
}

export interface CreatePartnershipInput {
  partner_user_id?: string;
  new_partner?: {
    name: string;
    phone: string;
    birth_year?: number | null;
  };
  revenue_share_pct: number;
  approval_required?: boolean;
  rules?: SplitRuleDraftInput[];
}

export interface UpdatePartnershipInput {
  revenue_share_pct?: number;
  approval_required?: boolean;
}

export interface UpdateRulesInput {
  effective_from: string;
  reason: string;
  rules: SplitRuleDraftInput[];
}

export interface FairnessActualCategoryRow {
  category_id: string;
  category_name: string;
  names: { en?: string; mr?: string; hi?: string } | null;
  group: string;
  is_labour: boolean;
  total_paise: number;
  farmer_pct: number;
  partner_pct: number;
  partner_share_paise: number;
}

export interface FairnessSummary {
  partnership_id: string;
  cycle_id: string;
  revenue_share_pct: number;
  total_revenue_paise: number;
  total_expense_paise: number;
  total_profit_paise: number;
  partner_revenue_share_paise: number;
  partner_expense_share_paise: number;
  partner_profit_paise: number;
  farmer_profit_paise: number;
  partner_share_of_profit_pct: number;
  has_actuals: boolean;
  category_actuals: FairnessActualCategoryRow[];
}

export interface ExistingRuleInterval {
  _id?: { toString(): string } | string;
  category_id: { toString(): string } | string;
  category_name?: string;
  effective_from: Date;
  effective_to: Date | null;
}

export function deriveBearer(farmerPct: number, partnerPct: number): SplitBearer {
  if (farmerPct === 100 && partnerPct === 0) return 'farmer';
  if (partnerPct === 100 && farmerPct === 0) return 'partner';
  return 'both';
}

export function validateRulePercentages(
  rules: readonly SplitRuleDraftInput[],
  categoryNames?: ReadonlyMap<string, string>
): void {
  for (const rule of rules) {
    const label = rule.category_name ?? categoryNames?.get(rule.category_id) ?? rule.category_id;
    const sum = Math.round((rule.farmer_pct + rule.partner_pct) * 100);
    if (
      !Number.isFinite(rule.farmer_pct) ||
      !Number.isFinite(rule.partner_pct) ||
      rule.farmer_pct < 0 ||
      rule.farmer_pct > 100 ||
      rule.partner_pct < 0 ||
      rule.partner_pct > 100 ||
      sum !== 10000
    ) {
      throw new AppError(
        400,
        'VALIDATION_FAILED',
        `Split percentages for category "${label}" must sum to 100 (got ${rule.farmer_pct} + ${rule.partner_pct})`,
        {
          rules: `Category "${label}" must sum to 100`
        }
      );
    }
  }
}

export function subtractOneDayUtc(date: Date): Date {
  return new Date(date.getTime() - 86_400_000);
}

/**
 * Checks whether inserting a new rule starting at `effectiveFrom` (open-ended)
 * conflicts with an existing rule for the same category. An existing open rule
 * that started strictly before `effectiveFrom` is closed at `effectiveFrom - 1 day`;
 * any rule that already starts on/after `effectiveFrom`, or a closed range covering
 * `effectiveFrom`, is rejected as an overlap.
 */
export function findRuleOverlaps(
  existingRules: readonly ExistingRuleInterval[],
  categoryIds: readonly string[],
  effectiveFrom: Date,
  categoryNames?: ReadonlyMap<string, string>
): { toCloseIds: string[]; effectiveToForClosed: Date } {
  const fromTime = effectiveFrom.getTime();
  const toCloseIds: string[] = [];
  const targetSet = new Set(categoryIds);

  for (const rule of existingRules) {
    const catId = rule.category_id.toString();
    if (!targetSet.has(catId)) continue;

    const label = rule.category_name ?? categoryNames?.get(catId) ?? catId;
    const ruleFrom = new Date(rule.effective_from).getTime();
    const ruleTo = rule.effective_to ? new Date(rule.effective_to).getTime() : null;

    if (ruleFrom >= fromTime) {
      throw new AppError(
        400,
        'RULE_DATE_OVERLAP',
        `Split rule for category "${label}" overlaps an existing rule starting ${new Date(ruleFrom).toISOString().slice(0, 10)}`,
        { effective_from: `Overlaps existing rule for ${label}` }
      );
    }

    if (ruleTo !== null && ruleTo >= fromTime) {
      throw new AppError(
        400,
        'RULE_DATE_OVERLAP',
        `Split rule for category "${label}" overlaps existing closed rule ending ${new Date(ruleTo).toISOString().slice(0, 10)}`,
        { effective_from: `Overlaps existing closed rule for ${label}` }
      );
    }

    if (ruleTo === null && rule._id) {
      toCloseIds.push(rule._id.toString());
    }
  }

  return {
    toCloseIds,
    effectiveToForClosed: subtractOneDayUtc(effectiveFrom)
  };
}

export function computeFairnessNumbers(params: {
  revenueSharePct: number;
  totalRevenuePaise: number;
  categoryTotals: readonly {
    total_paise: number;
    partner_pct: number;
  }[];
}) {
  const totalExpensePaise = params.categoryTotals.reduce((acc, row) => acc + row.total_paise, 0);
  const partnerExpenseSharePaise = params.categoryTotals.reduce(
    (acc, row) => acc + Math.floor((row.total_paise * row.partner_pct) / 100),
    0
  );
  const partnerRevenueSharePaise = Math.floor(
    (params.totalRevenuePaise * params.revenueSharePct) / 100
  );
  const totalProfitPaise = params.totalRevenuePaise - totalExpensePaise;
  const partnerProfitPaise = partnerRevenueSharePaise - partnerExpenseSharePaise;
  const farmerProfitPaise = totalProfitPaise - partnerProfitPaise;
  const partnerShareOfProfitPct =
    totalProfitPaise > 0
      ? Math.round((partnerProfitPaise / totalProfitPaise) * 1000) / 10
      : 0;

  return {
    total_revenue_paise: params.totalRevenuePaise,
    total_expense_paise: totalExpensePaise,
    total_profit_paise: totalProfitPaise,
    partner_revenue_share_paise: partnerRevenueSharePaise,
    partner_expense_share_paise: partnerExpenseSharePaise,
    partner_profit_paise: partnerProfitPaise,
    farmer_profit_paise: farmerProfitPaise,
    partner_share_of_profit_pct: partnerShareOfProfitPct
  };
}

async function loadFarmCategories(farmId: string) {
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
  return Array.from(byName.values()).sort((a, b) => a.sort_order - b.sort_order);
}

async function assertPartnershipAccess(req: Request, partnershipId: string) {
  if (!mongoose.Types.ObjectId.isValid(partnershipId)) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const scope = getScope(req);
  const partnership = await scopedOne(Partnership, req, { _id: partnershipId });
  if (!partnership) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  if (scope.role === 'partner' && partnership.partner_user_id.toString() !== scope.userId) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  return partnership;
}

export async function listCyclePartnerships(req: Request, cycleId: string) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }

  const scope = getScope(req);
  const filter: Record<string, unknown> = { cycle_id: cycleId };
  if (scope.role === 'partner') {
    filter.partner_user_id = scope.userId;
  }

  const rows = await Partnership.find({
    ...filter,
    ...(scope.role === 'superadmin' && !scope.farmId ? {} : { farm_id: scope.farmId })
  })
    .populate('partner_user_id', 'name phone')
    .sort({ created_at: 1 })
    .lean();

  const partnershipIds = rows.map((p) => p._id);
  const ledgerBalanceAgg =
    partnershipIds.length > 0
      ? await PartnerLedger.aggregate<{ _id: mongoose.Types.ObjectId; balance_paise: number }>([
          {
            $match: {
              partnership_id: { $in: partnershipIds },
              status: { $ne: 'void' }
            }
          },
          {
            $group: {
              _id: '$partnership_id',
              balance_paise: { $sum: { $subtract: ['$credit_paise', '$debit_paise'] } }
            }
          }
        ])
      : [];
  const computedBalanceMap = new Map(
    ledgerBalanceAgg.map((b) => [b._id.toString(), b.balance_paise ?? 0])
  );

  return rows.map((p) => {
    const partnerObj = p.partner_user_id as unknown as {
      _id?: { toString(): string };
      name?: string;
      phone?: string;
    } | null;
    const pid = p._id.toString();
    return {
      id: pid,
      farm_id: p.farm_id.toString(),
      cycle_id: p.cycle_id.toString(),
      partner_user_id: partnerObj?._id?.toString() ?? String(p.partner_user_id),
      partner_name: p.partner_name,
      partner_phone: partnerObj?.phone ?? '',
      revenue_share_pct: p.revenue_share_pct,
      start_date: p.start_date,
      end_date: p.end_date,
      status: p.status,
      approval_required: p.approval_required,
      settled_at: p.settled_at,
      settled_paise: p.settled_paise,
      settlement_note: p.settlement_note,
      settlement_status: p.settlement_status ?? '',
      settlement_proposed_at: p.settlement_proposed_at ?? null,
      balance_paise: computedBalanceMap.get(pid) ?? 0,
      opening_balance_set: Boolean(p.opening_balance_set),
      opening_balance_paise: p.opening_balance_paise ?? 0,
      opening_balance_note: p.opening_balance_note ?? '',
      settlements: p.settlements ?? []
    };
  });
}

export async function createPartnership(
  req: Request,
  cycleId: string,
  input: CreatePartnershipInput
) {
  if (!mongoose.Types.ObjectId.isValid(cycleId)) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  const scope = getScope(req);
  const farmId = resolveWriteFarmId(req);

  const cycle = await scopedOne(CropCycle, req, { _id: cycleId });
  if (!cycle) {
    throw new AppError(404, 'NOT_FOUND', 'Cycle not found');
  }
  if (cycle.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot add partners to a settled cycle');
  }

  const existingPartnerships = await Partnership.find({
    farm_id: farmId,
    cycle_id: cycle._id,
    status: { $ne: 'closed' }
  }).lean();

  const existingShareSum = existingPartnerships.reduce(
    (sum, p) => sum + Number(p.revenue_share_pct || 0),
    0
  );
  if (existingShareSum + input.revenue_share_pct > 100) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      `Total revenue share across partners on this cycle cannot exceed 100% (currently ${existingShareSum}%, tried adding ${input.revenue_share_pct}%)`,
      { revenue_share_pct: 'Total revenue shares on cycle cannot exceed 100%' }
    );
  }

  const categories = await loadFarmCategories(farmId);
  const catById = new Map(categories.map((c) => [c._id.toString(), c]));
  const catNameById = new Map(categories.map((c) => [c._id.toString(), c.name]));

  if (input.rules && input.rules.length > 0) {
    validateRulePercentages(input.rules, catNameById);
  }

  let partnerUserId: string;
  let partnerName: string;
  let partnerPhone: string;
  let generatedInvite: {
    code: string;
    expires_at: string;
    partner_name: string;
    partner_phone: string;
  } | null = null;

  if (input.partner_user_id) {
    if (!mongoose.Types.ObjectId.isValid(input.partner_user_id)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Invalid partner user ID', {
        partner_user_id: 'Invalid partner user ID'
      });
    }
    const existingUser = await User.findOne({
      _id: input.partner_user_id,
      farm_id: farmId,
      role: 'partner',
      is_active: true
    }).lean();
    if (!existingUser) {
      throw new AppError(404, 'NOT_FOUND', 'Partner user not found on this farm');
    }
    partnerUserId = existingUser._id.toString();
    partnerName = existingUser.name;
    partnerPhone = existingUser.phone;
  } else if (input.new_partner) {
    const duplicatePhone = await User.findOne({
      farm_id: farmId,
      phone: input.new_partner.phone
    }).lean();
    if (duplicatePhone) {
      throw new AppError(
        409,
        'DUPLICATE_PHONE',
        `A user with phone ${input.new_partner.phone} already exists on this farm`,
        { phone: 'Phone number already registered on this farm' }
      );
    }

    await assertPlanLimit({ farmId, limitName: 'users' });

    // Hostile-owner rule: Partner accounts are created with a one-time invite code, not an owner-set PIN.
    const inviteCode = String(crypto.randomInt(100000, 1000000));
    const inviteCodeHash = await bcrypt.hash(inviteCode, 10);
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const createdUser = await User.create({
      farm_id: farmId,
      name: input.new_partner.name,
      phone: input.new_partner.phone,
      role: 'partner',
      pin_hash: '',
      invite_code_hash: inviteCodeHash,
      invite_expires_at: inviteExpiresAt,
      birth_year: input.new_partner.birth_year ?? null,
      language: 'en',
      is_active: true,
      created_by: scope.userId
    });
    partnerUserId = createdUser._id.toString();
    partnerName = createdUser.name;
    partnerPhone = createdUser.phone;
    generatedInvite = {
      code: inviteCode,
      expires_at: inviteExpiresAt.toISOString(),
      partner_name: createdUser.name,
      partner_phone: createdUser.phone
    };
  } else {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'Either partner_user_id or new_partner details are required'
    );
  }

  const alreadyOnCycle = await Partnership.findOne({
    cycle_id: cycle._id,
    partner_user_id: partnerUserId
  }).lean();
  if (alreadyOnCycle) {
    throw new AppError(409, 'DUPLICATE_PARTNERSHIP', 'This partner is already added to the cycle');
  }

  const partnership = await Partnership.create({
    farm_id: farmId,
    cycle_id: cycle._id,
    partner_user_id: partnerUserId,
    partner_name: partnerName,
    revenue_share_pct: input.revenue_share_pct,
    start_date: cycle.planting_date,
    status: 'active',
    approval_required: input.approval_required ?? true
  });

  if (!cycle.has_partnership) {
    cycle.has_partnership = true;
    await cycle.save();
  }

  const overrideByCategory = new Map(
    (input.rules ?? []).map((r) => [r.category_id, r])
  );

  const effectiveFrom = cycle.planting_date;
  const rulesToInsert = categories.map((cat) => {
    const cid = cat._id.toString();
    const override = overrideByCategory.get(cid);
    const farmerPct = override ? override.farmer_pct : cat.default_farmer_pct;
    const partnerPct = override ? override.partner_pct : cat.default_partner_pct;
    const bearer = override?.bearer ?? deriveBearer(farmerPct, partnerPct);

    return {
      farm_id: new mongoose.Types.ObjectId(farmId),
      partnership_id: partnership._id,
      category_id: cat._id,
      bearer,
      farmer_pct: farmerPct,
      partner_pct: partnerPct,
      effective_from: effectiveFrom,
      effective_to: null,
      version: 1,
      previous_rule_id: null,
      reason: 'Initial partnership template',
      created_by: new mongoose.Types.ObjectId(scope.userId)
    };
  });

  // Include any explicit rule IDs that were validated even if custom farm category
  for (const extra of input.rules ?? []) {
    if (!catById.has(extra.category_id) && mongoose.Types.ObjectId.isValid(extra.category_id)) {
      rulesToInsert.push({
        farm_id: new mongoose.Types.ObjectId(farmId),
        partnership_id: partnership._id,
        category_id: new mongoose.Types.ObjectId(extra.category_id),
        bearer: extra.bearer ?? deriveBearer(extra.farmer_pct, extra.partner_pct),
        farmer_pct: extra.farmer_pct,
        partner_pct: extra.partner_pct,
        effective_from: effectiveFrom,
        effective_to: null,
        version: 1,
        previous_rule_id: null,
        reason: 'Initial partnership template',
        created_by: new mongoose.Types.ObjectId(scope.userId)
      });
    }
  }

  const insertedRules = await SplitRule.insertMany(rulesToInsert);

  return {
    id: partnership._id.toString(),
    farm_id: partnership.farm_id.toString(),
    cycle_id: partnership.cycle_id.toString(),
    partner_user_id: partnerUserId,
    partner_name: partnerName,
    partner_phone: partnerPhone,
    revenue_share_pct: partnership.revenue_share_pct,
    start_date: partnership.start_date,
    end_date: partnership.end_date,
    status: partnership.status,
    approval_required: partnership.approval_required,
    ...(generatedInvite ? { invite: generatedInvite } : {}),
    rules: insertedRules.map((r) => ({
      id: r._id?.toString() ?? '',
      category_id: r.category_id.toString(),
      category_name: catNameById.get(r.category_id.toString()) ?? '',
      bearer: r.bearer,
      farmer_pct: r.farmer_pct,
      partner_pct: r.partner_pct,
      effective_from: r.effective_from,
      effective_to: r.effective_to,
      version: r.version ?? 1
    }))
  };
}

export async function getPartnershipById(req: Request, partnershipId: string) {
  const partnership = await assertPartnershipAccess(req, partnershipId);
  const [partnerUser, cycleExpenseCount, rules, ledgerBalanceAgg] = await Promise.all([
    User.findById(partnership.partner_user_id).select('name phone').lean(),
    Expense.countDocuments({
      farm_id: partnership.farm_id,
      cycle_id: partnership.cycle_id,
      status: { $ne: 'void' }
    }),
    getPartnershipRules(req, partnershipId),
    PartnerLedger.aggregate<{ _id: mongoose.Types.ObjectId; balance_paise: number }>([
      {
        $match: {
          farm_id: partnership.farm_id,
          partnership_id: partnership._id,
          status: { $ne: 'void' }
        }
      },
      {
        $group: {
          _id: '$partnership_id',
          balance_paise: { $sum: { $subtract: ['$credit_paise', '$debit_paise'] } }
        }
      }
    ])
  ]);
  const computedBalancePaise = ledgerBalanceAgg[0]?.balance_paise ?? 0;

  return {
    id: partnership._id.toString(),
    farm_id: partnership.farm_id.toString(),
    cycle_id: partnership.cycle_id.toString(),
    partner_user_id: partnership.partner_user_id.toString(),
    partner_name: partnership.partner_name,
    partner_phone: partnerUser?.phone ?? '',
    revenue_share_pct: partnership.revenue_share_pct,
    start_date: partnership.start_date,
    end_date: partnership.end_date,
    status: partnership.status,
    approval_required: partnership.approval_required,
    settled_at: partnership.settled_at,
    settled_paise: partnership.settled_paise,
    settlement_note: partnership.settlement_note,
    settlement_status: partnership.settlement_status ?? '',
    settlement_proposed_at: partnership.settlement_proposed_at ?? null,
    balance_paise: computedBalancePaise,
    opening_balance_set: Boolean(partnership.opening_balance_set),
    opening_balance_paise: partnership.opening_balance_paise ?? 0,
    opening_balance_note: partnership.opening_balance_note ?? '',
    settlements: partnership.settlements ?? [],
    cycle_expense_count: cycleExpenseCount,
    rules: rules.active_rules
  };
}

export async function updatePartnership(
  req: Request,
  partnershipId: string,
  input: UpdatePartnershipInput
) {
  const partnership = await assertPartnershipAccess(req, partnershipId);
  if (partnership.status === 'closed') {
    throw new AppError(409, 'PARTNERSHIP_CLOSED', 'Closed partnership cannot be modified');
  }

  const cycle = await CropCycle.findOne({ _id: partnership.cycle_id, farm_id: partnership.farm_id })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Settled cycle partnership is read-only');
  }

  if (input.revenue_share_pct !== undefined) {
    const others = await Partnership.find({
      farm_id: partnership.farm_id,
      cycle_id: partnership.cycle_id,
      _id: { $ne: partnership._id },
      status: { $ne: 'closed' }
    }).lean();
    const otherSum = others.reduce((acc, p) => acc + Number(p.revenue_share_pct || 0), 0);
    if (otherSum + input.revenue_share_pct > 100) {
      throw new AppError(
        400,
        'VALIDATION_FAILED',
        `Total revenue share across partners on this cycle cannot exceed 100% (other partners hold ${otherSum}%)`,
        { revenue_share_pct: 'Total revenue shares on cycle cannot exceed 100%' }
      );
    }
    partnership.revenue_share_pct = input.revenue_share_pct;
  }

  if (input.approval_required !== undefined) {
    partnership.approval_required = input.approval_required;
  }

  await partnership.save();
  return {
    id: partnership._id.toString(),
    cycle_id: partnership.cycle_id.toString(),
    revenue_share_pct: partnership.revenue_share_pct,
    approval_required: partnership.approval_required,
    status: partnership.status
  };
}

export async function getPartnershipRules(req: Request, partnershipId: string) {
  const partnership = await assertPartnershipAccess(req, partnershipId);

  const [rules, categories] = await Promise.all([
    SplitRule.find({
      farm_id: partnership.farm_id,
      partnership_id: partnership._id
    })
      .sort({ effective_from: -1, version: -1, created_at: -1 })
      .lean(),
    loadFarmCategories(partnership.farm_id.toString())
  ]);

  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));
  const serialized = rules.map((r) => {
    const cat = catMap.get(r.category_id.toString());
    return {
      id: r._id.toString(),
      partnership_id: r.partnership_id.toString(),
      category_id: r.category_id.toString(),
      category_name: cat?.name ?? 'Category',
      names: cat?.names ?? { en: cat?.name ?? 'Category', mr: '', hi: '' },
      group: cat?.group ?? 'other',
      is_labour: cat?.is_labour ?? false,
      sort_order: cat?.sort_order ?? 999,
      bearer: r.bearer,
      farmer_pct: r.farmer_pct,
      partner_pct: r.partner_pct,
      effective_from: r.effective_from,
      effective_to: r.effective_to,
      version: r.version ?? 1,
      previous_rule_id: r.previous_rule_id ? r.previous_rule_id.toString() : null,
      reason: r.reason
    };
  });

  const activeMap = new Map<string, (typeof serialized)[number]>();
  for (const r of serialized) {
    if (r.effective_to === null && !activeMap.has(r.category_id)) {
      activeMap.set(r.category_id, r);
    }
  }
  const activeRules = Array.from(activeMap.values()).sort((a, b) => a.sort_order - b.sort_order);

  return {
    partnership_id: partnership._id.toString(),
    active_rules: activeRules,
    history: serialized
  };
}

export async function updatePartnershipRules(
  req: Request,
  partnershipId: string,
  input: UpdateRulesInput
) {
  const scope = getScope(req);
  const partnership = await assertPartnershipAccess(req, partnershipId);
  if (partnership.status === 'closed') {
    throw new AppError(409, 'PARTNERSHIP_CLOSED', 'Cannot update rules on a closed partnership');
  }

  const cycle = await CropCycle.findOne({ _id: partnership.cycle_id, farm_id: partnership.farm_id })
    .select('status')
    .lean();
  if (cycle?.status === 'settled') {
    throw new AppError(409, 'CYCLE_SETTLED', 'Cannot update rules on a settled cycle');
  }

  const effectiveFrom = parseDateInput(input.effective_from);
  const categories = await loadFarmCategories(partnership.farm_id.toString());
  const catNameMap = new Map(categories.map((c) => [c._id.toString(), c.name]));

  validateRulePercentages(input.rules, catNameMap);

  const existingRules = await SplitRule.find({
    farm_id: partnership.farm_id,
    partnership_id: partnership._id
  }).lean();

  const existingWithNames: ExistingRuleInterval[] = existingRules.map((r) => ({
    _id: r._id,
    category_id: r.category_id,
    category_name: catNameMap.get(r.category_id.toString()) ?? r.category_id.toString(),
    effective_from: r.effective_from,
    effective_to: r.effective_to ?? null
  }));

  const { toCloseIds, effectiveToForClosed } = findRuleOverlaps(
    existingWithNames,
    input.rules.map((r) => r.category_id),
    effectiveFrom,
    catNameMap
  );

  if (toCloseIds.length > 0) {
    await SplitRule.updateMany(
      { _id: { $in: toCloseIds.map((id) => new mongoose.Types.ObjectId(id)) } },
      { $set: { effective_to: effectiveToForClosed } }
    );
  }

  const latestByCat = new Map<string, { id: mongoose.Types.ObjectId; version: number }>();
  for (const er of existingRules) {
    const cid = er.category_id.toString();
    const ver = er.version ?? 1;
    const prev = latestByCat.get(cid);
    if (!prev || ver > prev.version) {
      latestByCat.set(cid, { id: er._id, version: ver });
    }
  }

  const docsToInsert = input.rules.map((rule) => {
    const prev = latestByCat.get(rule.category_id);
    return {
      farm_id: partnership.farm_id,
      partnership_id: partnership._id,
      category_id: new mongoose.Types.ObjectId(rule.category_id),
      bearer: rule.bearer ?? deriveBearer(rule.farmer_pct, rule.partner_pct),
      farmer_pct: rule.farmer_pct,
      partner_pct: rule.partner_pct,
      effective_from: effectiveFrom,
      effective_to: null,
      version: (prev?.version ?? 0) + 1,
      previous_rule_id: prev?.id ?? null,
      reason: input.reason.trim(),
      created_by: new mongoose.Types.ObjectId(scope.userId)
    };
  });

  await SplitRule.insertMany(docsToInsert);

  const affectedExpensesCount = await Expense.countDocuments({
    farm_id: partnership.farm_id,
    cycle_id: partnership.cycle_id,
    status: { $ne: 'void' },
    expense_date: { $gte: effectiveFrom }
  });

  const updated = await getPartnershipRules(req, partnershipId);
  return {
    ...updated,
    affected_expenses_count: affectedExpensesCount
  };
}

export async function closePartnership(
  req: Request,
  partnershipId: string,
  note?: string
) {
  const partnership = await assertPartnershipAccess(req, partnershipId);
  if (partnership.status === 'closed') {
    throw new AppError(409, 'ALREADY_CLOSED', 'Partnership is already closed');
  }

  partnership.status = 'closed';
  partnership.end_date = new Date();
  if (note) {
    partnership.settlement_note = note;
  }
  await partnership.save();

  await notify(partnership.partner_user_id.toString(), {
    farmId: partnership.farm_id.toString(),
    type: 'settlement_ready',
    title: 'Settlement ready to sign',
    body: 'Partnership closed and statement is ready for your review.',
    link: `/statements/partner/${partnership._id.toString()}`
  });

  return {
    id: partnership._id.toString(),
    status: partnership.status,
    end_date: partnership.end_date,
    settlement_note: partnership.settlement_note
  };
}

interface AggregatedFairnessDoc {
  _id: mongoose.Types.ObjectId;
  cycle_id: mongoose.Types.ObjectId;
  revenue_share_pct: number;
  total_revenue_paise: number;
  category_actuals: FairnessActualCategoryRow[];
}

export async function getPartnershipFairness(
  req: Request,
  partnershipId: string
): Promise<FairnessSummary> {
  await assertPartnershipAccess(req, partnershipId);

  const farmMatch = getAggregateFarmMatch(req);
  const [doc] = await Partnership.aggregate<AggregatedFairnessDoc>([
    {
      $match: {
        ...farmMatch,
        _id: new mongoose.Types.ObjectId(partnershipId)
      }
    },
    {
      $lookup: {
        from: 'sales',
        let: { cid: '$cycle_id', fid: '$farm_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$cycle_id', '$$cid'] },
                  { $ne: ['$status', 'void'] }
                ]
              }
            }
          },
          { $group: { _id: null, total: { $sum: '$net_paise' } } }
        ],
        as: '_sales'
      }
    },
    {
      $lookup: {
        from: 'expenses',
        let: { cid: '$cycle_id', fid: '$farm_id', pid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$farm_id', '$$fid'] },
                  { $eq: ['$cycle_id', '$$cid'] },
                  { $ne: ['$status', 'void'] }
                ]
              }
            }
          },
          {
            $group: {
              _id: '$category_id',
              total_paise: { $sum: '$amount_paise' }
            }
          },
          {
            $lookup: {
              from: 'split_rules',
              let: { catId: '$_id', pid: '$$pid' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$partnership_id', '$$pid'] },
                        { $eq: ['$category_id', '$$catId'] },
                        { $eq: ['$effective_to', null] }
                      ]
                    }
                  }
                },
                { $sort: { effective_from: -1 } },
                { $limit: 1 }
              ],
              as: '_rule'
            }
          },
          {
            $lookup: {
              from: 'expense_categories',
              localField: '_id',
              foreignField: '_id',
              as: '_cat'
            }
          },
          {
            $project: {
              _id: 0,
              category_id: { $toString: '$_id' },
              category_name: { $ifNull: [{ $arrayElemAt: ['$_cat.name', 0] }, 'Other'] },
              names: { $ifNull: [{ $arrayElemAt: ['$_cat.names', 0] }, null] },
              group: { $ifNull: [{ $arrayElemAt: ['$_cat.group', 0] }, 'other'] },
              is_labour: { $ifNull: [{ $arrayElemAt: ['$_cat.is_labour', 0] }, false] },
              total_paise: 1,
              farmer_pct: {
                $ifNull: [
                  { $arrayElemAt: ['$_rule.farmer_pct', 0] },
                  { $ifNull: [{ $arrayElemAt: ['$_cat.default_farmer_pct', 0] }, 50] }
                ]
              },
              partner_pct: {
                $ifNull: [
                  { $arrayElemAt: ['$_rule.partner_pct', 0] },
                  { $ifNull: [{ $arrayElemAt: ['$_cat.default_partner_pct', 0] }, 50] }
                ]
              },
              partner_share_paise: {
                $floor: {
                  $divide: [
                    {
                      $multiply: [
                        '$total_paise',
                        {
                          $ifNull: [
                            { $arrayElemAt: ['$_rule.partner_pct', 0] },
                            { $ifNull: [{ $arrayElemAt: ['$_cat.default_partner_pct', 0] }, 50] }
                          ]
                        }
                      ]
                    },
                    100
                  ]
                }
              }
            }
          }
        ],
        as: 'category_actuals'
      }
    },
    {
      $project: {
        _id: 1,
        cycle_id: 1,
        revenue_share_pct: 1,
        total_revenue_paise: { $ifNull: [{ $arrayElemAt: ['$_sales.total', 0] }, 0] },
        category_actuals: 1
      }
    }
  ]);

  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Partnership not found');
  }

  const computed = computeFairnessNumbers({
    revenueSharePct: doc.revenue_share_pct,
    totalRevenuePaise: doc.total_revenue_paise,
    categoryTotals: doc.category_actuals
  });

  return {
    partnership_id: doc._id.toString(),
    cycle_id: doc.cycle_id.toString(),
    revenue_share_pct: doc.revenue_share_pct,
    ...computed,
    has_actuals: doc.total_revenue_paise > 0 || computed.total_expense_paise > 0,
    category_actuals: doc.category_actuals
  };
}
