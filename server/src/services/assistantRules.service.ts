import type { Request } from 'express';
import CropCycle from '../db/models/CropCycle.js';
import { getFarmFilter, getScope } from '../db/scope.js';
import { formatLocaleNumber, toLocaleDigits, type FormatLang } from '../utils/localeFormat.js';

export type AssistantRuleIntentId =
  | 'partner_balance'
  | 'cycle_profit'
  | 'expenses_recent'
  | 'mandi_price'
  | 'receivables'
  | 'plots_count'
  | 'workers_attendance'
  | 'plan_usage'
  | 'yield_estimate'
  | 'credit_profile';

export interface AssistantFormatCtx {
  language: FormatLang;
  useEnglishNumerals: boolean;
}

export interface MatchedRuleIntent {
  intent: AssistantRuleIntentId;
  toolName:
    | 'getPartnerBalance'
    | 'getCycleProfit'
    | 'getRecentExpenses'
    | 'getMandiPrice'
    | 'getReceivables'
    | 'getPlotList'
    | 'getWorkerList'
    | 'getAttendanceSummary'
    | 'getPlanUsage'
    | 'getYieldEstimate'
    | 'getCreditProfile';
  periodKey: 'today' | 'week' | 'month';
  commodity?: string;
  partnerName?: string;
  workerSubmode: 'attendance' | 'workers';
}

export type AssistantToolExecutorFn = (
  req: Request,
  toolName: string,
  rawArgs: unknown,
  ctx: AssistantFormatCtx
) => Promise<Record<string, unknown>>;

export const ASSISTANT_INTENT_KEYWORDS: Record<
  AssistantRuleIntentId,
  { en: readonly string[]; mr: readonly string[]; hi: readonly string[] }
