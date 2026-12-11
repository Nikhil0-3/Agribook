import i18n from './i18n';

/**
 * Single source of truth for AgriBook numeric, currency, and date formatting.
 *
 * Numeral policy:
 * Always use Indian lakh/crore grouping with Western/Latin digits (`0-9`) via `en-IN`
 * for numbers/money and `mr-IN-u-nu-latn` / `en-IN` for dates so tabular financial
 * columns stay aligned and consistent across Marathi and English devices.
 */
export function getActiveLanguage(): 'mr' | 'en' {
  return (i18n.resolvedLanguage ?? i18n.language ?? 'en').startsWith('mr') ? 'mr' : 'en';
}

export function getDateLocale(lang?: string): string {
  const isMr = (lang ?? i18n.resolvedLanguage ?? i18n.language ?? 'en').startsWith('mr');
  return isMr ? 'mr-IN-u-nu-latn' : 'en-IN';
}

export function getCurrencyPrefix(lang?: string): string {
  const isMr = (lang ?? i18n.resolvedLanguage ?? i18n.language ?? 'en').startsWith('mr');
  return isMr ? 'रु.' : 'Rs';
}

const inrNumberFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions
): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (!options) return inrNumberFormatter.format(safe);
  return new Intl.NumberFormat('en-IN', options).format(safe);
}

export function formatQuantity(value: number, unit = 'kg'): string {
  return `${formatNumber(value)} ${unit}`.trim();
}

export function formatPercent(value: number, fractionDigits = 1): string {
  return `${formatNumber(value, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits
  })}%`;
}

export function formatDate(
  input: Date | string | number,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
  lang?: string
): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(getDateLocale(lang), options);
}

export function formatDateTime(
  input: Date | string | number,
  options?: Intl.DateTimeFormatOptions,
  lang?: string
): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(getDateLocale(lang), options);
}

export function toPaise(rupees: number | string): number {
  if (typeof rupees === 'number') {
    if (!Number.isFinite(rupees)) return 0;
    return Math.round(rupees * 100);
  }
  const cleaned = rupees.replace(/,/g, '').trim();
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
  options?: { showPlus?: boolean; lang?: string }
): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const isNegative = safe < 0;
  const absRupees = Math.abs(safe) / 100;
  const grouped = inrNumberFormatter.format(absRupees);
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
