import { describe, it, expect } from 'vitest';
import { formatValue, formatAxis } from '../src/gcode/format';
import { emitFile, type Program } from '../src/gcode/emit';
import { PROFILES, DEFAULT_PROFILE_ID, getProfile } from '../src/gcode/profile';

const agieClassic = PROFILES['agie-classic'];

describe('profile registry', () => {
  it('has agie-classic as the default', () => {
    expect(DEFAULT_PROFILE_ID).toBe('agie-classic');
    expect(getProfile(null).id).toBe('agie-classic');
    expect(getProfile(undefined).id).toBe('agie-classic');
    expect(getProfile('nonsense').id).toBe('agie-classic');
  });
  it('resolves a known id', () => {
    expect(getProfile('agie-classic').id).toBe('agie-classic');
  });
});

describe('formatValue - agie-classic profile', () => {
  it('formats positive integer with one trailing zero, no sign', () => {
    expect(formatValue(25, agieClassic)).toBe('25.0');
  });
  it('formats negative non-integer trimmed', () => {
    expect(formatValue(-3.5, agieClassic)).toBe('-3.5');
  });
  it('formats zero as "0.0"', () => {
    expect(formatValue(0, agieClassic)).toBe('0.0');
  });
  it('trims trailing zeros but keeps at least one decimal', () => {
    expect(formatValue(2.5, agieClassic)).toBe('2.5');
    expect(formatValue(1.0989, agieClassic)).toBe('1.0989');
    expect(formatValue(-0.339, agieClassic)).toBe('-0.339');
  });
  it('normalises -0 to 0.0', () => {
    expect(formatValue(-0, agieClassic)).toBe('0.0');
  });
  it('handles small negatives that round to zero', () => {
    // toFixed(6) of -1e-9 is "-0.000000" -> reparses to 0.
    expect(formatValue(-1e-9, agieClassic)).toBe('0.0');
  });
});

describe('formatAxis - agie-classic profile', () => {
  it('produces compact axis fields', () => {
    expect(formatAxis('X', 25, agieClassic)).toBe('X25.0');
    expect(formatAxis('Y', -10, agieClassic)).toBe('Y-10.0');
    expect(formatAxis('I', 0.339, agieClassic)).toBe('I0.339');
    expect(formatAxis('J', -1.0989, agieClassic)).toBe('J-1.0989');
  });
});

describe('emitFile - agie-classic profile', () => {
  it('uses comment header, zero-padded N-numbers from 1, and " ;" terminators', () => {
    const prog: Program = {
      start: { x: -1.875, y: -3.025 },
      moves: [
        'G01 X-1.536 Y-1.9261;',
        'G03 X-2.214 Y-4.1239 I-0.339 J-1.0989;',
      ],
    };
    const text = emitFile(prog, agieClassic, 'N358T1');
    expect(text).toBe(
      '( N358T1.ISO )\n' +
      'N0001 G90 ;\n' +
      'N0002 G00 X-1.875 Y-3.025 ;\n' +
      'N0003 G01 X-1.536 Y-1.9261 ;\n' +
      'N0004 G03 X-2.214 Y-4.1239 I-0.339 J-1.0989 ;\n' +
      'N0005 M02 ;\n',
    );
  });
  it('omits a leading blank line', () => {
    const prog: Program = { start: { x: 0, y: 0 }, moves: [] };
    const text = emitFile(prog, agieClassic, 'X');
    expect(text.startsWith('\n')).toBe(false);
    expect(text.startsWith('( X.ISO )')).toBe(true);
  });
});