> = {
  receivables: {
    en: [
      'who owes me money',
      'owes me money',
      'who owes me',
      'receivables',
      'receivable',
      'due from buyer',
      'buyers owe',
      'unpaid sales',
      'pending collection',
      'outstanding payments'
    ],
    mr: [
      'येणे बाकी',
      'कोणाकडे येणे',
      'येणे रक्कम',
      'व्यापाऱ्याकडून येणे',
      'उधारी बाकी',
      'थकबाकी'
    ],
    hi: [
      'किससे लेना है',
      'लेना बाकी',
      'बकाया राशि',
      'व्यापारी पर बकाया',
      'उधार बाकी',
      'बकाया'
    ]
  },
  partner_balance: {
    en: [
      'how much is owed to the partner',
      'owed to the partner',
      'owed to partner',
      'partner balance',
      'who owes whom',
      'owes whom',
      'owe partner',
      'partner share',
      'settle partner',
      'partner account',
      'partner'
    ],
    mr: [
      'भागीदार शिल्लक',
      'भागीदार हिशोब',
      'भागीदाराला किती',
      'कोणाला किती द्यायचे',
      'कोणाचे कोणाकडे',
      'भागीदार देणे',
      'किती द्यायचे',
      'किती देणे',
      'भागीदार',
      'वाटेकरी'
    ],
    hi: [
      'साझेदार बैलेंस',
      'साझेदार हिसाब',
      'साझेदार को कितना',
      'किसको कितना देना',
      'किसका किस पर',
      'साझेदार बकाया',
      'कितना देना',
      'साझेदार'
    ]
  },
  cycle_profit: {
    en: [
      'crop profit',
      'cycle profit',
      'net profit',
      'profit or loss',
      'profit and loss',
      'p&l',
      'pnl',
      'profit'
    ],
    mr: ['पीक नफा', 'चक्र नफा', 'निव्वळ नफा', 'नफा किती', 'नफा तोटा', 'नफा'],
    hi: ['फसल लाभ', 'चक्र लाभ', 'शुद्ध लाभ', 'मुनाफा कितना', 'लाभ हानि', 'नफा नुकसान', 'मुनाफा', 'लाभ']
  },
  expenses_recent: {
    en: [
      'what did i spend this week',
      'spend this week',
      'spent this week',
      'spend today',
      'expenses today',
      'expense today',
      'spent today',
      'expenses this week',
      'weekly expenses',
      'recent expenses',
      'total expenses',
      'did i spend',
      'expenses',
      'expense',
      'spending',
      'spend',
      'spent'
    ],
    mr: [
      'आजचा खर्च',
      'आजचे खर्च',
      'आठवड्याचा खर्च',
      'या आठवड्याचा खर्च',
      'एकूण खर्च',
      'खर्च किती',
      'खर्च'
    ],
    hi: [
      'आज का खर्च',
      'आज के खर्चे',
      'इस हफ्ते का खर्च',
      'सप्ताह का खर्च',
      'कुल खर्च',
      'खर्च कितना',
      'खर्च'
    ]
  },
  mandi_price: {
    en: [
      'mandi price',
      'market price',
      'mandi rate',
      'market rate',
      'apmc price',
      'mandi',
      'bhav',
      'rate for',
      'price of'
    ],
    mr: ['बाजारभाव', 'मंडी भाव', 'मंडी दर', 'बाजार भाव', 'मंडी किंमत', 'भाव किती', 'दर किती', 'मंडी'],
    hi: ['मंडी भाव', 'मंडी रेट', 'बाजार भाव', 'मंडी कीमत', 'भाव क्या', 'रेट क्या', 'मंडी']
  },
  plots_count: {
    en: ['how many plots', 'plot count', 'number of plots', 'total plots', 'my plots', 'plots'],
    mr: ['किती प्लॉट', 'प्लॉट संख्या', 'एकूण प्लॉट', 'माझे प्लॉट', 'प्लॉट किती', 'प्लॉट'],
    hi: ['कितने प्लॉट', 'प्लॉट संख्या', 'कुल प्लॉट', 'मेरे प्लॉट', 'प्लॉट कितने', 'प्लॉट']
  },
  workers_attendance: {
    en: [
      'attendance today',
      'today attendance',
      'workers today',
      'attendance',
      'how many workers',
      'worker count',
      'workers',
      'labour today'
    ],
    mr: ['आजची हजेरी', 'हजेरी आज', 'कामगार हजेरी', 'आजचे कामगार', 'किती कामगार', 'हजेरी', 'कामगार'],
    hi: ['आज की हाजिरी', 'हाजिरी आज', 'मजदूर हाजिरी', 'आज के मजदूर', 'कितने मजदूर', 'हाजिरी', 'मजदूर']
  },
  plan_usage: {
    en: ['my plan', 'plan limits', 'plan limit', 'plan usage', 'current plan', 'subscription', 'limits'],
    mr: ['माझा प्लॅन', 'प्लॅन मर्यादा', 'प्लॅन वापर', 'प्लॅन', 'मर्यादा'],
    hi: ['मेरा प्लान', 'प्लान सीमा', 'प्लान उपयोग', 'प्लान', 'सीमा']
  },
  yield_estimate: {
    en: ['yield estimate', 'expected yield', 'estimated harvest', 'expected harvest', 'harvest estimate', 'yield'],
    mr: ['उत्पन्न अंदाज', 'उत्पादन अंदाज', 'अंदाजित उत्पादन', 'कापणी अंदाज', 'अंदाजे उत्पन्न'],
    hi: ['उपज अनुमान', 'अनुमानित उपज', 'पैदावार अनुमान', 'अनुमानित पैदावार', 'फसल अनुमान']
  },
  credit_profile: {
    en: ['credit profile', 'credit score', 'credit readiness', 'credit band', 'readiness score', 'credit'],
    mr: ['क्रेडिट प्रोफाइल', 'क्रेडिट स्कोर', 'क्रेडिट दर्जा', 'नोंद गुण', 'कर्ज पात्रता'],
    hi: ['क्रेडिट प्रोफाइल', 'क्रेडिट स्कोर', 'क्रेडिट बैंड', 'ऋण पात्रता']
  }
};

const SUGGESTED_QUESTIONS: Record<FormatLang, readonly string[]> = {
  en: [
    'How much is the partner balance?',
    'What is the current crop profit?',
    'What are my expenses this week?',
    'What is the Tomato mandi price?',
    'How much receivables are pending?',
    'How many plots do we have?'
  ],
  mr: [
    'भागीदार शिल्लक किती आहे?',
    'पीक नफा किती आहे?',
    'या आठवड्याचा खर्च किती झाला?',
    'टोमॅटो बाजारभाव किती आहे?',
    'किती येणे बाकी आहे?',
    'एकूण प्लॉट किती आहेत?'
  ],
  hi: [
    'साझेदार का हिसाब कितना है?',
    'फसल का शुद्ध लाभ कितना है?',
    'इस हफ्ते का खर्च कितना है?',
    'टमाटर का मंडी भाव क्या है?',
    'कितनी राशि लेना बाकी है?',
    'कुल कितने प्लॉट हैं?'
  ]
};

