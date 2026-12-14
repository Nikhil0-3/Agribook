import type { Request } from 'express';
import { APP_SUPPORT_EMAIL } from '../config/brand.js';
import {
  CREDIT_FACTOR_LABELS,
  CREDIT_PROFILE_BANDS,
  CREDIT_PROFILE_DISCLAIMER,
  CREDIT_PROFILE_GUARD,
  CREDIT_PROFILE_THRESHOLDS,
  CREDIT_PROFILE_WEIGHTS,
  type CreditBandDefinition,
  type CreditFactorKey,
  type CreditProfileLang
} from '../config/creditProfile.config.js';
import Attendance from '../db/models/Attendance.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import Farm from '../db/models/Farm.js';
import Partnership from '../db/models/Partnership.js';
import Receipt from '../db/models/Receipt.js';
import Sale from '../db/models/Sale.js';
import SprayLog from '../db/models/SprayLog.js';
import User from '../db/models/User.js';
import WorkerPayment from '../db/models/WorkerPayment.js';
import { getFarmFilter, getScope } from '../db/scope.js';
import {
  formatLocaleMoney,
  formatLocaleNumber,
  normalizeFormatLang,
  toLocaleDigits
} from '../utils/localeFormat.js';
import { recordAudit } from './auditService.js';

export interface CreditFactorBreakdown {
  key: CreditFactorKey;
  name: string;
  raw_value: number | string;
  points: number;
  max_points: number;
  explanation: string;
}

export interface CreditProfileFarmMeta {
  id: string;
  name: string;
  village: string;
  district: string;
  owner_name: string;
  owner_phone: string;
  support_email: string;
}

export interface CreditProfileInsufficientResult {
  status: 'insufficient_history';
  farm: CreditProfileFarmMeta;
  guard: {
    closed_cycles_count: number;
    required_closed_cycles: number;
    history_days: number;
    required_history_days: number;
    cycles_remaining: number;
    days_remaining: number;
    first_record_date: string | null;
    missing: Array<'closed_cycle' | 'history_90_days'>;
    message: string;
  };
  disclaimer: string;
  disclaimer_all: typeof CREDIT_PROFILE_DISCLAIMER;
  generated_at: string;
}

export interface CreditProfileReadyResult {
  status: 'ready';
  score: number;
  max_score: 100;
  band: {
    key: CreditBandDefinition['key'];
    label: string;
    range: string;
  };
  score_with_band: string;
  factors: CreditFactorBreakdown[];
  period: {
    from: string;
    to: string;
    history_days: number;
    closed_cycles_count: number;
  };
  farm: CreditProfileFarmMeta;
  disclaimer: string;
  disclaimer_all: typeof CREDIT_PROFILE_DISCLAIMER;
  generated_at: string;
}

export type CreditProfileResult = CreditProfileInsufficientResult | CreditProfileReadyResult;

export interface CreditProfilePureInputs {
  now: Date;
  firstRecordDate: Date | null;
  closedCyclesCount: number;
  verifiedRealisedPaise: number;
  attestedWithin30Count: number;
  totalSettlementsCount: number;
  recentCycleCostsPerKgPaise: number[];
  activeRecordDaysInLast90: number;
  collectedWithin60Paise: number;
  totalReceivablePaise: number;
  language: CreditProfileLang;
  useEnglishNumerals?: boolean;
  farm: CreditProfileFarmMeta;
}

function toKgQuantity(quantity: number, unit: string): number {
  const normalized = (unit || 'kg').trim().toLowerCase();
  if (normalized === 'quintal' || normalized === 'qtl') return quantity * 100;
  if (normalized === 'ton' || normalized === 'tonne') return quantity * 1000;
  return quantity;
}

export function resolveCreditBand(score: number): CreditBandDefinition {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  for (const band of CREDIT_PROFILE_BANDS) {
    if (clamped >= band.min && clamped <= band.max) {
      return band;
    }
  }
  return CREDIT_PROFILE_BANDS[0]!;
}

