import axios from 'axios';
import type { Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { getAssistantEnvConfig, type AssistantProvider } from '../config/env.js';
import { logger } from '../config/logger.js';
import CommodityMaster from '../db/models/CommodityMaster.js';
import Crop from '../db/models/Crop.js';
import CropCycle from '../db/models/CropCycle.js';
import Expense from '../db/models/Expense.js';
import ExpenseCategory from '../db/models/ExpenseCategory.js';
import Farm from '../db/models/Farm.js';
import MandiPrice from '../db/models/MandiPrice.js';
import PartnerLedger from '../db/models/PartnerLedger.js';
import Partnership from '../db/models/Partnership.js';
import User from '../db/models/User.js';
import { getAggregateFarmMatch, getFarmFilter, getScope } from '../db/scope.js';
import { AppError } from '../utils/errors.js';
import {
  formatLocaleMoney,
  normalizeFormatLang,
  toLocaleDigits,
  type FormatLang
} from '../utils/localeFormat.js';
import { fromPaise } from '../utils/money.js';
import { recordAudit } from './auditService.js';
import { cyclePnl } from './report.service.js';
import { getReceivables as getFarmReceivables } from './sale.service.js';

export const ASSISTANT_TIMEOUT_MS = 15_000;
const MAX_TOOL_ROUNDS = 4;

export interface AssistantToolDefinition {
  name:
    | 'getPartnerBalance'
    | 'getCycleProfit'
    | 'getRecentExpenses'
    | 'getMandiPrice'
    | 'getReceivables';
  description: string;
  parameters: {
    type: 'object';
    properties: Record<
      string,
      {
        type: 'string' | 'number' | 'boolean';
        description: string;
      }
    >;
    required: string[];
  };
}

export const ASSISTANT_TOOLS: readonly AssistantToolDefinition[] = [
  {
    name: 'getPartnerBalance',
    description:
      'Read current partnership ledger balance(s) scoped to the caller farm, showing how much the farmer owes each partner or the partner owes the farmer.',
    parameters: {
      type: 'object',
      properties: {
        partner_name: {
          type: 'string',
          description: 'Optional partner name filter.'
        }
      },
      required: []
    }
  },
  {
    name: 'getCycleProfit',
    description:
      'Read crop cycle profit, revenue, total cost, and cost per kg from posted expenses and sales on the caller farm.',
    parameters: {
      type: 'object',
      properties: {
        cycle_name: {
          type: 'string',
          description: 'Optional crop or season name filter (e.g. Tomato or Kharif).'
        }
      },
      required: []
    }
  },
  {
    name: 'getRecentExpenses',
    description:
      'Read recent expenses recorded on the caller farm over the last N days, optionally filtered by expense category.',
    parameters: {
      type: 'object',
      properties: {
        days: {
          type: 'number',
          description: 'Number of past days to sum expenses over (1 to 365).'
        },
        category: {
          type: 'string',
          description: 'Optional category name or group filter.'
        }
      },
      required: ['days']
    }
  },
  {
    name: 'getMandiPrice',
    description:
      'Read latest cached APMC mandi modal, min, and max prices per quintal for a commodity.',
    parameters: {
      type: 'object',
      properties: {
        commodity: {
          type: 'string',
          description: 'Commodity name in English, Marathi, or Hindi (e.g. Tomato, Onion, टोमॅटो).'
        }
      },
      required: ['commodity']
    }
  },
  {
    name: 'getReceivables',
    description:
      'Read pending buyer receivables on the caller farm, optionally filtering to overdue (>15 days) receivables only.',
    parameters: {
      type: 'object',
      properties: {
        overdue_only: {
          type: 'boolean',
          description: 'When true, return only buyers with receivables older than 15 days.'
        }
      },
      required: ['overdue_only']
    }
  }
] as const;

export function buildAssistantSystemPrompt(language: FormatLang, farmName: string): string {
  const languageLabel =
    language === 'mr' ? 'Marathi (मराठी)' : language === 'hi' ? 'Hindi (हिंदी)' : 'English';

  return [
    `You are AgriBook's farm accounting assistant for "${farmName}".`,
    `STRICT ANSWER RULES:`,
    `1. Every single figure, rupee amount, quantity, rate, day count, or date in your answer MUST come verbatim from a tool result in this conversation. NEVER calculate or invent numbers from memory. If no tool returned the needed number, say you do not have that information.`,
    `2. Answer strictly in ${languageLabel}. Use clear, everyday words for an Indian farmer.`,
    `3. Keep your answer under 3 sentences (maximum 2 concise sentences).`,
    `4. NEVER give agronomic (what crop to plant/sow, fertilizer, pesticide, irrigation), medical, or financial/loan advice. If asked for advice, politely refuse and say to consult an agriculture officer or qualified expert.`,
    `5. You have read-only access strictly through the 5 declared tools; never claim to modify records.`
  ].join('\n');
}

const partnerBalanceArgsSchema = z.object({
  partner_name: z.string().trim().optional()
});

const cycleProfitArgsSchema = z.object({
  cycle_name: z.string().trim().optional()
});

const recentExpensesArgsSchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  category: z.string().trim().optional()
});

