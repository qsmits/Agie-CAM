import { describe, it, expect } from 'vitest';
import { allocateFilenames } from '../src/gcode/filename';

describe('allocateFilenames', () => {
  it('uses toolpath name when set', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', name: 'outer' },
      { id: '2', name: 'pocket' },
    ]);
    expect(r).toEqual([
      { id: '1', filename: 'outer.iso' },
      { id: '2', filename: 'pocket.iso' },
    ]);
  });
  it('auto-numbers unnamed toolpaths', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1' },
      { id: '2' },
    ]);
    expect(r).toEqual([
      { id: '1', filename: 'part42_01.iso' },
      { id: '2', filename: 'part42_02.iso' },
    ]);
  });
  it('mixes named and unnamed', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', name: 'outer' },
      { id: '2' },
      { id: '3', name: 'pocket' },
      { id: '4' },
    ]);
    expect(r).toEqual([
      { id: '1', filename: 'outer.iso' },
      { id: '2', filename: 'part42_01.iso' },
      { id: '3', filename: 'pocket.iso' },
      { id: '4', filename: 'part42_02.iso' },
    ]);
  });
  it('disambiguates collisions with _a, _b', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', name: 'outer' },
      { id: '2', name: 'outer' },
      { id: '3', name: 'outer' },
    ]);
    expect(r.map((x) => x.filename)).toEqual([
      'outer.iso',
      'outer_a.iso',
      'outer_b.iso',
    ]);
  });
  it('strips .dxf extension case-insensitively', () => {
    const r = allocateFilenames('PART.DXF', [{ id: '1' }]);
    expect(r[0].filename).toBe('PART_01.iso');
  });
  it('sanitizes path-unsafe names', () => {
    const r = allocateFilenames('bad/name.dxf', [
      { id: '1', name: '../outer cut' },
      { id: '2', name: 'pocket:rough' },
    ]);
    expect(r.map((x) => x.filename)).toEqual([
      '_outer_cut.iso',
      'pocket_rough.iso',
    ]);
  });
});
