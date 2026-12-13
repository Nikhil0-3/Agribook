import { describe, expect, it } from 'vitest';
import { amountToIndianWords, integerToIndianWords } from './moneyToWords.js';

type SupportedLang = 'en' | 'mr' | 'hi';

interface WordsCase {
  rupees: number;
  paise: number;
  en: string;
  mr: string;
  hi: string;
}

const WORDS_CASES: readonly WordsCase[] = [
  {
    rupees: 0,
    paise: 0,
    en: 'Rupees Zero Only',
    mr: 'शून्य रुपये फक्त',
    hi: 'शून्य रुपये केवल'
  },
  {
    rupees: 1,
    paise: 100,
    en: 'Rupees One Only',
    mr: 'एक रुपये फक्त',
    hi: 'एक रुपये केवल'
  },
  {
    rupees: 19,
    paise: 1900,
    en: 'Rupees Nineteen Only',
    mr: 'एकोणीस रुपये फक्त',
    hi: 'उन्नीस रुपये केवल'
  },
  {
    rupees: 100,
    paise: 10_000,
    en: 'Rupees One Hundred Only',
    mr: 'शंभर रुपये फक्त',
    hi: 'एक सौ रुपये केवल'
  },
  {
    rupees: 999,
    paise: 99_900,
    en: 'Rupees Nine Hundred Ninety Nine Only',
    mr: 'नऊशे नव्याण्णव रुपये फक्त',
    hi: 'नौ सौ निन्यानवे रुपये केवल'
  },
  {
    rupees: 1000,
    paise: 100_000,
    en: 'Rupees One Thousand Only',
    mr: 'एक हजार रुपये फक्त',
    hi: 'एक हजार रुपये केवल'
  },
  {
    rupees: 70_500,
    paise: 7_050_000,
    en: 'Rupees Seventy Thousand Five Hundred Only',
    mr: 'सत्तर हजार पाचशे रुपये फक्त',
    hi: 'सत्तर हजार पाँच सौ रुपये केवल'
  },
  {
    rupees: 100_000,
    paise: 10_000_000,
    en: 'Rupees One Lakh Only',
    mr: 'एक लाख रुपये फक्त',
    hi: 'एक लाख रुपये केवल'
  },
  {
    rupees: 10_000_000,
    paise: 1_000_000_000,
    en: 'Rupees One Crore Only',
    mr: 'एक कोटी रुपये फक्त',
    hi: 'एक करोड़ रुपये केवल'
  },
  {
    rupees: 0.5,
    paise: 50,
    en: 'Rupees Zero and Fifty Paise Only',
    mr: 'शून्य रुपये आणि पन्नास पैसे फक्त',
    hi: 'शून्य रुपये और पचास पैसे केवल'
  },
  {
    rupees: 12.75,
    paise: 1275,
    en: 'Rupees Twelve and Seventy Five Paise Only',
    mr: 'बारा रुपये आणि पंचाहत्तर पैसे फक्त',
    hi: 'बारह रुपये और पचहत्तर पैसे केवल'
  }
];

describe('amountToIndianWords (table-driven)', () => {
  it.each(WORDS_CASES)(
    'formats $rupees INR ($paise paise) in Indian English grouping without invalid tokens',
    ({ paise, en }) => {
      const out = amountToIndianWords(paise);
      expect(out).toBe(en);
      expect(out.toLowerCase()).not.toContain('million');
      expect(out.toLowerCase()).not.toContain('billion');
      expect(out).not.toContain('undefined');
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('null');
    }
  );

  it('uses Indian Lakh and Crore grouping on integerToIndianWords', () => {
    expect(integerToIndianWords(100_000)).toBe('One Lakh');
    expect(integerToIndianWords(10_000_000)).toBe('One Crore');
    expect(integerToIndianWords(1_000_000)).toBe('Ten Lakh');
    expect(integerToIndianWords(1_000_000).toLowerCase()).not.toContain('million');
  });

  it.each(WORDS_CASES.flatMap((c) => (['en', 'mr', 'hi'] as const).map((lang: SupportedLang) => ({ ...c, lang }))))(
    'formats $rupees INR in $lang cleanly without undefined/NaN/null or million',
    ({ paise, en, mr, hi, lang }) => {
      const fn = amountToIndianWords as unknown as (amountPaise: number, language?: SupportedLang) => string;
      const actual = fn(paise, lang);
      const expected = lang === 'en' ? en : lang === 'mr' ? mr : hi;
      expect(actual).toBe(expected);
      expect(actual.toLowerCase()).not.toContain('million');
      expect(actual).not.toContain('undefined');
      expect(actual).not.toContain('NaN');
      expect(actual).not.toContain('null');
    }
  );
});
