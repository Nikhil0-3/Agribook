import { describe, expect, it } from 'vitest';
import { formatINR, fromPaise, toPaise } from './money.js';

describe('money helpers', () => {
  it('converts rupees to integer paise without floating point drift', () => {
    expect(toPaise(159000)).toBe(15900000);
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise('100.50')).toBe(10050);
    expect(toPaise('0')).toBe(0);
  });

  it('throws on invalid rupee inputs', () => {
    expect(() => toPaise('abc')).toThrow();
    expect(() => toPaise(Number.NaN)).toThrow();
  });

  it('converts integer paise to rupees', () => {
    expect(fromPaise(1999)).toBe(19.99);
    expect(fromPaise(15900000)).toBe(159000);
  });

  it('formats integer paise with en-IN grouping', () => {
    expect(formatINR(15900000)).toBe('₹1,59,000');
    expect(formatINR(1999)).toBe('₹19.99');
  });
});