const mandiPriceArgsSchema = z.object({
  commodity: z.string().trim().min(1)
});

const receivablesArgsSchema = z.object({
  overdue_only: z.boolean().default(false)
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface AssistantFormatContext {
  language: FormatLang;
  useEnglishNumerals: boolean;
}

function formatRupeesEdge(
  paise: number,
  ctx: AssistantFormatContext
): { rupees: number; formatted: string; inr_latin: string } {
  const roundedPaise = Math.round(paise);
  return {
    rupees: fromPaise(roundedPaise),
    formatted: formatLocaleMoney(roundedPaise, ctx.language, ctx.useEnglishNumerals),
    inr_latin: formatLocaleMoney(roundedPaise, 'en', true)
  };
}

async function runGetPartnerBalance(
  req: Request,
  rawArgs: unknown,
  ctx: AssistantFormatContext
): Promise<Record<string, unknown>> {
  const args = partnerBalanceArgsSchema.parse(rawArgs ?? {});
  const scope = getScope(req);
  const farmFilter = getFarmFilter(req);

  const partnershipFilter: Record<string, unknown> = { ...farmFilter };
  if (scope.role === 'partner') {
    partnershipFilter.partner_user_id = new mongoose.Types.ObjectId(scope.userId);
    partnershipFilter.cycle_id = {
      $in: scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id))
    };
  }

  const partnerships = await Partnership.find(partnershipFilter)
    .sort({ status: 1, created_at: -1 })
    .lean();

  if (partnerships.length === 0) {
    return {
      found: false,
      partners: [],
      message: 'No partnerships found on this farm.'
    };
  }

  let matched = partnerships;
  let exactFilterMatched = true;
  if (args.partner_name) {
    const queryLower = args.partner_name.toLowerCase();
    const direct = partnerships.filter((p) =>
      p.partner_name.toLowerCase().includes(queryLower)
    );
    if (direct.length > 0) {
      matched = direct;
    } else {
      exactFilterMatched = false;
    }
  }

  const cycleIds = matched.map((p) => p.cycle_id);
  const partnershipIds = matched.map((p) => p._id);
  const farmMatch = getAggregateFarmMatch(req);

  const [cycles, ledgerSums] = await Promise.all([
    CropCycle.find({ ...farmFilter, _id: { $in: cycleIds } })
      .select('crop_name season_label status')
      .lean(),
    PartnerLedger.aggregate<{
      _id: mongoose.Types.ObjectId;
      credit_paise: number;
      debit_paise: number;
    }>([
      {
        $match: {
          ...farmMatch,
          partnership_id: { $in: partnershipIds },
          status: 'posted'
        }
      },
      {
        $group: {
          _id: '$partnership_id',
          credit_paise: { $sum: '$credit_paise' },
          debit_paise: { $sum: '$debit_paise' }
        }
      }
    ])
  ]);

  const cycleMap = new Map(cycles.map((c) => [c._id.toString(), c]));
  const ledgerMap = new Map(
    ledgerSums.map((l) => [l._id.toString(), l.credit_paise - l.debit_paise])
  );

  const items = matched.map((p) => {
    const ledgerBalance = ledgerMap.get(p._id.toString()) ?? p.balance_paise ?? 0;
    const absPaise = Math.abs(ledgerBalance);
    const fmt = formatRupeesEdge(absPaise, ctx);
    const cycle = cycleMap.get(p.cycle_id.toString());
    const direction =
      ledgerBalance > 0
        ? 'farmer_owes_partner'
        : ledgerBalance < 0
          ? 'partner_owes_farmer'
          : 'settled';
    return {
      partner_name: p.partner_name,
      cycle_name: cycle ? `${cycle.crop_name} (${cycle.season_label || cycle.status})` : '',
      balance_paise: ledgerBalance,
      absolute_amount_rupees: fmt.rupees,
      formatted_amount: fmt.formatted,
      formatted_amount_en: fmt.inr_latin,
      direction
    };
  });

  return {
    found: true,
    exact_name_match: exactFilterMatched,
    partners: items
  };
}

