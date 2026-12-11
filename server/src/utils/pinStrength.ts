import { AppError } from './errors.js';

const WEAK_PINS = new Set([
  '1234',
  '0000',
  '4321',
  '1111',
  '2222',
  '3333',
  '4444',
  '5555',
  '6666',
  '7777',
  '8888',
  '9999',
  '1212',
  '2121',
  '1010',
  '2020',
  '1122',
  '2211',
  '2580'
]);

export function checkPinStrength(
  pin: string,
  context: { birthYear?: number | null } = {}
): { valid: true } | { valid: false; reason: string } {
  const clean = pin.trim();
  if (!/^\d{4}$/.test(clean)) {
    return { valid: false, reason: 'PIN must be exactly 4 digits' };
  }

  if (WEAK_PINS.has(clean)) {
    return {
      valid: false,
      reason: 'Choose a stronger PIN (common PINs like 1234 or 0000 are not allowed)'
    };
  }

  // Repeated digits (e.g. 0000, 1111, ...)
  if (/^(\d)\1{3}$/.test(clean)) {
    return {
      valid: false,
      reason: 'Repeated digits (like 1111 or 0000) are not allowed'
    };
  }

  // Ascending or descending sequential runs (e.g. 0123, 2345, 7654, 9876)
  const d = clean.split('').map(Number);
  const asc = d[1] === d[0]! + 1 && d[2] === d[1]! + 1 && d[3] === d[2]! + 1;
  const desc = d[1] === d[0]! - 1 && d[2] === d[1]! - 1 && d[3] === d[2]! - 1;
  if (asc || desc) {
    return {
      valid: false,
      reason: 'Sequential runs (like 1234 or 6543) are not allowed'
    };
  }

  if (
    context.birthYear !== undefined &&
    context.birthYear !== null &&
    Number.isInteger(context.birthYear) &&
    String(context.birthYear) === clean
  ) {
    return {
      valid: false,
      reason: 'Your birth year cannot be used as your PIN'
    };
  }

  return { valid: true };
}

export function assertStrongPin(
  pin: string,
  context: { birthYear?: number | null } = {}
): void {
  const check = checkPinStrength(pin, context);
  if (!check.valid) {
    throw new AppError(400, 'WEAK_PIN', check.reason, { pin: check.reason });
  }
}
