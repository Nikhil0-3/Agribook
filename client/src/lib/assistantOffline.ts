import type { QueryClient } from '@tanstack/react-query';
import type { DashboardData } from '../api/dashboard';
import type { MarketPricesResponse, YourCropMarketRow } from '../api/market';
import type { AppLocale } from './format';
import { formatINR, formatNumber, toLocaleDigits } from './format';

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

export const CLIENT_ASSISTANT_SUGGESTIONS: Record<AppLocale, readonly string[]> = {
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

export const CLIENT_INTENT_KEYWORDS: Record<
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

const WRITE_ACTION_PATTERNS: readonly RegExp[] = [
  /^(?:add|create|log|record|save|enter)\b.*\d/i,
  /\b(?:add expense|record sale|log expense|save expense|save sale)\b/i,
  /(?:खर्च|विक्री).*(?:नोंदवा|टाका|करा|जतन|दर्ज|जोड़ें|लिखें)/
];

const ASSISTANT_OFFLINE_CACHE_KEY = 'agribook_assistant_cache_v1';

interface AssistantCacheBundle {
  farmId: string;
  role: string;
  updatedAt: string;
  tools: Record<string, Record<string, unknown>>;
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

export interface ClientMatchedIntent {
  intent: AssistantRuleIntentId;
  periodKey: 'today' | 'week' | 'month';
  commodity?: string;
  workerSubmode: 'attendance' | 'workers';
}

export function matchClientAssistantIntent(question: string): ClientMatchedIntent | null {
  const trimmed = question.trim();
  if (!trimmed || WRITE_ACTION_PATTERNS.some((re) => re.test(trimmed))) {
    return null;
  }
  const q = trimmed.toLowerCase();
  for (const intent of INTENT_ORDER) {
    const sets = CLIENT_INTENT_KEYWORDS[intent];
    const kws = [...sets.en, ...sets.mr, ...sets.hi];
    if (!kws.some((kw) => containsKeyword(q, kw))) continue;

    let periodKey: 'today' | 'week' | 'month' = 'week';
    if (/(?:\btoday\b|\btoday's\b|आज|आजचा|आजचे|आज का|आज के)/.test(q)) {
      periodKey = 'today';
    } else if (/(?:\bmonth\b|30\s*days|महिना|मागील ३०|महीने|३० दिन)/.test(q)) {
      periodKey = 'month';
    }

    let commodity: string | undefined;
    if (intent === 'mandi_price') {
      for (const entry of COMMODITY_KEYWORDS) {
        if (entry.patterns.some((p) => containsKeyword(q, p))) {
          commodity = entry.canonical;
          break;
        }
      }
    }

    const asksWorkerListOnly =
      /(?:\bworkers?\b|कामगार|मजदूर)/.test(q) &&
      !/(?:\battendance\b|\btoday\b|हजेरी|हाजिरी|आज)/.test(q);

    return {
      intent,
      periodKey,
      commodity,
      workerSubmode: asksWorkerListOnly ? 'workers' : 'attendance'
    };
  }
  return null;
}

export function clearAssistantOfflineCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ASSISTANT_OFFLINE_CACHE_KEY);
  } catch {
    // Ignore storage quota issues
  }
}

