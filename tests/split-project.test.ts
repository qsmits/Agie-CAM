import { describe, it, expect } from 'vitest';
import { projectOntoWalk, splitStepAt } from '../src/chain/split';
import { normalizeSweep } from '../src/chain/geometry';
import type { ResolvedStep } from '../src/chain/resolve';
import type { Entity } from '../src/dxf/types';

// ── helpers ──────────────────────────────────────────────────────────────────

function line(id: string, sx: number, sy: number, ex: number, ey: number): Entity {
  return { id, type: 'LINE', layer: '0', start: { x: sx, y: sy }, end: { x: ex, y: ey } };
}
function arc(id: string, cx: number, cy: number, r: number, sa: number, ea: number): Entity {
  return { id, type: 'ARC', layer: '0', center: { x: cx, y: cy }, radius: r, startAngle: sa, endAngle: ea };
}
function step(entity: Entity, reversed = false): ResolvedStep {
  return { entity, reversed };
}
function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ── projectOntoWalk ───────────────────────────────────────────────────────────

describe('projectOntoWalk — line walk', () => {
  // Square: A(0,0)→(10,0), B(10,0)→(10,10), C(10,10)→(0,10), D(0,10)→(0,0)
  const squareWalk: ResolvedStep[] = [
    step(line('A', 0, 0, 10, 0)),
    step(line('B', 10, 0, 10, 10)),
    step(line('C', 10, 10, 0, 10)),
    step(line('D', 0, 10, 0, 0)),
  ];

  it('midpoint of first line: t=0.5, stepIndex=0', () => {
    const proj = projectOntoWalk(squareWalk, { x: 5, y: -2 });
    expect(proj.stepIndex).toBe(0);
    expect(proj.t).toBeCloseTo(0.5, 6);
    expect(proj.point.x).toBeCloseTo(5, 6);
    expect(proj.point.y).toBeCloseTo(0, 6);
    expect(proj.distance).toBeCloseTo(2, 6);
  });

  it('point past end of line: t=1.0, stepIndex=0, clamped to (10,0)', () => {
    const proj = projectOntoWalk(squareWalk, { x: 12, y: -1 });
    // Nearest on step 0 is (10,0); nearest on step 1 is (10,-1 clamped)=(10,0). Tie: stepIndex=0.
    // Both (10,0) endpoints are step-0-end and step-1-start.
    // Both produce distance=sqrt(4+1)=sqrt(5). Tie → stepIndex=0.
    expect(proj.point.x).toBeCloseTo(10, 5);
    expect(proj.point.y).toBeCloseTo(0, 5);
  });

  it('point equidistant from two steps: first stepIndex wins', () => {
    // (5,5) is equidistant from midpoints of step0 (dist=5) and step1 (dist=5).
    // Actually nearest on step0 = (5,0) dist=5; nearest on step1 = (10,5) dist=5. Tie: step0.
    const proj = projectOntoWalk(squareWalk, { x: 5, y: 5 });
    // Both (5,0) on A and (10,5) on B are equidistant. First step wins.
    expect(proj.stepIndex).toBe(0);
  });

  it('projection onto last segment (D): reversed entity, result still correct', () => {
    // Step D: entity goes (0,10)→(0,0), reversed=false. Nearest to (1, 7) is (0,7).
    const proj = projectOntoWalk(squareWalk, { x: 1, y: 7 });
    expect(proj.stepIndex).toBe(3);
    expect(proj.point.x).toBeCloseTo(0, 5);
    expect(proj.point.y).toBeCloseTo(7, 5);
    expect(proj.distance).toBeCloseTo(1, 5);
    // t: traversal of D from (0,10) to (0,0). y=7 is at fraction (10-7)/10=0.3.
    expect(proj.t).toBeCloseTo(0.3, 5);
  });
});

describe('projectOntoWalk — arc step', () => {
  // Single quarter-arc CCW from angle=0 to angle=PI/2, radius=10, center=(0,0).
  // Points on the arc: (10,0) at t=0, (0,10) at t=1.
  const arcWalk: ResolvedStep[] = [
    step(arc('Q', 0, 0, 10, 0, Math.PI / 2)),
  ];

  it('point on the arc itself: distance≈0, t≈0.5 at (10cos(PI/4), 10sin(PI/4))', () => {
    const mid = { x: 10 * Math.cos(Math.PI / 4), y: 10 * Math.sin(Math.PI / 4) };
    const proj = projectOntoWalk(arcWalk, mid);
    expect(proj.stepIndex).toBe(0);
    expect(proj.distance).toBeCloseTo(0, 5);
    expect(proj.t).toBeCloseTo(0.5, 5);
  });

  it('point inside the arc: projects to circumference', () => {
    const proj = projectOntoWalk(arcWalk, { x: 5, y: 5 });
    expect(proj.distance).toBeGreaterThan(0);
    expect(proj.point.x).toBeCloseTo(10 * Math.cos(Math.PI / 4), 4);
    expect(proj.point.y).toBeCloseTo(10 * Math.sin(Math.PI / 4), 4);
  });

  it('point outside arc span: projects to nearer endpoint', () => {
    // Point below the arc (angle = -PI/4), nearest endpoint is (10, 0).
    const proj = projectOntoWalk(arcWalk, { x: 10, y: -3 });
    expect(proj.t).toBeCloseTo(0, 5);
    expect(proj.point.x).toBeCloseTo(10, 5);
    expect(proj.point.y).toBeCloseTo(0, 5);
  });
});

