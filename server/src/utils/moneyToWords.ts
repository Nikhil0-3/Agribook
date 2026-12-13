const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen'
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety'
];

export type MoneyWordsLang = 'en' | 'mr' | 'hi';

const MR_ZERO = 'शून्य';
const MR_TWO_DIGITS: readonly string[] = [
  '',
  'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ', 'दहा',
  'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस', 'वीस',
  'एकवीस', 'बावीस', 'तेवीस', 'चोवीस', 'पंचवीस', 'सव्वीस', 'सत्तावीस', 'अठ्ठावीस', 'एकोणतीस', 'तीस',
  'एकतीस', 'बत्तीस', 'तेहेतीस', 'चौतीस', 'पस्तीस', 'छत्तीस', 'सदतीस', 'अडतीस', 'एकोणचाळीस', 'चाळीस',
  'एक्केचाळीस', 'बेचाळीस', 'त्रेचाळीस', 'चव्वेचाळीस', 'पंचेचाळीस', 'सेहेचाळीस', 'सत्तेचाळीस', 'अठ्ठेचाळीस', 'एकोणपन्नास', 'पन्नास',
  'एक्कावन्न', 'बावन्न', 'त्रेपन्न', 'चोपन्न', 'पंचावन्न', 'छप्पन्न', 'सत्तावन्न', 'अठ्ठावन्न', 'एकोणसाठ', 'साठ',
  'एकसष्ट', 'बासष्ट', 'त्रेसष्ट', 'चौसष्ट', 'पासष्ट', 'सहासष्ट', 'सदुसष्ट', 'अडुसष्ट', 'एकोणसत्तर', 'सत्तर',
  'एक्काहत्तर', 'बाहत्तर', 'त्र्याहत्तर', 'चौऱ्याहत्तर', 'पंचाहत्तर', 'शहात्तर', 'सत्याहत्तर', 'अठ्ठ्याहत्तर', 'एकोणऐंशी', 'ऐंशी',
  'एक्क्याऐंशी', 'ब्याऐंशी', 'त्र्याऐंशी', 'चौऱ्याऐंशी', 'पंच्याऐंशी', 'शहाऐंशी', 'सत्त्याऐंशी', 'अठ्ठ्याऐंशी', 'एकोणनव्वद', 'नव्वद',
  'एक्क्याण्णव', 'ब्याण्णव', 'त्र्याण्णव', 'चौऱ्याण्णव', 'पंच्याण्णव', 'शहाण्णव', 'सत्त्याण्णव', 'अठ्ठ्याण्णव', 'नव्याण्णव'
];

const HI_ZERO = 'शून्य';
const HI_TWO_DIGITS: readonly string[] = [
  '',
  'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस',
  'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस',
  'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस', 'तीस',
  'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस', 'चालीस',
  'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास', 'पचास',
  'इक्यावन', 'बावन', 'तिरेपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ', 'साठ',
  'इकसठ', 'बासठ', 'तिरेसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर', 'सत्तर',
  'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उनासी', 'अस्सी',
  'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी', 'नब्बे',
  'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे'
];

function twoDigitsToWords(n: number, lang: MoneyWordsLang = 'en'): string {
  if (n <= 0 || n >= 100) return '';
  if (lang === 'mr') return MR_TWO_DIGITS[n] ?? '';
  if (lang === 'hi') return HI_TWO_DIGITS[n] ?? '';
  if (n < 20) return ONES[n] ?? '';
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t] ?? '';
}

function threeDigitsToWords(n: number, lang: MoneyWordsLang = 'en'): string {
  if (n <= 0) return '';
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) {
    if (lang === 'mr') {
      parts.push(hundreds === 1 && rem === 0 ? 'शंभर' : `${MR_TWO_DIGITS[hundreds]}शे`);
    } else if (lang === 'hi') {
      parts.push(`${HI_TWO_DIGITS[hundreds]} सौ`);
    } else {
      parts.push(`${ONES[hundreds]} Hundred`);
    }
  }
  if (rem > 0) parts.push(twoDigitsToWords(rem, lang));
  return parts.join(' ');
}

export function integerToIndianWords(n: number, lang: MoneyWordsLang = 'en'): string {
  const clean = Math.floor(Math.abs(n));
  if (clean === 0) {
    if (lang === 'mr') return MR_ZERO;
    if (lang === 'hi') return HI_ZERO;
    return 'Zero';
  }

  const crore = Math.floor(clean / 10_000_000);
  const remAfterCrore = clean % 10_000_000;
  const lakh = Math.floor(remAfterCrore / 100_000);
  const remAfterLakh = remAfterCrore % 100_000;
  const thousand = Math.floor(remAfterLakh / 1_000);
  const rest = remAfterLakh % 1_000;

  const croreUnit = lang === 'mr' ? 'कोटी' : lang === 'hi' ? 'करोड़' : 'Crore';
  const lakhUnit = lang === 'en' ? 'Lakh' : 'लाख';
  const thousandUnit = lang === 'en' ? 'Thousand' : 'हजार';

  const parts: string[] = [];
  if (crore > 0) parts.push(`${integerToIndianWords(crore, lang)} ${croreUnit}`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh, lang)} ${lakhUnit}`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand, lang)} ${thousandUnit}`);
  if (rest > 0) parts.push(threeDigitsToWords(rest, lang));
  return parts.join(' ');
}

/**
 * Formats integer paise into Indian-system cheque/receipt words in English, Marathi, or Hindi.
 * Example (en): 7270000 -> "Rupees Seventy-Two Thousand Seven Hundred Only" (no hyphens).
 */
export function amountToIndianWords(amountPaise: number, lang: MoneyWordsLang = 'en'): string {
  const absPaise = Math.round(Math.abs(Number.isFinite(amountPaise) ? amountPaise : 0));
  const rupees = Math.floor(absPaise / 100);
  const paise = absPaise % 100;

  if (lang === 'mr') {
    const rupeeWords = `${integerToIndianWords(rupees, 'mr')} रुपये`;
    if (paise > 0) {
      return `${rupeeWords} आणि ${twoDigitsToWords(paise, 'mr')} पैसे फक्त`;
    }
    return `${rupeeWords} फक्त`;
  }

  if (lang === 'hi') {
    const rupeeWords = `${integerToIndianWords(rupees, 'hi')} रुपये`;
    if (paise > 0) {
      return `${rupeeWords} और ${twoDigitsToWords(paise, 'hi')} पैसे केवल`;
    }
    return `${rupeeWords} केवल`;
  }

  const rupeeWords = `Rupees ${integerToIndianWords(rupees, 'en')}`;
  if (paise > 0) {
    return `${rupeeWords} and ${twoDigitsToWords(paise, 'en')} Paise Only`;
  }
  return `${rupeeWords} Only`;
}