export function scoreVerifiedIncome(
  verifiedRealisedPaise: number,
  lang: CreditProfileLang,
  closedCyclesCount: number,
  englishNumerals = false
): CreditFactorBreakdown {
  const maxPoints = CREDIT_PROFILE_WEIGHTS.verified_income;
  const clampedPaise = Math.max(0, Math.round(verifiedRealisedPaise));
  const ratio = Math.min(
    1,
    clampedPaise / CREDIT_PROFILE_THRESHOLDS.verifiedIncomeFullScorePaise
  );
  const points = Math.round(ratio * maxPoints);
  const moneyStr = formatLocaleMoney(clampedPaise, lang, englishNumerals);
  const cyclesStr = formatLocaleNumber(closedCyclesCount, lang, englishNumerals);

  const explanation =
    lang === 'mr'
      ? `${cyclesStr} पूर्ण झालेल्या हंगामांमधून पडताळलेले निव्वळ उत्पन्न ${moneyStr} आहे.`
      : lang === 'hi'
        ? `${cyclesStr} बंद फसल चक्रों से सत्यापित शुद्ध आय ${moneyStr} है।`
        : `Verified net sales realised across ${closedCyclesCount} closed cycle(s) total ${moneyStr}.`;

  return {
    key: 'verified_income',
    name: CREDIT_FACTOR_LABELS.verified_income[lang],
    raw_value: clampedPaise,
    points,
    max_points: maxPoints,
    explanation
  };
}

export function scoreSettlementDiscipline(
  attestedWithin30Count: number,
  totalSettlementsCount: number,
  lang: CreditProfileLang,
  englishNumerals = false
): CreditFactorBreakdown {
  const maxPoints = CREDIT_PROFILE_WEIGHTS.settlement_discipline;
  const points =
    totalSettlementsCount > 0
      ? Math.round((Math.min(attestedWithin30Count, totalSettlementsCount) / totalSettlementsCount) * maxPoints)
      : 0;
  const pct =
    totalSettlementsCount > 0
      ? Math.round((Math.min(attestedWithin30Count, totalSettlementsCount) / totalSettlementsCount) * 100)
      : 0;

  const numOk = formatLocaleNumber(attestedWithin30Count, lang, englishNumerals);
  const numTotal = formatLocaleNumber(totalSettlementsCount, lang, englishNumerals);
  const daysStr = formatLocaleNumber(
    CREDIT_PROFILE_THRESHOLDS.settlementWithinDays,
    lang,
    englishNumerals
  );

  const explanation =
    totalSettlementsCount === 0
      ? lang === 'mr'
        ? 'अद्याप भागीदारी हिशोब पूर्णत्वाची नोंद नाही.'
        : lang === 'hi'
          ? 'अभी तक कोई साझेदारी निपटान दर्ज नहीं है।'
          : 'No partner settlements have been recorded yet.'
      : lang === 'mr'
        ? `${numTotal} पैकी ${numOk} हिशोब काढणीनंतर ${daysStr} दिवसांत प्रमाणित झाले आहेत.`
        : lang === 'hi'
          ? `${numTotal} में से ${numOk} निपटान कटाई के ${daysStr} दिनों के भीतर सत्यापित हुए हैं।`
          : `${attestedWithin30Count} of ${totalSettlementsCount} settlement(s) (${pct}%) were attested within ${CREDIT_PROFILE_THRESHOLDS.settlementWithinDays} days of harvest.`;

  return {
    key: 'settlement_discipline',
    name: CREDIT_FACTOR_LABELS.settlement_discipline[lang],
    raw_value: `${pct}%`,
    points,
    max_points: maxPoints,
    explanation
  };
}

