import cron from 'node-cron';
import mongoose from 'mongoose';
import { logger } from '../config/logger.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseAnomaly from '../db/models/ExpenseAnomaly.js';
import Plot from '../db/models/Plot.js';
import { convertAreaToAcres, type AreaUnit } from '../services/split.service.js';

export const MIN_CLOSED_CYCLES_FOR_ANOMALY = 6;

export interface IqrPerAcreBounds {
  q1PerAcre: number;
  q3PerAcre: number;
  iqrPerAcre: number;
  lowerPerAcre: number;
  upperPerAcre: number;
}

export interface AnomalyEvaluationResult {
  isAnomaly: boolean;
  direction: 'high' | 'low' | null;
  expectedRangePaise: { min: number; max: number };
  actualPaise: number;
  reason: string;
}

export interface FlaggedAnomalySummary {
  farm_id: string;
  expense_id: string;
  cycle_id: string;
  category_id: string;
  crop_key: string;
  area_unit: AreaUnit;
  direction: 'high' | 'low';
  actual_paise: number;
  expected_range_paise: { min: number; max: number };
  closed_cycles_count: number;
  reason: string;
}

export interface AnomalyScanResult {
  groups_evaluated: number;
  groups_skipped_below_threshold: number;
  expenses_scanned: number;
  flagged_count: number;
  dismissed_preserved_count: number;
  stale_cleared_count: number;
  flagged: FlaggedAnomalySummary[];
  computed_at: string;
}

/** Compute linear-interpolated quartile (R-7 method) over ascending sorted numbers. */
export function computeQuartile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0] ?? 0;
  const clampedP = Math.max(0, Math.min(1, p));
  const position = clampedP * (sortedValues.length - 1);
  const lowerIdx = Math.floor(position);
  const upperIdx = Math.ceil(position);
  const lowerVal = sortedValues[lowerIdx] ?? 0;
  if (lowerIdx === upperIdx) return lowerVal;
  const upperVal = sortedValues[upperIdx] ?? lowerVal;
  const fraction = position - lowerIdx;
  return lowerVal + (upperVal - lowerVal) * fraction;
}

/** Compute Tukey IQR bounds (Q1 - 1.5*IQR, Q3 + 1.5*IQR) over per-acre amounts. */
export function computeIqrPerAcreBounds(perAcreAmounts: number[]): IqrPerAcreBounds {
  const clean = perAcreAmounts.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const q1PerAcre = computeQuartile(clean, 0.25);
  const q3PerAcre = computeQuartile(clean, 0.75);
  const iqrPerAcre = Math.max(0, q3PerAcre - q1PerAcre);
  const lowerPerAcre = Math.max(0, q1PerAcre - 1.5 * iqrPerAcre);
  const upperPerAcre = q3PerAcre + 1.5 * iqrPerAcre;
  return { q1PerAcre, q3PerAcre, iqrPerAcre, lowerPerAcre, upperPerAcre };
}

/** Evaluate whether an expense amount falls outside the Tukey IQR bounds for its cycle area. */
export function evaluateIqrAnomaly(
  actualPaise: number,
  targetAcres: number,
  bounds: IqrPerAcreBounds
): AnomalyEvaluationResult {
  const safeAcres = Number.isFinite(targetAcres) && targetAcres > 0 ? targetAcres : 1;
  const expectedMin = Math.max(0, Math.round(bounds.lowerPerAcre * safeAcres));
  const expectedMax = Math.max(expectedMin, Math.round(bounds.upperPerAcre * safeAcres));

  if (actualPaise > expectedMax) {
    return {
      isAnomaly: true,
      direction: 'high',
      expectedRangePaise: { min: expectedMin, max: expectedMax },
      actualPaise,
      reason: 'Amount per acre exceeds Q3 + 1.5 * IQR'
    };
  }
  if (actualPaise < expectedMin) {
    return {
      isAnomaly: true,
      direction: 'low',
      expectedRangePaise: { min: expectedMin, max: expectedMax },
      actualPaise,
      reason: 'Amount per acre is below Q1 - 1.5 * IQR'
    };
  }
  return {
    isAnomaly: false,
    direction: null,
    expectedRangePaise: { min: expectedMin, max: expectedMax },
    actualPaise,
    reason: ''
  };
}