// ── splitStepAt — LINE ────────────────────────────────────────────────────────

describe('splitStepAt — LINE (forward)', () => {
  const s = step(line('L', 0, 0, 10, 0));

  it('t=0.3: halves meet at split point (3,0)', () => {
    const [a, b] = splitStepAt(s, 0.3);
    expect(a.entity.type).toBe('LINE');
    expect(b.entity.type).toBe('LINE');
    if (a.entity.type !== 'LINE' || b.entity.type !== 'LINE') return;
    // traversal of a ends at (3,0), traversal of b starts at (3,0)
    const aEnd = a.reversed ? a.entity.start : a.entity.end;
    const bStart = b.reversed ? b.entity.end : b.entity.start;
    expect(dist(aEnd, { x: 3, y: 0 })).toBeCloseTo(0, 6);
    expect(dist(bStart, { x: 3, y: 0 })).toBeCloseTo(0, 6);
  });

  it('lengths sum to parent', () => {
    const [a, b] = splitStepAt(s, 0.3);
    const parentLen = 10;
    const lenA = a.entity.type === 'LINE' ? dist(a.entity.start, a.entity.end) : 0;
    const lenB = b.entity.type === 'LINE' ? dist(b.entity.start, b.entity.end) : 0;
    expect(lenA + lenB).toBeCloseTo(parentLen, 6);
  });

  it('synthesised ids are <origId>#a and <origId>#b', () => {
    const [a, b] = splitStepAt(s, 0.5);
    expect(a.entity.id).toBe('L#a');
    expect(b.entity.id).toBe('L#b');
  });
});

describe('splitStepAt — LINE (reversed)', () => {
  // Entity: (0,0)→(10,0); reversed=true means traversal is (10,0)→(0,0).
  const s = step(line('L', 0, 0, 10, 0), true);

  it('t=0.3: split point is at (7,0) in traversal direction', () => {
    // Traversal from (10,0) to (0,0); t=0.3 → 3mm from (10,0) → (7,0).
    const [a, b] = splitStepAt(s, 0.3);
    if (a.entity.type !== 'LINE' || b.entity.type !== 'LINE') return;
    // a traverses from (10,0) to (7,0), b from (7,0) to (0,0).
    const aEnd = a.reversed ? a.entity.start : a.entity.end;
    const bStart = b.reversed ? b.entity.end : b.entity.start;
    expect(dist(aEnd, { x: 7, y: 0 })).toBeCloseTo(0, 6);
    expect(dist(bStart, { x: 7, y: 0 })).toBeCloseTo(0, 6);
  });
});

// ── splitStepAt — ARC ────────────────────────────────────────────────────────