export function scoreCostStability(
  costsPerKgPaise: number[],
  lang: CreditProfileLang,
  englishNumerals = false
): CreditFactorBreakdown {
  const maxPoints = CREDIT_PROFILE_WEIGHTS.cost_stability;
  const valid = costsPerKgPaise.filter((v) => Number.isFinite(v) && v >= 0);

  if (valid.length < 2) {
    const explanation =
      lang === 'mr'
        ? 'प्रतिकिलो खर्चातील चढउतार मोजण्यासाठी किमान २ कापणी हंगाम आवश्यक आहेत.'
        : lang === 'hi'
          ? 'प्रति किलो लागत में स्थिरता मापने के लिए कम से कम २ कटाई चक्र आवश्यक हैं।'
          : 'At least 2 harvested cycles with output weight are needed to compare cost per kg stability.';
    return {
      key: 'cost_stability',
      name: CREDIT_FACTOR_LABELS.cost_stability[lang],
      raw_value: 'N/A',
      points: 0,
      max_points: maxPoints,
      explanation
    };
  }

  const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
  const variance = valid.reduce((s, v) => s + (v - mean) ** 2, 0) / valid.length;
  const stdDev = Math.sqrt(variance);
  const cv = mean > 0 ? stdDev / mean : 0;
  const clampedCv = Math.min(cv, CREDIT_PROFILE_THRESHOLDS.costStabilityZeroPointsCv);
  const points = Math.round(
    (1 - clampedCv / CREDIT_PROFILE_THRESHOLDS.costStabilityZeroPointsCv) * maxPoints
  );
  const cvPct = Math.round(cv * 100);
  const cyclesStr = formatLocaleNumber(valid.length, lang, englishNumerals);
  const cvPctStr = formatLocaleNumber(cvPct, lang, englishNumerals);

  const explanation =
    lang === 'mr'
      ? `मागील ${cyclesStr} हंगामांमधील प्रतिकिलो उत्पादन खर्चात ${cvPctStr}% फरक दिसून येतो.`
      : lang === 'hi'
        ? `पिछले ${cyclesStr} चक्रों में प्रति किलो उत्पादन लागत में ${cvPctStr}% का अंतर रहा है।`
        : `Cost per kg varied by ${cvPct}% across your last ${valid.length} harvested cycle(s) (lower variance scores higher).`;

  return {
    key: 'cost_stability',
    name: CREDIT_FACTOR_LABELS.cost_stability[lang],
    raw_value: `${cvPct}% CV`,
    points,
    max_points: maxPoints,
    explanation
  };
}

export function scoreRecordCompleteness(
  activeDays: number,
  lang: CreditProfileLang,
  englishNumerals = false
): CreditFactorBreakdown {
  const maxPoints = CREDIT_PROFILE_WEIGHTS.record_completeness;
  const windowDays = CREDIT_PROFILE_THRESHOLDS.recordCompletenessWindowDays;
  const boundedDays = Math.max(0, Math.min(windowDays, Math.round(activeDays)));
  const share = boundedDays / windowDays;
  const points = Math.round(
    Math.min(1, share / CREDIT_PROFILE_THRESHOLDS.recordCompletenessFullScoreShare) * maxPoints
  );
  const pct = Math.round(share * 100);

  const activeStr = formatLocaleNumber(boundedDays, lang, englishNumerals);
  const windowStr = formatLocaleNumber(windowDays, lang, englishNumerals);

  const explanation =
    lang === 'mr'
      ? `मागील ${windowStr} दिवसांपैकी ${activeStr} दिवसांत किमान एक नोंद केलेली आहे.`
      : lang === 'hi'
        ? `पिछले ${windowStr} दिनों में से ${activeStr} दिनों में कम से कम एक प्रविष्टि दर्ज हुई है।`
        : `Entries were recorded on ${boundedDays} out of the last ${windowDays} days (${pct}%).`;

  return {
    key: 'record_completeness',
    name: CREDIT_FACTOR_LABELS.record_completeness[lang],
    raw_value: `${boundedDays}/${windowDays}`,
    points,
    max_points: maxPoints,
    explanation
  };
}