interface ExpenseGroupBucket {
  farmId: string;
  cropKey: string;
  categoryId: string;
  areaUnit: AreaUnit;
  closedCycleIds: Set<string>;
  closedPerAcreAmounts: number[];
  candidateExpenses: Array<{
    expenseId: string;
    cycleId: string;
    amountPaise: number;
    acres: number;
  }>;
}

export async function runAnomalyScanJob(now = new Date()): Promise<AnomalyScanResult> {
  const [cycles, plots, expenses, existingAnomalies] = await Promise.all([
    CropCycle.find({}).select('_id farm_id plot_id crop_id crop_name area status').lean(),
    Plot.find({}).select('_id farm_id area area_unit').lean(),
    Expense.find({
      status: 'posted',
      is_reversal: { $ne: true },
      amount_paise: { $gt: 0 }
    })
      .select('_id farm_id cycle_id plot_id category_id amount_paise')
      .lean(),
    ExpenseAnomaly.find({}).select('_id farm_id expense_id status').lean()
  ]);

  const cycleMap = new Map(cycles.map((c) => [c._id.toString(), c]));
  const plotMap = new Map(plots.map((p) => [p._id.toString(), p]));
  const dismissedKeys = new Set<string>();
  const activeAnomalies = new Map<string, string>();

  for (const row of existingAnomalies) {
    const key = `${row.farm_id.toString()}:${row.expense_id.toString()}`;
    if (row.status === 'dismissed') {
      dismissedKeys.add(key);
    } else {
      activeAnomalies.set(key, row._id.toString());
    }
  }

  const groups = new Map<string, ExpenseGroupBucket>();

  for (const exp of expenses) {
    const farmId = exp.farm_id.toString();
    const cycleId = exp.cycle_id.toString();
    const cycle = cycleMap.get(cycleId);
    if (!cycle) continue;

    const plotId = exp.plot_id?.toString() ?? cycle.plot_id?.toString() ?? '';
    const plot = plotId ? plotMap.get(plotId) : undefined;
    const areaUnit: AreaUnit =
      plot?.area_unit === 'acre' || plot?.area_unit === 'hectare' || plot?.area_unit === 'guntha'
        ? plot.area_unit
        : 'guntha';
    const rawArea = cycle.area && cycle.area > 0 ? cycle.area : (plot?.area ?? 0);
    const acres = convertAreaToAcres(rawArea, areaUnit);
    if (!Number.isFinite(acres) || acres <= 0) continue;

    const cropKey = cycle.crop_id
      ? `crop:${cycle.crop_id.toString()}`
      : `name:${String(cycle.crop_name ?? '').trim().toLowerCase()}`;
    const categoryId = exp.category_id.toString();
    const groupKey = `${farmId}|${cropKey}|${categoryId}|${areaUnit}`;

    let bucket = groups.get(groupKey);
    if (!bucket) {
      bucket = {
        farmId,
        cropKey,
        categoryId,
        areaUnit,
        closedCycleIds: new Set<string>(),
        closedPerAcreAmounts: [],
        candidateExpenses: []
      };
      groups.set(groupKey, bucket);
    }

    if (cycle.status === 'settled') {
      bucket.closedCycleIds.add(cycleId);
      bucket.closedPerAcreAmounts.push(exp.amount_paise / acres);
    }

    bucket.candidateExpenses.push({
      expenseId: exp._id.toString(),
      cycleId,
      amountPaise: exp.amount_paise,
      acres
    });
  }

  let groupsEvaluated = 0;
  let groupsSkippedBelowThreshold = 0;
  let expensesScanned = 0;
  let dismissedPreservedCount = 0;
  const flagged: FlaggedAnomalySummary[] = [];
  const activeDetectedKeys = new Set<string>();

  for (const bucket of groups.values()) {
    const closedCyclesCount = bucket.closedCycleIds.size;
    if (closedCyclesCount < MIN_CLOSED_CYCLES_FOR_ANOMALY) {
      groupsSkippedBelowThreshold += 1;
      continue;
    }

    groupsEvaluated += 1;
    const bounds = computeIqrPerAcreBounds(bucket.closedPerAcreAmounts);

    for (const candidate of bucket.candidateExpenses) {
      expensesScanned += 1;
      const key = `${bucket.farmId}:${candidate.expenseId}`;
      if (dismissedKeys.has(key)) {
        dismissedPreservedCount += 1;
        continue;
      }

      const evaluation = evaluateIqrAnomaly(candidate.amountPaise, candidate.acres, bounds);
      if (!evaluation.isAnomaly || !evaluation.direction) continue;

      activeDetectedKeys.add(key);
      flagged.push({
        farm_id: bucket.farmId,
        expense_id: candidate.expenseId,
        cycle_id: candidate.cycleId,
        category_id: bucket.categoryId,
        crop_key: bucket.cropKey,
        area_unit: bucket.areaUnit,
        direction: evaluation.direction,
        actual_paise: candidate.amountPaise,
        expected_range_paise: evaluation.expectedRangePaise,
        closed_cycles_count: closedCyclesCount,
        reason: evaluation.reason
      });
    }
  }

  if (flagged.length > 0) {
    await ExpenseAnomaly.collection.bulkWrite(
      flagged.map((item) => ({
        updateOne: {
          filter: {
            farm_id: new mongoose.Types.ObjectId(item.farm_id),
            expense_id: new mongoose.Types.ObjectId(item.expense_id)
          },
          update: {
            $set: {
              cycle_id: new mongoose.Types.ObjectId(item.cycle_id),
              category_id: new mongoose.Types.ObjectId(item.category_id),
              crop_key: item.crop_key,
              area_unit: item.area_unit,
              direction: item.direction,
              reason: item.reason,
              expected_range_paise: item.expected_range_paise,
              actual_paise: item.actual_paise,
              closed_cycles_count: item.closed_cycles_count,
              status: 'active',
              computed_at: now,
              updated_at: now
            },
            $setOnInsert: {
              created_at: now,
              dismissed_at: null,
              dismissed_by: null,
              dismissal_reason: ''
            }
          },
          upsert: true
        }
      })),
      { ordered: false }
    );
  }

  const staleIdsToDelete: string[] = [];
  for (const [key, anomalyId] of activeAnomalies.entries()) {
    if (!activeDetectedKeys.has(key)) {
      staleIdsToDelete.push(anomalyId);
    }
  }
  if (staleIdsToDelete.length > 0) {
    await ExpenseAnomaly.deleteMany({ _id: { $in: staleIdsToDelete }, status: 'active' });
  }

  logger.info(
    {
      groups_evaluated: groupsEvaluated,
      groups_skipped_below_threshold: groupsSkippedBelowThreshold,
      expenses_scanned: expensesScanned,
      flagged_count: flagged.length,
      dismissed_preserved_count: dismissedPreservedCount,
      stale_cleared_count: staleIdsToDelete.length
    },
    'Completed expense anomaly scan job'
  );

  return {
    groups_evaluated: groupsEvaluated,
    groups_skipped_below_threshold: groupsSkippedBelowThreshold,
    expenses_scanned: expensesScanned,
    flagged_count: flagged.length,
    dismissed_preserved_count: dismissedPreservedCount,
    stale_cleared_count: staleIdsToDelete.length,
    flagged,
    computed_at: now.toISOString()
  };
}

let scheduledTask: cron.ScheduledTask | null = null;

export function startAnomalyScanJob(): cron.ScheduledTask {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule(
    '0 3 * * *',
    async () => {
      try {
        await runAnomalyScanJob();
      } catch (err) {
        logger.error({ err }, 'Failed running nightly anomaly-scan job');
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  return scheduledTask;
}

export function stopAnomalyScanJob(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
