import { AppError } from './errors.js';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

/**
 * Convert a rupee amount (number or numeric string) into integer paise.
 */
export function toPaise(rupees: number | string): number {
  if (typeof rupees === 'number') {
    if (!Number.isFinite(rupees)) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Invalid rupee amount');
    }
    return Math.round(rupees * 100);
  }

  const trimmed = rupees.trim();
  if (!trimmed || !/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid rupee amount');
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid rupee amount');
  }

  return Math.round(parsed * 100);
}

/**
 * Convert integer paise into rupees.
 */
export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid paise amount');
  }
  return Math.round(paise) / 100;
}

/**
 * Format integer paise as an Indian Rupee string using Intl.NumberFormat('en-IN').
 */
export function formatINR(paise: number): string {
  const rupees = fromPaise(paise);
  return inrFormatter.format(rupees);
}
