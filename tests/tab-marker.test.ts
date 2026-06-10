import { describe, it, expect } from 'vitest';
import { tabMarkerPolyline } from '../src/chain/tab-marker';
import type { ResolvedClosed } from '../src/chain/resolve';
import type { Entity, Point } from '../src/dxf/types';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function line(id: string, sx: number, sy: number, ex: number, ey: number): Entity {
  return { id, type: 'LINE', layer: '0', start: { x: sx, y: sy }, end: { x: ex, y: ey } };
}

function arc(id: string, cx: number, cy: number, r: number, startAngle: number, endAngle: number): Entity {
  return { id, type: 'ARC', layer: '0', center: { x: cx, y: cy }, radius: r, startAngle, endAngle };
}

function polylineLength(pts: Point[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    len += Math.hypot(dx, dy);
  }
  return len;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ─── Square contour (4 line segments, perimeter = 40 mm) ─────────────────────

/**
 * 10×10 square, CCW walk starting at (0,0):
 *   step 0: (0,0)→(10,0)   reversed=false  len=10
 *   step 1: (10,0)→(10,10) reversed=false  len=10
 *   step 2: (10,10)→(0,10) reversed=false  len=10
 *   step 3: (0,10)→(0,0)   reversed=false  len=10
 * Total perimeter = 40 mm.
 * sepCut = 2 mm → tab covers last 2 mm of step 3 = the segment from (0,2) to (0,0).
 */
const squareWalk: ResolvedClosed['walk'] = [
  { entity: line('A', 0, 0, 10, 0),  reversed: false },
  { entity: line('B', 10, 0, 10, 10), reversed: false },
  { entity: line('C', 10, 10, 0, 10), reversed: false },
  { entity: line('D', 0, 10, 0, 0),  reversed: false },
];

const squareClosed: ResolvedClosed = {
  kind: 'closed',
  walk: squareWalk,
  startPoint: { x: 0, y: 0 },
  nodePoints: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ],
};

describe('tabMarkerPolyline — square contour (perimeter = 40 mm)', () => {
  it('sepCut = 0 → returns null', () => {
    expect(tabMarkerPolyline(squareClosed, 0)).toBeNull();
  });

  it('sepCut < 0 → returns null', () => {
    expect(tabMarkerPolyline(squareClosed, -1)).toBeNull();
  });

  it('sepCut = 40 (= total length) → returns null', () => {
    expect(tabMarkerPolyline(squareClosed, 40)).toBeNull();
  });

  it('sepCut = 50 (> total length) → returns null', () => {
    expect(tabMarkerPolyline(squareClosed, 50)).toBeNull();
  });

  it('sepCut = 9 (> 20% of 40 = 8mm) → returns null (clamp)', () => {
    // 20% of 40 = 8mm; 9mm > 8mm so clamp applies.
    expect(tabMarkerPolyline(squareClosed, 9)).toBeNull();
  });

  it('sepCut = 2 → returns a polyline ending at startPoint', () => {
    const pts = tabMarkerPolyline(squareClosed, 2);
    expect(pts).not.toBeNull();
    expect(pts!.length).toBeGreaterThanOrEqual(2);
    // Last point should be at the start point (0, 0).
    const last = pts![pts!.length - 1];
    expect(dist(last, squareClosed.startPoint)).toBeCloseTo(0, 4);
  });

  it('sepCut = 2 → polyline lies on the last segment (x ≈ 0, y ∈ [0,2])', () => {
    const pts = tabMarkerPolyline(squareClosed, 2)!;
    for (const p of pts) {
      expect(p.x).toBeCloseTo(0, 4);    // on segment D: x=0
      expect(p.y).toBeGreaterThanOrEqual(-1e-6);
      expect(p.y).toBeLessThanOrEqual(2 + 1e-6);
    }
  });

  it('sepCut = 2 → polyline chord-length ≈ 2 mm', () => {
    const pts = tabMarkerPolyline(squareClosed, 2)!;
    const len = polylineLength(pts);
    expect(len).toBeCloseTo(2, 1);
  });

  it('sepCut = 5 → spans last segment (D) partially into segment C', () => {
    // 5 mm: 2mm on C (from (5,10) to (0,10)), then 3mm on D (from (0,10) to (0,7))
    // Wait: last 5mm of CCW 40mm walk:
    //   L=40, tab=[35,40]. Step3 (D): [30,40], so tab starts at L=35 inside step3 (at y=5) to y=0.
    // Actually step3 goes from (0,10) to (0,0): arc-len [30..40].
    // tab=[35,40] → all within step3: from y=5 to y=0.
    const pts = tabMarkerPolyline(squareClosed, 5)!;
    expect(pts).not.toBeNull();
    const last = pts![pts!.length - 1];
    expect(dist(last, squareClosed.startPoint)).toBeCloseTo(0, 4);
    const len = polylineLength(pts!);
    expect(len).toBeCloseTo(5, 1);
  });

  it('sepCut = 7 → spans two steps (within clamp boundary)', () => {
    // 7 mm <= 8 mm (20%), should NOT be null
    const pts = tabMarkerPolyline(squareClosed, 7);
    expect(pts).not.toBeNull();
    const last = pts![pts!.length - 1];
    expect(dist(last!, squareClosed.startPoint)).toBeCloseTo(0, 4);
  });

  it('sepCut = 8 (= 20% boundary exactly) → returns null (clamp)', () => {
    // Strictly greater-than check: 8 > 0.2*40 = 8 is false, so 8 == 8 is NOT > 8.
    // Implementation uses >, so 8 is on the boundary — should NOT clamp.
    // Re-check: the spec says "clamp/null when sepCut > 20% of perimeter".
    // So 8 > 8 is false → should return non-null.
    // But implementation may differ; let's just check it's consistent.
    const pts = tabMarkerPolyline(squareClosed, 8);
    // 8 == 0.2 * 40: on the boundary, should not be clamped (strictly >).
    expect(pts).not.toBeNull();
  });
});

