export interface VoiceCategoryCandidate {
  id: string;
  name: string;
  names?: { en?: string | null; mr?: string | null; hi?: string | null } | null;
  group?: string | null;
}

export interface ParsedVoiceExpense {
  note: string;
  amountRupees: number | null;
  categoryId: string | null;
  matchedCategoryName: string | null;
}

export interface ParsedVoiceSale {
  buyerName: string;
  quantity: number | null;
  unit: 'kg' | 'quintal' | 'tonne' | 'dozen' | null;
  rateRupees: number | null;
}

const DEVANAGARI_ZERO = 0x0966;

/** Normalize Devanagari digits (०-९) to Latin (0-9). */
export function normalizeDevanagariDigits(input: string): string {
  return input.replace(/[\u0966-\u096F]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - DEVANAGARI_ZERO + 48)
  );
}

const NUMBER_WORDS: Record<string, number> = {
  // Marathi / Hindi 0-29
  शून्य: 0,
  एक: 1,
  दोन: 2,
  दो: 2,
  तीन: 3,
  चार: 4,
  पाच: 5,
  पांच: 5,
  सहा: 6,
  छह: 6,
  छे: 6,
  सात: 7,
  आठ: 8,
  नऊ: 9,
  नौ: 9,
  दहा: 10,
  दस: 10,
  अकरा: 11,
  ग्यारह: 11,
  बारा: 12,
  बारह: 12,
  तेरा: 13,
  तेरह: 13,
  चौदा: 14,
  चौदह: 14,
  पंधरा: 15,
  पंद्रह: 15,
  सोळा: 16,
  सोलह: 16,
  सतरा: 17,
  सत्रह: 17,
  अठरा: 18,
  अठारह: 18,
  एकोणीस: 19,
  एकोणिस: 19,
  उन्नीस: 19,
  वीस: 20,
  बीस: 20,
  एकवीस: 21,
  इक्कीस: 21,
  बावीस: 22,
  बाईस: 22,
  तेवीस: 23,
  तेईस: 23,
  चोवीस: 24,
  चौबीस: 24,
  पंचवीस: 25,
  पच्चीस: 25,
  सव्वीस: 26,
  छब्बीस: 26,
  सत्तावीस: 27,
  सत्ताईस: 27,
  अठ्ठावीस: 28,
  अट्ठाईस: 28,
  एकोणतीस: 29,
  उनतीस: 29,
  // Tens 30-90 & common farm amounts
  तीस: 30,
  पस्तीस: 35,
  पैंतीस: 35,
  चाळीस: 40,
  चालीस: 40,
  पंचेचाळीस: 45,
  पैंतालीस: 45,
  पन्नास: 50,
  पचास: 50,
  पंचावन्न: 55,
  पचपन: 55,
  साठ: 60,
  पासष्ट: 65,
  पैंसठ: 65,
  सत्तर: 70,
  पंच्याहत्तर: 75,
  पचहत्तर: 75,
  ऐंशी: 80,
  अस्सी: 80,
  पंच्याऐंशी: 85,
  पचासी: 85,
  नव्वद: 90,
  नब्बे: 90,
  // Marathi/Hindi halves
  दीड: 1.5,
  डेढ़: 1.5,
  अडीच: 2.5,
  ढाई: 2.5,
  // English words
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90
};

const MULTIPLIERS: Record<string, number> = {
  शंभर: 100,
  शे: 100,
  सौ: 100,
  सो: 100,
  hundred: 100,
  हजार: 1000,
  हज़ार: 1000,
  thousand: 1000,
  लाख: 100000,
  लक्ष: 100000,
  lakh: 100000
};

const CURRENCY_UNIT_TOKENS = new Set([
  'रु',
  'रुपये',
  'रुपया',
  'रुपए',
  'rs',
  'rupees',
  'rupee',
  'inr',
  '₹'
]);