const COMMODITY_KEYWORDS: Array<{ canonical: string; patterns: readonly string[] }> = [
  { canonical: 'Tomato', patterns: ['tomato', 'tomatoes', 'टोमॅटो', 'टमाटर', 'टमाटे'] },
  { canonical: 'Onion', patterns: ['onion', 'onions', 'कांदा', 'प्याज', 'कांदे'] },
  { canonical: 'Potato', patterns: ['potato', 'potatoes', 'बटाटा', 'आलू', 'बटाटे'] },
  { canonical: 'Soybean', patterns: ['soybean', 'soyabean', 'soya', 'सोयाबीन'] },
  { canonical: 'Cotton', patterns: ['cotton', 'कापूस', 'कपास'] },
  { canonical: 'Wheat', patterns: ['wheat', 'गहू', 'गेहूं', 'गहु'] },
  { canonical: 'Rice', patterns: ['rice', 'paddy', 'तांदूळ', 'धान', 'चावल'] },
  { canonical: 'Grapes', patterns: ['grape', 'grapes', 'द्राक्षे', 'द्राक्ष', 'अंगूर'] },
  { canonical: 'Pomegranate', patterns: ['pomegranate', 'डाळिंब', 'अनार'] },
  { canonical: 'Chilli', patterns: ['chilli', 'chillies', 'chili', 'मिरची', 'मिर्च'] },
  { canonical: 'Turmeric', patterns: ['turmeric', 'हळद', 'हल्दी'] },
  { canonical: 'Maize', patterns: ['maize', 'corn', 'मका', 'मक्का'] },
  { canonical: 'Gram', patterns: ['gram', 'chana', 'chickpea', 'हरभरा', 'चना'] },
  { canonical: 'Sugarcane', patterns: ['sugarcane', 'cane', 'ऊस', 'गन्ना'] },
  { canonical: 'Mango', patterns: ['mango', 'mangoes', 'आंबा', 'आंबे', 'आम'] },
  { canonical: 'Banana', patterns: ['banana', 'bananas', 'केळी', 'केले', 'केला'] }
];

const WRITE_ACTION_PATTERNS: readonly RegExp[] = [
  /^(?:add|create|log|record|save|enter)\b.*\d/i,
  /\b(?:add expense|record sale|log expense|save expense|save sale)\b/i,
  /(?:खर्च|विक्री).*(?:नोंदवा|टाका|करा|जतन|दर्ज|जोड़ें|लिखें)/
];

const INTENT_ORDER: readonly AssistantRuleIntentId[] = [
  'receivables',
  'partner_balance',
  'credit_profile',
  'yield_estimate',
  'plan_usage',
  'plots_count',
  'workers_attendance',
  'mandi_price',
  'cycle_profit',
  'expenses_recent'
];

export function getSuggestedQuestionsForLang(language: FormatLang): readonly string[] {
  return SUGGESTED_QUESTIONS[language] ?? SUGGESTED_QUESTIONS.en;
}

export function getAssistantFallbackHeader(language: FormatLang): string {
  if (language === 'mr') return 'मी या प्रश्नांची उत्तरे देऊ शकतो:';
  if (language === 'hi') return 'मैं इन सवालों के जवाब दे सकता हूँ:';
  return 'I can answer these:';
}

function isWriteProposalPhrase(question: string): boolean {
  const q = question.trim();
  return WRITE_ACTION_PATTERNS.some((re) => re.test(q));
}

function containsKeyword(normQuestion: string, keyword: string): boolean {
  const kw = keyword.toLowerCase();
  if (!normQuestion.includes(kw)) return false;
  if (/^[a-z0-9&\s]+$/.test(kw) && kw.length <= 12) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(normQuestion);
  }
  return true;
}