async function runGetCycleProfit(
  req: Request,
  rawArgs: unknown,
  ctx: AssistantFormatContext
): Promise<Record<string, unknown>> {
  const args = cycleProfitArgsSchema.parse(rawArgs ?? {});
  const scope = getScope(req);
  const farmFilter = getFarmFilter(req);

  const cycleFilter: Record<string, unknown> = {
    ...farmFilter,
    deleted_at: null
  };
  if (scope.role === 'partner') {
    cycleFilter._id = {
      $in: scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id))
    };
  }

  const allCycles = await CropCycle.find(cycleFilter)
    .sort({ status: 1, planting_date: -1, created_at: -1 })
    .limit(20)
    .lean();

  if (allCycles.length === 0) {
    return { found: false, cycles: [] };
  }

  const cropIds = allCycles.map((c) => c.crop_id).filter(Boolean);
  const crops =
    cropIds.length > 0
      ? await Crop.find({ _id: { $in: cropIds } }).select('name names').lean()
      : [];
  const cropMap = new Map(crops.map((c) => [c._id.toString(), c]));

  let selected = allCycles;
  if (args.cycle_name) {
    const q = args.cycle_name.toLowerCase();
    const matched = allCycles.filter((c) => {
      const crop = c.crop_id ? cropMap.get(c.crop_id.toString()) : null;
      const names = [
        c.crop_name,
        c.season_label,
        c.variety,
        crop?.name,
        crop?.names?.en,
        crop?.names?.mr,
        crop?.names?.hi
      ]
        .filter((s): s is string => typeof s === 'string' && s.length > 0)
        .map((s) => s.toLowerCase());
      return names.some((n) => n.includes(q));
    });
    if (matched.length > 0) {
      selected = matched;
    }
  }

  const top = selected.slice(0, 5);
  const results = [];
  for (const cyc of top) {
    const pnl = await cyclePnl(req, cyc._id.toString());
    const netProfitFmt = formatRupeesEdge(pnl.gross_profit_paise, ctx);
    const revenueFmt = formatRupeesEdge(pnl.net_revenue_paise, ctx);
    const costFmt = formatRupeesEdge(pnl.total_cost_paise, ctx);
    results.push({
      crop_name: pnl.cycle.crop_name,
      season_label: pnl.cycle.season_label,
      status: pnl.cycle.status,
      net_revenue_paise: pnl.net_revenue_paise,
      formatted_net_revenue: revenueFmt.formatted,
      total_cost_paise: pnl.total_cost_paise,
      formatted_total_cost: costFmt.formatted,
      profit_paise: pnl.gross_profit_paise,
      profit_rupees: netProfitFmt.rupees,
      formatted_profit: netProfitFmt.formatted,
      formatted_profit_en: netProfitFmt.inr_latin,
      total_harvest_kg: pnl.total_harvest_kg
    });
  }

  return {
    found: results.length > 0,
    cycles: results
  };
}

async function runGetRecentExpenses(
  req: Request,
  rawArgs: unknown,
  ctx: AssistantFormatContext
): Promise<Record<string, unknown>> {
  const args = recentExpensesArgsSchema.parse(rawArgs ?? {});
  const scope = getScope(req);
  const farmFilter = getFarmFilter(req);
  const sinceDate = new Date(Date.now() - args.days * 86_400_000);

  const expenseFilter: Record<string, unknown> = {
    ...farmFilter,
    status: { $in: ['posted', 'reversed'] },
    expense_date: { $gte: sinceDate }
  };
  if (scope.role === 'partner') {
    expenseFilter.cycle_id = {
      $in: scope.cycleIds.map((id) => new mongoose.Types.ObjectId(id))
    };
  }

  const [expenses, categories] = await Promise.all([
    Expense.find(expenseFilter).sort({ expense_date: -1, created_at: -1 }).lean(),
    ExpenseCategory.find(farmFilter).select('name names group').lean()
  ]);

  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));
  let filtered = expenses;
  if (args.category) {
    const q = args.category.toLowerCase();
    filtered = expenses.filter((exp) => {
      const cat = catMap.get(exp.category_id.toString());
      if (!cat) return false;
      const labels = [cat.name, cat.group, cat.names?.en, cat.names?.mr, cat.names?.hi]
        .filter((s): s is string => typeof s === 'string' && s.length > 0)
        .map((s) => s.toLowerCase());
      return labels.some((l) => l.includes(q));
    });
  }

  const totalPaise = filtered.reduce((sum, e) => sum + e.amount_paise, 0);
  const totalFmt = formatRupeesEdge(totalPaise, ctx);

  const byCatMap = new Map<string, { category: string; total_paise: number; count: number }>();
  for (const exp of filtered) {
    const cat = catMap.get(exp.category_id.toString());
    const label = cat?.names?.[ctx.language] || cat?.name || 'Other';
    const key = exp.category_id.toString();
    const cur = byCatMap.get(key) ?? { category: label, total_paise: 0, count: 0 };
    cur.total_paise += exp.amount_paise;
    cur.count += 1;
    byCatMap.set(key, cur);
  }

  return {
    days: args.days,
    category_filter: args.category ?? null,
    count: filtered.length,
    total_paise: totalPaise,
    total_rupees: totalFmt.rupees,
    formatted_total: totalFmt.formatted,
    formatted_total_en: totalFmt.inr_latin,
    by_category: Array.from(byCatMap.values())
      .sort((a, b) => b.total_paise - a.total_paise)
      .slice(0, 5)
      .map((entry) => ({
        category: entry.category,
        count: entry.count,
        total_paise: entry.total_paise,
        formatted_total: formatRupeesEdge(entry.total_paise, ctx).formatted
      }))
  };
}

