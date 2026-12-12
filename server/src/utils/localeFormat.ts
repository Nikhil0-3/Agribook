export type FormatLang = 'en' | 'mr' | 'hi';

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

export function normalizeFormatLang(lang?: string | null): FormatLang {
  if (lang?.startsWith('mr')) return 'mr';
  if (lang?.startsWith('hi')) return 'hi';
  return 'en';
}

export function shouldUseDevanagariDigits(lang?: string | null, englishNumerals = false): boolean {
  if (englishNumerals) return false;
  const norm = normalizeFormatLang(lang);
  return norm === 'mr' || norm === 'hi';
}

export function toLocaleDigits(
  input: string | number,
  lang?: string | null,
  englishNumerals = false
): string {
  const raw = String(input);
  if (!shouldUseDevanagariDigits(lang, englishNumerals)) {
    return raw;
  }
  return raw.replace(/[0-9]/g, (digit) => DEVANAGARI_DIGITS[Number(digit)] ?? digit);
}

const defaultInrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

export function formatLocaleNumber(
  value: number,
  lang?: string | null,
  englishNumerals = false,
  options?: Intl.NumberFormatOptions
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = options
    ? new Intl.NumberFormat('en-IN', options).format(safe)
    : defaultInrFormatter.format(safe);
  return toLocaleDigits(formatted, lang, englishNumerals);
}

export function formatLocaleMoney(
  paise: number | null | undefined,
  lang?: string | null,
  englishNumerals = false
): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) {
    return '-';
  }
  const norm = normalizeFormatLang(lang);
  const rounded = Math.round(paise);
  const absFormatted = formatLocaleNumber(Math.abs(rounded) / 100, norm, englishNumerals);
  const prefix = norm === 'mr' || norm === 'hi' ? 'रु. ' : 'Rs ';
  return `${rounded < 0 ? '-' : ''}${prefix}${absFormatted}`;
}

export function getServerDateLocale(lang?: string | null, englishNumerals = false): string {
  const norm = normalizeFormatLang(lang);
  if (norm === 'mr') {
    return englishNumerals ? 'mr-IN-u-nu-latn' : 'mr-IN-u-nu-deva';
  }
  if (norm === 'hi') {
    return englishNumerals ? 'hi-IN-u-nu-latn' : 'hi-IN-u-nu-deva';
  }
  return 'en-IN';
}

export function formatLocaleDate(
  value: Date | string | null | undefined,
  lang?: string | null,
  englishNumerals = false,
  options: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  }
): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const locale = getServerDateLocale(lang, englishNumerals);
  const formatted = d.toLocaleDateString(locale, {
    timeZone: 'Asia/Kolkata',
    ...options
  });
  return shouldUseDevanagariDigits(lang, englishNumerals)
    ? toLocaleDigits(formatted, lang, englishNumerals)
    : formatted.replace(/[०-९]/g, (ch) => String(DEVANAGARI_DIGITS.indexOf(ch as (typeof DEVANAGARI_DIGITS)[number])));
}
