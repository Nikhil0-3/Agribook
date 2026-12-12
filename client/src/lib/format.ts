import i18n from './i18n';

export type AppLocale = 'en' | 'mr' | 'hi';

export const NUMERALS_STORAGE_KEY = 'agribook_use_english_numerals';

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

export function getActiveLanguage(lang?: string): AppLocale {
  const code = (lang ?? i18n.resolvedLanguage ?? i18n.language ?? 'en').toLowerCase();
  if (code.startsWith('mr')) return 'mr';
  if (code.startsWith('hi')) return 'hi';
  return 'en';
}

export function isEnglishNumeralsPreferred(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(NUMERALS_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function setEnglishNumeralsPreference(enabled: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(NUMERALS_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
  }
  if (i18n.isInitialized) {
    i18n.emit('languageChanged', i18n.language);
  }
}

export function toLatinDigits(value: string | number): string {
  return String(value).replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

export function toLocaleDigits(
  value: string | number,
  lang?: string,
  englishNumerals = isEnglishNumeralsPreferred()
): string {
  const str = String(value);
  const activeLang = getActiveLanguage(lang);
  if ((activeLang === 'mr' || activeLang === 'hi') && !englishNumerals) {
    return str.replace(/\d/g, (d) => DEVANAGARI_DIGITS[Number(d)] ?? d);
  }
  return toLatinDigits(str);
}

export function getDateLocale(
  lang?: string,
  englishNumerals = isEnglishNumeralsPreferred()
): string {
  const activeLang = getActiveLanguage(lang);
  if (activeLang === 'mr') {
    return englishNumerals ? 'mr-IN-u-nu-latn' : 'mr-IN-u-nu-deva';
  }
  if (activeLang === 'hi') {
    return englishNumerals ? 'hi-IN-u-nu-latn' : 'hi-IN-u-nu-deva';
  }
  return 'en-IN';
}

export function getCurrencyPrefix(lang?: string): string {
  const activeLang = getActiveLanguage(lang);
  return activeLang === 'mr' || activeLang === 'hi' ? 'रु.' : 'Rs';
}

const inrNumberFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  lang?: string
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = options
    ? new Intl.NumberFormat('en-IN', options).format(safe)
    : inrNumberFormatter.format(safe);
  return toLocaleDigits(formatted, lang);
}

export function formatQuantity(value: number, unit = 'kg', lang?: string): string {
  return `${formatNumber(value, undefined, lang)} ${unit}`.trim();
}

export function formatPercent(value: number, fractionDigits = 1, lang?: string): string {
  return `${formatNumber(
    value,
    {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    },
    lang
  )}%`;
}

export function formatDate(
  input: Date | string | number,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
  lang?: string
): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  const raw = d.toLocaleDateString(getDateLocale(lang), options);
  return toLocaleDigits(raw, lang);
}

export function formatDateTime(
  input: Date | string | number,
  options?: Intl.DateTimeFormatOptions,
  lang?: string
): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  const raw = d.toLocaleString(getDateLocale(lang), options);
  return toLocaleDigits(raw, lang);
}

export function toPaise(rupees: number | string): number {
  if (typeof rupees === 'number') {
    if (!Number.isFinite(rupees)) return 0;
    return Math.round(rupees * 100);
  }
  const cleaned = toLatinDigits(rupees).replace(/,/g, '').trim();
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return 0;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function formatINR(
  paise: number,
  options?: { showPlus?: boolean; lang?: string; englishNumerals?: boolean }
): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const isNegative = safe < 0;
  const absRupees = Math.abs(safe) / 100;
  const grouped = toLocaleDigits(
    inrNumberFormatter.format(absRupees),
    options?.lang,
    options?.englishNumerals
  );
  const prefix = getCurrencyPrefix(options?.lang);

  if (isNegative) {
    return `-${prefix} ${grouped}`;
  }
  if (options?.showPlus && safe > 0) {
    return `+${prefix} ${grouped}`;
  }
  return `${prefix} ${grouped}`;
}

export function formatIndianInput(paise: number | null): string {
  if (paise === null || !Number.isFinite(paise)) return '';
  return inrNumberFormatter.format(Math.round(paise) / 100);
}