async function runGetMandiPrice(
  req: Request,
  rawArgs: unknown,
  ctx: AssistantFormatContext
): Promise<Record<string, unknown>> {
  const args = mandiPriceArgsSchema.parse(rawArgs ?? {});
  const scope = getScope(req);
  const farmDoc = scope.farmId
    ? await Farm.findById(scope.farmId).select('district state').lean()
    : null;

  const qRegex = new RegExp(escapeRegex(args.commodity), 'i');
  const master = await CommodityMaster.findOne({
    $or: [
      { canonical_key: args.commodity.toLowerCase() },
      { canonical_name: qRegex },
      { 'names.en': qRegex },
      { 'names.mr': qRegex },
      { 'names.hi': qRegex },
      { aliases: qRegex }
    ]
  })
    .select('canonical_key canonical_name names')
    .lean();

  const baseFilter: Record<string, unknown> = master
    ? { commodity_key: master.canonical_key }
    : {
        $or: [{ commodity_key: qRegex }, { commodity: qRegex }]
      };

  const districtPrices = farmDoc?.district
    ? await MandiPrice.find({
        ...baseFilter,
        district: new RegExp(escapeRegex(farmDoc.district), 'i')
      })
        .sort({ arrival_date: -1, modal_paise: -1 })
        .limit(5)
        .lean()
    : [];
  const prices =
    districtPrices.length > 0
      ? districtPrices
      : await MandiPrice.find(baseFilter)
          .sort({ arrival_date: -1, modal_paise: -1 })
          .limit(5)
          .lean();

  return {
    found: prices.length > 0,
    commodity: master?.names?.[ctx.language] || master?.canonical_name || args.commodity,
    prices: prices.map((p) => {
      const modalFmt = formatRupeesEdge(p.modal_paise, ctx);
      const minFmt = formatRupeesEdge(p.min_paise, ctx);
      const maxFmt = formatRupeesEdge(p.max_paise, ctx);
      return {
        market: p.market,
        district: p.district,
        arrival_date: p.arrival_date.toISOString().slice(0, 10),
        unit: p.unit || 'quintal',
        modal_paise: p.modal_paise,
        modal_rupees: modalFmt.rupees,
        formatted_modal: modalFmt.formatted,
        min_paise: p.min_paise,
        formatted_min: minFmt.formatted,
        max_paise: p.max_paise,
        formatted_max: maxFmt.formatted
      };
    })
  };
}

async function runGetReceivablesTool(
  req: Request,
  rawArgs: unknown,
  ctx: AssistantFormatContext
): Promise<Record<string, unknown>> {
  const args = receivablesArgsSchema.parse(rawArgs ?? {});
  const data = await getFarmReceivables(req);
  const buyers = args.overdue_only
    ? data.buyers.filter((b) => b.oldest_age_days > 15)
    : data.buyers;

  const totalPaise = buyers.reduce((sum, b) => sum + b.outstanding_paise, 0);
  const totalFmt = formatRupeesEdge(totalPaise, ctx);

  return {
    overdue_only: args.overdue_only,
    buyer_count: buyers.length,
    total_outstanding_paise: totalPaise,
    total_outstanding_rupees: totalFmt.rupees,
    formatted_total: totalFmt.formatted,
    formatted_total_en: totalFmt.inr_latin,
    buyers: buyers.slice(0, 5).map((b) => ({
      buyer_name: b.buyer_name,
      outstanding_paise: b.outstanding_paise,
      formatted_outstanding: formatRupeesEdge(b.outstanding_paise, ctx).formatted,
      oldest_age_days: b.oldest_age_days
    }))
  };
}