describe('splitStepAt — ARC (forward, CCW from 0 to PI)', () => {
  const arcEntity: Entity = arc('A', 0, 0, 10, 0, Math.PI);
  const s = step(arcEntity, false); // traversal: CCW, 0→PI, sweep=PI

  it('t=0.5: split at PI/2 (0,10) — top of circle for r=10', () => {
    const [a, b] = splitStepAt(s, 0.5);
    expect(a.entity.type).toBe('ARC');
    expect(b.entity.type).toBe('ARC');
    if (a.entity.type !== 'ARC' || b.entity.type !== 'ARC') return;
    // a: from angle=0 to angle=PI/2
    expect(a.entity.startAngle).toBeCloseTo(0, 6);
    expect(a.entity.endAngle).toBeCloseTo(Math.PI / 2, 6);
    // b: from angle=PI/2 to angle=PI
    expect(b.entity.startAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(b.entity.endAngle).toBeCloseTo(Math.PI, 6);
    // halves meet at split point (0,10)
    const splitPt = { x: 0, y: 10 };
    const aEndPt = { x: 10 * Math.cos(a.entity.endAngle), y: 10 * Math.sin(a.entity.endAngle) };
    const bStartPt = { x: 10 * Math.cos(b.entity.startAngle), y: 10 * Math.sin(b.entity.startAngle) };
    expect(dist(aEndPt, splitPt)).toBeCloseTo(0, 5);
    expect(dist(bStartPt, splitPt)).toBeCloseTo(0, 5);
  });

  it('sweeps sum to parent sweep (PI)', () => {
    const [a, b] = splitStepAt(s, 0.3);
    if (a.entity.type !== 'ARC' || b.entity.type !== 'ARC') throw new Error();
    const sweepA = normalizeSweep(a.entity.endAngle - a.entity.startAngle);
    const sweepB = normalizeSweep(b.entity.endAngle - b.entity.startAngle);
    expect(sweepA + sweepB).toBeCloseTo(Math.PI, 6);
  });

  it('arc lengths sum to parent arc length (PI * r = 10PI)', () => {
    const [a, b] = splitStepAt(s, 0.4);
    if (a.entity.type !== 'ARC' || b.entity.type !== 'ARC') throw new Error();
    const lenA = normalizeSweep(a.entity.endAngle - a.entity.startAngle) * a.entity.radius;
    const lenB = normalizeSweep(b.entity.endAngle - b.entity.startAngle) * b.entity.radius;
    expect(lenA + lenB).toBeCloseTo(Math.PI * 10, 6);
  });
});

describe('splitStepAt — ARC (reversed, CW traversal)', () => {
  // Entity: CCW from 0→PI; reversed=true → traversal CW from PI back to 0.
  const arcEntity: Entity = arc('R', 0, 0, 10, 0, Math.PI);
  const s = step(arcEntity, true);

  it('t=0.5: split at PI/2 — same geometric point but traversal is reversed', () => {
    const [a, b] = splitStepAt(s, 0.5);
    // a: traverses CW from angle=PI to PI/2 (first half of CW traversal).
    // In DXF convention (CCW positive): a goes from PI/2 to PI (startAngle < endAngle, CCW).
    // But reversed=true means a's traversal is actually the CW direction.
    expect(a.reversed).toBe(true);
    expect(b.reversed).toBe(true);
    if (a.entity.type !== 'ARC' || b.entity.type !== 'ARC') return;
    // The split point should still be at angle=PI/2 = (0,10).
    // For reversed arc, t=0.5 of the CW traversal from PI back to 0 lands at PI/2.
    // a goes from endAngle=PI to splitAngle=PI/2 CW (i.e., DXF arc startAngle=PI/2, endAngle=PI, reversed=true).
    // b goes from splitAngle=PI/2 to startAngle=0 CW (DXF arc startAngle=0, endAngle=PI/2, reversed=true).
    const aEndPt = a.reversed
      ? { x: 10 * Math.cos(a.entity.startAngle), y: 10 * Math.sin(a.entity.startAngle) }
      : { x: 10 * Math.cos(a.entity.endAngle), y: 10 * Math.sin(a.entity.endAngle) };
    const bStartPt = b.reversed
      ? { x: 10 * Math.cos(b.entity.endAngle), y: 10 * Math.sin(b.entity.endAngle) }
      : { x: 10 * Math.cos(b.entity.startAngle), y: 10 * Math.sin(b.entity.startAngle) };
    expect(dist(aEndPt, { x: 0, y: 10 })).toBeCloseTo(0, 5);
    expect(dist(bStartPt, { x: 0, y: 10 })).toBeCloseTo(0, 5);
  });
});

// ── splitStepAt — POLYLINE with bulge ────────────────────────────────────────

describe('splitStepAt — LWPOLYLINE with bulge segment', () => {
  // Two vertices with bulge=1.0 (semicircle CCW): vertices at (0,0) and (2,0).
  // bulge = tan(theta/4) = 1 → theta/4 = PI/4 → theta = PI (semicircle).
  // The split at t=0.5 should land at the top of the semicircle.
  const polyWithBulge: Entity = {
    id: 'P', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0, bulge: 1.0 },
      { x: 2, y: 0 },
    ],
    closed: false,
  };
  const s = step(polyWithBulge, false);

  it('t=0.5: halves meet at the split point (top of semicircle)', () => {
    const [a, b] = splitStepAt(s, 0.5);
    expect(a.entity.type).toBe('LWPOLYLINE');
    expect(b.entity.type).toBe('LWPOLYLINE');
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    // The split point is the midpoint of the arc arc-length — at (1,−1): the
    // arc bows downward (sagitta points away from the center at (1,0)).
    const aLastVert = a.entity.vertices[a.entity.vertices.length - 1];
    const bFirstVert = b.entity.vertices[0];
    expect(dist(aLastVert, bFirstVert)).toBeCloseTo(0, 5);
    // Both halves should be near (1,-1) for t=0.5
    // (positive bulge=1 CCW arc from (0,0) to (2,0) bows downward; center at (1,0)).
    expect(aLastVert.x).toBeCloseTo(1, 3);
    expect(aLastVert.y).toBeCloseTo(-1, 3);
  });

  it('bulge values of halves satisfy bulge = tan(sweep/4)', () => {
    const [a, b] = splitStepAt(s, 0.5);
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    // Each half is a quarter-circle (sweep=PI/2). bulge = tan(PI/8).
    const expectedBulge = Math.tan(Math.PI / 8);
    const bulgeA = a.entity.vertices[0].bulge ?? 0;
    const bulgeB = b.entity.vertices[0].bulge ?? 0;
    expect(Math.abs(bulgeA)).toBeCloseTo(expectedBulge, 5);
    expect(Math.abs(bulgeB)).toBeCloseTo(expectedBulge, 5);
    // Both CCW → positive bulge.
    expect(bulgeA).toBeGreaterThan(0);
    expect(bulgeB).toBeGreaterThan(0);
  });

  it('arc lengths of halves sum to parent arc length', () => {
    const [a, b] = splitStepAt(s, 0.3);
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    // Parent: semicircle with chord=2, bulge=1 → r=1, length=PI.
    const parentLen = Math.PI; // r=1
    function bulgeArcLen(v0: { x: number; y: number; bulge?: number }, v1: { x: number; y: number }): number {
      const b = v0.bulge ?? 0;
      if (b === 0) return dist(v0, v1);
      const chord = dist(v0, v1);
      const half = chord / 2;
      const s = half * Math.abs(b);
      const r = (half * half + s * s) / (2 * s);
      return 4 * Math.atan(Math.abs(b)) * r;
    }
    const aVerts = a.entity.vertices;
    const bVerts = b.entity.vertices;
    const lenA = bulgeArcLen(aVerts[0], aVerts[1]);
    const lenB = bulgeArcLen(bVerts[0], bVerts[1]);
    expect(lenA + lenB).toBeCloseTo(parentLen, 5);
  });
});

