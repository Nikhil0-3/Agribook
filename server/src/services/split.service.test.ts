import { describe, expect, it } from 'vitest';
import { selectEffectiveRule, splitAmount } from './split.service.js';

describe('split.service', () => {
  it('splits 1200000 paise at 50% evenly into 600000 and 600000', () => {
    const result = splitAmount(1200000, { farmer_pct: 50, partner_pct: 50 });
    expect(result).toEqual({ farmerPaise: 600000, partnerPaise: 600000 });
    expect(result.farmerPaise + result.partnerPaise).toBe(1200000);
  });

  it('rounds partner share down on odd paise and gives remainder to farmer (333 at 50%)', () => {
    const result = splitAmount(333, { farmer_pct: 50, partner_pct: 50 });
    expect(result).toEqual({ farmerPaise: 167, partnerPaise: 166 });
    expect(result.farmerPaise + result.partnerPaise).toBe(333);
  });

  it('always sums to input across arbitrary percentages and amounts', () => {
    const cases = [
      { amount: 0, farmer_pct: 50, partner_pct: 50 },
      { amount: 1, farmer_pct: 50, partner_pct: 50 },
      { amount: 999, farmer_pct: 33.33, partner_pct: 66.67 },
      { amount: 10001, farmer_pct: 100, partner_pct: 0 },
      { amount: 10001, farmer_pct: 0, partner_pct: 100 }
    ];

    for (const c of cases) {
      const res = splitAmount(c.amount, {
        farmer_pct: c.farmer_pct,
        partner_pct: c.partner_pct
      });
      expect(Number.isInteger(res.farmerPaise)).toBe(true);
      expect(Number.isInteger(res.partnerPaise)).toBe(true);
      expect(res.farmerPaise + res.partnerPaise).toBe(c.amount);
    }
  });

  it('conserves exact paise across 10,000 random splits with awkward amounts and percentages', () => {
    const awkwardPercentages = [
      [33.33, 66.67],
      [66.67, 33.33],
      [12.34, 87.66],
      [0.01, 99.99],
      [19.99, 80.01],
      [49.5, 50.5],
      [17.75, 82.25],
      [37.13, 62.87],
      [100, 0],
      [0, 100]
    ] as const;

    // Deterministic LCG PRNG so all 10,000 cases are reproducible
    let seed = 0x9e3779b9;
    const nextInt = (maxExclusive: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % maxExclusive;
    };

    for (let i = 0; i < 10_000; i += 1) {
      const amount =
        i < 100
          ? i + 1 // cover tiny odd amounts 1..100 paise
          : nextInt(50_000_000) + 1; // up to Rs 5,00,000 in awkward integer paise
      const pair = awkwardPercentages[nextInt(awkwardPercentages.length)]!;
      const res = splitAmount(amount, {
        farmer_pct: pair[0],
        partner_pct: pair[1]
      });

      expect(Number.isInteger(res.farmerPaise)).toBe(true);
      expect(Number.isInteger(res.partnerPaise)).toBe(true);
      expect(res.farmerPaise).toBeGreaterThanOrEqual(0);
      expect(res.partnerPaise).toBeGreaterThanOrEqual(0);
      expect(res.farmerPaise + res.partnerPaise).toBe(amount);
    }
  });

  it('selects the most recent effective rule for a date', () => {
    const rules = [
      {
        partnership_id: 'p1',
        category_id: 'c1',
        bearer: 'both' as const,
        farmer_pct: 50,
        partner_pct: 50,
        effective_from: new Date('2026-01-01T00:00:00Z'),
        effective_to: new Date('2026-05-31T00:00:00Z')
      },
      {
        partnership_id: 'p1',
        category_id: 'c1',
        bearer: 'partner' as const,
        farmer_pct: 0,
        partner_pct: 100,
        effective_from: new Date('2026-06-01T00:00:00Z'),
        effective_to: null
      }
    ];

    const march = selectEffectiveRule(rules, 'p1', 'c1', new Date('2026-03-15T00:00:00Z'));
    expect(march?.farmer_pct).toBe(50);
    expect(march?.partner_pct).toBe(50);

    const july = selectEffectiveRule(rules, 'p1', 'c1', new Date('2026-07-01T00:00:00Z'));
    expect(july?.farmer_pct).toBe(0);
    expect(july?.partner_pct).toBe(100);
  });
});