const QUANTITY_UNIT_MAP: Record<string, 'kg' | 'quintal' | 'tonne' | 'dozen'> = {
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  किलो: 'kg',
  किग्रॅ: 'kg',
  किग्रा: 'kg',
  quintal: 'quintal',
  quintals: 'quintal',
  qtl: 'quintal',
  क्विंटल: 'quintal',
  ton: 'tonne',
  tons: 'tonne',
  tonne: 'tonne',
  tonnes: 'tonne',
  टन: 'tonne',
  dozen: 'dozen',
  dozens: 'dozen',
  डझन: 'dozen',
  दर्जन: 'dozen'
};

const GROUP_SYNONYMS: Record<string, string[]> = {
  seeds: ['seed', 'seeds', 'बियाणे', 'बीज', 'रोपे', 'पौधे'],
  nutrition: ['fertilizer', 'fertilizers', 'nutrition', 'खत', 'खते', 'खाद', 'उर्वरक', 'युरिया', 'urea'],
  protection: ['pesticide', 'pesticides', 'spray', 'protection', 'फवारणी', 'कीटकनाशक', 'कीटनाशक', 'दवा', 'औषध'],
  labour: ['labour', 'labor', 'wage', 'wages', 'मजुरी', 'मजदूरी', 'कामगार', 'निंदणी'],
  machinery: ['tractor', 'diesel', 'fuel', 'machinery', 'ट्रॅक्टर', 'ट्रैक्टर', 'डिझेल', 'डीजल'],
  irrigation: ['irrigation', 'water', 'drip', 'पाणी', 'ठिबक', 'सिंचाई', 'पानी'],
  transport: ['transport', 'freight', 'tempo', 'वाहतूक', 'भाडे', 'किराया', 'ढुलाई'],
  packaging: ['packing', 'packaging', 'crate', 'crates', 'bag', 'bags', 'पॅकिंग', 'क्रेट'],
  selling: ['mandi', 'market', 'commission', 'selling', 'बाजार', 'आडत'],
  land: ['land', 'lease', 'rent', 'जमीन', 'खेत', 'भाडेपट्टा']
};

function parseCompoundWordToken(token: string): { kind: 'num' | 'mult'; value: number } | null {
  if (token in MULTIPLIERS) {
    return { kind: 'mult', value: MULTIPLIERS[token]! };
  }
  if (token in NUMBER_WORDS) {
    return { kind: 'num', value: NUMBER_WORDS[token]! };
  }

  for (const suffix of ['शे', 'शंभर']) {
    if (token.endsWith(suffix) && token.length > suffix.length) {
      const prefix = token.slice(0, -suffix.length);
      if (prefix in NUMBER_WORDS) {
        return { kind: 'num', value: NUMBER_WORDS[prefix]! * 100 };
      }
      if (prefix === 'नव') {
        return { kind: 'num', value: 900 };
      }
    }
  }

  const numericCandidate = token.replace(/,/g, '');
  if (/^\d+(?:\.\d+)?$/.test(numericCandidate)) {
    const num = Number(numericCandidate);
    if (Number.isFinite(num)) {
      return { kind: 'num', value: num };
    }
  }

  return null;
}

interface NumberRunMatch {
  amount: number;
  startIndex: number;
  endIndex: number;
}

