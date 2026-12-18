export const PIN_LENGTH = 4;

export function sanitizePinDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, PIN_LENGTH);
}

export function appendPinDigit(prev: string, digit: string): string {
  const clean = digit.replace(/\D/g, '').slice(0, 1);
  if (!clean || prev.length >= PIN_LENGTH) {
    return prev;
  }
  return `${prev}${clean}`;
}

export function backspacePinDigit(prev: string): string {
  return prev.slice(0, -1);
}

export function clearPinDigits(): string {
  return '';
}