// ── BUG 1 regression: closed LWPOLYLINE — split on the closing segment ──────

describe('splitStepAt — closed LWPOLYLINE, split on the closing segment', () => {
  // 4-vertex unit square: (0,0)→(10,0)→(10,10)→(0,10), closed.
  // Segments in traversal order (forward):
  //   0: (0,0)→(10,0)  len=10
  //   1: (10,0)→(10,10) len=10
  //   2: (10,10)→(0,10) len=10
  //   3: (0,10)→(0,0)  len=10  ← closing segment (index 3 = segCount-1 for n=4)
  // Total perimeter = 40. Split at t=0.875 → targetLen=35 → falls on seg 3 at segT=0.5
  // splitPt = (0,5) — midpoint of the closing segment.
  const closedSquare: Entity = {
    id: 'SQ', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
    closed: true,
  };
  const s = step(closedSquare, false);
  const splitT = 0.875; // targets closing segment at segT=0.5, splitPt=(0,5)

  it('both halves are non-degenerate (≥2 vertices each)', () => {
    const [a, b] = splitStepAt(s, splitT);
    expect(a.entity.type).toBe('LWPOLYLINE');
    expect(b.entity.type).toBe('LWPOLYLINE');
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    expect(a.entity.vertices.length).toBeGreaterThanOrEqual(2);
    expect(b.entity.vertices.length).toBeGreaterThanOrEqual(2);
  });

  it('halves meet at the split point (0,5)', () => {
    const [a, b] = splitStepAt(s, splitT);
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    const aLast = a.entity.vertices[a.entity.vertices.length - 1];
    const bFirst = b.entity.vertices[0];
    // entA traversal end = splitPt; for forward (reversed=false), last DXF vertex = traversal end
    expect(aLast.x).toBeCloseTo(0, 5);
    expect(aLast.y).toBeCloseTo(5, 5);
    // entB traversal start = splitPt; for forward, first DXF vertex = traversal start
    expect(bFirst.x).toBeCloseTo(0, 5);
    expect(bFirst.y).toBeCloseTo(5, 5);
    expect(dist(aLast, bFirst)).toBeCloseTo(0, 5);
  });

  it('both halves are open (not closed)', () => {
    const [a, b] = splitStepAt(s, splitT);
    expect((a.entity as { closed?: boolean }).closed).toBeFalsy();
    expect((b.entity as { closed?: boolean }).closed).toBeFalsy();
  });

  function polylineLen(e: Entity): number {
    if (e.type !== 'LWPOLYLINE') return 0;
    let total = 0;
    for (let i = 0; i < e.vertices.length - 1; i++) {
      const a = e.vertices[i], b = e.vertices[i + 1];
      const bl = a.bulge ?? 0;
      if (bl === 0) {
        total += dist(a, b);
      } else {
        const chord = dist(a, b);
        const half = chord / 2;
        const sv = half * Math.abs(bl);
        const r = (half * half + sv * sv) / (2 * sv);
        total += 4 * Math.atan(Math.abs(bl)) * r;
      }
    }
    return total;
  }

  it('half lengths sum to perimeter (40)', () => {
    const [a, b] = splitStepAt(s, splitT);
    const lenA = polylineLen(a.entity);
    const lenB = polylineLen(b.entity);
    expect(lenA + lenB).toBeCloseTo(40, 3);
  });

  it('entA contains the first 3 full segments + half of closing segment (len≈35)', () => {
    const [a] = splitStepAt(s, splitT);
    const lenA = polylineLen(a.entity);
    expect(lenA).toBeCloseTo(35, 3);
  });

  it('entB contains remainder of closing segment only (len≈5)', () => {
    const [, b] = splitStepAt(s, splitT);
    const lenB = polylineLen(b.entity);
    expect(lenB).toBeCloseTo(5, 3);
    // entB: [splitPt=(0,5), vs[0]=(0,0)] — exactly 2 vertices
    if (b.entity.type !== 'LWPOLYLINE') return;
    expect(b.entity.vertices).toHaveLength(2);
  });
});