function findNumberRuns(normTokens: string[]): NumberRunMatch[] {
  const runs: NumberRunMatch[] = [];
  let inNumberRun = false;
  let runStart = -1;
  let runEnd = -1;
  let total = 0;
  let currentGroup = 0;
  let halfPrefixPending = false;
  let quarterPrefixPending = false;

  const flushRun = () => {
    if (!inNumberRun) return;
    const sum = Math.round(total + currentGroup);
    if (sum > 0 && runStart >= 0 && runEnd >= runStart) {
      runs.push({ amount: sum, startIndex: runStart, endIndex: runEnd });
    }
    inNumberRun = false;
    runStart = -1;
    runEnd = -1;
    total = 0;
    currentGroup = 0;
    halfPrefixPending = false;
    quarterPrefixPending = false;
  };

  for (let i = 0; i < normTokens.length; i += 1) {
    const token = normTokens[i]!;
    if (token === 'साडे' || token === 'साढ़े') {
      if (!inNumberRun) runStart = i;
      runEnd = i;
      halfPrefixPending = true;
      inNumberRun = true;
      continue;
    }
    if (token === 'सवा' || token === 'सव्वा') {
      if (!inNumberRun) runStart = i;
      runEnd = i;
      quarterPrefixPending = true;
      inNumberRun = true;
      continue;
    }

    const parsed = parseCompoundWordToken(token);
    if (!parsed) {
      flushRun();
      continue;
    }

    if (!inNumberRun) runStart = i;
    runEnd = i;
    inNumberRun = true;
    if (parsed.kind === 'num') {
      let val = parsed.value;
      if (halfPrefixPending) {
        val += 0.5;
        halfPrefixPending = false;
      } else if (quarterPrefixPending) {
        val += 0.25;
        quarterPrefixPending = false;
      }
      currentGroup += val;
    } else {
      const mult = parsed.value;
      if (mult === 100) {
        const base = currentGroup > 0 ? currentGroup : 1;
        currentGroup = base * 100;
      } else {
        const base = currentGroup > 0 ? currentGroup : 1;
        total += base * mult;
        currentGroup = 0;
      }
    }
  }

  flushRun();
  return runs;
}

