import { describe, it, expect } from 'vitest';
import { resolveToolpath } from '../src/chain/resolve';
import type { Entity } from '../src/dxf/types';
import { resolvedWalkOrientation } from '../src/chain/orientation';

const line = (id: string, sx: number, sy: number, ex: number, ey: number): Entity => ({
  id, type: 'LINE', layer: '0',
  start: { x: sx, y: sy }, end: { x: ex, y: ey },
});

describe('resolveToolpath - open chain', () => {
  const chain = [
    line('A', 0, 0, 10, 0),
    line('B', 10, 0, 10, 10),
  ];

  it('uses default start when no override', () => {
    const r = resolveToolpath({ entities: chain, tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'open') throw new Error('expected open');
    expect(r.startPoint).toEqual({ x: 0, y: 0 });
    expect(r.endPoint).toEqual({ x: 10, y: 10 });
  });

  it('reverses when override is closer to the end', () => {
    const r = resolveToolpath({
      entities: chain, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 10, y: 10 },
    });
    if (r.kind !== 'open') throw new Error('expected open');
    expect(r.startPoint).toEqual({ x: 10, y: 10 });
    expect(r.endPoint).toEqual({ x: 0, y: 0 });
    expect(r.walk.map((s) => s.entity.id)).toEqual(['B', 'A']);
  });

  it('direction=reverse flips an open chain', () => {
    const r = resolveToolpath({ entities: chain, tolerance: 0.01, direction: 'reverse' });
    if (r.kind !== 'open') throw new Error('expected open');
    expect(r.startPoint).toEqual({ x: 10, y: 10 });
    expect(r.endPoint).toEqual({ x: 0, y: 0 });
  });
});

describe('resolveToolpath - closed square', () => {
  const sq = [
    line('A', 0, 0, 10, 0),
    line('B', 10, 0, 10, 10),
    line('C', 10, 10, 0, 10),
    line('D', 0, 10, 0, 0),
  ];

  it('override on-chain midpoint: virtual split at that point (new behavior replaces node-snap)', () => {
    // (10,5) is exactly on segment B — with projection-based logic it splits there.
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 10, y: 5 },
    });
    if (r.kind !== 'closed') throw new Error('expected closed');
    // Split at (10,5): walk has 5 steps, startPoint is the split point.
    expect(r.startPoint.x).toBeCloseTo(10, 5);
    expect(r.startPoint.y).toBeCloseTo(5, 5);
    expect(r.walk.length).toBe(5);
  });

  it('direction=reverse keeps the same start but reverses the walk', () => {
    const fwd = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'forward' });
    const rev = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'reverse' });
    if (fwd.kind !== 'closed' || rev.kind !== 'closed') throw new Error();
    expect(rev.startPoint).toEqual(fwd.startPoint);
    expect(rev.walk.map((s) => s.entity.id)).toEqual(fwd.walk.map((s) => s.entity.id).slice().reverse());
  });
});

describe('resolveToolpath - lone CIRCLE', () => {
  const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 };

  it('defaults to angle 0', () => {
    const r = resolveToolpath({ entities: [c], tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'closed') throw new Error();
    expect(r.startPoint.x).toBeCloseTo(5);
    expect(r.startPoint.y).toBeCloseTo(0);
    expect(r.circleStartAngle).toBeCloseTo(0);
  });

  it('uses override angle from override point', () => {
    const r = resolveToolpath({
      entities: [c], tolerance: 0.01, direction: 'forward',
      startOverride: { x: 0, y: 5 },     // top of circle
    });
    if (r.kind !== 'closed') throw new Error();
    expect(r.startPoint.x).toBeCloseTo(0);
    expect(r.startPoint.y).toBeCloseTo(5);
    expect(r.circleStartAngle).toBeCloseTo(Math.PI / 2);
  });
});

// ── T2 new tests — append to existing resolve.test.ts ──────────────────────

describe('resolveToolpath — closed chain with virtual split', () => {
  // 10×10 square: A(0,0→10,0), B(10,0→10,10), C(10,10→0,10), D(0,10→0,0). Perimeter=40mm.
  const sq = [
    line('A', 0, 0, 10, 0),
    line('B', 10, 0, 10, 10),
    line('C', 10, 10, 0, 10),
    line('D', 0, 10, 0, 0),
  ];

  it('override at midpoint of first segment: walk has 5 steps, startPoint = (5,0)', () => {
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 5, y: 0 },
    });
    if (r.kind !== 'closed') throw new Error(`expected closed, got ${r.kind}`);
    expect(r.startPoint.x).toBeCloseTo(5, 5);
    expect(r.startPoint.y).toBeCloseTo(0, 5);
    expect(r.walk.length).toBe(5); // A split into #a and #b → 5 total steps
  });

  it('nodePoints[0] = split point', () => {
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 5, y: 0 },
    });
    if (r.kind !== 'closed') throw new Error();
    expect(r.nodePoints[0].x).toBeCloseTo(5, 5);
    expect(r.nodePoints[0].y).toBeCloseTo(0, 5);
  });

  it('total arc-length invariant: split walk = original perimeter (40mm)', () => {
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 5, y: 0 },
    });
    if (r.kind !== 'closed') throw new Error();
    let totalLen = 0;
    for (const s of r.walk) {
      const e = s.entity;
      if (e.type === 'LINE') {
        totalLen += Math.hypot(e.end.x - e.start.x, e.end.y - e.start.y);
      }
    }
    expect(totalLen).toBeCloseTo(40, 5);
  });

  it('resolvedWalkOrientation: ccw and area unchanged after split', () => {
    const orig = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'forward' });
    const split = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'forward', startOverride: { x: 5, y: 0 } });
    if (orig.kind !== 'closed' || split.kind !== 'closed') throw new Error();
    const oriOrig = resolvedWalkOrientation(orig);
    const oriSplit = resolvedWalkOrientation(split);
    expect(oriOrig).not.toBeNull();
    expect(oriSplit).not.toBeNull();
    expect(oriSplit!.ccw).toBe(oriOrig!.ccw);
    expect(Math.abs(oriSplit!.area)).toBeCloseTo(Math.abs(oriOrig!.area), 9);
  });

  it('override within 1e-6 mm of a node → pure rotation, walk.length = 4 (no split)', () => {
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 10 + 1e-7, y: 0 + 1e-7 }, // within ε of node (10,0)
    });
    if (r.kind !== 'closed') throw new Error();
    expect(r.walk.length).toBe(4); // no split
    expect(r.startPoint.x).toBeCloseTo(10, 4);
    expect(r.startPoint.y).toBeCloseTo(0, 4);
  });

  it('regression pin: override exactly at node (10,0) → same resolved walk as current snap behavior', () => {
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 10, y: 0 },
    });
    if (r.kind !== 'closed') throw new Error();
    // Walk should start with B (entity B is first after rotation to node (10,0)).
    expect(r.walk[0].entity.id).toBe('B');
    expect(r.walk.length).toBe(4);
    expect(r.startPoint).toEqual({ x: 10, y: 0 });
  });
});
