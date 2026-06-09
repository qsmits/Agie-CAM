import { describe, it, expect } from 'vitest';
import { formatValue, formatAxis } from '../src/gcode/format';

// Default profile is `agie-classic`: compact, trimmed trailing zeros,
// no sign on positives, at-least-one decimal.
describe('formatValue (default profile)', () => {
  it('formats positive single digit', () => {
    expect(formatValue(2.232979)).toBe('2.23298');
  });
  it('formats positive two-digit integer with one trailing zero', () => {
    expect(formatValue(25)).toBe('25.0');
  });
  it('formats negative two-digit integer', () => {
    expect(formatValue(-10)).toBe('-10.0');
  });
  it('formats negative single digit', () => {
    expect(formatValue(-3.318706)).toBe('-3.31871');
  });
  it('formats zero as "0.0"', () => {
    expect(formatValue(0)).toBe('0.0');
  });
  it('formats negative zero as positive', () => {
    expect(formatValue(-0)).toBe('0.0');
  });
  it('rounds to 5 fractional digits before trimming', () => {
    // 1.2345678 -> 1.23457 -> trimmed = 1.23457 (no trailing zeros).
    expect(formatValue(1.2345678)).toBe('1.23457');
  });
  it('handles large negatives', () => {
    expect(formatValue(-100)).toBe('-100.0');
  });
  it('handles large positives', () => {
    expect(formatValue(1000)).toBe('1000.0');
  });
});

describe('formatAxis (default profile)', () => {
  it('prefixes the axis letter with no separator', () => {
    expect(formatAxis('X', 25)).toBe('X25.0');
    expect(formatAxis('Y', -10)).toBe('Y-10.0');
    expect(formatAxis('I', 2.232979)).toBe('I2.23298');
    expect(formatAxis('J', -3.318706)).toBe('J-3.31871');
  });
});

describe('formatValue non-finite rejection', () => {
  it('throws on NaN', () => {
    expect(() => formatValue(Number.NaN)).toThrow(/non-finite/i);
  });
  it('throws on Infinity', () => {
    expect(() => formatValue(Number.POSITIVE_INFINITY)).toThrow(/non-finite/i);
  });
  it('throws on -Infinity', () => {
    expect(() => formatValue(Number.NEGATIVE_INFINITY)).toThrow(/non-finite/i);
  });
});