function normalizeToken(raw: string): string {
  return normalizeDevanagariDigits(raw)
    .toLowerCase()
    .replace(/^[₹.,!?;:/()[\]{}"'–—-]+|[₹.,!?;:/()[\]{}"'–—-]+$/g, '');
}

function normalizeCategoryStem(word: string): string {
  let w = normalizeToken(word);
  for (const suffix of ['साठी', 'करिता', 'करता', 'मध्ये', 'लिए', 'वाला', 'वाले', 'ला', 'चे', 'चा', 'ची', 'वर']) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 2) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  // Trim trailing Devanagari/English plural vowel inflections when stem remains >= 3 chars
  if (w.length >= 4 && (w.endsWith('s') || w.endsWith('े') || w.endsWith('ा') || w.endsWith('ां'))) {
    w = w.slice(0, -1);
  }
  return w;
}

function wordSimilarityScore(tokenRaw: string, targetRaw: string): number {
  const token = normalizeToken(tokenRaw);
  const target = normalizeToken(targetRaw);
  if (!token || !target) return 0;
  if (token === target) return 10;

  const tStem = normalizeCategoryStem(token);
  const cStem = normalizeCategoryStem(target);
  if (!tStem || !cStem) return 0;
  if (tStem === cStem) return 9;

  const minLen = Math.min(tStem.length, cStem.length);
  const maxLen = Math.max(tStem.length, cStem.length);
  if (minLen >= 3) {
    let prefixLen = 0;
    while (prefixLen < minLen && tStem[prefixLen] === cStem[prefixLen]) {
      prefixLen += 1;
    }
    if (prefixLen >= 3 && prefixLen / maxLen >= 0.6) {
      return 7;
    }
  }
  return 0;
}

function tokenizeCategoryLabel(label: string): string[] {
  return label
    .split(/[\s/&,+()-]+/)
    .map((w) => normalizeToken(w))
    .filter((w) => w.length >= 2 && w !== 'and' && w !== 'व' && w !== 'एवं' && w !== 'और');
}

function normalizeUiLang(lang?: string): 'en' | 'mr' | 'hi' {
  const l = (lang || '').toLowerCase();
  if (l.startsWith('mr')) return 'mr';
  if (l.startsWith('hi')) return 'hi';
  return 'en';
}

function matchBestExpenseCategory(
  remainingRawTokens: string[],
  categories: readonly VoiceCategoryCandidate[],
  activeLang: 'en' | 'mr' | 'hi'
): {
  categoryId: string | null;
  matchedCategoryName: string | null;
  consumedIndices: Set<number>;
} {
  if (remainingRawTokens.length === 0 || categories.length === 0) {
    return { categoryId: null, matchedCategoryName: null, consumedIndices: new Set() };
  }

  let bestCat: VoiceCategoryCandidate | null = null;
  let bestScore = 0;
  let bestConsumed = new Set<number>();

  for (const cat of categories) {
    const activeLabel = (cat.names?.[activeLang] || cat.name || '').trim();
    const activeWords = tokenizeCategoryLabel(activeLabel);
    const otherLabels = [cat.name, cat.names?.en ?? '', cat.names?.mr ?? '', cat.names?.hi ?? '']
      .map((s) => s.trim())
      .filter((s) => s && s !== activeLabel);
    const otherWords = Array.from(new Set(otherLabels.flatMap(tokenizeCategoryLabel)));
    const aliasWords = cat.group ? (GROUP_SYNONYMS[cat.group] ?? []) : [];

    let totalScore = 0;
    const consumedForCat = new Set<number>();

    for (let idx = 0; idx < remainingRawTokens.length; idx += 1) {
      const token = remainingRawTokens[idx]!;
      let tokenBest = 0;
      let shouldConsume = false;

      for (const word of activeWords) {
        const s = wordSimilarityScore(token, word);
        if (s > 0) {
          const weighted = s + 6; // Prioritize active UI language category match
          if (weighted > tokenBest) {
            tokenBest = weighted;
            shouldConsume = true;
          }
        }
      }

      if (tokenBest === 0) {
        for (const word of otherWords) {
          const s = wordSimilarityScore(token, word);
          if (s > tokenBest) {
            tokenBest = s;
            shouldConsume = true;
          }
        }
      }

      if (tokenBest === 0) {
        for (const alias of aliasWords) {
          const s = wordSimilarityScore(token, alias);
          if (s > 0) {
            const weighted = Math.max(3, s - 5);
            if (weighted > tokenBest) {
              tokenBest = weighted;
              // Keep domain detail words (e.g. "urea" / "युरिया") inside note unless explicit category word matched
              shouldConsume = false;
            }
          }
        }
      }

      if (tokenBest > 0) {
        totalScore += tokenBest;
        if (shouldConsume) {
          consumedForCat.add(idx);
        }
      }
    }

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestCat = cat;
      bestConsumed = consumedForCat;
    }
  }

  if (!bestCat || bestScore <= 0) {
    return { categoryId: null, matchedCategoryName: null, consumedIndices: new Set() };
  }

  const resolvedName = (bestCat.names?.[activeLang] || bestCat.name || '').trim() || bestCat.name;
  return {
    categoryId: bestCat.id,
    matchedCategoryName: resolvedName,
    consumedIndices: bestConsumed
  };
}

/**
 * Extract an integer rupee amount from Marathi, Hindi, or English speech transcripts.
 * Supports:
 * - "पाच हजार" -> 5000
 * - "दोन हजार पाचशे" -> 2500
 * - "पंधराशे" -> 1500
 * - "5000" / "५०००" -> 5000
 * - Non-numeric text like "खतासाठी" -> null
 */
export function parseSpokenRupeeAmount(transcript: string): number | null {
  const normTokens = transcript
    .trim()
    .split(/\s+/)
    .map(normalizeToken)
    .filter(Boolean);
  if (normTokens.length === 0) return null;

  const runs = findNumberRuns(normTokens);
  if (runs.length === 0) return null;

  let best = runs[0]!;
  for (const run of runs) {
    if (run.amount > best.amount) {
      best = run;
    }
  }
  return best.amount;
}

/**
 * Parse one spoken expense utterance across Marathi, Hindi, and English:
 * extracts amount, matches the best expense category in the active UI language,
 * and puts remaining descriptive words into the note.
 */