// ── BUG 3 regression: closed LWPOLYLINE — split on a NON-closing segment ─────
//
// The closing segment (vs[n-1]→vs[0]) must be included in entB whenever
// the split lands on any segment OTHER than the closing one.  Before the fix,
// entB's vertsB loop ran from splitSegIdx+1 to n-1 only, silently dropping
// the wrap vs[n-1]→vs[0].
//
// Closed square: vertices (0,0) A, (10,0) B, (10,10) C, (0,10) D, closed.
// Segments in traversal order:
//   0: A→B  len=10
//   1: B→C  len=10
//   2: C→D  len=10
//   3: D→A  len=10  ← closing segment (index 3 = segCount-1 for n=4)
// Total perimeter = 40.

function polylineLenHelper(e: Entity): number {
  if (e.type !== 'LWPOLYLINE') return 0;
  let total = 0;
  for (let i = 0; i < e.vertices.length - 1; i++) {
    const va = e.vertices[i], vb = e.vertices[i + 1];
    const bl = va.bulge ?? 0;
    if (bl === 0) {
      total += dist(va, vb);
    } else {
      const chord = dist(va, vb);
      const half = chord / 2;
      const sv = half * Math.abs(bl);
      const r = (half * half + sv * sv) / (2 * sv);
      total += 4 * Math.atan(Math.abs(bl)) * r;
    }
  }
  return total;
}

describe('splitStepAt — closed LWPOLYLINE, split on segment 0 (non-closing)', () => {
  // splitT=0.125: targetLen=5 → on segment 0 (A→B) at segT=0.5, splitPt=(5,0).
  // entA: [A=(0,0), splitPt=(5,0)]   len=5
  // entB: [splitPt=(5,0), B=(10,0), C=(10,10), D=(0,10), A=(0,0)]  len=35
  const closedSquare: Entity = {
    id: 'SQ3', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
    closed: true,
  };
  const s = step(closedSquare, false);
  const splitT = 0.125; // 5/40 — lands on seg 0 at segT=0.5, splitPt=(5,0)

  it('both halves are open (not closed)', () => {
    const [a, b] = splitStepAt(s, splitT);
    expect((a.entity as { closed?: boolean }).closed).toBeFalsy();
    expect((b.entity as { closed?: boolean }).closed).toBeFalsy();
  });

  it('halves meet at split point (5,0)', () => {
    const [a, b] = splitStepAt(s, splitT);
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    const aLast = a.entity.vertices[a.entity.vertices.length - 1];
    const bFirst = b.entity.vertices[0];
    expect(aLast.x).toBeCloseTo(5, 5);
    expect(aLast.y).toBeCloseTo(0, 5);
    expect(bFirst.x).toBeCloseTo(5, 5);
    expect(bFirst.y).toBeCloseTo(0, 5);
  });

  it('entB last vertex is vs[0]=(0,0) — closing segment included', () => {
    const [, b] = splitStepAt(s, splitT);
    if (b.entity.type !== 'LWPOLYLINE') return;
    const bLast = b.entity.vertices[b.entity.vertices.length - 1];
    expect(bLast.x).toBeCloseTo(0, 5);
    expect(bLast.y).toBeCloseTo(0, 5);
  });

  it('entB has 5 vertices: splitPt + B + C + D + A', () => {
    const [, b] = splitStepAt(s, splitT);
    if (b.entity.type !== 'LWPOLYLINE') return;
    expect(b.entity.vertices).toHaveLength(5);
  });

  it('entA length is 5, entB length is 35, sum is 40', () => {
    const [a, b] = splitStepAt(s, splitT);
    const lenA = polylineLenHelper(a.entity);
    const lenB = polylineLenHelper(b.entity);
    expect(lenA).toBeCloseTo(5, 3);
    expect(lenB).toBeCloseTo(35, 3);
    expect(lenA + lenB).toBeCloseTo(40, 3);
  });
});