function readOfflineBundle(farmId: string, role: string): AssistantCacheBundle | null {
  if (typeof window === 'undefined' || !farmId) return null;
  try {
    const raw = window.localStorage.getItem(ASSISTANT_OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AssistantCacheBundle;
    if (!parsed || parsed.farmId !== farmId || parsed.role !== role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveAssistantToolSnapshot(params: {
  farmId: string;
  role: string;
  cacheKey: string;
  payload: Record<string, unknown>;
}): void {
  if (typeof window === 'undefined' || !params.farmId) return;
  try {
    const existing = readOfflineBundle(params.farmId, params.role) ?? {
      farmId: params.farmId,
      role: params.role,
      updatedAt: new Date().toISOString(),
      tools: {}
    };
    existing.updatedAt = new Date().toISOString();
    existing.tools[params.cacheKey] = params.payload;
    window.localStorage.setItem(ASSISTANT_OFFLINE_CACHE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota issues
  }
}

function getLatestQueryData<T>(queryClient: QueryClient, prefix: string): T | null {
  const entries = queryClient.getQueriesData<T>({ queryKey: [prefix] });
  for (const [, data] of entries) {
    if (data !== undefined && data !== null) {
      return data;
    }
  }
  return null;
}

export interface OfflineRuleAnswer {
  mode: 'rule' | 'fallback' | 'offline_missing';
  answer: string;
  hasData: boolean;
}

function needsConnectionText(lang: AppLocale): string {
  if (lang === 'mr') return 'या उत्तरासाठी इंटरनेट कनेक्शन आवश्यक आहे.';
  if (lang === 'hi') return 'इस उत्तर के लिए इंटरनेट कनेक्शन आवश्यक है।';
  return 'This answer needs a connection.';
}

function fallbackHeaderText(lang: AppLocale): string {
  if (lang === 'mr') return 'मी या प्रश्नांची उत्तरे देऊ शकतो:';
  if (lang === 'hi') return 'मैं इन सवालों के जवाब दे सकता हूँ:';
  return 'I can answer these:';
}

export function answerAssistantOffline(params: {
  question: string;
  lang: AppLocale;
  farmId: string;
  role: string;
  queryClient: QueryClient;
}): OfflineRuleAnswer {
  const { question, lang, farmId, role, queryClient } = params;
  const matched = matchClientAssistantIntent(question);
  if (!matched) {
    return {
      mode: 'fallback',
      answer: fallbackHeaderText(lang),
      hasData: false
    };
  }

  const bundle = readOfflineBundle(farmId, role);
  const dashboard = getLatestQueryData<DashboardData>(queryClient, 'dashboard');
  const plots = getLatestQueryData<{ items: unknown[]; meta?: { total?: number } }>(
    queryClient,
    'plots'
  );
  const yourCrops = getLatestQueryData<{ items: YourCropMarketRow[] }>(
    queryClient,
    'your-crops-market'
  );
  const marketPrices = getLatestQueryData<MarketPricesResponse>(queryClient, 'market-prices');

  switch (matched.intent) {
    case 'partner_balance': {
      const cachedPartners = dashboard?.obligations?.partners;
      if (cachedPartners) {
        if (cachedPartners.length === 0) {
          return {
            mode: 'rule',
            hasData: false,
            answer:
              lang === 'mr'
                ? 'या शेतावर कोणतीही भागीदारी शिल्लक नोंदलेली नाही.'
                : lang === 'hi'
                  ? 'इस खेत पर कोई साझेदारी शेष दर्ज नहीं है।'
                  : 'No partnership balance is recorded on this farm.'
          };
        }
        const first = cachedPartners[0]!;
        const amt = formatINR(Math.abs(first.balance_paise), { lang });
        return {
          mode: 'rule',
          hasData: true,
          answer:
            first.balance_paise > 0
              ? lang === 'mr'
                ? `शेतकऱ्याने ${first.partner_name} यांना ${amt} देणे आहे.`
                : lang === 'hi'
                  ? `किसान को ${first.partner_name} को ${amt} देना है।`
                  : `Farmer owes ${first.partner_name} ${amt}.`
              : first.balance_paise < 0
                ? lang === 'mr'
                  ? `${first.partner_name} यांनी शेतकऱ्याला ${amt} देणे आहे.`
                  : lang === 'hi'
                    ? `${first.partner_name} को किसान को ${amt} देना है।`
                    : `${first.partner_name} owes the farmer ${amt}.`
                : lang === 'mr'
                  ? `${first.partner_name} यांचा भागीदारी हिशोब ${amt} वर चुकता आहे.`
                  : lang === 'hi'
                    ? `${first.partner_name} का साझेदारी हिसाब ${amt} पर चुकता है।`
                    : `${first.partner_name}'s partnership balance is settled at ${amt}.`
        };
      }
      const snap = bundle?.tools.getPartnerBalance;
      if (snap && Array.isArray(snap.partners)) {
        const list = snap.partners as Array<{
          partner_name: string;
          balance_paise: number;
          direction: string;
        }>;
        if (list.length === 0) {
          return {
            mode: 'rule',
            hasData: false,
            answer:
              lang === 'mr'
                ? 'या शेतावर कोणतीही भागीदारी शिल्लक नोंदलेली नाही.'
                : lang === 'hi'
                  ? 'इस खेत पर कोई साझेदारी शेष दर्ज नहीं है।'
                  : 'No partnership balance is recorded on this farm.'
          };
        }
        const p = list[0]!;
        const amt = formatINR(Math.abs(p.balance_paise), { lang });
        return {
          mode: 'rule',
          hasData: true,
          answer:
            p.direction === 'farmer_owes_partner'
              ? lang === 'mr'
                ? `शेतकऱ्याने ${p.partner_name} यांना ${amt} देणे आहे.`
                : lang === 'hi'
                  ? `किसान को ${p.partner_name} को ${amt} देना है।`
                  : `Farmer owes ${p.partner_name} ${amt}.`
              : p.direction === 'partner_owes_farmer'
                ? lang === 'mr'
                  ? `${p.partner_name} यांनी शेतकऱ्याला ${amt} देणे आहे.`
                  : lang === 'hi'
                    ? `${p.partner_name} को किसान को ${amt} देना है।`
                    : `${p.partner_name} owes the farmer ${amt}.`
                : lang === 'mr'
                  ? `${p.partner_name} यांचा भागीदारी हिशोब ${amt} वर चुकता आहे.`
                  : lang === 'hi'
                    ? `${p.partner_name} का साझेदारी हिसाब ${amt} पर चुकता है।`
                    : `${p.partner_name}'s partnership balance is settled at ${amt}.`
        };
      }
      return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
    }

    case 'cycle_profit': {
      const cyc = dashboard?.featured_cycle;
      if (cyc) {
        const profit = formatINR(cyc.profit_paise, { lang });
        const rev = formatINR(cyc.revenue_paise, { lang });
        const cost = formatINR(cyc.expense_paise, { lang });
        return {
          mode: 'rule',
          hasData: true,
          answer:
            lang === 'mr'
              ? `${cyc.crop_name} पीक चक्राचा निव्वळ नफा ${profit} आहे (उत्पन्न ${rev}, खर्च ${cost}).`
              : lang === 'hi'
                ? `${cyc.crop_name} फसल चक्र का शुद्ध लाभ ${profit} है (आय ${rev}, खर्च ${cost})।`
                : `${cyc.crop_name} cycle net profit is ${profit} (revenue ${rev}, cost ${cost}).`
        };
      }
      const snap = bundle?.tools.getCycleProfit;
      if (snap && Array.isArray(snap.cycles) && snap.cycles.length > 0) {
        const c = snap.cycles[0] as {
          crop_name: string;
          profit_paise: number;
          net_revenue_paise: number;
          total_cost_paise: number;
        };
        const profit = formatINR(c.profit_paise, { lang });
        const rev = formatINR(c.net_revenue_paise, { lang });
        const cost = formatINR(c.total_cost_paise, { lang });
        return {
          mode: 'rule',
          hasData: true,
          answer:
            lang === 'mr'
              ? `${c.crop_name} पीक चक्राचा निव्वळ नफा ${profit} आहे (उत्पन्न ${rev}, खर्च ${cost}).`
              : lang === 'hi'
                ? `${c.crop_name} फसल चक्र का शुद्ध लाभ ${profit} है (आय ${rev}, खर्च ${cost})।`
                : `${c.crop_name} cycle net profit is ${profit} (revenue ${rev}, cost ${cost}).`
        };
      }
      return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
    }

    case 'expenses_recent': {
      const cacheKey = `getRecentExpenses_${matched.periodKey}`;
      const snap = bundle?.tools[cacheKey];
      if (!snap) {
        return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
      }
      const count = Number(snap.count ?? 0);
      const totalPaise = Number(snap.total_paise ?? 0);
      if (count <= 0) {
        return {
          mode: 'rule',
          hasData: false,
          answer:
            matched.periodKey === 'today'
              ? lang === 'mr'
                ? 'आज कोणताही खर्च नोंदलेला नाही.'
                : lang === 'hi'
                  ? 'आज कोई खर्च दर्ज नहीं है।'
                  : 'No expenses recorded today.'
              : lang === 'mr'
                ? 'मागील ७ दिवसांत कोणताही खर्च नोंदलेला नाही.'
                : lang === 'hi'
                  ? 'पिछले ७ दिनों में कोई खर्च दर्ज नहीं है।'
                  : 'No expenses recorded this week.'
        };
      }
      const total = formatINR(totalPaise, { lang });
      const countStr = formatNumber(count, undefined, lang);
      return {
        mode: 'rule',
        hasData: true,
        answer:
          matched.periodKey === 'today'
            ? lang === 'mr'
              ? `आजचा एकूण खर्च ${countStr} नोंदींमधून ${total} आहे.`
              : lang === 'hi'
                ? `आज का कुल खर्च ${countStr} प्रविष्टियों में ${total} है।`
                : `Today's total expenses are ${total} across ${countStr} entries.`
            : lang === 'mr'
              ? `या आठवड्यातील एकूण खर्च ${countStr} नोंदींमधून ${total} आहे.`
              : lang === 'hi'
                ? `इस हफ्ते का कुल खर्च ${countStr} प्रविष्टियों में ${total} है।`
                : `Expenses this week total ${total} across ${countStr} entries.`
      };
    }

    case 'mandi_price': {
      const targetKey = matched.commodity?.toLowerCase();
      const cacheKey = `getMandiPrice_${targetKey ?? 'default'}`;
      const snap = bundle?.tools[cacheKey] ?? bundle?.tools.getMandiPrice;
      if (snap && Array.isArray(snap.prices) && snap.prices.length > 0) {
        const p = snap.prices[0] as {
          market: string;
          arrival_date: string;
          unit: string;
          modal_paise: number;
        };
        const commLabel = String(snap.commodity ?? matched.commodity ?? '');
        const modal = formatINR(p.modal_paise, { lang });
        const dateStr = toLocaleDigits(p.arrival_date, lang);
        return {
          mode: 'rule',
          hasData: true,
          answer:
            lang === 'mr'
              ? `${p.market} मंडीमध्ये ${commLabel} चा ताजा भाव ${modal} प्रती क्विंटल (${dateStr}) आहे.`
              : lang === 'hi'
                ? `${p.market} मंडी में ${commLabel} का ताजा भाव ${modal} प्रति क्विंटल (${dateStr}) है।`
                : `Latest ${commLabel} mandi price in ${p.market} is ${modal} per ${p.unit} on ${dateStr}.`
        };
      }
      const cropHit = yourCrops?.items?.find((r) =>
        targetKey ? r.crop_name.toLowerCase().includes(targetKey) : r.modal_paise !== null
      );
      if (cropHit && cropHit.modal_paise !== null && cropHit.market && cropHit.arrival_date) {
        const modal = formatINR(cropHit.modal_paise, { lang });
        const dateStr = toLocaleDigits(cropHit.arrival_date, lang);
        return {
          mode: 'rule',
          hasData: true,
          answer:
            lang === 'mr'
              ? `${cropHit.market} मंडीमध्ये ${cropHit.crop_name} चा ताजा भाव ${modal} प्रती क्विंटल (${dateStr}) आहे.`
              : lang === 'hi'
                ? `${cropHit.market} मंडी में ${cropHit.crop_name} का ताजा भाव ${modal} प्रति क्विंटल (${dateStr}) है।`
                : `Latest ${cropHit.crop_name} mandi price in ${cropHit.market} is ${modal} per quintal on ${dateStr}.`
        };
      }
      const rowHit = marketPrices?.items?.find((r) =>
        targetKey ? r.commodity.toLowerCase().includes(targetKey) : true
      );
      if (rowHit) {
        const modal = formatINR(rowHit.modal_paise, { lang });
        const dateStr = toLocaleDigits(rowHit.arrival_date, lang);
        return {
          mode: 'rule',
          hasData: true,
          answer:
            lang === 'mr'
              ? `${rowHit.market} मंडीमध्ये ${rowHit.commodity} चा ताजा भाव ${modal} प्रती ${rowHit.unit || 'क्विंटल'} (${dateStr}) आहे.`
              : lang === 'hi'
                ? `${rowHit.market} मंडी में ${rowHit.commodity} का ताजा भाव ${modal} प्रति ${rowHit.unit || 'क्विंटल'} (${dateStr}) है।`
                : `Latest ${rowHit.commodity} mandi price in ${rowHit.market} is ${modal} per ${rowHit.unit || 'quintal'} on ${dateStr}.`
        };
      }
      return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
    }

    case 'receivables': {
      const snap = bundle?.tools.getReceivables;
      if (snap) {
        const buyerCount = Number(snap.buyer_count ?? 0);
        const totalPaise = Number(snap.total_outstanding_paise ?? 0);
        if (buyerCount <= 0 || totalPaise <= 0) {
          return {
            mode: 'rule',
            hasData: false,
            answer:
              lang === 'mr'
                ? 'सध्या कोणतीही येणे रक्कम बाकी नाही.'
                : lang === 'hi'
                  ? 'अभी कोई बकाया राशि लंबित नहीं है।'
                  : 'No open receivables are pending right now.'
          };
        }
        const total = formatINR(totalPaise, { lang });
        const buyersStr = formatNumber(buyerCount, undefined, lang);
        return {
          mode: 'rule',
          hasData: true,
          answer:
            lang === 'mr'
              ? `${buyersStr} खरेदीदारांकडून एकूण ${total} येणे बाकी आहे.`
              : lang === 'hi'
                ? `${buyersStr} खरीदारों से कुल ${total} लेना बाकी है।`
                : `Open receivables total ${total} across ${buyersStr} buyers.`
        };
      }
      return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
    }

    case 'plots_count': {
      const count =
        typeof plots?.meta?.total === 'number'
          ? plots.meta.total
          : Array.isArray(plots?.items)
            ? plots.items.length
            : typeof dashboard?.summary?.total_plots === 'number'
              ? dashboard.summary.total_plots
              : typeof bundle?.tools.getPlotList?.plot_count === 'number'
                ? Number(bundle.tools.getPlotList.plot_count)
                : null;
      if (count === null) {
        return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
      }
      if (count <= 0) {
        return {
          mode: 'rule',
          hasData: false,
          answer:
            lang === 'mr'
              ? 'या शेतावर अद्याप कोणतेही प्लॉट नोंदलेले नाहीत.'
              : lang === 'hi'
                ? 'इस खेत पर अभी कोई प्लॉट दर्ज नहीं है।'
                : 'No plots are registered on this farm yet.'
        };
      }
      const countStr = formatNumber(count, undefined, lang);
      return {
        mode: 'rule',
        hasData: true,
        answer:
          lang === 'mr'
            ? `या शेतावर एकूण ${countStr} प्लॉट आहेत.`
            : lang === 'hi'
              ? `इस खेत में कुल ${countStr} प्लॉट हैं।`
              : `Your farm has ${countStr} registered plots.`
      };
    }

    default: {
      const keyMap: Partial<Record<AssistantRuleIntentId, string>> = {
        plan_usage: 'getPlanUsage',
        yield_estimate: 'getYieldEstimate',
        credit_profile: 'getCreditProfile',
        workers_attendance:
          matched.workerSubmode === 'workers' && role === 'owner'
            ? 'getWorkerList'
            : 'getAttendanceSummary'
      };
      const cacheKey = keyMap[matched.intent];
      const snap = cacheKey ? bundle?.tools[cacheKey] : undefined;
      if (!snap || typeof snap._renderedAnswer !== 'string') {
        return { mode: 'offline_missing', hasData: false, answer: needsConnectionText(lang) };
      }
      return {
        mode: 'rule',
        hasData: Boolean(snap._hasData),
        answer: snap._renderedAnswer
      };
    }
  }
}