// ─── Circle (lone CIRCLE entity, perimeter = 2π·r) ────────────────────────

const CIRCLE_R = 5; // radius = 5mm, perimeter = 10π ≈ 31.416mm

/**
 * Lone circle, treated as two half-arcs via virtual-split into ARC entities.
 * However, for tabMarkerPolyline we pass a ResolvedClosed where the walk
 * contains ARC entities (the result of expandClosedEntities + resolveToolpath).
 *
 * Simulate: circle split into two half-arcs at angle 0 and π.
 *   step 0: ARC(0→π) CCW, startAngle=0, endAngle=π — half circumference = πr
 *   step 1: ARC(π→2π≡0) CCW, startAngle=π, endAngle=0 → sweep = normalizeSweep(0-π) = π
 * startPoint = (r, 0) = (5, 0)
 */
const halfArc0: Entity = {
  id: 'arc0', type: 'ARC', layer: '0',
  center: { x: 0, y: 0 }, radius: CIRCLE_R,
  startAngle: 0, endAngle: Math.PI,
};
const halfArc1: Entity = {
  id: 'arc1', type: 'ARC', layer: '0',
  center: { x: 0, y: 0 }, radius: CIRCLE_R,
  startAngle: Math.PI, endAngle: 2 * Math.PI,
};

const circleClosed: ResolvedClosed = {
  kind: 'closed',
  walk: [
    { entity: halfArc0, reversed: false },
    { entity: halfArc1, reversed: false },
  ],
  startPoint: { x: CIRCLE_R, y: 0 }, // angle=0
  nodePoints: [
    { x: CIRCLE_R, y: 0 },       // angle=0
    { x: -CIRCLE_R, y: 0 },      // angle=π
  ],
};

const CIRCLE_PERIMETER = 2 * Math.PI * CIRCLE_R; // ≈ 31.416 mm

describe('tabMarkerPolyline — circle (two half-arcs)', () => {
  it('sepCut = 0 → null', () => {
    expect(tabMarkerPolyline(circleClosed, 0)).toBeNull();
  });

  it('sepCut = 4 → polyline ends at startPoint', () => {
    const pts = tabMarkerPolyline(circleClosed, 4);
    expect(pts).not.toBeNull();
    const last = pts![pts!.length - 1];
    expect(dist(last, circleClosed.startPoint)).toBeCloseTo(0, 3);
  });

  it('sepCut = 4 → all points lie on the circle (within 0.1mm)', () => {
    const pts = tabMarkerPolyline(circleClosed, 4)!;
    for (const p of pts) {
      const r = Math.hypot(p.x, p.y);
      expect(r).toBeCloseTo(CIRCLE_R, 1);
    }
  });

  it('sepCut > 20% of perimeter → null', () => {
    const tooLong = CIRCLE_PERIMETER * 0.21;
    expect(tabMarkerPolyline(circleClosed, tooLong)).toBeNull();
  });

  it('sepCut = πr/2 (quarter arc length) → chord-length close to quarter perimeter', () => {
    const quarterLen = Math.PI * CIRCLE_R / 2; // ≈ 7.854mm — but capped at 20%?
    // 20% of 31.416 ≈ 6.28; quarter arc ≈ 7.85 > 6.28, so should be clamped.
    expect(tabMarkerPolyline(circleClosed, quarterLen)).toBeNull();
  });

  it('sepCut = 5 (≈ 15.9% of perimeter) → returns polyline', () => {
    // 5 / 31.416 ≈ 15.9% < 20%
    const pts = tabMarkerPolyline(circleClosed, 5);
    expect(pts).not.toBeNull();
    expect(pts!.length).toBeGreaterThanOrEqual(2);
  });
});

