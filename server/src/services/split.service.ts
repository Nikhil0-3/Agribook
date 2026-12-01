import ExpenseCategory from '../db/models/ExpenseCategory.js';
import SplitRule from '../db/models/SplitRule.js';
import { AppError } from '../utils/errors.js';

export type SplitBearer = 'both' | 'farmer' | 'partner';

export interface EffectiveSplitRule {
  bearer: SplitBearer;
  farmer_pct: number;
  partner_pct: number;
  effective_from: Date;
}

export interface SplitRuleCandidate {
  partnership_id: { toString(): string } | string;
  category_id: { toString(): string } | string;
  bearer: SplitBearer;
  farmer_pct: number;
  partner_pct: number;
  effective_from: Date;
  effective_to?: Date | null;
}

export interface SplitResult {
  farmerPaise: number;
  partnerPaise: number;
}

/**
 * Pure selector that resolves the effective split rule for a (partnership, category, date)
 * from a preloaded list of candidate rules.
 */
export function selectEffectiveRule(
  rules: readonly SplitRuleCandidate[],
  partnershipId: string,
  categoryId: string,
  date: Date
): EffectiveSplitRule | null {
  const targetTime = date.getTime();
  const matching = rules
    .filter((r) => {
      if (r.partnership_id.toString() !== partnershipId) return false;
      if (r.category_id.toString() !== categoryId) return false;
      if (r.effective_from.getTime() > targetTime) return false;
      if (r.effective_to && r.effective_to.getTime() < targetTime) return false;
      return true;
    })
    .sort((a, b) => b.effective_from.getTime() - a.effective_from.getTime());

  const best = matching[0];
  if (!best) return null;

  return {
    bearer: best.bearer,
    farmer_pct: best.farmer_pct,
    partner_pct: best.partner_pct,
    effective_from: best.effective_from
  };
}

/**
 * Resolves the effective split rule for a (partnership, category) on a given date,
 * falling back to the expense category defaults if no override rule is active.
 */
export async function resolveRule(
  partnershipId: string,
  categoryId: string,
  date: Date
): Promise<EffectiveSplitRule> {
  const rule = await SplitRule.findOne({
    partnership_id: partnershipId,
    category_id: categoryId,
    effective_from: { $lte: date },
    $or: [{ effective_to: null }, { effective_to: { $gte: date } }]
  })
    .sort({ effective_from: -1 })
    .lean();

  if (rule) {
    return {
      bearer: rule.bearer as SplitBearer,
      farmer_pct: rule.farmer_pct,
      partner_pct: rule.partner_pct,
      effective_from: rule.effective_from
    };
  }

  const category = await ExpenseCategory.findById(categoryId).lean();
  if (!category) {
    throw new AppError(404, 'NOT_FOUND', 'Expense category not found');
  }

  return {
    bearer: category.default_bearer as SplitBearer,
    farmer_pct: category.default_farmer_pct,
    partner_pct: category.default_partner_pct,
    effective_from: date
  };
}

/**
 * Splits integer paise between farmer and partner according to the rule.
 * Partner share is rounded down to integer paise; farmer absorbs the remainder.
 */
export function splitAmount(
  amountPaise: number,
  rule: Pick<EffectiveSplitRule, 'farmer_pct' | 'partner_pct'>
): SplitResult {
  if (!Number.isInteger(amountPaise) || amountPaise < 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'amountPaise must be a non-negative integer');
  }
  if (rule.partner_pct < 0 || rule.partner_pct > 100 || rule.farmer_pct < 0 || rule.farmer_pct > 100) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Split percentages must be between 0 and 100');
  }
  if (Math.round((rule.farmer_pct + rule.partner_pct) * 100) !== 10000) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Split percentages must sum to 100');
  }

  const partnerPaise = Math.floor((amountPaise * rule.partner_pct) / 100);
  const farmerPaise = amountPaise - partnerPaise;

  return { farmerPaise, partnerPaise };
}
