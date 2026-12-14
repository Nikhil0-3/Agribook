export interface ParsedVoiceExpense {
  note: string;
  amountRupees: number | null;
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
  // Marathi/Hindi common halves / quarters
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

// Pre-computed compound Marathi "...शे" words like "पंधराशे" (1500), "पाचशे" (500), "दीडशे" (150)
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
  const normalized = normalizeDevanagariDigits(transcript.trim()).toLowerCase();
  if (!normalized) return null;

  const tokens = normalized
    .replace(/[₹.,!?;:/()[\]{}"'–—-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let bestAmount: number | null = null;
  let inNumberRun = false;
  let total = 0;
  let currentGroup = 0;
  let halfPrefixPending = false;
  let quarterPrefixPending = false;

  const flushRun = () => {
    if (!inNumberRun) return;
    const sum = Math.round(total + currentGroup);
    if (sum > 0 && (bestAmount === null || sum > bestAmount)) {
      bestAmount = sum;
    }
    inNumberRun = false;
    total = 0;
    currentGroup = 0;
    halfPrefixPending = false;
    quarterPrefixPending = false;
  };

  for (const token of tokens) {
    if (token === 'साडे' || token === 'साढ़े') {
      halfPrefixPending = true;
      inNumberRun = true;
      continue;
    }
    if (token === 'सवा' || token === 'सव्वा') {
      quarterPrefixPending = true;
      inNumberRun = true;
      continue;
    }

    const parsed = parseCompoundWordToken(token);
    if (!parsed) {
      flushRun();
      continue;
    }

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
  return bestAmount;
}

export function parseSpokenExpenseTranscript(transcript: string): ParsedVoiceExpense {
  const note = transcript.trim();
  return {
    note,
    amountRupees: parseSpokenRupeeAmount(note)
  };
}