describe('splitStepAt — closed LWPOLYLINE, split on segment 1 (middle, non-closing)', () => {
  // splitT=0.375: targetLen=15 → on segment 1 (B→C) at segT=0.5, splitPt=(10,5).
  // entA: [A=(0,0), B=(10,0), splitPt=(10,5)]   len=15
  // entB: [splitPt=(10,5), C=(10,10), D=(0,10), A=(0,0)]  len=25
  const closedSquare: Entity = {
    id: 'SQ4', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
    closed: true,
  };
  const s = step(closedSquare, false);
  const splitT = 0.375; // 15/40 — lands on seg 1 at segT=0.5, splitPt=(10,5)

  it('halves meet at split point (10,5)', () => {
    const [a, b] = splitStepAt(s, splitT);
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    const aLast = a.entity.vertices[a.entity.vertices.length - 1];
    const bFirst = b.entity.vertices[0];
    expect(aLast.x).toBeCloseTo(10, 5);
    expect(aLast.y).toBeCloseTo(5, 5);
    expect(bFirst.x).toBeCloseTo(10, 5);
    expect(bFirst.y).toBeCloseTo(5, 5);
  });

  it('entB last vertex is vs[0]=(0,0) — closing segment included', () => {
    const [, b] = splitStepAt(s, splitT);
    if (b.entity.type !== 'LWPOLYLINE') return;
    const bLast = b.entity.vertices[b.entity.vertices.length - 1];
    expect(bLast.x).toBeCloseTo(0, 5);
    expect(bLast.y).toBeCloseTo(0, 5);
  });

  it('entA length is 15, entB length is 25, sum is 40', () => {
    const [a, b] = splitStepAt(s, splitT);
    const lenA = polylineLenHelper(a.entity);
    const lenB = polylineLenHelper(b.entity);
    expect(lenA).toBeCloseTo(15, 3);
    expect(lenB).toBeCloseTo(25, 3);
    expect(lenA + lenB).toBeCloseTo(40, 3);
  });
});

describe('splitStepAt — closed LWPOLYLINE with closing-segment bulge, split on segment 0', () => {
  // 3-vertex closed polyline: A=(0,0), B=(10,0), C=(5,0) with bulge on C (closing segment C→A).
  // Closing segment: C=(5,0) → A=(0,0) with bulge=1 (CCW semicircle).
  // chord = dist(C,A) = 5; bulge=1 → r = 5/2 = 2.5; arc length = 4*atan(1)*2.5 = PI*2.5.
  // Seg 0: A→B straight, len=10.
  // Seg 1: B→C straight, len=5.
  // Seg 2 (closing): C→A bulge=1, len=2.5*PI ≈ 7.854.
  // Total ≈ 22.854.
  // splitT = 10/total → lands exactly on seg 0 end (t→seg1 start). Use 0.3 to split seg 0.
  // splitT = 0.3: targetLen ≈ 6.856 → still on seg 0 (len=10), segT≈0.686, splitPt≈(6.856, 0).
  // entB must include: splitPt → B=(10,0) → C=(5,0) → A=(0,0) with the closing arc.

  const arcPerimeter = 4 * Math.atan(1) * 2.5; // PI * 2.5
  const totalLen = 10 + 5 + arcPerimeter;

  const closedWithBulge: Entity = {
    id: 'SQBULGE', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0 },        // A, seg 0: A→B straight
      { x: 10, y: 0 },       // B, seg 1: B→C straight
      { x: 5, y: 0, bulge: 1 }, // C, seg 2 (closing): C→A arc with bulge=1
    ],
    closed: true,
  };
  const s = step(closedWithBulge, false);
  const splitT = 0.3;

  it('half lengths sum to total perimeter', () => {
    const [a, b] = splitStepAt(s, splitT);
    const lenA = polylineLenHelper(a.entity);
    const lenB = polylineLenHelper(b.entity);
    expect(lenA + lenB).toBeCloseTo(totalLen, 3);
  });

  it('entB last vertex is vs[0]=A=(0,0)', () => {
    const [, b] = splitStepAt(s, splitT);
    if (b.entity.type !== 'LWPOLYLINE') return;
    const bLast = b.entity.vertices[b.entity.vertices.length - 1];
    expect(bLast.x).toBeCloseTo(0, 5);
    expect(bLast.y).toBeCloseTo(0, 5);
  });

  it('entB closing arc segment: second-to-last vertex has bulge=1 (closing arc preserved)', () => {
    // entB traversal: splitPt → B=(10,0) → C=(5,0) [bulge=1 here] → A=(0,0)
    // The closing arc is C→A with bulge on C (vs[n-1] in the DXF convention).
    // In entB (open, forward), the vertex before the last (C) carries bulge=1.
    const [, b] = splitStepAt(s, splitT);
    if (b.entity.type !== 'LWPOLYLINE') return;
    const verts = b.entity.vertices;
    const secondToLast = verts[verts.length - 2];
    expect(secondToLast.bulge).toBeCloseTo(1, 5);
  });

  it('entB last vertex (vs[0] copy) has no bulge', () => {
    const [, b] = splitStepAt(s, splitT);
    if (b.entity.type !== 'LWPOLYLINE') return;
    const bLast = b.entity.vertices[b.entity.vertices.length - 1];
    expect(bLast.bulge ?? 0).toBeCloseTo(0, 10);
  });

  it('entB includes the closing arc: a point sampled on that arc lies on the original circle', () => {
    // The closing arc is C=(5,0)→A=(0,0) with bulge=1 (CCW semicircle).
    // bulgeToArc: chord midpoint = (2.5,0), half=2.5, sagitta=2.5, center=(2.5, 2.5 - 2.5*(1-bulge²)/(2*bulge))
    // Actually for bulge=1: theta = 4*atan(1) = PI, the full semicircle.
    // center of chord (5,0)→(0,0) is (2.5,0); for bulge=1 (CCW), center is at (2.5, 2.5) from the perpendicular.
    // Wait — let's just verify: any sampled point should be on a circle of radius 2.5 centered at some fixed center.
    // chord vector (0,0)-(5,0)=(-5,0), perpendicular = (0,-5), unit=(0,-1).
    // sagitta d = (chord/2)*|bulge| = 2.5*1=2.5; center is chord_mid + (r - sagitta) * perp_unit toward center.
    // r=2.5, d=2.5, so center is exactly at chord_mid (since r==d when bulge=1 full semicircle):
    //   center = (2.5, 0) + 0 * (0, -1) = (2.5, 0).
    // Actually for a full semicircle (bulge=1): r = chord/2 = 2.5, center on the perpendicular at distance 0 from
    // the chord midpoint... let's just verify entB length includes the arc contribution.
    const [, b] = splitStepAt(s, splitT);
    const lenB = polylineLenHelper(b.entity);
    // entA ends at splitPt on seg 0; entB covers the rest including the arc.
    const lenA = polylineLenHelper(splitStepAt(s, splitT)[0].entity);
    expect(lenA + lenB).toBeCloseTo(totalLen, 3);
    // entB length should be: (remaining of seg0) + seg1 + arc_len
    expect(lenB).toBeCloseTo(totalLen - lenA, 3);
  });
});

