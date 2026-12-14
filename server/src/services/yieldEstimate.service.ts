import mongoose from 'mongoose';
import {
  DEFAULT_REFERENCE_YIELD_ROWS,
  MIN_OWN_HISTORY_CLOSED_CYCLES,
  YIELD_BAND_PCT,
  YIELD_REFRENCES_DISCLAIMER,
  normalizeYieldCropKey,
  type YieldLang
} from '../config/yieldDefaults.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Farm from '../db/models/Farm.js';
import Plot from '../db/models/Plot.js';
import Sale from '../db/models/Sale.js';
import YieldEstimate from '../db/models/YieldEstimate.js';
import { toLocaleDigits } from '../utils/localeFormat.js';
import { convertAreaToAcres, type AreaUnit } from './split.service.js';

export interface ReferenceYieldRow {
  crop_key: string;
  names: Record<YieldLang, string>;
  yield_kg_per_acre: number;
  is_default: boolean;
  editable: true;
  authoritative: false;
}

export interface SerializedYieldEstimate {
  cycle_id: string;
  crop_key: string;
  status: 'ready' | 'insufficient_data';
  source: 'own_history' | 'reference_table' | null;
  area_acres: number;
  yield_kg_per_acre: number;
  history_cycles_count: number;
  low_kg: number;
  expected_kg: number;
  high_kg: number;
  low_qtl: number;
  expected_qtl: number;
  high_qtl: number;
  basis_line: Record<YieldLang, string>;
  computed_at: string;
  reason?: string;
}

export function toKgQuantity(quantity: number, unit: string): number {
  const norm = (unit || 'kg').trim().toLowerCase();
  if (norm === 'quintal' || norm === 'qtl') return quantity * 100;
  if (norm === 'ton' || norm === 'tonne') return quantity * 1000;
  return quantity;
}

export function buildYieldBasisLines(
  source: 'own_history' | 'reference_table',
  historyCount: number
): Record<YieldLang, string> {
  if (source === 'own_history') {
    return {
      en: `An estimate from ${historyCount} of your past seasons`,
      mr: `तुमच्या मागील ${toLocaleDigits(historyCount, 'mr')} हंगामांवर आधारित अंदाज`,
      hi: `आपकी पिछली ${toLocaleDigits(historyCount, 'hi')} फसलों के आधार पर अनुमान`
    };
  }
  return {
    en: 'An estimate from typical yields, not your own farm records.',
    mr: 'हा सर्वसाधारण उत्पन्नावर आधारित अंदाज आहे, तुमच्या शेताच्या मागील नोंदींवरून नाही.',
    hi: 'यह सामान्य उपज पर आधारित अनुमान है, आपके अपने खेत के रिकॉर्ड से नहीं।'
  };
}

export interface PureYieldEstimateCalculation {
  status: 'ready' | 'insufficient_data';
  source: 'own_history' | 'reference_table' | '';
  reason: string;
  area_acres: number;
  yield_kg_per_acre: number;
  history_cycles_count: number;
  low_kg: number;
  expected_kg: number;
  high_kg: number;
  low_qtl: number;
  expected_qtl: number;
  high_qtl: number;
  basis_line_en: string;
  basis_line_mr: string;
  basis_line_hi: string;
}

export function computeYieldEstimateFromSource(params: {
  areaAcres: number;
  ownHistoryYieldsKgPerAcre: number[];
  referenceYieldKgPerAcre: number | null;
}): PureYieldEstimateCalculation {
  const areaAcres = Number.isFinite(params.areaAcres) ? Math.max(0, params.areaAcres) : 0;
  if (areaAcres <= 0) {
    return {
      status: 'insufficient_data',
      source: '',
      reason: 'Cycle area is missing or zero',
      area_acres: 0,
      yield_kg_per_acre: 0,
      history_cycles_count: 0,
      low_kg: 0,
      expected_kg: 0,
      high_kg: 0,
      low_qtl: 0,
      expected_qtl: 0,
      high_qtl: 0,
      basis_line_en: '',
      basis_line_mr: '',
      basis_line_hi: ''
    };
  }

  const validHistory = params.ownHistoryYieldsKgPerAcre.filter(
    (v) => Number.isFinite(v) && v > 0
  );

  let source: 'own_history' | 'reference_table' | '' = '';
  let yieldPerAcre = 0;
  let historyCount = 0;

  if (validHistory.length >= MIN_OWN_HISTORY_CLOSED_CYCLES) {
    source = 'own_history';
    historyCount = validHistory.length;
    yieldPerAcre = validHistory.reduce((sum, v) => sum + v, 0) / validHistory.length;
  } else if (
    params.referenceYieldKgPerAcre !== null &&
    Number.isFinite(params.referenceYieldKgPerAcre) &&
    params.referenceYieldKgPerAcre > 0
  ) {
    source = 'reference_table';
    yieldPerAcre = params.referenceYieldKgPerAcre;
  } else {
    return {
      status: 'insufficient_data',
      source: '',
      reason: 'Insufficient closed history (<2 seasons) and no reference yield configured for this crop',
      area_acres: Number(areaAcres.toFixed(3)),
      yield_kg_per_acre: 0,
      history_cycles_count: validHistory.length,
      low_kg: 0,
      expected_kg: 0,
      high_kg: 0,
      low_qtl: 0,
      expected_qtl: 0,
      high_qtl: 0,
      basis_line_en: '',
      basis_line_mr: '',
      basis_line_hi: ''
    };
  }

  const expectedKg = Math.round(yieldPerAcre * areaAcres);
  const lowKg = Math.round(expectedKg * (1 - YIELD_BAND_PCT));
  const highKg = Math.round(expectedKg * (1 + YIELD_BAND_PCT));
  const lines = buildYieldBasisLines(source, historyCount);

  return {
    status: 'ready',
    source,
    reason: '',
    area_acres: Number(areaAcres.toFixed(3)),
    yield_kg_per_acre: Math.round(yieldPerAcre),
    history_cycles_count: historyCount,
    low_kg: lowKg,
    expected_kg: expectedKg,
    high_kg: highKg,
    low_qtl: Number((lowKg / 100).toFixed(2)),
    expected_qtl: Number((expectedKg / 100).toFixed(2)),
    high_qtl: Number((highKg / 100).toFixed(2)),
    basis_line_en: lines.en,
    basis_line_mr: lines.mr,
    basis_line_hi: lines.hi
  };
}

