import ExpenseCategory from '../db/models/ExpenseCategory.js';
import SplitRule from '../db/models/SplitRule.js';
import { AppError } from '../utils/errors.js';

export type SplitBearer = 'both' | 'farmer' | 'partner';

export interface EffectiveSplitRule {
  rule_id?: string | null;
  version?: number;
  bearer: SplitBearer;
  farmer_pct: number;
  partner_pct: number;
  effective_from: Date;
}

export interface SplitRuleCandidate {
  _id?: { toString(): string } | string;
  version?: number;
  partnership_id: { toString(): string } | string;
  category_id: { toString(): string } | string;
  bearer: SplitBearer;
  farmer_pct: number;
  partner_pct: number;
  effective_from: Date;
  effective_to?: Date | null;
}

export type AreaUnit = 'guntha' | 'acre' | 'hectare';

export interface AreaAllocationInput {
  cycle_id: string;
  plot_id?: string | null;
  plot_name: string;
  crop_name?: string;
  area: number;
  area_unit: AreaUnit;
}

export interface AreaAllocationShare {
  cycle_id: string;
  plot_id: string | null;
  plot_name: string;
  crop_name: string;
  area: number;
  area_unit: AreaUnit;
  normalized_acres: number;
  share_pct: number;
  amount_paise: number;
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
    .sort((a, b) => b.effective_from.getTime() - a.effective_from.getTime() || (b.version ?? 1) - (a.version ?? 1));

  const best = matching[0];
  if (!best) return null;

  return {
    rule_id: best._id ? best._id.toString() : null,
    version: best.version ?? 1,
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
    .sort({ effective_from: -1, version: -1 })
    .lean();

  if (rule) {
    return {
      rule_id: rule._id.toString(),
      version: rule.version ?? 1,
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
    rule_id: null,
    version: 0,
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

/**
 * Converts a plot area into normalized acres (1 acre = 40 gunthas; 1 hectare = 2.47105381 acres).
 */
export function convertAreaToAcres(area: number, unit: AreaUnit): number {
  if (!Number.isFinite(area) || area <= 0) return 0;
  if (unit === 'acre') return area;
  if (unit === 'guntha') return area / 40;
  return area * 2.47105381;
}

/**
 * Allocates an integer paise cost proportionally across plots/cycles by normalized area
 * using largest-remainder integer rounding so parts always sum exactly to totalPaise.
 */
export function allocateAmountByArea(
  totalPaise: number,
  items: readonly AreaAllocationInput[]
): AreaAllocationShare[] {
  if (!Number.isInteger(totalPaise) || totalPaise <= 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Amount must be a positive integer in paise');
  }
  if (items.length === 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Select at least one plot/cycle to allocate cost');
  }

  const weighted = items.map((item, idx) => {
    const acres = convertAreaToAcres(item.area, item.area_unit);
    return {
      idx,
      item,
      acres
    };
  });

  const totalAcres = weighted.reduce((sum, w) => sum + w.acres, 0);
  if (totalAcres <= 0) {
    throw new AppError(
      400,
      'VALIDATION_FAILED',
      'Selected plots must have positive area greater than zero',
      { cycles: 'Plot area must be greater than zero' }
    );
  }

  const provisional = weighted.map((w) => {
    const exact = (totalPaise * w.acres) / totalAcres;
    const floored = Math.floor(exact);
    return {
      ...w,
      floored,
      fraction: exact - floored
    };
  });

  let allocatedSum = provisional.reduce((sum, p) => sum + p.floored, 0);
  const remainingPaise = totalPaise - allocatedSum;

  if (remainingPaise > 0) {
    const order = [...provisional].sort(
      (a, b) => b.fraction - a.fraction || a.idx - b.idx
    );
    for (let i = 0; i < remainingPaise; i += 1) {
      const target = order[i % order.length];
      if (target) {
        target.floored += 1;
        allocatedSum += 1;
      }
    }
  }

  return provisional.map((p) => {
    const sharePct = Math.round(((p.acres / totalAcres) * 100) * 100) / 100;
    return {
      cycle_id: p.item.cycle_id,
      plot_id: p.item.plot_id ?? null,
      plot_name: p.item.plot_name,
      crop_name: p.item.crop_name ?? '',
      area: p.item.area,
      area_unit: p.item.area_unit,
      normalized_acres: Math.round(p.acres * 10000) / 10000,
      share_pct: sharePct,
      amount_paise: p.floored
    };
  });
}
