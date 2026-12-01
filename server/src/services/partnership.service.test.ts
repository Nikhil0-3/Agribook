import { describe, expect, it } from 'vitest';
import {
  computeFairnessNumbers,
  deriveBearer,
  findRuleOverlaps,
  validateRulePercentages
} from './partnership.service.js';
import { selectEffectiveRule } from './split.service.js';

describe('partnership.service', () => {
  it('validates rule percentages sum to 100 and names offending category', () => {
    const names = new Map([['cat-1', 'Daily Labour']]);
    expect(() =>
      validateRulePercentages(
        [{ category_id: 'cat-1', farmer_pct: 30, partner_pct: 60 }],
        names
      )
    ).toThrow(/Daily Labour/);

    expect(() =>
      validateRulePercentages(
        [{ category_id: 'cat-1', farmer_pct: 20, partner_pct: 80 }],
        names
      )
    ).not.toThrow();
  });

  it('derives bearer uniformly from percentages', () => {
    expect(deriveBearer(100, 0)).toBe('farmer');
    expect(deriveBearer(0, 100)).toBe('partner');
    expect(deriveBearer(20, 80)).toBe('both');
  });

  it('closes prior open rule at effectiveFrom - 1 day and rejects overlapping future rules', () => {
    const existing = [
      {
        _id: 'r-nov',
        category_id: 'cat-labour',
        category_name: 'Daily Labour',
        effective_from: new Date('2026-11-01T00:00:00.000Z'),
        effective_to: null
      }
    ];

    const res = findRuleOverlaps(
      existing,
      ['cat-labour'],
      new Date('2026-12-01T00:00:00.000Z')
    );

    expect(res.toCloseIds).toEqual(['r-nov']);
    expect(res.effectiveToForClosed.toISOString()).toBe('2026-11-30T00:00:00.000Z');

    // November expenses keep the 0/100 rule while December gets 20/80
    const rules = [
      {
        partnership_id: 'p1',
        category_id: 'cat-labour',
        bearer: 'partner' as const,
        farmer_pct: 0,
        partner_pct: 100,
        effective_from: new Date('2026-11-01T00:00:00.000Z'),
        effective_to: res.effectiveToForClosed
      },
      {
        partnership_id: 'p1',
        category_id: 'cat-labour',
        bearer: 'both' as const,
        farmer_pct: 20,
        partner_pct: 80,
        effective_from: new Date('2026-12-01T00:00:00.000Z'),
        effective_to: null
      }
    ];

    expect(
      selectEffectiveRule(rules, 'p1', 'cat-labour', new Date('2026-11-15T00:00:00.000Z'))
    ).toMatchObject({ farmer_pct: 0, partner_pct: 100 });
    expect(
      selectEffectiveRule(rules, 'p1', 'cat-labour', new Date('2026-12-01T00:00:00.000Z'))
    ).toMatchObject({ farmer_pct: 20, partner_pct: 80 });

    // Inserting a rule on an earlier or equal date rejects overlap
    expect(() =>
      findRuleOverlaps(
        rules,
        ['cat-labour'],
        new Date('2026-11-20T00:00:00.000Z'),
        new Map([['cat-labour', 'Daily Labour']])
      )
    ).toThrow(/Daily Labour/);
  });

  it('computes 46% partner profit share for the section 6.3 example', () => {
    const result = computeFairnessNumbers({
      revenueSharePct: 50,
      totalRevenuePaise: 16_000_000, // Rs 1,60,000
      categoryTotals: [
        { total_paise: 4_000_000, partner_pct: 50 }, // Shared inputs Rs 40,000 -> partner Rs 20,000
        { total_paise: 1_400_000, partner_pct: 0 + 100 }, // Labour Rs 14,000 -> partner Rs 14,000
        { total_paise: 600_000, partner_pct: 0 } // Land & Pump Rs 6,000 -> farmer only
      ]
    });

    expect(result.partner_revenue_share_paise).toBe(8_000_000);
    expect(result.partner_expense_share_paise).toBe(3_400_000);
    expect(result.partner_profit_paise).toBe(4_600_000);
    expect(result.farmer_profit_paise).toBe(5_400_000);
    expect(result.partner_share_of_profit_pct).toBe(46);
  });
});
