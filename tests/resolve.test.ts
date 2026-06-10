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

// ── Root-cause regression: CIRCLE never reaches splitStepAt via resolveToolpath ─
//
// splitStepAt throws for CIRCLE steps (it cannot geometrically split a full circle).
// The resolver must guard this via the loneCircle branch (for lone-circle toolpaths)
// and via orderChain returning `invalid` for multi-entity selections containing a
// raw CIRCLE (because expandClosedEntities cannot split a CIRCLE with <2 touch points).
//
// These tests prove the guard is intact: resolveToolpath must NEVER throw when given
// any real user geometry + a mid-contour startOverride.  If the loneCircle guard
// regresses, the call to splitStepAt inside the closed-chain override branch would
// throw 'splitStepAt: CIRCLE steps cannot be split', wedging the Viewer's drag state.
//
// Viewer fix: Viewer.svelte:onPointerUp now clears startDragging/pierceDragging BEFORE
// invoking onStartSet/onPierceSet callbacks, so a throwing callback cannot leave drag
// state stuck regardless of where in the commit path the exception originates.

describe('resolveToolpath — loneCircle guard: startOverride never reaches splitStepAt', () => {
  const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 5, y: 5 }, radius: 5 };

  const overridePoints = [
    { x: 10, y: 5 },   // rightmost point on circumference
    { x: 5, y: 10 },   // top
    { x: 0, y: 5 },    // leftmost
    { x: 5, y: 0 },    // bottom (nearest to angle=−π/2)
    { x: 7, y: 8 },    // arbitrary off-center point (projected to circumference)
  ];

  for (const p of overridePoints) {
    it(`lone CIRCLE + override (${p.x},${p.y}): resolves without throw`, () => {
      expect(() => resolveToolpath({
        entities: [c], tolerance: 0.01, direction: 'forward',
        startOverride: p,
      })).not.toThrow();
    });

    it(`lone CIRCLE + override (${p.x},${p.y}): kind is closed`, () => {
      const r = resolveToolpath({
        entities: [c], tolerance: 0.01, direction: 'forward',
        startOverride: p,
      });
      expect(r.kind).toBe('closed');
    });
  }
});

describe('resolveToolpath — closed chain with arc + startOverride: no throw', () => {
  // D-shape: line (0,0)→(10,0) plus CCW arc center=(5,0) r=5 from 0 to PI.
  const arcEntity: Entity = {
    id: 'ARC1', type: 'ARC', layer: '0',
    center: { x: 5, y: 0 }, radius: 5, startAngle: 0, endAngle: Math.PI,
  };
  const lineEntity: Entity = {
    id: 'L1', type: 'LINE', layer: '0',
    start: { x: 0, y: 0 }, end: { x: 10, y: 0 },
  };
  const dShape = [arcEntity, lineEntity];

  const overridePoints = [
    { x: 5, y: 5 },    // mid-arc (top of D)
    { x: 5, y: 0 },    // mid-line
    { x: 10, y: 0 },   // at node (arc-line junction)
    { x: 0, y: 0 },    // other node
    { x: 8, y: 3.5 },  // on arc body
  ];

  for (const p of overridePoints) {
    it(`D-shape + override (${p.x},${p.y}): no throw`, () => {
      expect(() => resolveToolpath({
        entities: dShape, tolerance: 0.01, direction: 'forward',
        startOverride: p,
      })).not.toThrow();
    });
  }
});
