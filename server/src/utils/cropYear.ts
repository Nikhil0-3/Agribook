/**
 * Pure utilities for resolving multi-year orchard crop years, UTC date bounds,
 * and cumulative / break-even orchard accounting series.
 */

export interface OrchardYearMetrics {
  crop_year: number;
  expense_count: number;
  total_expenses_paise: number;
  establishment_paise: number;
  maintenance_paise: number;
  revenue_count: number;
  total_revenue_paise: number;
  net_paise: number;
  harvest_kg: number;
  cost_per_kg_paise: number | null;
  has_harvest: boolean;
  first_activity: string | null;
  last_activity: string | null;
}

export interface OrchardCumulativePoint {
  crop_year: number;
  cumulative_expenses_paise: number;
  cumulative_revenue_paise: number;
  cumulative_net_paise: number;
}

export interface OrchardLifetimeMetrics {
  total_expenses_paise: number;
  total_revenue_paise: number;
  net_paise: number;
  harvest_kg: number;
  cost_per_kg_paise: number | null;
  year_count: number;
  first_year: number | null;
  last_year: number | null;
}

export interface OrchardSummaryMetrics {
  years: OrchardYearMetrics[];
  lifetime: OrchardLifetimeMetrics;
  cumulative: OrchardCumulativePoint[];
  break_even_year: number | null;
  establishment_paise: number;
  maintenance_paise: number;
  average_annual_maintenance_paise: number;
}

function normalizeStartMonth(startMonth: number): number {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new RangeError(`Invalid orchard_year_start_month: ${startMonth}. Must be integer 1..12.`);
  }
  return startMonth;
}

function parseUtcDateParts(input: Date | string): { year: number; month: number } {
  if (typeof input === 'string') {
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
    if (isoMatch) {
      return { year: Number(isoMatch[1]), month: Number(isoMatch[2]) };
    }
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) {
      throw new RangeError(`Invalid date string for resolveCropYear: ${input}`);
    }
    return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1 };
  }
  if (!(input instanceof Date) || Number.isNaN(input.getTime())) {
    throw new RangeError('Invalid Date passed to resolveCropYear');
  }
  return { year: input.getUTCFullYear(), month: input.getUTCMonth() + 1 };
}

/**
 * Resolves the orchard crop year for a date given the farm's start month (1..12, default 4 = April).
 * A date whose month >= startMonth belongs to that calendar year; otherwise to year - 1.
 */
export function resolveCropYear(date: Date | string, startMonth = 4): number {
  const validStart = normalizeStartMonth(startMonth);
  const { year, month } = parseUtcDateParts(date);
  return month >= validStart ? year : year - 1;
}

/**
 * Returns inclusive/exclusive UTC Date bounds [start, end) covering a crop year.
 * Example: cropYear=2024, startMonth=4 -> [2024-04-01T00:00:00Z, 2025-04-01T00:00:00Z).
 */
export function cropYearDateRange(cropYear: number, startMonth = 4): { start: Date; end: Date } {
  const validStart = normalizeStartMonth(startMonth);
  if (!Number.isInteger(cropYear)) {
    throw new RangeError(`Invalid cropYear: ${cropYear}`);
  }
  const start = new Date(Date.UTC(cropYear, validStart - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(cropYear + 1, validStart - 1, 1, 0, 0, 0, 0));
  return { start, end };
}

/**
 * Pure computation of lifetime metrics, cumulative running series, break-even year,
 * establishment vs maintenance split, and average annual maintenance cost (paise).
 * Expects years sorted ascending by crop_year.
 */
export function buildOrchardSummaryMetrics(years: OrchardYearMetrics[]): OrchardSummaryMetrics {
  const sorted = [...years].sort((a, b) => a.crop_year - b.crop_year);

  let totalExpenses = 0;
  let totalRevenue = 0;
  let totalHarvestKg = 0;
  let establishmentPaise = 0;
  let maintenancePaise = 0;
  let breakEvenYear: number | null = null;

  const cumulative: OrchardCumulativePoint[] = [];

  for (const row of sorted) {
    totalExpenses += row.total_expenses_paise;
    totalRevenue += row.total_revenue_paise;
    totalHarvestKg += row.harvest_kg;
    establishmentPaise += row.establishment_paise;
    maintenancePaise += row.maintenance_paise;

    const cumulativeNet = totalRevenue - totalExpenses;
    if (breakEvenYear === null && cumulativeNet >= 0 && (totalExpenses > 0 || totalRevenue > 0)) {
      breakEvenYear = row.crop_year;
    }

    cumulative.push({
      crop_year: row.crop_year,
      cumulative_expenses_paise: totalExpenses,
      cumulative_revenue_paise: totalRevenue,
      cumulative_net_paise: cumulativeNet
    });
  }

  const yearCount = sorted.length;
  const costPerKgPaise = totalHarvestKg > 0 ? Math.round(totalExpenses / totalHarvestKg) : null;
  const averageAnnualMaintenancePaise =
    yearCount > 0 ? Math.round(maintenancePaise / yearCount) : 0;

  return {
    years: sorted,
    lifetime: {
      total_expenses_paise: totalExpenses,
      total_revenue_paise: totalRevenue,
      net_paise: totalRevenue - totalExpenses,
      harvest_kg: totalHarvestKg,
      cost_per_kg_paise: costPerKgPaise,
      year_count: yearCount,
      first_year: yearCount > 0 ? sorted[0]!.crop_year : null,
      last_year: yearCount > 0 ? sorted[yearCount - 1]!.crop_year : null
    },
    cumulative,
    break_even_year: breakEvenYear,
    establishment_paise: establishmentPaise,
    maintenance_paise: maintenancePaise,
    average_annual_maintenance_paise: averageAnnualMaintenancePaise
  };
}
