import { describe, expect, it } from 'vitest';
import {
  buildOrchardSummaryMetrics,
  cropYearDateRange,
  resolveCropYear,
  type OrchardYearMetrics
} from './cropYear.js';

describe('resolveCropYear', () => {
  it('assigns months before startMonth to previous calendar year and >= startMonth to current year', () => {
    expect(resolveCropYear('2025-02-15', 4)).toBe(2024);
    expect(resolveCropYear('2025-03-31', 4)).toBe(2024);
    expect(resolveCropYear('2025-04-01', 4)).toBe(2025);
    expect(resolveCropYear('2025-05-10', 4)).toBe(2025);
    expect(resolveCropYear('2025-12-31', 4)).toBe(2025);
  });

  it('works with Date objects in UTC regardless of boundary hour', () => {
    expect(resolveCropYear(new Date('2025-01-01T00:00:00.000Z'), 4)).toBe(2024);
    expect(resolveCropYear(new Date('2024-04-01T00:00:00.000Z'), 4)).toBe(2024);
    expect(resolveCropYear(new Date('2026-03-31T23:59:59.000Z'), 4)).toBe(2025);
  });

  it('supports custom orchard_year_start_month (January, June, October)', () => {
    expect(resolveCropYear('2025-01-01', 1)).toBe(2025);
    expect(resolveCropYear('2025-12-31', 1)).toBe(2025);

    expect(resolveCropYear('2025-05-31', 6)).toBe(2024);
    expect(resolveCropYear('2025-06-01', 6)).toBe(2025);

    expect(resolveCropYear('2025-09-30', 10)).toBe(2024);
    expect(resolveCropYear('2025-10-01', 10)).toBe(2025);
  });

  it('rejects out-of-range startMonth', () => {
    expect(() => resolveCropYear('2025-04-01', 0)).toThrow(RangeError);
    expect(() => resolveCropYear('2025-04-01', 13)).toThrow(RangeError);
  });
});

describe('cropYearDateRange', () => {
  it('computes exact UTC bounds for a crop year', () => {
    const range = cropYearDateRange(2024, 4);
    expect(range.start.toISOString()).toBe('2024-04-01T00:00:00.000Z');
    expect(range.end.toISOString()).toBe('2025-04-01T00:00:00.000Z');
  });
});

describe('buildOrchardSummaryMetrics', () => {
  it('computes cumulative series, break-even year, and averages maintenance without establishment', () => {
    const rows: OrchardYearMetrics[] = [
      {
        crop_year: 2024,
        expense_count: 2,
        total_expenses_paise: 3_200_000,
        establishment_paise: 1_800_000,
        maintenance_paise: 1_400_000,
        revenue_count: 0,
        total_revenue_paise: 0,
        net_paise: -3_200_000,
        harvest_kg: 0,
        cost_per_kg_paise: null,
        has_harvest: false,
        first_activity: '2024-07-10',
        last_activity: '2024-11-15'
      },
      {
        crop_year: 2025,
        expense_count: 2,
        total_expenses_paise: 2_050_000,
        establishment_paise: 0,
        maintenance_paise: 2_050_000,
        revenue_count: 0,
        total_revenue_paise: 0,
        net_paise: -2_050_000,
        harvest_kg: 0,
        cost_per_kg_paise: null,
        has_harvest: false,
        first_activity: '2025-07-05',
        last_activity: '2025-12-20'
      },
      {
        crop_year: 2026,
        expense_count: 2,
        total_expenses_paise: 1_900_000,
        establishment_paise: 0,
        maintenance_paise: 1_900_000,
        revenue_count: 1,
        total_revenue_paise: 28_750_000,
        net_paise: 26_850_000,
        harvest_kg: 4500,
        cost_per_kg_paise: 422,
        has_harvest: true,
        first_activity: '2026-04-22',
        last_activity: '2026-04-28'
      }
    ];

    const summary = buildOrchardSummaryMetrics(rows);
    expect(summary.break_even_year).toBe(2026);
    expect(summary.establishment_paise).toBe(1_800_000);
    expect(summary.maintenance_paise).toBe(5_350_000);
    expect(summary.average_annual_maintenance_paise).toBe(Math.round(5_350_000 / 3));
    expect(summary.lifetime).toEqual({
      total_expenses_paise: 7_150_000,
      total_revenue_paise: 28_750_000,
      net_paise: 21_600_000,
      harvest_kg: 4500,
      cost_per_kg_paise: Math.round(7_150_000 / 4500),
      year_count: 3,
      first_year: 2024,
      last_year: 2026
    });
    expect(summary.cumulative).toEqual([
      {
        crop_year: 2024,
        cumulative_expenses_paise: 3_200_000,
        cumulative_revenue_paise: 0,
        cumulative_net_paise: -3_200_000
      },
      {
        crop_year: 2025,
        cumulative_expenses_paise: 5_250_000,
        cumulative_revenue_paise: 0,
        cumulative_net_paise: -5_250_000
      },
      {
        crop_year: 2026,
        cumulative_expenses_paise: 7_150_000,
        cumulative_revenue_paise: 28_750_000,
        cumulative_net_paise: 21_600_000
      }
    ]);
  });

  it('returns null break_even_year when cumulative net remains negative', () => {
    const summary = buildOrchardSummaryMetrics([
      {
        crop_year: 2024,
        expense_count: 1,
        total_expenses_paise: 1_000_000,
        establishment_paise: 1_000_000,
        maintenance_paise: 0,
        revenue_count: 0,
        total_revenue_paise: 0,
        net_paise: -1_000_000,
        harvest_kg: 0,
        cost_per_kg_paise: null,
        has_harvest: false,
        first_activity: '2024-07-01',
        last_activity: '2024-07-01'
      }
    ]);
    expect(summary.break_even_year).toBeNull();
  });
});