export function mergeFarmReferenceYields(
  overrides?: Array<{ crop_key: string; yield_kg_per_acre: number }> | null
): { rows: ReferenceYieldRow[]; disclaimer: Record<YieldLang, string> } {
  const overrideMap = new Map<string, number>();
  for (const item of overrides ?? []) {
    const key = normalizeYieldCropKey(item.crop_key);
    if (key && Number.isFinite(item.yield_kg_per_acre) && item.yield_kg_per_acre > 0) {
      overrideMap.set(key, Math.round(item.yield_kg_per_acre));
    }
  }

  const seen = new Set<string>();
  const rows: ReferenceYieldRow[] = [];

  for (const def of DEFAULT_REFERENCE_YIELD_ROWS) {
    seen.add(def.crop_key);
    const custom = overrideMap.get(def.crop_key);
    rows.push({
      crop_key: def.crop_key,
      names: def.names,
      yield_kg_per_acre: custom ?? def.yield_kg_per_acre,
      is_default: custom === undefined,
      editable: true,
      authoritative: false
    });
  }

  for (const [key, val] of overrideMap.entries()) {
    if (seen.has(key)) continue;
    rows.push({
      crop_key: key,
      names: { en: key, mr: key, hi: key },
      yield_kg_per_acre: val,
      is_default: false,
      editable: true,
      authoritative: false
    });
  }

  return { rows, disclaimer: YIELD_REFRENCES_DISCLAIMER };
}

export function serializeYieldEstimateDoc(
  doc: Record<string, unknown> | null | undefined
): SerializedYieldEstimate | null {
  if (!doc) return null;
  const status = doc.status === 'ready' ? 'ready' : 'insufficient_data';
  const rawSource = typeof doc.source === 'string' ? doc.source : '';
  const source: 'own_history' | 'reference_table' | null =
    rawSource === 'own_history' || rawSource === 'reference_table' ? rawSource : null;
  const computedAt =
    doc.computed_at instanceof Date
      ? doc.computed_at.toISOString()
      : String(doc.computed_at ?? new Date().toISOString());

  return {
    cycle_id: String(doc.cycle_id ?? ''),
    crop_key: String(doc.crop_key ?? ''),
    status,
    source: status === 'ready' ? source : null,
    area_acres: Number(doc.area_acres ?? 0),
    yield_kg_per_acre: Number(doc.yield_kg_per_acre ?? 0),
    history_cycles_count: Number(doc.history_cycles_count ?? 0),
    low_kg: Number(doc.low_kg ?? 0),
    expected_kg: Number(doc.expected_kg ?? 0),
    high_kg: Number(doc.high_kg ?? 0),
    low_qtl: Number(doc.low_qtl ?? 0),
    expected_qtl: Number(doc.expected_qtl ?? 0),
    high_qtl: Number(doc.high_qtl ?? 0),
    basis_line: {
      en: String(doc.basis_line_en ?? ''),
      mr: String(doc.basis_line_mr ?? ''),
      hi: String(doc.basis_line_hi ?? '')
    },
    computed_at: computedAt,
    ...(status === 'insufficient_data' && doc.reason ? { reason: String(doc.reason) } : {})
  };
}