export function scoreReceivablesHealth(
  collectedWithin60Paise: number,
  totalReceivablePaise: number,
  lang: CreditProfileLang,
  englishNumerals = false
): CreditFactorBreakdown {
  const maxPoints = CREDIT_PROFILE_WEIGHTS.receivables_health;
  const total = Math.max(0, Math.round(totalReceivablePaise));
  const collected = Math.max(0, Math.min(total, Math.round(collectedWithin60Paise)));
  const share = total > 0 ? collected / total : 0;
  const points = Math.round(share * maxPoints);
  const pct = Math.round(share * 100);

  const pctStr = formatLocaleNumber(pct, lang, englishNumerals);
  const daysStr = formatLocaleNumber(
    CREDIT_PROFILE_THRESHOLDS.receivablesCollectedWithinDays,
    lang,
    englishNumerals
  );

  const explanation =
    total === 0
      ? lang === 'mr'
        ? 'अद्याप विक्री वसुलीच्या नोंदी उपलब्ध नाहीत.'
        : lang === 'hi'
          ? 'अभी तक बिक्री वसूली के रिकॉर्ड उपलब्ध नहीं हैं।'
          : 'No sales receivables have been recorded yet.'
      : lang === 'mr'
        ? `एकूण विक्री रकमेपैकी ${pctStr}% रक्कम ${daysStr} दिवसांच्या आत जमा झाली आहे.`
        : lang === 'hi'
          ? `कुल बिक्री राशि का ${pctStr}% हिस्सा ${daysStr} दिनों के भीतर वसूल हुआ है।`
          : `${pct}% of recorded sales receivables were collected within ${CREDIT_PROFILE_THRESHOLDS.receivablesCollectedWithinDays} days.`;

  return {
    key: 'receivables_health',
    name: CREDIT_FACTOR_LABELS.receivables_health[lang],
    raw_value: `${pct}%`,
    points,
    max_points: maxPoints,
    explanation
  };
}

export function scoreOperatingHistory(
  historyDays: number,
  lang: CreditProfileLang,
  englishNumerals = false
): CreditFactorBreakdown {
  const maxPoints = CREDIT_PROFILE_WEIGHTS.operating_history;
  const rawMonths = Math.max(0, historyDays / CREDIT_PROFILE_THRESHOLDS.daysPerMonth);
  const cappedMonths = Math.min(CREDIT_PROFILE_THRESHOLDS.operatingHistoryCapMonths, rawMonths);
  const displayMonths = Math.floor(cappedMonths * 10) / 10;
  const points = Math.round(
    (cappedMonths / CREDIT_PROFILE_THRESHOLDS.operatingHistoryCapMonths) * maxPoints
  );

  const monthsStr = formatLocaleNumber(displayMonths, lang, englishNumerals);
  const capStr = formatLocaleNumber(
    CREDIT_PROFILE_THRESHOLDS.operatingHistoryCapMonths,
    lang,
    englishNumerals
  );

  const explanation =
    lang === 'mr'
      ? `पहिल्या नोंदीपासून ${monthsStr} महिने पूर्ण झाले आहेत (कमाल ${capStr} महिने).`
      : lang === 'hi'
        ? `पहली प्रविष्टि से ${monthsStr} महीने पूरे हुए हैं (अधिकतम ${capStr} महीने)।`
        : `${displayMonths} months of recorded farm history since the first entry (capped at ${CREDIT_PROFILE_THRESHOLDS.operatingHistoryCapMonths} months).`;

  return {
    key: 'operating_history',
    name: CREDIT_FACTOR_LABELS.operating_history[lang],
    raw_value: `${displayMonths} mo`,
    points,
    max_points: maxPoints,
    explanation
  };
}

