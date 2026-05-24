import { describe, it, expect } from 'vitest';
import { formatValue, formatAxis } from '../src/gcode/format';

describe('formatValue', () => {
  it('formats positive single digit', () => {
    expect(formatValue(2.232979)).toBe('  2.232979');
  });
  it('formats positive two-digit', () => {
    expect(formatValue(25)).toBe(' 25.000000');
  });
  it('formats negative two-digit', () => {
    expect(formatValue(-10)).toBe('-10.000000');
  });
  it('formats negative single digit', () => {
    expect(formatValue(-3.318706)).toBe(' -3.318706');
  });
  it('formats zero', () => {
    expect(formatValue(0)).toBe('  0.000000');
  });
  it('formats negative zero as positive', () => {
    expect(formatValue(-0)).toBe('  0.000000');
  });
  it('rounds to 6 fractional digits', () => {
    expect(formatValue(1.2345678)).toBe('  1.234568');
  });
  it('handles values >= 100 negative (field widens)', () => {
    expect(formatValue(-100)).toBe('-100.000000');
  });
  it('handles values >= 1000 positive (field widens)', () => {
    expect(formatValue(1000)).toBe('1000.000000');
  });
});

describe('formatAxis', () => {
  it('produces letter + 10-char value field', () => {
    expect(formatAxis('X', 25)).toBe('X 25.000000');
    expect(formatAxis('Y', -10)).toBe('Y-10.000000');
    expect(formatAxis('I', 2.232979)).toBe('I  2.232979');
    expect(formatAxis('J', -3.318706)).toBe('J -3.318706');
  });
});