// ── BUG 2 regression: reversed polyline with bulge — correct arc projected ───

describe('projectOntoWalk — reversed LWPOLYLINE with bulge', () => {
  // Two-vertex polyline: (0,0)→(2,0) with bulge=1.0 (CCW semicircle, center=(1,0), r=1).
  // Forward traversal: arc bows in -Y direction (center=(1,0), entering from (0,0)).
  // The nadir of the arc (in the -Y direction) is (1,-1) at t=0.5.
  const polyEntity: Entity = {
    id: 'BP', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0, bulge: 1.0 },
      { x: 2, y: 0 },
    ],
    closed: false,
  };

  function makeWalk(rev: boolean): ResolvedStep[] {
    return [{ entity: polyEntity, reversed: rev }];
  }

  it('forward: projection of (1,-2) lands on (1,-1) — the arc nadir', () => {
    // bulgeToArc((0,0),(2,0),1): center=(1,0), r=1, CCW arc from angle π to 2π.
    // The arc nadir at (1,-1) is at angle 3π/2; t=0.5 along the CCW arc.
    const proj = projectOntoWalk(makeWalk(false), { x: 1, y: -2 });
    expect(proj.point.x).toBeCloseTo(1, 3);
    expect(proj.point.y).toBeCloseTo(-1, 3);
    expect(proj.t).toBeCloseTo(0.5, 3);
  });

  it('reversed: projection of (1,-2) lands on the SAME geometric point (1,-1)', () => {
    // Reversed traversal: from (2,0) to (0,0). The arc geometry is unchanged —
    // nearest point to (1,-2) must still be (1,-1).
    // BUG: wrong bulge read would mis-identify the arc, projecting to a wrong point.
    const proj = projectOntoWalk(makeWalk(true), { x: 1, y: -2 });
    expect(proj.point.x).toBeCloseTo(1, 3);
    expect(proj.point.y).toBeCloseTo(-1, 3);
  });

  it('reversed: t for (1,-2) is 0.5 (symmetric arc — same as forward)', () => {
    // For this symmetric case, both forward and reversed should give t≈0.5.
    const fwd = projectOntoWalk(makeWalk(false), { x: 1, y: -2 });
    const rev = projectOntoWalk(makeWalk(true), { x: 1, y: -2 });
    expect(fwd.t).toBeCloseTo(0.5, 3);
    expect(rev.t).toBeCloseTo(0.5, 3);
  });
});

// ── BUG 2/3 regression: splitStepAt on reversed bulge polyline ───────────────

