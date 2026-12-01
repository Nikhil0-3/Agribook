export interface FairnessRuleRow {
  category_id?: string;
  category_name: string;
  group: string;
  is_labour?: boolean;
  farmer_pct: number;
  partner_pct: number;
}

export interface FairnessActualRow {
  category_id: string;
  category_name: string;
  group: string;
  is_labour: boolean;
  total_paise: number;
  partner_pct: number;
}

export interface ComputedFairnessPreview {
  partnerProfitPct: number;
  farmerProfitPct: number;
  isEqual: boolean;
  showAmberNote: boolean;
  reasonCodes: Array<
    | 'labour_on_partner'
    | 'labour_on_farmer'
    | 'land_on_farmer'
    | 'revenue_share_low'
    | 'revenue_share_high'
    | 'custom_rules'
  >;
  usingReferenceExample: boolean;
}

// Section 6.3 baseline crop example (Rs 1,60,000 revenue, Rs 40,000 shared, Rs 14,000 labour, Rs 6,000 land/pump)
const SECTION_63_REVENUE_PAISE = 16_000_000;
const SECTION_63_SHARED_PAISE = 4_000_000;
const SECTION_63_LABOUR_PAISE = 1_400_000;
const SECTION_63_LAND_PUMP_PAISE = 600_000;

export function isLandOrPumpRule(rule: Pick<FairnessRuleRow, 'category_name' | 'group'>): boolean {
  if (rule.group === 'land') return true;
  return /pump|asset|rent|tax/i.test(rule.category_name);
}

export function isLabourRule(rule: Pick<FairnessRuleRow, 'category_name' | 'group' | 'is_labour'>): boolean {
  return Boolean(rule.is_labour || rule.group === 'labour');
}

export function averagePartnerPct(rules: readonly FairnessRuleRow[], fallback: number): number {
  if (rules.length === 0) return fallback;
  const total = rules.reduce((sum, r) => sum + Number(r.partner_pct || 0), 0);
  return total / rules.length;
}

export function computeFairnessPreview(params: {
  revenueSharePct: number;
  rules: readonly FairnessRuleRow[];
  actualRevenuePaise?: number;
  actualCategories?: readonly FairnessActualRow[];
}): ComputedFairnessPreview {
  const { revenueSharePct, rules, actualRevenuePaise = 0, actualCategories = [] } = params;
  const hasActuals = actualRevenuePaise > 0 || actualCategories.some((c) => c.total_paise > 0);

  let partnerProfitPct = 50;

  if (hasActuals && actualRevenuePaise > 0) {
    const ruleByCatId = new Map(
      rules.filter((r) => r.category_id).map((r) => [r.category_id!, r.partner_pct])
    );
    const totalExpense = actualCategories.reduce((sum, c) => sum + c.total_paise, 0);
    const partnerExpense = actualCategories.reduce((sum, c) => {
      const pct = ruleByCatId.get(c.category_id) ?? c.partner_pct;
      return sum + Math.floor((c.total_paise * pct) / 100);
    }, 0);
    const totalProfit = actualRevenuePaise - totalExpense;
    const partnerRev = Math.floor((actualRevenuePaise * revenueSharePct) / 100);
    const partnerProfit = partnerRev - partnerExpense;
    partnerProfitPct = totalProfit > 0 ? Math.round((partnerProfit / totalProfit) * 100) : 0;
  } else {
    const labourRules = rules.filter(isLabourRule);
    const landPumpRules = rules.filter(isLandOrPumpRule);
    const sharedRules = rules.filter((r) => !isLabourRule(r) && !isLandOrPumpRule(r));

    const labourPartnerPct = averagePartnerPct(labourRules, 100);
    const landPumpPartnerPct = averagePartnerPct(landPumpRules, 0);
    const sharedPartnerPct = averagePartnerPct(sharedRules, 50);

    const totalExpense = SECTION_63_SHARED_PAISE + SECTION_63_LABOUR_PAISE + SECTION_63_LAND_PUMP_PAISE;
    const partnerExpense =
      Math.floor((SECTION_63_SHARED_PAISE * sharedPartnerPct) / 100) +
      Math.floor((SECTION_63_LABOUR_PAISE * labourPartnerPct) / 100) +
      Math.floor((SECTION_63_LAND_PUMP_PAISE * landPumpPartnerPct) / 100);

    const totalProfit = SECTION_63_REVENUE_PAISE - totalExpense;
    const partnerRev = Math.floor((SECTION_63_REVENUE_PAISE * revenueSharePct) / 100);
    const partnerProfit = partnerRev - partnerExpense;
    partnerProfitPct = Math.round((partnerProfit / totalProfit) * 100);
  }

  const farmerProfitPct = 100 - partnerProfitPct;
  const isEqual = partnerProfitPct === 50;
  // Trigger amber note for unequal splits (<47% or >53%, which includes <45%, >55%, and the 46% section 6.3 example)
  const showAmberNote = partnerProfitPct < 47 || partnerProfitPct > 53;

  const reasonCodes: ComputedFairnessPreview['reasonCodes'] = [];
  const labourRules = rules.filter(isLabourRule);
  const landPumpRules = rules.filter(isLandOrPumpRule);

  if (labourRules.length > 0 && averagePartnerPct(labourRules, 100) >= 80) {
    reasonCodes.push('labour_on_partner');
  } else if (labourRules.length > 0 && averagePartnerPct(labourRules, 100) <= 20) {
    reasonCodes.push('labour_on_farmer');
  }
  if (landPumpRules.length > 0 && averagePartnerPct(landPumpRules, 0) <= 20) {
    reasonCodes.push('land_on_farmer');
  }
  if (revenueSharePct < 50) {
    reasonCodes.push('revenue_share_low');
  } else if (revenueSharePct > 50) {
    reasonCodes.push('revenue_share_high');
  }
  if (reasonCodes.length === 0 && !isEqual) {
    reasonCodes.push('custom_rules');
  }

  return {
    partnerProfitPct,
    farmerProfitPct,
    isEqual,
    showAmberNote,
    reasonCodes,
    usingReferenceExample: !hasActuals
  };
}
