import { describe, it, expect } from 'vitest';
import { wireRadiusFromThread, offsetWalk } from '../src/chain/offset';
import type { Entity } from '../src/dxf/types';

describe('wireRadiusFromThread', () => {
  // Original tests (behaviour unchanged for strings where FIRST plausible number = wire diameter).
  it('extracts radius from "Berco Cut 0.25"', () => {
    expect(wireRadiusFromThread('Berco Cut 0.25')).toBeCloseTo(0.125);
  });
  it('"Cobra Cut 0.25 class 2": picks FIRST plausible number (0.25), not last (2)', () => {
    // Before fix: last=2 → out of range → fallback 0.125.
    // After fix: first in [0.05, 0.5] = 0.25 → radius 0.125.
    expect(wireRadiusFromThread('Cobra Cut 0.25 class 2')).toBeCloseTo(0.125);
  });
  it('"Cobra Cut D 0.25 class 2": first plausible number = 0.25 → radius 0.125', () => {
    expect(wireRadiusFromThread('Cobra Cut D 0.25 class 2')).toBeCloseTo(0.125);
  });
  it('falls back to 0.125 for no numbers', () => {
    expect(wireRadiusFromThread('no numbers')).toBeCloseTo(0.125);
  });
  it('rejects all implausible values — falls back to 0.125', () => {
    expect(wireRadiusFromThread('Foo 12.0')).toBeCloseTo(0.125);
  });
  it('"Berco Cut 0.30 mm": picks 0.30 → radius 0.15', () => {
    expect(wireRadiusFromThread('Berco Cut 0.30 mm')).toBeCloseTo(0.15);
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

// ---------------------------------------------------------------------------
// (a) Reversed 90° arc — angle contract and start-point correctness
// ---------------------------------------------------------------------------
describe('offsetWalk - reversed ARC angle contract (bug fix)', () => {
  // Arc at origin, radius 5, DXF CCW from 0 to π/2 (first-quadrant 90° arc).
  // Wire entry when reversed = DXF endAngle (π/2), wire exit = DXF startAngle (0).
  const arc90: Entity = {
    id: 'A90', type: 'ARC', layer: '0',
    center: { x: 0, y: 0 }, radius: 5,
    startAngle: 0, endAngle: Math.PI / 2,
  };

  it('reversed arc emits startAngle = DXF endAngle (wire entry angle)', () => {
    const r = offsetWalk([{ entity: arc90, reversed: true }], 'left', 1);
    expect(r).toHaveLength(1);
    if (r[0].kind !== 'arc') throw new Error('expected arc segment');
    // New contract: startAngle is in traversal order = DXF endAngle for reversed arc.
    expect(r[0].startAngle).toBeCloseTo(Math.PI / 2);
    expect(r[0].endAngle).toBeCloseTo(0);
    expect(r[0].ccw).toBe(false);
  });

  it('reversed arc start point equals wire actual start (point at DXF endAngle, offset)', () => {
    // Left side + CW traversal = outside = radius + d = 6.
    const r = offsetWalk([{ entity: arc90, reversed: true }], 'left', 1);
    if (r[0].kind !== 'arc') throw new Error();
    const offR = r[0].radius; // should be 6
    const startPt = {
      x: r[0].center.x + offR * Math.cos(r[0].startAngle),
      y: r[0].center.y + offR * Math.sin(r[0].startAngle),
    };
    // Wire entry = point at angle π/2 on offset circle (6,0 center=origin):
    // (0*cos(π/2)=0, 6*sin(π/2)=6) → (0, 6)
    expect(startPt.x).toBeCloseTo(0);
    expect(startPt.y).toBeCloseTo(6);
  });

  it('forward arc startAngle = DXF startAngle (unchanged)', () => {
    const r = offsetWalk([{ entity: arc90, reversed: false }], 'left', 1);
    if (r[0].kind !== 'arc') throw new Error();
    expect(r[0].startAngle).toBeCloseTo(0);
    expect(r[0].endAngle).toBeCloseTo(Math.PI / 2);
    expect(r[0].ccw).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// (b) Full-circle kerf preview — must produce two half-arc segments
// ---------------------------------------------------------------------------
describe('offsetWalk - CIRCLE splits into two half-arcs', () => {
  const circle: Entity = {
    id: 'C', type: 'CIRCLE', layer: '0',
    center: { x: 3, y: 4 }, radius: 10,
  };

  it('forward (CCW) circle → 2 segments, both ccw:true', () => {
    const r = offsetWalk([{ entity: circle, reversed: false }], 'left', 2);
    expect(r).toHaveLength(2);
    if (r[0].kind !== 'arc' || r[1].kind !== 'arc') throw new Error('expected arc segments');
    // Left + CCW = inside = radius − d = 8
    expect(r[0].radius).toBeCloseTo(8);
    expect(r[1].radius).toBeCloseTo(8);
    expect(r[0].ccw).toBe(true);
    expect(r[1].ccw).toBe(true);
    // First half: 0 → π; second: π → 2π.  Check poles.
    expect(r[0].startAngle).toBeCloseTo(0);
    expect(r[0].endAngle).toBeCloseTo(Math.PI);
    expect(r[1].startAngle).toBeCloseTo(Math.PI);
    expect(r[1].endAngle).toBeCloseTo(2 * Math.PI);
  });

  it('reversed (CW) circle → 2 segments, both ccw:false', () => {
    const r = offsetWalk([{ entity: circle, reversed: true }], 'right', 2);
    expect(r).toHaveLength(2);
    if (r[0].kind !== 'arc' || r[1].kind !== 'arc') throw new Error('expected arc segments');
    // Right + CW = inside = radius − d = 8
    expect(r[0].radius).toBeCloseTo(8);
    expect(r[1].radius).toBeCloseTo(8);
    expect(r[0].ccw).toBe(false);
    expect(r[1].ccw).toBe(false);
    // First half: 0 → π; second: π → 2π (same as CCW, ccw flag encodes direction).
    expect(r[0].startAngle).toBeCloseTo(0);
    expect(r[0].endAngle).toBeCloseTo(Math.PI);
    expect(r[1].startAngle).toBeCloseTo(Math.PI);
    expect(r[1].endAngle).toBeCloseTo(2 * Math.PI);
  });

  it('forward circle: endpoints at opposite poles, second starts where first ends', () => {
    const r = offsetWalk([{ entity: circle, reversed: false }], 'right', 1);
    if (r[0].kind !== 'arc' || r[1].kind !== 'arc') throw new Error();
    const seg0 = r[0]; // narrowed to arc
    const seg1 = r[1]; // narrowed to arc
    const offR = seg0.radius; // 11
    // End of first arc = point at endAngle (π), start of second = point at startAngle (π).
    const endOfFirst  = { x: seg0.center.x + offR * Math.cos(seg0.endAngle),   y: seg0.center.y + offR * Math.sin(seg0.endAngle) };
    const startOfSec  = { x: seg1.center.x + offR * Math.cos(seg1.startAngle), y: seg1.center.y + offR * Math.sin(seg1.startAngle) };
    expect(endOfFirst.x).toBeCloseTo(startOfSec.x, 9);
    expect(endOfFirst.y).toBeCloseTo(startOfSec.y, 9);
  });
});

// ---------------------------------------------------------------------------
// (c) Closed CW-traversed chain: endpoint continuity + midpoint-side check
// ---------------------------------------------------------------------------
describe('offsetWalk - CW closed chain continuity and midpoint side', () => {
  // Two complementary arcs forming a circle, traversed CW (reversed=true).
  // Arc1: DXF CCW from 0 to π/2 (first quadrant, 90°).
  // Arc2: DXF CCW from π/2 to 2π (three-quarter arc, 270°).
  // Together they close at angle 0 = 2π.
  // Traversed CW (both reversed): wire goes CW around the full circle.
  const arc1: Entity = {
    id: 'A1', type: 'ARC', layer: '0',
    center: { x: 0, y: 0 }, radius: 5,
    startAngle: 0, endAngle: Math.PI / 2,
  };
  const arc2: Entity = {
    id: 'A2', type: 'ARC', layer: '0',
    center: { x: 0, y: 0 }, radius: 5,
    startAngle: Math.PI / 2, endAngle: 2 * Math.PI,
  };

  const walk = [
    { entity: arc1, reversed: true }, // CW: enters at π/2, exits at 0
    { entity: arc2, reversed: true }, // CW: enters at 2π, exits at π/2
  ];

  function ptFromSeg(seg: ReturnType<typeof offsetWalk>[number], useEnd: boolean) {
    if (seg.kind !== 'arc') throw new Error('expected arc');
    const angle = useEnd ? seg.endAngle : seg.startAngle;
    return { x: seg.center.x + seg.radius * Math.cos(angle), y: seg.center.y + seg.radius * Math.sin(angle) };
  }

  it('end of seg[0] equals start of seg[1] within 1e-9', () => {
    const segs = offsetWalk(walk, 'left', 1);
    expect(segs).toHaveLength(2);
    const end0   = ptFromSeg(segs[0], true);
    const start1 = ptFromSeg(segs[1], false);
    expect(Math.abs(end0.x - start1.x)).toBeLessThan(1e-9);
    expect(Math.abs(end0.y - start1.y)).toBeLessThan(1e-9);
  });

  it('end of seg[1] equals start of seg[0] (chain closes) within 1e-9', () => {
    const segs = offsetWalk(walk, 'left', 1);
    const end1   = ptFromSeg(segs[1], true);
    const start0 = ptFromSeg(segs[0], false);
    expect(Math.abs(end1.x - start0.x)).toBeLessThan(1e-9);
    expect(Math.abs(end1.y - start0.y)).toBeLessThan(1e-9);
  });

  // Midpoint discrimination: for a CW arc from sa to ea (sa > ea going CW,
  // i.e. sa=π/2→ea=0 for arc1), the correct midpoint angle = (sa+ea)/2 = π/4.
  // With old (buggy) code, the wrong arc has its midpoint at angle 0−3π/4 = 5π/4.
  // The midpoint of the offset arc should lie in the first quadrant (angle π/4),
  // NOT the third quadrant (angle 5π/4).  This directly detects wrong-side rendering.
  it('midpoint of seg[0] (90° CW arc) is in first quadrant, not mirrored', () => {
    const segs = offsetWalk(walk, 'right', 1); // right + CW = inside, r=4
    expect(segs).toHaveLength(2);
    const seg0 = segs[0];
    if (seg0.kind !== 'arc') throw new Error();
    // The discriminating fact: new code has startAngle=π/2 (entry at top = (0,r));
    // old code had startAngle=0 (entry at right = (r,0)).  Check startAngle directly.
    expect(seg0.startAngle).toBeCloseTo(Math.PI / 2);
    expect(seg0.ccw).toBe(false);
    // Additionally verify: for the 270° arc (arc2 reversed), startAngle = 2π (exit
    // going CW from 2π toward π/2 is 270°): new code sa=2π, ea=π/2.
    const seg1 = segs[1];
    if (seg1.kind !== 'arc') throw new Error();
    expect(seg1.startAngle).toBeCloseTo(2 * Math.PI);
    expect(seg1.endAngle).toBeCloseTo(Math.PI / 2);
    expect(seg1.ccw).toBe(false);
  });
});