export function parseSpokenExpenseTranscript(
  transcript: string,
  categories: readonly VoiceCategoryCandidate[] = [],
  activeLanguage = 'mr'
): ParsedVoiceExpense {
  const rawTokens = transcript.trim().split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) {
    return {
      note: '',
      amountRupees: null,
      categoryId: null,
      matchedCategoryName: null
    };
  }

  const normTokens = rawTokens.map(normalizeToken);
  const runs = findNumberRuns(normTokens);

  let amountRupees: number | null = null;
  const amountSpanIndices = new Set<number>();
  if (runs.length > 0) {
    let bestRun = runs[0]!;
    for (const r of runs) {
      if (r.amount > bestRun.amount) {
        bestRun = r;
      }
    }
    amountRupees = bestRun.amount;
    for (let i = bestRun.startIndex; i <= bestRun.endIndex; i += 1) {
      amountSpanIndices.add(i);
    }
    if (bestRun.startIndex > 0 && CURRENCY_UNIT_TOKENS.has(normTokens[bestRun.startIndex - 1] ?? '')) {
      amountSpanIndices.add(bestRun.startIndex - 1);
    }
    if (
      bestRun.endIndex + 1 < normTokens.length &&
      CURRENCY_UNIT_TOKENS.has(normTokens[bestRun.endIndex + 1] ?? '')
    ) {
      amountSpanIndices.add(bestRun.endIndex + 1);
    }
  }

  const nonAmountTokens = rawTokens.filter((_, idx) => !amountSpanIndices.has(idx));
  const lang = normalizeUiLang(activeLanguage);
  const categoryMatch = matchBestExpenseCategory(nonAmountTokens, categories, lang);

  const noteTokens = nonAmountTokens.filter((_, idx) => !categoryMatch.consumedIndices.has(idx));
  const note = noteTokens.join(' ').replace(/^[,–—-]+|[,–—-]+$/g, '').trim();

  return {
    note,
    amountRupees,
    categoryId: categoryMatch.categoryId,
    matchedCategoryName: categoryMatch.matchedCategoryName
  };
}

/**
 * Parse a spoken sale utterance (e.g. "रमेश २०० किलो २५ रुपये" or "Ramesh 500 kg 40").
 * Returns optional quantity, unit, rate in rupees, and remaining text as buyerName.
 */
export function parseSpokenSaleTranscript(transcript: string): ParsedVoiceSale {
  const rawTokens = transcript.trim().split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) {
    return { buyerName: '', quantity: null, unit: null, rateRupees: null };
  }

  const normTokens = rawTokens.map(normalizeToken);
  const runs = findNumberRuns(normTokens);

  let quantity: number | null = null;
  let unit: 'kg' | 'quintal' | 'tonne' | 'dozen' | null = null;
  let rateRupees: number | null = null;
  const consumed = new Set<number>();

  for (const run of runs) {
    const nextTok = normTokens[run.endIndex + 1] ?? '';
    const mappedUnit = QUANTITY_UNIT_MAP[nextTok];
    if (mappedUnit && quantity === null) {
      quantity = run.amount;
      unit = mappedUnit;
      for (let i = run.startIndex; i <= run.endIndex + 1; i += 1) {
        consumed.add(i);
      }
      continue;
    }
    if (CURRENCY_UNIT_TOKENS.has(nextTok) && rateRupees === null) {
      rateRupees = run.amount;
      for (let i = run.startIndex; i <= run.endIndex + 1; i += 1) {
        consumed.add(i);
      }
      continue;
    }
  }

  // Fallback for unused number runs (e.g. "Ramesh 200 kg 40")
  for (const run of runs) {
    if (consumed.has(run.startIndex)) continue;
    if (rateRupees === null) {
      rateRupees = run.amount;
      for (let i = run.startIndex; i <= run.endIndex; i += 1) {
        consumed.add(i);
      }
    }
  }

  const buyerName = rawTokens
    .filter((_, idx) => !consumed.has(idx))
    .join(' ')
    .replace(/^[,–—-]+|[,–—-]+$/g, '')
    .trim();

  return { buyerName, quantity, unit, rateRupees };
}
