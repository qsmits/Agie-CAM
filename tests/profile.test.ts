import { describe, it, expect } from 'vitest';
import { formatValue, formatAxis } from '../src/gcode/format';
import { emitFile, type Program } from '../src/gcode/emit';
import { PROFILES, DEFAULT_PROFILE_ID, getProfile } from '../src/gcode/profile';

const dxf2gcode = PROFILES.dxf2gcode;
const esprit = PROFILES.esprit;

describe('profile registry', () => {
  it('has dxf2gcode as the default', () => {
    expect(DEFAULT_PROFILE_ID).toBe('dxf2gcode');
    expect(getProfile(null).id).toBe('dxf2gcode');
    expect(getProfile(undefined).id).toBe('dxf2gcode');
    expect(getProfile('nonsense').id).toBe('dxf2gcode');
  });
  it('resolves a known id', () => {
    expect(getProfile('esprit').id).toBe('esprit');
  });
});

describe('formatValue - dxf2gcode profile (existing behaviour)', () => {
  it('formats positive two-digit with leading-space padding', () => {
    expect(formatValue(25, dxf2gcode)).toBe(' 25.000000');
  });
  it('formats negative two-digit', () => {
    expect(formatValue(-10, dxf2gcode)).toBe('-10.000000');
  });
});

describe('formatValue - esprit profile', () => {
  it('formats positive integer with one trailing zero, no sign', () => {
    expect(formatValue(25, esprit)).toBe('25.0');
  });
  it('formats negative non-integer trimmed', () => {
    expect(formatValue(-3.5, esprit)).toBe('-3.5');
  });
  it('formats zero as "0.0"', () => {
    expect(formatValue(0, esprit)).toBe('0.0');
  });
  it('trims trailing zeros but keeps at least one decimal', () => {
    expect(formatValue(2.5, esprit)).toBe('2.5');
    expect(formatValue(1.0989, esprit)).toBe('1.0989');
    expect(formatValue(-0.339, esprit)).toBe('-0.339');
  });
  it('normalises -0 to 0.0', () => {
    expect(formatValue(-0, esprit)).toBe('0.0');
  });
  it('handles small negatives that round to zero', () => {
    // toFixed(6) of -1e-9 is "-0.000000" -> reparses to 0.
    expect(formatValue(-1e-9, esprit)).toBe('0.0');
  });
});

describe('formatAxis - esprit profile', () => {
  it('produces compact axis fields', () => {
    expect(formatAxis('X', 25, esprit)).toBe('X25.0');
    expect(formatAxis('Y', -10, esprit)).toBe('Y-10.0');
    expect(formatAxis('I', 0.339, esprit)).toBe('I0.339');
    expect(formatAxis('J', -1.0989, esprit)).toBe('J-1.0989');
  });
});

describe('emitFile - esprit profile', () => {
  it('uses comment header, zero-padded N-numbers from 1, and " ;" terminators', () => {
    const prog: Program = {
      start: { x: -1.875, y: -3.025 },
      moves: [
        'G01 X-1.536 Y-1.9261;',
        'G03 X-2.214 Y-4.1239 I-0.339 J-1.0989;',
      ],
    };
    const text = emitFile(prog, esprit, 'N358T1');
    expect(text).toBe(
      '( N358T1.ISO )\n' +
      'N0001 G90 ;\n' +
      'N0002 G00 X-1.875 Y-3.025 ;\n' +
      'N0003 G01 X-1.536 Y-1.9261 ;\n' +
      'N0004 G03 X-2.214 Y-4.1239 I-0.339 J-1.0989 ;\n' +
      'N0005 M02 ;\n',
    );
  });
  it('omits the leading blank line that dxf2gcode emits', () => {
    const prog: Program = { start: { x: 0, y: 0 }, moves: [] };
    const text = emitFile(prog, esprit, 'X');
    expect(text.startsWith('\n')).toBe(false);
    expect(text.startsWith('( X.ISO )')).toBe(true);
  });
});

describe('emitFile - dxf2gcode profile (default)', () => {
  it('still matches the historical output when called explicitly', () => {
    const prog: Program = {
      start: { x: 0, y: -20 },
      moves: [
        'G01 X  0.000000 Y-18.000000;',
      ],
    };
    const text = emitFile(prog, dxf2gcode);
    expect(text).toBe(
      '\n' +
      'N5 G90; \n' +
      'N7 G00 X  0.000000 Y-20.000000; \n' +
      'N9 G01 X  0.000000 Y-18.000000; \n' +
      'N11 M02; \n',
    );
  });
});