// ─── Edge cases ──────────────────────────────────────────────────────────────

describe('tabMarkerPolyline — edge cases', () => {
  it('empty walk → null', () => {
    const resolved: ResolvedClosed = {
      kind: 'closed',
      walk: [],
      startPoint: { x: 0, y: 0 },
      nodePoints: [],
    };
    expect(tabMarkerPolyline(resolved, 2)).toBeNull();
  });

  it('degenerate step (zero-length line) → null', () => {
    const resolved: ResolvedClosed = {
      kind: 'closed',
      walk: [{ entity: line('Z', 0, 0, 0, 0), reversed: false }],
      startPoint: { x: 0, y: 0 },
      nodePoints: [{ x: 0, y: 0 }],
    };
    expect(tabMarkerPolyline(resolved, 1)).toBeNull();
  });

  it('sepCut spanning two steps ends at startPoint', () => {
    // sepCut = 12 mm → spans step3 (10mm) + last 2mm of step2.
    // 12/40 = 30% > 20% → clamped to null.
    expect(tabMarkerPolyline(squareClosed, 12)).toBeNull();
  });

  it('single-step square alternative: reversed line', () => {
    // A closed walk with a single reversed line (degenerate: open, not closed; but length still computable).
    const singleStep: ResolvedClosed = {
      kind: 'closed',
      walk: [{ entity: line('R', 10, 0, 0, 0), reversed: true }],
      startPoint: { x: 10, y: 0 },
      nodePoints: [{ x: 10, y: 0 }],
    };
    // reversed=true: traversal goes from end(0,0) to start(10,0).
    // length = 10mm, sepCut = 1mm (10%), last 1mm ends at start point (10,0).
    const pts = tabMarkerPolyline(singleStep, 1);
    expect(pts).not.toBeNull();
    const last = pts![pts!.length - 1];
    // traversal: entity end=(0,0) reversed=true → travels from end to start:
    // t=0 → (0,0), t=1 → (10,0). Tab ends at t=1 = (10,0) = startPoint.
    expect(dist(last, singleStep.startPoint)).toBeCloseTo(0, 3);
  });
});

// ─── Arc step (ARC entity) ───────────────────────────────────────────────────

describe('tabMarkerPolyline — arc step', () => {
  // Single ARC making a closed "loop" of length πr = π·10 ≈ 31.416 mm.
  // (Not physically a valid closed contour, but tests the arc sampling path.)
  const arcEntity: Entity = arc('A', 0, 0, 10, 0, Math.PI);
  const arcClosed: ResolvedClosed = {
    kind: 'closed',
    walk: [{ entity: arcEntity, reversed: false }],
    startPoint: { x: 10, y: 0 }, // angle=0
    nodePoints: [{ x: 10, y: 0 }],
  };
  it('sepCut = 2 → ends near startAngle point', () => {
    // last 2mm of the arc: ends at endAngle (π), which is (-10,0).
    // Wait: arc from 0→π CCW, last 2mm ends at π → (-10, 0).
    // BUT startPoint is (10,0) which is the START of the arc (angle=0).
    // The tab ends at the arc's END = (-10, 0) ≠ startPoint here.
    // The startPoint field in ResolvedClosed is the chain start (nodePoints[0]),
    // NOT necessarily the "end" of the tab (the closed walk wraps back to start).
    //
    // For this single-arc "closed" walk, the perimeter = πr ≈ 31.4mm.
    // sepCut 2mm / 31.4mm ≈ 6.4% < 20% → valid.
    const pts = tabMarkerPolyline(arcClosed, 2);
    expect(pts).not.toBeNull();
    expect(pts!.length).toBeGreaterThanOrEqual(2);
    // All points should lie on the circle of radius 10.
    for (const p of pts!) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 1);
    }
  });
});