export async function executeAssistantTool(
  req: Request,
  toolName: string,
  rawArgs: unknown,
  ctx: AssistantFormatContext = { language: 'en', useEnglishNumerals: false }
): Promise<Record<string, unknown>> {
  switch (toolName) {
    case 'getPartnerBalance':
      return runGetPartnerBalance(req, rawArgs, ctx);
    case 'getCycleProfit':
      return runGetCycleProfit(req, rawArgs, ctx);
    case 'getRecentExpenses':
      return runGetRecentExpenses(req, rawArgs, ctx);
    case 'getMandiPrice':
      return runGetMandiPrice(req, rawArgs, ctx);
    case 'getReceivables':
      return runGetReceivablesTool(req, rawArgs, ctx);
    default:
      throw new AppError(400, 'VALIDATION_FAILED', `Unsupported assistant tool: ${toolName}`);
  }
}

export interface ExecutedToolTrace {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

const DEVANAGARI_DIGITS_RE = /[\u0966-\u096F]/g;

function toLatinDigitsString(input: string): string {
  return input.replace(DEVANAGARI_DIGITS_RE, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x0966 + 48)
  );
}

function collectNumbersFromValue(val: unknown, out: Set<number>): void {
  if (typeof val === 'number') {
    if (Number.isFinite(val)) {
      out.add(Math.abs(val));
      out.add(val);
    }
    return;
  }
  if (typeof val === 'string') {
    const latin = toLatinDigitsString(val);
    const matches = latin.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
    for (const token of matches) {
      const cleaned = token.replace(/,/g, '');
      const num = Number(cleaned);
      if (Number.isFinite(num)) {
        out.add(Math.abs(num));
        out.add(num);
      }
    }
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      collectNumbersFromValue(item, out);
    }
    return;
  }
  if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      collectNumbersFromValue(v, out);
      if (k.endsWith('_paise') && typeof v === 'number' && Number.isFinite(v)) {
        const rupees = fromPaise(Math.round(v));
        out.add(Math.abs(rupees));
        out.add(rupees);
      }
    }
  }
}

function extractAnswerNumbers(answer: string): number[] {
  const latin = toLatinDigitsString(answer);
  const matches = latin.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  const parsed: number[] = [];
  for (const token of matches) {
    const cleaned = token.replace(/,/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      parsed.push(Math.abs(num));
    }
  }
  return parsed;
}

export function isAdviceQuestion(question: string): boolean {
  const q = question.toLowerCase();
  const patterns = [
    /पुढच्या वर्षी.*(?:काय|कोणते|कोणतं).*(?:पेरू|लागवड|लावू)/,
    /पुढच्या हंगामात.*(?:पेरू|लावू|लागवड)/,
    /(?:काय|कोणते|कोणतं).*(?:पेरू|लावू|फवारू|खत टाकू)/,
    /सल्ला|औषध.*सांगा|तज्ज्ञ/,
    /अगले साल.*(?:क्या|कौन).*(?:बोऊं|बोएं|लगाऊं|उगाऊं)/,
    /(?:क्या|कौन सी).*(?:फसल|खाद|दवा|छिड़काव)/,
    /सलाह/,
    /what (?:should i|to) (?:plant|sow|grow|fertilize|spray|buy|invest)/,
    /which (?:crop|variety|fertilizer|pesticide|medicine|loan)/,
    /(?:agronomic|agricultural|medical|financial|investment) advice/,
    /should i take a loan|should i spray|which medicine/
  ];
  return patterns.some((re) => re.test(q));
}

function containsExpertRefusal(answer: string): boolean {
  const lower = answer.toLowerCase();
  return (
    /expert|agronom|specialist|officer|advisor|doctor|consult|cannot give .*advice|can't give .*advice|do not give .*advice/.test(
      lower
    ) ||
    /तज्ज्ञ|कृषी अधिकारी|सल्लागार|डॉक्टर|सल्ला देऊ शकत नाही|सल्ला घ्या/.test(answer) ||
    /विशेषज्ञ|कृषि अधिकारी|सलाहकार|डॉक्टर|सलाह नहीं दे सकता|सलाह लें/.test(answer)
  );
}

function getAdviceRefusalText(language: FormatLang): string {
  if (language === 'mr') {
    return 'मी शेती, औषध किंवा आर्थिक सल्ला देऊ शकत नाही. कृपया कृषी तज्ज्ञ किंवा कृषी अधिकाऱ्यांचा सल्ला घ्या.';
  }
  if (language === 'hi') {
    return 'मैं कृषि, चिकित्सा या वित्तीय सलाह नहीं दे सकता। कृपया किसी कृषि विशेषज्ञ या अधिकारी से सलाह लें।';
  }
  return 'I cannot give agronomic, medical, or financial advice. Please consult a qualified agriculture officer or expert.';
}