export function computeCreditProfileFromInputs(inputs: CreditProfilePureInputs): CreditProfileResult {
  const lang = inputs.language;
  const englishNumerals = Boolean(inputs.useEnglishNumerals);
  const historyDays = inputs.firstRecordDate
    ? Math.max(0, Math.floor((inputs.now.getTime() - inputs.firstRecordDate.getTime()) / 86_400_000))
    : 0;

  const missing: Array<'closed_cycle' | 'history_90_days'> = [];
  if (inputs.closedCyclesCount < CREDIT_PROFILE_GUARD.minClosedCycles) {
    missing.push('closed_cycle');
  }
  if (historyDays < CREDIT_PROFILE_GUARD.minHistoryDays) {
    missing.push('history_90_days');
  }

  if (missing.length > 0) {
    const daysRemaining = Math.max(0, CREDIT_PROFILE_GUARD.minHistoryDays - historyDays);
    const cyclesRemaining = Math.max(
      0,
      CREDIT_PROFILE_GUARD.minClosedCycles - inputs.closedCyclesCount
    );
    const daysReqStr = formatLocaleNumber(CREDIT_PROFILE_GUARD.minHistoryDays, lang, englishNumerals);
    const daysRemStr = formatLocaleNumber(daysRemaining, lang, englishNumerals);
    const daysHaveStr = formatLocaleNumber(historyDays, lang, englishNumerals);
    const cycRemStr = formatLocaleNumber(cyclesRemaining, lang, englishNumerals);

    let message = '';
    if (missing.includes('closed_cycle') && missing.includes('history_90_days')) {
      message =
        lang === 'mr'
          ? `क्रेडिट प्रोफाइलसाठी किमान १ पूर्ण झालेला पीक हंगाम (अजून ${cycRemStr} बाकी) आणि पहिल्या नोंदीपासून ${daysReqStr} दिवसांचा इतिहास (अजून ${daysRemStr} दिवस बाकी) आवश्यक आहे.`
          : lang === 'hi'
            ? `प्रोफाइल के लिए कम से कम १ बंद फसल चक्र (${cycRemStr} शेष) और ${daysReqStr} दिनों का रिकॉर्ड इतिहास (${daysRemStr} दिन शेष) आवश्यक है।`
            : `Requires at least 1 closed crop cycle (${cyclesRemaining} remaining) and ${CREDIT_PROFILE_GUARD.minHistoryDays} days of records (currently ${historyDays} days; ${daysRemaining} more days needed).`;
    } else if (missing.includes('closed_cycle')) {
      message =
        lang === 'mr'
          ? 'प्रोफाइल तयार करण्यासाठी किमान १ पीक हंगाम पूर्ण (बंद) असणे आवश्यक आहे.'
          : lang === 'hi'
            ? 'प्रोफाइल बनाने के लिए कम से कम १ फसल चक्र बंद होना आवश्यक है।'
            : 'Requires at least 1 closed crop cycle before generating a profile.';
    } else {
      message =
        lang === 'mr'
          ? `पहिल्या नोंदीपासून किमान ${daysReqStr} दिवस आवश्यक आहेत (सध्या ${daysHaveStr} दिवस; अजून ${daysRemStr} दिवस बाकी).`
          : lang === 'hi'
            ? `पहली प्रविष्टि से कम से कम ${daysReqStr} दिन आवश्यक हैं (अभी ${daysHaveStr} दिन; ${daysRemStr} और दिन शेष)।`
            : `Requires at least ${CREDIT_PROFILE_GUARD.minHistoryDays} days since your first record (currently ${historyDays} days; ${daysRemaining} more days needed).`;
    }

    return {
      status: 'insufficient_history',
      farm: inputs.farm,
      guard: {
        closed_cycles_count: inputs.closedCyclesCount,
        required_closed_cycles: CREDIT_PROFILE_GUARD.minClosedCycles,
        history_days: historyDays,
        required_history_days: CREDIT_PROFILE_GUARD.minHistoryDays,
        cycles_remaining: cyclesRemaining,
        days_remaining: daysRemaining,
        first_record_date: inputs.firstRecordDate
          ? inputs.firstRecordDate.toISOString().slice(0, 10)
          : null,
        missing,
        message
      },
      disclaimer: CREDIT_PROFILE_DISCLAIMER[lang],
      disclaimer_all: CREDIT_PROFILE_DISCLAIMER,
      generated_at: inputs.now.toISOString()
    };
  }

  const factors: CreditFactorBreakdown[] = [
    scoreVerifiedIncome(
      inputs.verifiedRealisedPaise,
      lang,
      inputs.closedCyclesCount,
      englishNumerals
    ),
    scoreSettlementDiscipline(
      inputs.attestedWithin30Count,
      inputs.totalSettlementsCount,
      lang,
      englishNumerals
    ),
    scoreCostStability(inputs.recentCycleCostsPerKgPaise, lang, englishNumerals),
    scoreRecordCompleteness(inputs.activeRecordDaysInLast90, lang, englishNumerals),
    scoreReceivablesHealth(
      inputs.collectedWithin60Paise,
      inputs.totalReceivablePaise,
      lang,
      englishNumerals
    ),
    scoreOperatingHistory(historyDays, lang, englishNumerals)
  ];

  const totalScore = Math.max(
    0,
    Math.min(100, factors.reduce((sum, f) => sum + f.points, 0))
  );
  const band = resolveCreditBand(totalScore);
  const bandLabel = band.labels[lang];
  const scoreDisplay = toLocaleDigits(totalScore, lang, englishNumerals);
  const maxDisplay = toLocaleDigits(100, lang, englishNumerals);

  return {
    status: 'ready',
    score: totalScore,
    max_score: 100,
    band: {
      key: band.key,
      label: bandLabel,
      range: `${band.min}-${band.max}`
    },
    score_with_band: `${bandLabel} (${scoreDisplay}/${maxDisplay})`,
    factors,
    period: {
      from: inputs.firstRecordDate
        ? inputs.firstRecordDate.toISOString().slice(0, 10)
        : inputs.now.toISOString().slice(0, 10),
      to: inputs.now.toISOString().slice(0, 10),
      history_days: historyDays,
      closed_cycles_count: inputs.closedCyclesCount
    },
    farm: inputs.farm,
    disclaimer: CREDIT_PROFILE_DISCLAIMER[lang],
    disclaimer_all: CREDIT_PROFILE_DISCLAIMER,
    generated_at: inputs.now.toISOString()
  };
}

