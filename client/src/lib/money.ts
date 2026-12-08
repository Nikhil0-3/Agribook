import i18n from './i18n';

const inrNumberFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

export function getCurrencyPrefix(): string {
  return (i18n.resolvedLanguage ?? i18n.language ?? 'en').startsWith('mr') ? 'रु.' : 'Rs';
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

export function formatINR(paise: number, options?: { showPlus?: boolean }): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const isNegative = safe < 0;
  const absRupees = Math.abs(safe) / 100;
  const grouped = inrNumberFormatter.format(absRupees);
  const prefix = getCurrencyPrefix();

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
