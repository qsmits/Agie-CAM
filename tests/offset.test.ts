import { describe, it, expect } from 'vitest';
import { wireRadiusFromThread, offsetWalk } from '../src/chain/offset';
import type { Entity } from '../src/dxf/types';

describe('wireRadiusFromThread', () => {
  it('extracts radius from "Berco Cut 0.25"', () => {
    expect(wireRadiusFromThread('Berco Cut 0.25')).toBeCloseTo(0.125);
  });
  it('uses the LAST number in the string', () => {
    expect(wireRadiusFromThread('Cobra Cut A 0.30 mm')).toBeCloseTo(0.15);
  });
  it('falls back to 0.125 for unparseable', () => {
    expect(wireRadiusFromThread('Generic Wire')).toBeCloseTo(0.125);
  });
  it('rejects implausible values (out of range)', () => {
    expect(wireRadiusFromThread('Foo 12.0')).toBeCloseTo(0.125);
  });
});

const line = (sx: number, sy: number, ex: number, ey: number): Entity => ({
  id: 'L', type: 'LINE', layer: '0',
  start: { x: sx, y: sy }, end: { x: ex, y: ey },
});

describe('offsetWalk - LINE', () => {
  it('offsets a horizontal line to the left', () => {
    // Line going +X. Left of travel = +Y.
    const r = offsetWalk([{ entity: line(0, 0, 10, 0), reversed: false }], 'left', 1);
    expect(r).toHaveLength(1);
    if (r[0].kind !== 'line') throw new Error();
    expect(r[0].start).toEqual({ x: 0, y: 1 });
    expect(r[0].end).toEqual({ x: 10, y: 1 });
  });
  it('offsets a horizontal line to the right', () => {
    const r = offsetWalk([{ entity: line(0, 0, 10, 0), reversed: false }], 'right', 1);
    if (r[0].kind !== 'line') throw new Error();
    expect(r[0].start).toEqual({ x: 0, y: -1 });
    expect(r[0].end).toEqual({ x: 10, y: -1 });
  });
  it('reversing flips the travel direction (left becomes -Y for original)', () => {
    const r = offsetWalk([{ entity: line(0, 0, 10, 0), reversed: true }], 'left', 1);
    if (r[0].kind !== 'line') throw new Error();
    // Travel is now from (10,0) to (0,0); left perp is -Y.
    expect(r[0].start).toEqual({ x: 10, y: -1 });
    expect(r[0].end).toEqual({ x: 0, y: -1 });
  });
});

describe('offsetWalk - ARC', () => {
  // Arc centered at origin, radius 5, from 0 to π (upper half).  Forward
  // traversal = CCW around center.
  const arc: Entity = {
    id: 'A', type: 'ARC', layer: '0',
    center: { x: 0, y: 0 }, radius: 5,
    startAngle: 0, endAngle: Math.PI,
  };

  it('CCW arc + left = decrease radius (inside)', () => {
    const r = offsetWalk([{ entity: arc, reversed: false }], 'left', 1);
    if (r[0].kind !== 'arc') throw new Error();
    expect(r[0].radius).toBeCloseTo(4);
  });
  it('CCW arc + right = increase radius (outside)', () => {
    const r = offsetWalk([{ entity: arc, reversed: false }], 'right', 1);
    if (r[0].kind !== 'arc') throw new Error();
    expect(r[0].radius).toBeCloseTo(6);
  });
  it('CW (reversed) arc + left = increase radius (outside)', () => {
    const r = offsetWalk([{ entity: arc, reversed: true }], 'left', 1);
    if (r[0].kind !== 'arc') throw new Error();
    expect(r[0].radius).toBeCloseTo(6);
  });
});

describe('offsetWalk - none/zero distance', () => {
  it('returns empty for side=none', () => {
    expect(offsetWalk([{ entity: line(0, 0, 10, 0), reversed: false }], 'none', 1)).toEqual([]);
  });
  it('returns empty for distance=0', () => {
    expect(offsetWalk([{ entity: line(0, 0, 10, 0), reversed: false }], 'left', 0)).toEqual([]);
  });
});