export async function recomputeYieldEstimatesForFarm(
  farmId: string,
  now = new Date()
): Promise<{ farm_id: string; cycles_processed: number; estimates_ready: number; estimates_insufficient: number }> {
  if (!mongoose.Types.ObjectId.isValid(farmId)) {
    return { farm_id: farmId, cycles_processed: 0, estimates_ready: 0, estimates_insufficient: 0 };
  }

  const farmObjectId = new mongoose.Types.ObjectId(farmId);
  const [farmDoc, cycles, plots, sales, crops] = await Promise.all([
    Farm.findById(farmObjectId).select('settings').lean(),
    CropCycle.find({ farm_id: farmObjectId, deleted_at: null })
      .select('_id plot_id crop_id crop_name area status')
      .lean(),
    Plot.find({ farm_id: farmObjectId }).select('_id area area_unit').lean(),
    Sale.find({ farm_id: farmObjectId, status: { $in: ['posted', 'reversed'] } })
      .select('cycle_id quantity unit')
      .lean(),
    Crop.find({}).select('_id name names').lean()
  ]);

  if (!farmDoc || cycles.length === 0) {
    return { farm_id: farmId, cycles_processed: 0, estimates_ready: 0, estimates_insufficient: 0 };
  }

  const { rows: referenceRows } = mergeFarmReferenceYields(
    farmDoc.settings?.reference_yields as Array<{ crop_key: string; yield_kg_per_acre: number }> | undefined
  );
  const referenceMap = new Map(referenceRows.map((r) => [r.crop_key, r.yield_kg_per_acre]));
  const plotMap = new Map(plots.map((p) => [p._id.toString(), p]));
  const cropMap = new Map(crops.map((c) => [c._id.toString(), c]));

  const harvestedKgByCycle = new Map<string, number>();
  for (const sale of sales) {
    const cid = sale.cycle_id.toString();
    harvestedKgByCycle.set(cid, (harvestedKgByCycle.get(cid) ?? 0) + toKgQuantity(sale.quantity, sale.unit));
  }

  // Group realised yields per acre by (plot_id + normalized crop_key) across CLOSED cycles
  const historyBuckets = new Map<string, Array<{ cycleId: string; yieldKgPerAcre: number }>>();
  const resolvedMetaByCycle = new Map<string, { cropKey: string; areaAcres: number }>();

  for (const cycle of cycles) {
    const cid = cycle._id.toString();
    const plot = plotMap.get(cycle.plot_id.toString());
    const areaUnit = (plot?.area_unit ?? 'guntha') as AreaUnit;
    const rawArea = cycle.area && cycle.area > 0 ? cycle.area : (plot?.area ?? 0);
    const areaAcres = rawArea > 0 ? convertAreaToAcres(rawArea, areaUnit) : 0;

    const cropDoc = cycle.crop_id ? cropMap.get(cycle.crop_id.toString()) : null;
    const cropKey = normalizeYieldCropKey(cropDoc?.names?.en || cropDoc?.name || cycle.crop_name);
    resolvedMetaByCycle.set(cid, { cropKey, areaAcres });

    if (cycle.status === 'settled' && areaAcres > 0) {
      const harvestedKg = harvestedKgByCycle.get(cid) ?? 0;
      if (harvestedKg > 0) {
        const key = `${cycle.plot_id.toString()}:${cropKey}`;
        const list = historyBuckets.get(key) ?? [];
        list.push({ cycleId: cid, yieldKgPerAcre: harvestedKg / areaAcres });
        historyBuckets.set(key, list);
      }
    }
  }

  let readyCount = 0;
  let insufficientCount = 0;
  const ops = cycles.map((cycle) => {
    const cid = cycle._id.toString();
    const meta = resolvedMetaByCycle.get(cid) ?? { cropKey: '', areaAcres: 0 };
    const bucketKey = `${cycle.plot_id.toString()}:${meta.cropKey}`;
    const priorHistory = (historyBuckets.get(bucketKey) ?? [])
      .filter((entry) => entry.cycleId !== cid)
      .map((entry) => entry.yieldKgPerAcre);

    const refYield = meta.cropKey ? (referenceMap.get(meta.cropKey) ?? null) : null;
    const calc = computeYieldEstimateFromSource({
      areaAcres: meta.areaAcres,
      ownHistoryYieldsKgPerAcre: priorHistory,
      referenceYieldKgPerAcre: refYield
    });

    if (calc.status === 'ready') readyCount += 1;
    else insufficientCount += 1;

    return {
      updateOne: {
        filter: { farm_id: farmObjectId, cycle_id: cycle._id },
        update: {
          $set: {
            farm_id: farmObjectId,
            cycle_id: cycle._id,
            plot_id: cycle.plot_id,
            crop_key: meta.cropKey || 'unknown',
            crop_name: cycle.crop_name,
            ...calc,
            computed_at: now
          }
        },
        upsert: true
      }
    };
  });

  if (ops.length > 0) {
    await YieldEstimate.bulkWrite(ops as Parameters<typeof YieldEstimate.bulkWrite>[0], {
      ordered: false
    });
  }

  return {
    farm_id: farmId,
    cycles_processed: cycles.length,
    estimates_ready: readyCount,
    estimates_insufficient: insufficientCount
  };
}