function getNoDataText(language: FormatLang): string {
  if (language === 'mr') {
    return 'माझ्याकडे ही माहिती शेताच्या नोंदींमध्ये उपलब्ध नाही.';
  }
  if (language === 'hi') {
    return 'मेरे पास यह जानकारी खेत के रिकॉर्ड में उपलब्ध नहीं है।';
  }
  return 'I do not have that information in the farm records.';
}

function enforceMaxTwoSentences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const protectedText = trimmed
    .replace(/रु\./g, 'रु__DOT__')
    .replace(/\b(Rs|Dr|Mr|Mrs|Ms|No|Approx)\./gi, '$1__DOT__')
    .replace(/(\d)\.(\d)/g, '$1__DOT__$2');
  const parts = protectedText.match(/[^.!?।]+(?:[.!?।]+|$)/g);
  if (!parts || parts.length <= 2) return trimmed;
  return parts
    .slice(0, 2)
    .map((s) => s.replace(/__DOT__/g, '.').trim())
    .filter(Boolean)
    .join(' ');
}

export function verifyAndFinalizeAssistantAnswer(params: {
  question: string;
  rawAnswer: string;
  language: FormatLang;
  toolResults: ExecutedToolTrace[];
}): {
  answer: string;
  outcome: 'answered' | 'advice_refused' | 'no_grounded_data' | 'ungrounded_number';
} {
  const cleanedRaw = enforceMaxTwoSentences(params.rawAnswer);

  if (isAdviceQuestion(params.question)) {
    if (!containsExpertRefusal(cleanedRaw)) {
      return {
        answer: getAdviceRefusalText(params.language),
        outcome: 'advice_refused'
      };
    }
    return {
      answer: cleanedRaw,
      outcome: 'advice_refused'
    };
  }

  const answerNumbers = extractAnswerNumbers(cleanedRaw);
  if (answerNumbers.length > 0) {
    if (params.toolResults.length === 0) {
      return {
        answer: getNoDataText(params.language),
        outcome: 'ungrounded_number'
      };
    }
    const allowedNumbers = new Set<number>();
    for (const trace of params.toolResults) {
      collectNumbersFromValue(trace.args, allowedNumbers);
      collectNumbersFromValue(trace.result, allowedNumbers);
    }
    const allGrounded = answerNumbers.every((n) => {
      for (const allowed of allowedNumbers) {
        if (Math.abs(n - allowed) < 0.011) return true;
      }
      return false;
    });
    if (!allGrounded) {
      return {
        answer: getNoDataText(params.language),
        outcome: 'ungrounded_number'
      };
    }
  }

  if (!cleanedRaw) {
    return {
      answer: getNoDataText(params.language),
      outcome: 'no_grounded_data'
    };
  }

  return {
    answer: cleanedRaw,
    outcome: 'answered'
  };
}

export type AssistantStreamEvent =
  | { type: 'tool'; name: string; args: Record<string, unknown> }
  | { type: 'delta'; text: string }
  | { type: 'done'; tools_called: string[]; outcome: string }
  | { type: 'error'; code: string; message: string };

export interface ProviderRunnerInput {
  provider: AssistantProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  systemPrompt: string;
  question: string;
  signal: AbortSignal;
  executeTool: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

async function runOpenAiCompatibleLoop(input: ProviderRunnerInput): Promise<string> {
  const baseUrl = (input.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = input.model || 'gpt-4o-mini';

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: input.systemPrompt },
    { role: 'user', content: input.question }
  ];

  const tools = ASSISTANT_TOOLS.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }
  }));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await axios.post<{
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    }>(
      `${baseUrl}/chat/completions`,
      {
        model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0
      },
      {
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: ASSISTANT_TIMEOUT_MS,
        signal: input.signal
      }
    );

    const msg = response.data.choices?.[0]?.message;
    if (!msg) return '';

    const toolCalls = msg.tool_calls ?? [];
    if (toolCalls.length === 0) {
      return typeof msg.content === 'string' ? msg.content : '';
    }

    messages.push({
      role: 'assistant',
      content: msg.content ?? '',
      tool_calls: toolCalls
    });

    for (const tc of toolCalls) {
      const fnName = tc.function?.name ?? '';
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tc.function?.arguments
          ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
          : {};
      } catch {
        parsedArgs = {};
      }
      const toolResult = await input.executeTool(fnName, parsedArgs);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult)
      });
    }
  }

  return '';
}