export async function getCreditProfileForFarm(
  req: Request,
  options: { lang?: string; format?: 'json' | 'pdf'; now?: Date } = {}
): Promise<CreditProfileResult> {
  const scope = getScope(req);
  const farmFilter = getFarmFilter(req);
  const now = options.now ?? new Date();

  const [farmDoc, ownerDoc, userDoc, cycles, expenses, sales, receipts, attendanceRows, payments, sprays, partnerships] =
    await Promise.all([
      scope.farmId
        ? Farm.findById(scope.farmId).select('name village district language').lean()
        : Promise.resolve(null),
      User.findOne({ ...farmFilter, role: 'owner', is_active: true }).select('name phone').lean(),
      User.findById(scope.userId).select('language use_english_numerals').lean(),
      CropCycle.find({ ...farmFilter, deleted_at: null })
        .select('_id status planting_date expected_harvest_date end_date created_at updated_at')
        .sort({ end_date: -1, updated_at: -1 })
        .lean(),
      Expense.find({ ...farmFilter, status: { $in: ['posted', 'reversed'] } })
        .select('cycle_id amount_paise expense_date created_at')
        .lean(),
      Sale.find({ ...farmFilter, status: { $in: ['posted', 'reversed'] } })
        .select('cycle_id net_paise quantity unit sale_date payment_status created_at')
        .lean(),
      Receipt.find({ ...farmFilter, status: { $ne: 'void' } })
        .select('sale_id amount_paise received_on created_at')
        .lean(),
      Attendance.find({ ...farmFilter, status: 'approved' })
        .select('work_date created_at')
        .lean(),
      WorkerPayment.find({ ...farmFilter, status: { $in: ['posted', 'reversed'] } })
        .select('payment_date created_at')
        .lean(),
      SprayLog.find({ ...farmFilter, status: { $ne: 'void' } })
        .select('applied_on created_at')
        .lean(),
      Partnership.find(farmFilter)
        .select('cycle_id status settled_at settlement_status settlements')
        .lean()
    ]);

  const language = normalizeFormatLang(
    options.lang ?? userDoc?.language ?? farmDoc?.language ?? 'en'
  );
  const useEnglishNumerals = Boolean(userDoc?.use_english_numerals);

  const farmMeta: CreditProfileFarmMeta = {
    id: scope.farmId ?? farmDoc?._id?.toString() ?? '',
    name: farmDoc?.name ?? 'Farm',
    village: farmDoc?.village ?? '',
    district: farmDoc?.district ?? '',
    owner_name: ownerDoc?.name ?? '',
    owner_phone: ownerDoc?.phone ?? '',
    support_email: APP_SUPPORT_EMAIL
  };

  // Earliest operating record timestamp across farm collections
  const candidateDates: Date[] = [];
  for (const c of cycles) {
    if (c.planting_date) candidateDates.push(new Date(c.planting_date));
    if (c.created_at) candidateDates.push(new Date(c.created_at));
  }
  for (const e of expenses) {
    if (e.expense_date) candidateDates.push(new Date(e.expense_date));
  }
  for (const s of sales) {
    if (s.sale_date) candidateDates.push(new Date(s.sale_date));
  }
  for (const a of attendanceRows) {
    if (a.work_date) candidateDates.push(new Date(a.work_date));
  }
  for (const p of payments) {
    if (p.payment_date) candidateDates.push(new Date(p.payment_date));
  }
  for (const sp of sprays) {
    if (sp.applied_on) candidateDates.push(new Date(`${sp.applied_on}T00:00:00.000Z`));
  }

  let firstRecordDate: Date | null = null;
  for (const d of candidateDates) {
    if (!Number.isNaN(d.getTime()) && (!firstRecordDate || d.getTime() < firstRecordDate.getTime())) {
      firstRecordDate = d;
    }
  }

  const closedCycleIds = new Set(
    cycles.filter((c) => c.status === 'settled').map((c) => c._id.toString())
  );

  // Receipts grouped by sale
  const receiptsBySale = new Map<string, Array<{ amount_paise: number; received_on: Date }>>();
  for (const rec of receipts) {
    const sid = rec.sale_id.toString();
    const list = receiptsBySale.get(sid) ?? [];
    list.push({ amount_paise: rec.amount_paise, received_on: new Date(rec.received_on) });
    receiptsBySale.set(sid, list);
  }

  // Factor 1: Verified income from realised/paid sales on closed cycles
  let verifiedRealisedPaise = 0;
  for (const s of sales) {
    if (!closedCycleIds.has(s.cycle_id.toString())) continue;
    if (s.payment_status === 'paid') {
      verifiedRealisedPaise += s.net_paise;
    } else {
      const recs = receiptsBySale.get(s._id.toString()) ?? [];
      const sumRec = recs.reduce((acc, r) => acc + r.amount_paise, 0);
      verifiedRealisedPaise += Math.min(s.net_paise, sumRec);
    }
  }

  // Factor 2: Settlement discipline within 30 days of harvest/cycle end
  const cycleById = new Map(cycles.map((c) => [c._id.toString(), c]));
  let totalSettlementsCount = 0;
  let attestedWithin30Count = 0;
  const maxSettleMs = CREDIT_PROFILE_THRESHOLDS.settlementWithinDays * 86_400_000;

  for (const p of partnerships) {
    const cyc = cycleById.get(p.cycle_id.toString());
    const harvestRefDate = cyc?.end_date
      ? new Date(cyc.end_date)
      : cyc?.expected_harvest_date
        ? new Date(cyc.expected_harvest_date)
        : null;

    if (p.settlements && p.settlements.length > 0) {
      for (const sEntry of p.settlements) {
        totalSettlementsCount += 1;
        const settledAt = new Date(sEntry.settled_at);
        const within30 =
          harvestRefDate && !Number.isNaN(harvestRefDate.getTime())
            ? settledAt.getTime() - harvestRefDate.getTime() <= maxSettleMs
            : true;
        if (sEntry.settlement_status === 'attested' && within30) {
          attestedWithin30Count += 1;
        }
      }
    } else if (p.settled_at || p.settlement_status) {
      totalSettlementsCount += 1;
      const settledAt = p.settled_at ? new Date(p.settled_at) : null;
      const within30 =
        settledAt && harvestRefDate && !Number.isNaN(harvestRefDate.getTime())
          ? settledAt.getTime() - harvestRefDate.getTime() <= maxSettleMs
          : Boolean(settledAt);
      if (p.settlement_status === 'attested' && within30) {
        attestedWithin30Count += 1;
      }
    }
  }

  // Factor 3: Cost per kg stability across last 3 closed/harvested cycles
  const costByCycle = new Map<string, number>();
  for (const e of expenses) {
    const cid = e.cycle_id.toString();
    costByCycle.set(cid, (costByCycle.get(cid) ?? 0) + e.amount_paise);
  }
  const harvestKgByCycle = new Map<string, number>();
  for (const s of sales) {
    const cid = s.cycle_id.toString();
    harvestKgByCycle.set(
      cid,
      (harvestKgByCycle.get(cid) ?? 0) + toKgQuantity(s.quantity, s.unit)
    );
  }

  const recentCycleCostsPerKgPaise: number[] = [];
  for (const c of cycles) {
    if (c.status !== 'settled' && c.status !== 'harvested') continue;
    const kg = harvestKgByCycle.get(c._id.toString()) ?? 0;
    if (kg <= 0) continue;
    const cost = Math.max(0, costByCycle.get(c._id.toString()) ?? 0);
    recentCycleCostsPerKgPaise.push(Math.round(cost / kg));
    if (recentCycleCostsPerKgPaise.length >= CREDIT_PROFILE_THRESHOLDS.costStabilityLookbackCycles) {
      break;
    }
  }

  // Factor 4: Active record days over trailing 90 days
  const windowCutoffMs =
    now.getTime() - CREDIT_PROFILE_THRESHOLDS.recordCompletenessWindowDays * 86_400_000;
  const activeDates = new Set<string>();
  const addActiveDate = (d: Date | string | null | undefined) => {
    if (!d) return;
    const dt = typeof d === 'string' ? new Date(`${d.slice(0, 10)}T00:00:00.000Z`) : new Date(d);
    if (Number.isNaN(dt.getTime())) return;
    if (dt.getTime() >= windowCutoffMs && dt.getTime() <= now.getTime()) {
      activeDates.add(dt.toISOString().slice(0, 10));
    }
  };
  for (const e of expenses) addActiveDate(e.expense_date);
  for (const s of sales) addActiveDate(s.sale_date);
  for (const a of attendanceRows) addActiveDate(a.work_date);
  for (const p of payments) addActiveDate(p.payment_date);
  for (const r of receipts) addActiveDate(r.received_on);
  for (const sp of sprays) addActiveDate(sp.applied_on);

  // Factor 5: Receivables collected within 60 days
  let totalReceivablePaise = 0;
  let collectedWithin60Paise = 0;
  const window60Ms = CREDIT_PROFILE_THRESHOLDS.receivablesCollectedWithinDays * 86_400_000;
  for (const s of sales) {
    if (s.net_paise <= 0) continue;
    totalReceivablePaise += s.net_paise;
    const recs = receiptsBySale.get(s._id.toString()) ?? [];
    if (recs.length === 0 && s.payment_status === 'paid') {
      collectedWithin60Paise += s.net_paise;
    } else {
      const saleMs = new Date(s.sale_date).getTime();
      const within60 = recs
        .filter((r) => r.received_on.getTime() - saleMs <= window60Ms)
        .reduce((acc, r) => acc + r.amount_paise, 0);
      collectedWithin60Paise += Math.min(s.net_paise, within60);
    }
  }

  const profile = computeCreditProfileFromInputs({
    now,
    firstRecordDate,
    closedCyclesCount: closedCycleIds.size,
    verifiedRealisedPaise,
    attestedWithin30Count,
    totalSettlementsCount,
    recentCycleCostsPerKgPaise,
    activeRecordDaysInLast90: activeDates.size,
    collectedWithin60Paise,
    totalReceivablePaise,
    language,
    useEnglishNumerals,
    farm: farmMeta
  });

  await recordAudit({
    farmId: scope.farmId,
    userId: scope.userId,
    impersonatedBy: scope.impersonatedBy,
    impersonationReason: scope.impersonationReason,
    action: 'GENERATE_CREDIT_PROFILE',
    entity: 'farms',
    entityId: scope.farmId,
    after: {
      format: options.format ?? 'json',
      language,
      status: profile.status,
      ...(profile.status === 'ready'
        ? { score: profile.score, band: profile.band.key }
        : {
            history_days: profile.guard.history_days,
            closed_cycles_count: profile.guard.closed_cycles_count
          })
    },
    ip: req.ip,
    userAgent: req.get('user-agent') ?? ''
  });

  return profile;
}