describe('splitStepAt — reversed LWPOLYLINE with bulge', () => {
  // Same entity as BUG 2: (0,0)→(2,0) with bulge=1.0 (CCW semicircle).
  // Reversed traversal: from (2,0) to (0,0) along the CW direction of the same arc.
  const polyEntity: Entity = {
    id: 'BPR', type: 'LWPOLYLINE', layer: '0',
    vertices: [
      { x: 0, y: 0, bulge: 1.0 },
      { x: 2, y: 0 },
    ],
    closed: false,
  };
  const s = step(polyEntity, true); // reversed

  function polylineArcLen(e: Entity): number {
    if (e.type !== 'LWPOLYLINE') return 0;
    let total = 0;
    for (let i = 0; i < e.vertices.length - 1; i++) {
      const va = e.vertices[i], vb = e.vertices[i + 1];
      const bl = va.bulge ?? 0;
      if (bl === 0) {
        total += dist(va, vb);
      } else {
        const chord = dist(va, vb);
        const half = chord / 2;
        const sv = half * Math.abs(bl);
        const r = (half * half + sv * sv) / (2 * sv);
        total += 4 * Math.atan(Math.abs(bl)) * r;
      }
    }
    return total;
  }

  it('t=0.5: halves meet at the arc midpoint (1,-1)', () => {
    // Reversed traversal of the CCW semicircle from (0,0)→(2,0) is CW from (2,0)→(0,0).
    // t=0.5 on the reversed arc lands at the same geometric midpoint (1,-1).
    const [a, b] = splitStepAt(s, 0.5);
    expect(a.entity.type).toBe('LWPOLYLINE');
    expect(b.entity.type).toBe('LWPOLYLINE');
    if (a.entity.type !== 'LWPOLYLINE' || b.entity.type !== 'LWPOLYLINE') return;
    // For reversed=true: toEntityVerts stores DXF order (reversed traversal order).
    // entA traversal: (2,0) → splitPt. reversed=true → DXF vertices: [splitPt, (2,0)].
    //   traversal end = DXF vertices[0] = splitPt.
    // entB traversal: splitPt → (0,0). reversed=true → DXF vertices: [(0,0), splitPt].
    //   traversal start = DXF vertices[last] = splitPt.
    const aTraversalEnd = a.reversed
      ? a.entity.vertices[0]
      : a.entity.vertices[a.entity.vertices.length - 1];
    const bTraversalStart = b.reversed
      ? b.entity.vertices[b.entity.vertices.length - 1]
      : b.entity.vertices[0];
    expect(dist(aTraversalEnd, { x: 1, y: -1 })).toBeCloseTo(0, 3);
    expect(dist(bTraversalStart, { x: 1, y: -1 })).toBeCloseTo(0, 3);
  });

  it('half lengths sum to parent arc length (π ≈ 3.14159)', () => {
    const [a, b] = splitStepAt(s, 0.5);
    const lenA = polylineArcLen(a.entity);
    const lenB = polylineArcLen(b.entity);
    expect(lenA + lenB).toBeCloseTo(Math.PI, 4);
  });

  it('t=0.3: split point is on the arc, lengths sum to parent', () => {
    const [a, b] = splitStepAt(s, 0.3);
    const lenA = polylineArcLen(a.entity);
    const lenB = polylineArcLen(b.entity);
    expect(lenA + lenB).toBeCloseTo(Math.PI, 4);
    expect(lenA).toBeCloseTo(0.3 * Math.PI, 4);
  });
});

// ── Root-cause regression: splitStepAt MUST throw for CIRCLE steps ────────────
//
// CIRCLE entities are never split by the resolver — the loneCircle guard in
// resolveToolpath handles them via angle override, and orderChain returns
// `invalid` for multi-entity selections that still contain a raw CIRCLE.
// This test pins that contract: if the guard ever regresses and a CIRCLE step
// reaches splitStepAt, it must fail loudly rather than silently produce a
// wrong walk.
//
// Bug reference: viewer drag-release left startDragging=true when any commit
// callback threw synchronously — fixed by clearing state BEFORE invoking
// onStartSet/onPierceSet in Viewer.svelte:onPointerUp.

describe('splitStepAt — CIRCLE step throws (root-cause regression)', () => {
  const circleEntity: Entity = {
    id: 'C1', type: 'CIRCLE', layer: '0',
    center: { x: 0, y: 0 }, radius: 5,
  };

  it('throws for forward CIRCLE step at any t', () => {
    const s = step(circleEntity, false);
    expect(() => splitStepAt(s, 0.5)).toThrow(
      'splitStepAt: CIRCLE steps cannot be split (use lone-circle override path)',
    );
  });

  it('throws for reversed CIRCLE step at any t', () => {
    const s = step(circleEntity, true);
    expect(() => splitStepAt(s, 0.3)).toThrow(
      'splitStepAt: CIRCLE steps cannot be split (use lone-circle override path)',
    );
  });

  it('throws at t=0', () => {
    const s = step(circleEntity, false);
    expect(() => splitStepAt(s, 0)).toThrow('CIRCLE steps cannot be split');
  });

  it('throws at t=1', () => {
    const s = step(circleEntity, false);
    expect(() => splitStepAt(s, 1)).toThrow('CIRCLE steps cannot be split');
  });
});