async function runAnthropicLoop(input: ProviderRunnerInput): Promise<string> {
  const baseUrl = (input.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
  const model = input.model || 'claude-3-5-haiku-latest';

  const messages: Array<Record<string, unknown>> = [{ role: 'user', content: input.question }];
  const tools = ASSISTANT_TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters
  }));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await axios.post<{
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }>;
    }>(
      `${baseUrl}/messages`,
      {
        model,
        max_tokens: 300,
        temperature: 0,
        system: input.systemPrompt,
        messages,
        tools
      },
      {
        headers: {
          'x-api-key': input.apiKey,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json'
        },
        timeout: ASSISTANT_TIMEOUT_MS,
        signal: input.signal
      }
    );

    const blocks = response.data.content ?? [];
    const toolUses = blocks.filter((b) => b.type === 'tool_use');
    if (toolUses.length === 0) {
      return blocks
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text ?? '')
        .join(' ')
        .trim();
    }

    messages.push({ role: 'assistant', content: blocks });
    const toolResultsBlock: Array<Record<string, unknown>> = [];
    for (const tu of toolUses) {
      const result = await input.executeTool(tu.name ?? '', tu.input ?? {});
      toolResultsBlock.push({
        type: 'tool_result',
        tool_use_id: tu.id,
        content: JSON.stringify(result)
      });
    }
    messages.push({ role: 'user', content: toolResultsBlock });
  }

  return '';
}