function extractCommodityFromQuestion(question: string): string | undefined {
  const q = question.toLowerCase();
  for (const entry of COMMODITY_KEYWORDS) {
    if (entry.patterns.some((p) => containsKeyword(q, p))) {
      return entry.canonical;
    }
  }
  const cleaned = q
    .replace(
      /\b(?:what|is|the|current|today|todays|today's|latest|check|tell|me|show|for|of|in|per|quintal|mandi|market|apmc|price|prices|rate|rates|bhav)\b/gi,
      ' '
    )
    .replace(
      /(?:आजचा|ताजा|मंडी|बाजारभाव|बाजार|भाव|दर|किंमत|किती|आहे|काय|सांगा|मंडी भाव|बाजार भाव|रेट|कीमत|क्या|है|का|की|के)/g,
      ' '
    )
    .replace(/[?.,!'"-]+/g, ' ')
    .trim();

  const words = cleaned.split(/\s+/).filter((w) => w.length >= 2);
  return words.length > 0 ? words[0] : undefined;
}

function extractExpensePeriod(question: string): 'today' | 'week' | 'month' {
  const q = question.toLowerCase();
  if (/(?:\btoday\b|\btoday's\b|आज|आजचा|आजचे|आज का|आज के)/.test(q)) {
    return 'today';
  }
  if (/(?:\bmonth\b|30\s*days|महिना|मागील ३०|महीने|३० दिन)/.test(q)) {
    return 'month';
  }
  return 'week';
}

export function matchAssistantRuleIntent(question: string): MatchedRuleIntent | null {
  const trimmed = question.trim();
  if (!trimmed || isWriteProposalPhrase(trimmed)) {
    return null;
  }

  const q = trimmed.toLowerCase();
  for (const intent of INTENT_ORDER) {
    const sets = ASSISTANT_INTENT_KEYWORDS[intent];
    const allKeywords = [...sets.en, ...sets.mr, ...sets.hi];
    if (!allKeywords.some((kw) => containsKeyword(q, kw))) {
      continue;
    }

    switch (intent) {
      case 'partner_balance': {
        return {
          intent,
          toolName: 'getPartnerBalance',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
      }
      case 'cycle_profit':
        return {
          intent,
          toolName: 'getCycleProfit',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
      case 'expenses_recent':
        return {
          intent,
          toolName: 'getRecentExpenses',
          periodKey: extractExpensePeriod(trimmed),
          workerSubmode: 'attendance'
        };
      case 'mandi_price':
        return {
          intent,
          toolName: 'getMandiPrice',
          periodKey: 'week',
          commodity: extractCommodityFromQuestion(trimmed),
          workerSubmode: 'attendance'
        };
      case 'receivables':
        return {
          intent,
          toolName: 'getReceivables',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
      case 'plots_count':
        return {
          intent,
          toolName: 'getPlotList',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
      case 'workers_attendance': {
        const asksWorkerListOnly =
          /(?:\bworkers?\b|कामगार|मजदूर)/.test(q) &&
          !/(?:\battendance\b|\btoday\b|हजेरी|हाजिरी|आज)/.test(q);
        return {
          intent,
          toolName: asksWorkerListOnly ? 'getWorkerList' : 'getAttendanceSummary',
          periodKey: 'today',
          workerSubmode: asksWorkerListOnly ? 'workers' : 'attendance'
        };
      }
      case 'plan_usage':
        return {
          intent,
          toolName: 'getPlanUsage',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
      case 'yield_estimate':
        return {
          intent,
          toolName: 'getYieldEstimate',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
      case 'credit_profile':
        return {
          intent,
          toolName: 'getCreditProfile',
          periodKey: 'week',
          workerSubmode: 'attendance'
        };
    }
  }

  return null;
}

function fmtNum(val: number, ctx: AssistantFormatCtx): string {
  return formatLocaleNumber(val, ctx.language, ctx.useEnglishNumerals);
}

function fmtDigitsOnly(str: string, ctx: AssistantFormatCtx): string {
  return toLocaleDigits(str, ctx.language, ctx.useEnglishNumerals);
}

function renderRuleAnswerTemplate(
  matched: MatchedRuleIntent,
  result: Record<string, unknown>,
  ctx: AssistantFormatCtx,
  effectiveCommodity?: string
): { answer: string; hasData: boolean } {
  const lang = ctx.language;

  switch (matched.intent) {
    case 'partner_balance': {
      const partners = Array.isArray(result.partners)
        ? (result.partners as Array<{
            partner_name: string;
            cycle_name: string;
            formatted_amount: string;
            direction: string;
          }>)
        : [];
      if (!result.found || partners.length === 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'या शेतावर कोणतीही भागीदारी शिल्लक नोंदलेली नाही.'
              : lang === 'hi'
                ? 'इस खेत पर कोई साझेदारी शेष दर्ज नहीं है।'
                : 'No partnership balance is recorded on this farm.'
        };
      }
      const p = partners[0]!;
      if (p.direction === 'farmer_owes_partner') {
        return {
          hasData: true,
          answer:
            lang === 'mr'
              ? `शेतकऱ्याने ${p.partner_name} यांना ${p.formatted_amount} देणे आहे.`
              : lang === 'hi'
                ? `किसान को ${p.partner_name} को ${p.formatted_amount} देना है।`
                : `Farmer owes ${p.partner_name} ${p.formatted_amount}.`
        };
      }
      if (p.direction === 'partner_owes_farmer') {
        return {
          hasData: true,
          answer:
            lang === 'mr'
              ? `${p.partner_name} यांनी शेतकऱ्याला ${p.formatted_amount} देणे आहे.`
              : lang === 'hi'
                ? `${p.partner_name} को किसान को ${p.formatted_amount} देना है।`
                : `${p.partner_name} owes the farmer ${p.formatted_amount}.`
        };
      }
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `${p.partner_name} यांचा भागीदारी हिशोब ${p.formatted_amount} वर चुकता आहे.`
            : lang === 'hi'
              ? `${p.partner_name} का साझेदारी हिसाब ${p.formatted_amount} पर चुकता है।`
              : `${p.partner_name}'s partnership balance is settled at ${p.formatted_amount}.`
      };
    }

    case 'cycle_profit': {
      const cycles = Array.isArray(result.cycles)
        ? (result.cycles as Array<{
            crop_name: string;
            formatted_profit: string;
            formatted_net_revenue: string;
            formatted_total_cost: string;
          }>)
        : [];
      if (!result.found || cycles.length === 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'अद्याप कोणतेही पीक चक्र नोंदलेले नाही.'
              : lang === 'hi'
                ? 'अभी तक कोई फसल चक्र दर्ज नहीं है।'
                : 'No crop cycles are recorded yet.'
        };
      }
      const c = cycles[0]!;
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `${c.crop_name} पीक चक्राचा निव्वळ नफा ${c.formatted_profit} आहे (उत्पन्न ${c.formatted_net_revenue}, खर्च ${c.formatted_total_cost}).`
            : lang === 'hi'
              ? `${c.crop_name} फसल चक्र का शुद्ध लाभ ${c.formatted_profit} है (आय ${c.formatted_net_revenue}, खर्च ${c.formatted_total_cost})।`
              : `${c.crop_name} cycle net profit is ${c.formatted_profit} (revenue ${c.formatted_net_revenue}, cost ${c.formatted_total_cost}).`
      };
    }

    case 'expenses_recent': {
      const count = Number(result.count ?? 0);
      const formattedTotal = String(result.formatted_total ?? '');
      if (count <= 0) {
        if (matched.periodKey === 'today') {
          return {
            hasData: false,
            answer:
              lang === 'mr'
                ? 'आज कोणताही खर्च नोंदलेला नाही.'
                : lang === 'hi'
                  ? 'आज कोई खर्च दर्ज नहीं है।'
                  : 'No expenses recorded today.'
          };
        }
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'मागील ७ दिवसांत कोणताही खर्च नोंदलेला नाही.'
              : lang === 'hi'
                ? 'पिछले ७ दिनों में कोई खर्च दर्ज नहीं है।'
                : 'No expenses recorded this week.'
        };
      }
      const countStr = fmtNum(count, ctx);
      if (matched.periodKey === 'today') {
        return {
          hasData: true,
          answer:
            lang === 'mr'
              ? `आजचा एकूण खर्च ${countStr} नोंदींमधून ${formattedTotal} आहे.`
              : lang === 'hi'
                ? `आज का कुल खर्च ${countStr} प्रविष्टियों में ${formattedTotal} है।`
                : `Today's total expenses are ${formattedTotal} across ${countStr} entries.`
        };
      }
      if (matched.periodKey === 'month') {
        return {
          hasData: true,
          answer:
            lang === 'mr'
              ? `मागील ३० दिवसांचा एकूण खर्च ${countStr} नोंदींमधून ${formattedTotal} आहे.`
              : lang === 'hi'
                ? `पिछले ३० दिनों का कुल खर्च ${countStr} प्रविष्टियों में ${formattedTotal} है।`
                : `Total expenses over the last 30 days are ${formattedTotal} across ${countStr} entries.`
        };
      }
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `या आठवड्यातील एकूण खर्च ${countStr} नोंदींमधून ${formattedTotal} आहे.`
            : lang === 'hi'
              ? `इस हफ्ते का कुल खर्च ${countStr} प्रविष्टियों में ${formattedTotal} है।`
              : `Expenses this week total ${formattedTotal} across ${countStr} entries.`
      };
    }

    case 'mandi_price': {
      const prices = Array.isArray(result.prices)
        ? (result.prices as Array<{
            market: string;
            arrival_date: string;
            unit: string;
            formatted_modal: string;
          }>)
        : [];
      const commodityLabel = String(result.commodity ?? effectiveCommodity ?? 'Tomato');
      if (!result.found || prices.length === 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? `${commodityLabel} साठी सध्या मंडी बाजारभाव उपलब्ध नाहीत.`
              : lang === 'hi'
                ? `${commodityLabel} के लिए अभी मंडी भाव उपलब्ध नहीं हैं।`
                : `No mandi price records found for ${commodityLabel}.`
        };
      }
      const p = prices[0]!;
      const dateStr = fmtDigitsOnly(p.arrival_date, ctx);
      const unitLabel =
        p.unit === 'quintal'
          ? lang === 'mr'
            ? 'क्विंटल'
            : lang === 'hi'
              ? 'क्विंटल'
              : 'quintal'
          : p.unit;
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `${p.market} मंडीमध्ये ${commodityLabel} चा ताजा भाव ${p.formatted_modal} प्रती ${unitLabel} (${dateStr}) आहे.`
            : lang === 'hi'
              ? `${p.market} मंडी में ${commodityLabel} का ताजा भाव ${p.formatted_modal} प्रति ${unitLabel} (${dateStr}) है।`
              : `Latest ${commodityLabel} mandi price in ${p.market} is ${p.formatted_modal} per ${unitLabel} on ${dateStr}.`
      };
    }

    case 'receivables': {
      const buyerCount = Number(result.buyer_count ?? 0);
      const totalPaise = Number(result.total_outstanding_paise ?? 0);
      const formattedTotal = String(result.formatted_total ?? '');
      if (buyerCount <= 0 || totalPaise <= 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'सध्या कोणतीही येणे रक्कम बाकी नाही.'
              : lang === 'hi'
                ? 'अभी कोई बकाया राशि लंबित नहीं है।'
                : 'No open receivables are pending right now.'
        };
      }
      const buyerStr = fmtNum(buyerCount, ctx);
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `${buyerStr} खरेदीदारांकडून एकूण ${formattedTotal} येणे बाकी आहे.`
            : lang === 'hi'
              ? `${buyerStr} खरीदारों से कुल ${formattedTotal} लेना बाकी है।`
              : `Open receivables total ${formattedTotal} across ${buyerStr} buyers.`
      };
    }

    case 'plots_count': {
      const count = Number(result.plot_count ?? 0);
      if (count <= 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'या शेतावर अद्याप कोणतेही प्लॉट नोंदलेले नाहीत.'
              : lang === 'hi'
                ? 'इस खेत पर अभी कोई प्लॉट दर्ज नहीं है।'
                : 'No plots are registered on this farm yet.'
        };
      }
      const countStr = fmtNum(count, ctx);
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `या शेतावर एकूण ${countStr} प्लॉट आहेत.`
            : lang === 'hi'
              ? `इस खेत में कुल ${countStr} प्लॉट हैं।`
              : `Your farm has ${countStr} registered plots.`
      };
    }

    case 'workers_attendance': {
      if (matched.toolName === 'getWorkerList') {
        if (result.allowed === false) {
          return {
            hasData: false,
            answer:
              lang === 'mr'
                ? 'कामगार मजुरीचा तपशील फक्त शेतमालकाला पाहता येतो.'
                : lang === 'hi'
                  ? 'मजदूर वेतन विवरण केवल खेत मालिक के लिए उपलब्ध है।'
                  : 'Worker wage details are restricted to the farm owner.'
          };
        }
        const workerCount = Number(result.worker_count ?? 0);
        if (workerCount <= 0) {
          return {
            hasData: false,
            answer:
              lang === 'mr'
                ? 'या शेतावर अद्याप कोणतेही सक्रिय कामगार नोंदलेले नाहीत.'
                : lang === 'hi'
                  ? 'इस खेत में अभी कोई सक्रिय मजदूर दर्ज नहीं है।'
                  : 'No active workers are recorded on this farm.'
          };
        }
        const countStr = fmtNum(workerCount, ctx);
        return {
          hasData: true,
          answer:
            lang === 'mr'
              ? `तुमच्या शेतावर सध्या ${countStr} सक्रिय कामगार नोंदलेले आहेत.`
              : lang === 'hi'
                ? `आपके खेत में अभी ${countStr} सक्रिय मजदूर दर्ज हैं।`
                : `You have ${countStr} active workers registered on the farm.`
        };
      }

      const totalRecords = Number(result.total_records ?? 0);
      const uniqueWorkers = Number(result.unique_workers_count ?? 0);
      const approvedCount = Number(result.approved_count ?? 0);
      if (totalRecords <= 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'आजची कोणतीही हजेरी नोंदलेली नाही.'
              : lang === 'hi'
                ? 'आज की कोई हाजिरी दर्ज नहीं है।'
                : 'No attendance recorded today.'
        };
      }
      const workerStr = fmtNum(uniqueWorkers, ctx);
      const approvedStr = fmtNum(approvedCount, ctx);
      const formattedWages =
        typeof result.formatted_total_wages === 'string' ? result.formatted_total_wages : '';
      return {
        hasData: true,
        answer: formattedWages
          ? lang === 'mr'
            ? `आज ${workerStr} कामगारांची हजेरी (${approvedStr} मंजूर, मजुरी ${formattedWages}) नोंदली आहे.`
            : lang === 'hi'
              ? `आज ${workerStr} मजदूरों की हाजिरी (${approvedStr} स्वीकृत, वेतन ${formattedWages}) दर्ज है।`
              : `Today's attendance has ${workerStr} workers logged (${approvedStr} approved, wages ${formattedWages}).`
          : lang === 'mr'
            ? `आज ${workerStr} कामगारांची हजेरी (${approvedStr} मंजूर) नोंदली आहे.`
            : lang === 'hi'
              ? `आज ${workerStr} मजदूरों की हाजिरी (${approvedStr} स्वीकृत) दर्ज है।`
              : `Today's attendance has ${workerStr} workers logged (${approvedStr} approved).`
      };
    }

    case 'plan_usage': {
      const plan = String(result.plan ?? 'free').toUpperCase();
      const limits = Array.isArray(result.limits)
        ? (result.limits as Array<{ key: string; used: number; limit: number | null }>)
        : [];
      const cyclesRow = limits.find((l) => l.key === 'active_cycles');
      const plotsRow = limits.find((l) => l.key === 'plots');
      if (!result.found) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'सध्याचा प्लॅन तपशील उपलब्ध नाही.'
              : lang === 'hi'
                ? 'वर्तमान प्लान विवरण उपलब्ध नहीं है।'
                : 'Current plan usage details are unavailable.'
        };
      }
      const cycleSummary = cyclesRow
        ? `${fmtNum(cyclesRow.used, ctx)}/${cyclesRow.limit === null ? '∞' : fmtNum(cyclesRow.limit, ctx)}`
        : '-';
      const plotSummary = plotsRow
        ? `${fmtNum(plotsRow.used, ctx)}/${plotsRow.limit === null ? '∞' : fmtNum(plotsRow.limit, ctx)}`
        : '-';
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `तुमचा सध्याचा प्लॅन ${plan} असून प्लॉट वापर ${plotSummary} आणि सक्रिय चक्रे ${cycleSummary} आहेत.`
            : lang === 'hi'
              ? `आपका वर्तमान प्लान ${plan} है जिसमें प्लॉट उपयोग ${plotSummary} और सक्रिय चक्र ${cycleSummary} हैं।`
              : `Your farm is on the ${plan} plan using ${plotSummary} plots and ${cycleSummary} active cycles.`
      };
    }

    case 'yield_estimate': {
      const estimates = Array.isArray(result.estimates)
        ? (result.estimates as Array<{
            crop_name: string;
            low_kg: number;
            expected_kg: number;
            high_kg: number;
          }>)
        : [];
      if (!result.found || estimates.length === 0) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'तुमच्या सक्रिय पीक चक्रासाठी उत्पन्न अंदाज उपलब्ध नाही.'
              : lang === 'hi'
                ? 'आपके सक्रिय फसल चक्र के लिए उपज अनुमान उपलब्ध नहीं है।'
                : 'No yield estimate is available for the active cycle yet.'
        };
      }
      const e = estimates[0]!;
      const expStr = fmtNum(e.expected_kg, ctx);
      const lowStr = fmtNum(e.low_kg, ctx);
      const highStr = fmtNum(e.high_kg, ctx);
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `${e.crop_name} पिकाचे अंदाजित उत्पादन ${expStr} किलो (${lowStr} ते ${highStr} किलो) आहे.`
            : lang === 'hi'
              ? `${e.crop_name} फसल की अनुमानित उपज ${expStr} किग्रा (${lowStr} से ${highStr} किग्रा) है।`
              : `Expected yield for ${e.crop_name} is ${expStr} kg (${lowStr} to ${highStr} kg).`
      };
    }

    case 'credit_profile': {
      if (result.allowed === false) {
        return {
          hasData: false,
          answer:
            lang === 'mr'
              ? 'क्रेडिट प्रोफाइल फक्त शेतमालकासाठी उपलब्ध आहे.'
              : lang === 'hi'
                ? 'क्रेडिट प्रोफाइल केवल खेत मालिक के लिए उपलब्ध है।'
                : 'Credit readiness profile is restricted to the farm owner.'
        };
      }
      if (result.status === 'insufficient_history') {
        return {
          hasData: false,
          answer: String(
            result.message ??
              (lang === 'mr'
                ? 'क्रेडिट प्रोफाइलसाठी पुरेसा इतिहास उपलब्ध नाही.'
                : lang === 'hi'
                  ? 'क्रेडिट प्रोफाइल के लिए पर्याप्त इतिहास उपलब्ध नहीं है।'
                  : 'More farm history is needed for a credit readiness score.')
          )
        };
      }
      const scoreStr = fmtNum(Number(result.score ?? 0), ctx);
      const maxStr = fmtNum(Number(result.max_score ?? 100), ctx);
      const bandLabel = String(result.band_label ?? '');
      return {
        hasData: true,
        answer:
          lang === 'mr'
            ? `तुमचा क्रेडिट सज्जता गुण ${maxStr} पैकी ${scoreStr} आहे (श्रेणी: ${bandLabel}).`
            : lang === 'hi'
              ? `आपका क्रेडिट तत्परता स्कोर ${maxStr} में से ${scoreStr} है (बैंड: ${bandLabel})।`
              : `Your credit readiness score is ${scoreStr} out of ${maxStr} (${bandLabel}).`
      };
    }
  }
}