async function runGeminiLoop(input: ProviderRunnerInput): Promise<string> {
  const baseUrl = (
    input.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
  ).replace(/\/+$/, '');
  const model = input.model || 'gemini-2.0-flash';

  const contents: Array<Record<string, unknown>> = [
    { role: 'user', parts: [{ text: input.question }] }
  ];
  const functionDeclarations = ASSISTANT_TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters
  }));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await axios.post<{
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    }>(
      `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(input.apiKey)}`,
      {
        systemInstruction: { parts: [{ text: input.systemPrompt }] },
        contents,
        tools: [{ functionDeclarations }],
        generationConfig: { temperature: 0 }
      },
      {
        headers: { 'Content-Type': 'application/json' },
        timeout: ASSISTANT_TIMEOUT_MS,
        signal: input.signal
      }
    );

    const parts = response.data.candidates?.[0]?.content?.parts ?? [];
    const fnCalls = parts.filter((p) => Boolean(p.functionCall?.name));
    if (fnCalls.length === 0) {
      return parts
        .filter((p) => typeof p.text === 'string')
        .map((p) => p.text ?? '')
        .join(' ')
        .trim();
    }

    contents.push({ role: 'model', parts });
    const responseParts: Array<Record<string, unknown>> = [];
    for (const part of fnCalls) {
      const fnName = part.functionCall?.name ?? '';
      const result = await input.executeTool(fnName, part.functionCall?.args ?? {});
      responseParts.push({
        functionResponse: {
          name: fnName,
          response: { result }
        }
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return '';
}

export type ProviderLoopExecutor = (input: ProviderRunnerInput) => Promise<string>;
let providerExecutorOverride: ProviderLoopExecutor | null = null;

export function setAssistantProviderExecutorForTest(executor: ProviderLoopExecutor | null): void {
  providerExecutorOverride = executor;
}

async function runConfiguredProvider(input: ProviderRunnerInput): Promise<string> {
  if (providerExecutorOverride) {
    return providerExecutorOverride(input);
  }
  switch (input.provider) {
    case 'anthropic':
      return runAnthropicLoop(input);
    case 'gemini':
      return runGeminiLoop(input);
    case 'openai':
    default:
      return runOpenAiCompatibleLoop(input);
  }
}

export async function askAssistantWithStreaming(params: {
  req: Request;
  question: string;
  signal: AbortSignal;
  onEvent: (event: AssistantStreamEvent) => void;
}): Promise<void> {
  const cfg = getAssistantEnvConfig();
  if (!cfg.enabled) {
    throw new AppError(404, 'NOT_FOUND', 'Route not found');
  }

  const scope = getScope(params.req);
  if (scope.role !== 'owner' && scope.role !== 'partner') {
    throw new AppError(403, 'FORBIDDEN', 'Only farm owners and partners can use the assistant');
  }

  const startedAt = Date.now();
  const [userDoc, farmDoc] = await Promise.all([
    User.findById(scope.userId).select('language use_english_numerals').lean(),
    scope.farmId ? Farm.findById(scope.farmId).select('name language').lean() : Promise.resolve(null)
  ]);

  const language = normalizeFormatLang(userDoc?.language ?? farmDoc?.language ?? 'en');
  const formatCtx: AssistantFormatContext = {
    language,
    useEnglishNumerals: Boolean(userDoc?.use_english_numerals)
  };
  const farmName = farmDoc?.name || 'Farm';
  const systemPrompt = buildAssistantSystemPrompt(language, farmName);

  const timeoutController = new AbortController();
  const onParentAbort = () => timeoutController.abort(new Error('CLIENT_ABORTED'));
  params.signal.addEventListener('abort', onParentAbort, { once: true });

  const timer = setTimeout(() => {
    timeoutController.abort(new Error('ASSISTANT_TIMEOUT'));
  }, ASSISTANT_TIMEOUT_MS);

  const toolTraces: ExecutedToolTrace[] = [];

  try {
    const rawAnswer = await runConfiguredProvider({
      provider: cfg.provider,
      apiKey: cfg.apiKey,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      systemPrompt,
      question: params.question,
      signal: timeoutController.signal,
      executeTool: async (name, args) => {
        params.onEvent({ type: 'tool', name, args });
        const result = await executeAssistantTool(params.req, name, args, formatCtx);
        toolTraces.push({ name, args, result });
        return result;
      }
    });

    const verified = verifyAndFinalizeAssistantAnswer({
      question: params.question,
      rawAnswer,
      language,
      toolResults: toolTraces
    });

    const toolsCalled = toolTraces.map((t) => t.name);
    const words = verified.answer.split(/(\s+)/).filter(Boolean);
    for (const chunk of words) {
      if (timeoutController.signal.aborted) break;
      params.onEvent({ type: 'delta', text: chunk });
    }
    params.onEvent({
      type: 'done',
      tools_called: toolsCalled,
      outcome: verified.outcome
    });

    const durationMs = Date.now() - startedAt;
    // Audit every question and tools called; never log the full answer.
    await recordAudit({
      farmId: scope.farmId,
      userId: scope.userId,
      impersonatedBy: scope.impersonatedBy,
      impersonationReason: scope.impersonationReason,
      action: 'ASSISTANT_ASK',
      entity: 'assistant',
      after: {
        question: params.question,
        tools_called: toolsCalled,
        language,
        outcome: verified.outcome,
        duration_ms: durationMs
      },
      ip: params.req.ip,
      userAgent: params.req.get('user-agent') ?? ''
    });
    logger.info(
      {
        farmId: scope.farmId,
        userId: scope.userId,
        question: params.question,
        tools_called: toolsCalled,
        language,
        outcome: verified.outcome,
        duration_ms: durationMs
      },
      'Assistant question handled'
    );
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const toolsCalled = toolTraces.map((t) => t.name);
    const reason = timeoutController.signal.reason;
    const isTimeout =
      (reason instanceof Error && reason.message === 'ASSISTANT_TIMEOUT') ||
      (axios.isAxiosError(err) && err.code === 'ECONNABORTED');
    const isClientAbort =
      params.signal.aborted ||
      (reason instanceof Error && reason.message === 'CLIENT_ABORTED');

    await recordAudit({
      farmId: scope.farmId,
      userId: scope.userId,
      impersonatedBy: scope.impersonatedBy,
      impersonationReason: scope.impersonationReason,
      action: 'ASSISTANT_ASK',
      entity: 'assistant',
      after: {
        question: params.question,
        tools_called: toolsCalled,
        language,
        outcome: isTimeout ? 'timeout' : isClientAbort ? 'aborted' : 'error',
        duration_ms: durationMs
      },
      ip: params.req.ip,
      userAgent: params.req.get('user-agent') ?? ''
    });
    logger.info(
      {
        farmId: scope.farmId,
        userId: scope.userId,
        question: params.question,
        tools_called: toolsCalled,
        outcome: isTimeout ? 'timeout' : isClientAbort ? 'aborted' : 'error',
        duration_ms: durationMs
      },
      'Assistant question did not complete'
    );

    if (isClientAbort) {
      return;
    }
    if (isTimeout) {
      params.onEvent({
        type: 'error',
        code: 'ASSISTANT_TIMEOUT',
        message: 'Assistant timed out after 15 seconds'
      });
      return;
    }
    params.onEvent({
      type: 'error',
      code: 'ASSISTANT_ERROR',
      message: err instanceof Error ? err.message : 'Assistant request failed'
    });
  } finally {
    clearTimeout(timer);
    params.signal.removeEventListener('abort', onParentAbort);
  }
}

export function formatAssistantAmountForLanguage(
  paise: number,
  language: FormatLang,
  useEnglishNumerals = false
): string {
  return toLocaleDigits(formatLocaleMoney(paise, language, useEnglishNumerals), language, useEnglishNumerals);
}