export async function runRuleBasedAssistantQuery(params: {
  req: Request;
  question: string;
  formatCtx: AssistantFormatCtx;
  executeTool: AssistantToolExecutorFn;
}): Promise<
  | {
      matched: true;
      intent: AssistantRuleIntentId;
      toolName: string;
      args: Record<string, unknown>;
      toolResult: Record<string, unknown>;
      answer: string;
      hasData: boolean;
    }
  | {
      matched: false;
      fallbackAnswer: string;
    }
> {
  const matched = matchAssistantRuleIntent(params.question);
  if (!matched) {
    return {
      matched: false,
      fallbackAnswer: getAssistantFallbackHeader(params.formatCtx.language)
    };
  }

  let effectiveToolName = matched.toolName;
  const scope = getScope(params.req);
  if (effectiveToolName === 'getWorkerList' && scope.role === 'partner') {
    effectiveToolName = 'getAttendanceSummary';
  }

  let toolArgs: Record<string, unknown> = {};
  let effectiveCommodity = matched.commodity;

  if (effectiveToolName === 'getRecentExpenses') {
    const days = matched.periodKey === 'today' ? 1 : matched.periodKey === 'month' ? 30 : 7;
    toolArgs = { days };
  } else if (effectiveToolName === 'getMandiPrice') {
    if (!effectiveCommodity) {
      const farmFilter = getFarmFilter(params.req);
      const activeCycle = await CropCycle.findOne({ ...farmFilter, deleted_at: null })
        .sort({ status: 1, planting_date: -1 })
        .select('crop_name')
        .lean();
      effectiveCommodity = activeCycle?.crop_name || 'Tomato';
    }
    toolArgs = { commodity: effectiveCommodity };
  } else if (effectiveToolName === 'getAttendanceSummary') {
    toolArgs = { days: 1 };
  } else if (effectiveToolName === 'getWorkerList') {
    toolArgs = { active_only: true };
  } else if (effectiveToolName === 'getReceivables') {
    toolArgs = { overdue_only: false };
  }

  const effectiveMatched: MatchedRuleIntent = {
    ...matched,
    toolName: effectiveToolName
  };
  const toolResult = await params.executeTool(params.req, effectiveToolName, toolArgs, params.formatCtx);
  const rendered = renderRuleAnswerTemplate(
    effectiveMatched,
    toolResult,
    params.formatCtx,
    effectiveCommodity
  );

  return {
    matched: true,
    intent: matched.intent,
    toolName: effectiveToolName,
    args: toolArgs,
    toolResult,
    answer: rendered.answer,
    hasData: rendered.hasData
  };
}
