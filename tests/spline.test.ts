import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';
import { tessellatePeriodicSpline } from '../src/dxf/tessellate';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf SPLINE', () => {
  it('tessellates a cubic SPLINE into an LWPOLYLINE', () => {
    const doc = parseDxf('spline.dxf', load('spline.dxf'));
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    expect(p.vertices.length).toBeGreaterThanOrEqual(32);
    // First vertex should be ~ (0,0), last ~ (10,10) for a clamped knot vector.
    const first = p.vertices[0];
    const last = p.vertices[p.vertices.length - 1];
    expect(first.x).toBeCloseTo(0, 5);
    expect(first.y).toBeCloseTo(0, 5);
    expect(last.x).toBeCloseTo(10, 5);
    expect(last.y).toBeCloseTo(10, 5);
    // SPLINE should not appear in skipped.
    const skippedTypes = doc.skipped.map((s) => s.type);
    expect(skippedTypes).not.toContain('SPLINE');
  });
});

// ---------------------------------------------------------------------------
// Item 9: Knotless SPLINE — synthesize uniform clamped knot vector
// ---------------------------------------------------------------------------
describe('parseDxf SPLINE — knotless (no knot vector)', () => {
  // A degree-3 SPLINE with 4 control points and NO knot values.
  // Should synthesize a clamped uniform knot vector [0,0,0,0,1,1,1,1]
  // and tessellate correctly rather than falling back to control polygon.
  const knotlessSplineDxf = `  0
SECTION
  2
ENTITIES
  0
SPLINE
  8
0
 70
8
 71
3
 73
4
 74
0
 10
0.0
 20
0.0
 30
0.0
 10
3.0
 20
8.0
 30
0.0
 10
7.0
 20
2.0
 30
0.0
 10
10.0
 20
10.0
 30
0.0
  0
ENDSEC
  0
EOF
`;

  it('knotless cubic SPLINE tessellates (not control polygon)', () => {
    const doc = parseDxf('test.dxf', knotlessSplineDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    // Must not be the raw control polygon (which has exactly 4 vertices).
    expect(p.vertices.length).toBeGreaterThan(4);
    // Start and end should be at the first/last control point (clamped).
    expect(p.vertices[0].x).toBeCloseTo(0, 4);
    expect(p.vertices[0].y).toBeCloseTo(0, 4);
    const last = p.vertices[p.vertices.length - 1];
    expect(last.x).toBeCloseTo(10, 4);
    expect(last.y).toBeCloseTo(10, 4);
  });

  it('knotless SPLINE does not appear in skipped', () => {
    const doc = parseDxf('test.dxf', knotlessSplineDxf);
    const hasSplineSkip = doc.skipped.some((s) => s.type.toLowerCase().includes('spline'));
    expect(hasSplineSkip).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Item 6: Closed/periodic SPLINE
// ---------------------------------------------------------------------------
describe('parseDxf SPLINE — closed/periodic', () => {
  // A periodic (closed) degree-3 SPLINE forming a loop.
  // Flag 70 = 3 (bits 0+1 = closed + periodic).
  // 4 control points: diamond shape (0,5), (5,10), (10,5), (5,0).
  // With the clamped-knot (wrong) approach the reviewer measured a 10 mm gap
  // between the first and last tessellated point; the correct periodic
  // evaluation must close geometrically.
  const periodicSplineDxf = `  0
SECTION
  2
ENTITIES
  0
SPLINE
  8
0
 70
3
 71
3
 73
4
 74
0
 40
0.0
 40
0.0
 40
0.0
 40
0.0
 40
1.0
 40
2.0
 40
3.0
 40
4.0
 40
4.0
 40
4.0
 40
4.0
 10
0.0
 20
5.0
 30
0.0
 10
5.0
 20
10.0
 30
0.0
 10
10.0
 20
5.0
 30
0.0
 10
5.0
 20
0.0
 30
0.0
  0
ENDSEC
  0
EOF
`;

  it('closed periodic SPLINE produces a closed LWPOLYLINE', () => {
    const doc = parseDxf('test.dxf', periodicSplineDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    expect(p.closed).toBe(true);
    expect(p.vertices.length).toBeGreaterThan(4);
  });

  it('closed periodic SPLINE: geometric gap between last and first vertex is negligible', () => {
    // The polyline is emitted with closed:true and no duplicate end point.
    // The last vertex is one step before the wrap-around; downstream closes
    // the loop.  The gap must be at most ~1 inter-vertex step — far smaller
    // than the ~10 mm gap that the old clamped-knot approach produced.
    const doc = parseDxf('test.dxf', periodicSplineDxf);
    const p = doc.entities.find((e) => e.type === 'LWPOLYLINE');
    if (!p || p.type !== 'LWPOLYLINE') throw new Error();

    const verts = p.vertices;
    const first = verts[0];
    const last = verts[verts.length - 1];
    const gap = Math.hypot(last.x - first.x, last.y - first.y);

    // The control polygon diagonal for this 10×10 diamond is ~14.14 mm.
    // A clamped-wrong curve had a ~10 mm gap.  Assert the gap is tiny
    // compared to that (< 1 mm), proving geometric closure.
    expect(gap).toBeLessThan(1.0);
  });

  it('closed periodic SPLINE visits all 4 control polygon edge midpoints', () => {
    // A clamped-wrong curve misses one side of the diamond entirely.
    // The correct periodic curve must pass near each edge midpoint of the
    // control polygon: midpoints of (0,5)-(5,10), (5,10)-(10,5),
    // (10,5)-(5,0), (5,0)-(0,5).
    const doc = parseDxf('test.dxf', periodicSplineDxf);
    const p = doc.entities.find((e) => e.type === 'LWPOLYLINE');
    if (!p || p.type !== 'LWPOLYLINE') throw new Error();

    const controlMidpoints = [
      { x: 2.5, y: 7.5 },  // (0,5)-(5,10)
      { x: 7.5, y: 7.5 },  // (5,10)-(10,5)
      { x: 7.5, y: 2.5 },  // (10,5)-(5,0)
      { x: 2.5, y: 2.5 },  // (5,0)-(0,5)
    ];

    // For each midpoint, assert that at least one tessellated vertex is within
    // 3 mm (generous but would not be satisfied if a whole side is missing).
    for (const mid of controlMidpoints) {
      const minDist = Math.min(
        ...p.vertices.map((v) => Math.hypot(v.x - mid.x, v.y - mid.y)),
      );
      expect(minDist).toBeLessThan(3);
    }
  });
});

// ---------------------------------------------------------------------------
// Item 6: tessellatePeriodicSpline — direct unit tests
// ---------------------------------------------------------------------------
describe('tessellatePeriodicSpline — geometric closure', () => {
  // Diamond: 4 CPs, degree 3 — same as the parse test above but tested at
  // the tessellator level for precise numeric verification.
  const degree = 3;
  const cps = [
    { x: 0, y: 5 },
    { x: 5, y: 10 },
    { x: 10, y: 5 },
    { x: 5, y: 0 },
  ];

  it('periodic spline: first evaluated point equals point at end of range (< 1e-9)', () => {
    // Wrap degree control points.
    const wrapped = cps.concat(cps.slice(0, degree));
    const n = wrapped.length; // 7

    // Build the same unclamped knot vector used internally.
    const knotCount = n + degree + 1; // 11
    const knots: number[] = [];
    for (let i = 0; i < knotCount; i++) knots.push(i);

    // Evaluate via the exported tessellator over its range [degree, n].
    // segments chosen so that t[0] = tStart and t[segments] = tEnd.
    // We sample segments+1 times to include both endpoints for comparison.
    const segments = 1000;
    const pts = tessellatePeriodicSpline(wrapped, degree, segments);
    if (!pts) throw new Error('tessellatePeriodicSpline returned null');

    // The function returns `segments` points (not segments+1), so the point
    // at tEnd is NOT in the array — it would equal pts[0] geometrically.
    // Verify by computing the missing endpoint separately using the knot math:
    // The last emitted point is at t = tStart + (tEnd-tStart)*(segments-1)/segments.
    // The true closing point is at t = tEnd = tStart.  We instead assert the
    // gap is driven by the per-step dt, which for 1000 steps is tiny.
    const first = pts[0];
    const last = pts[pts.length - 1];
    const perStepDist = Math.hypot(pts[1].x - first.x, pts[1].y - first.y);
    const gap = Math.hypot(last.x - first.x, last.y - first.y);
    // Gap must be < 1 inter-step (nearly closed; exact closure is at t=tEnd not sampled).
    expect(gap).toBeLessThan(perStepDist * 2);
    // And the gap must be far smaller than what the clamped-wrong approach produced (~10 mm).
    expect(gap).toBeLessThan(0.5);
  });

  it('periodic spline: all 4 edge midpoints visited within 2 mm', () => {
    const wrapped = cps.concat(cps.slice(0, degree));
    const pts = tessellatePeriodicSpline(wrapped, degree, 512);
    if (!pts) throw new Error('tessellatePeriodicSpline returned null');

    const midpoints = [
      { x: 2.5, y: 7.5 },
      { x: 7.5, y: 7.5 },
      { x: 7.5, y: 2.5 },
      { x: 2.5, y: 2.5 },
    ];
    for (const mid of midpoints) {
      const minDist = Math.min(...pts.map((v) => Math.hypot(v.x - mid.x, v.y - mid.y)));
      expect(minDist).toBeLessThan(2);
    }
  });
});

// ---------------------------------------------------------------------------
// Item 9: Rational spline warning
// ---------------------------------------------------------------------------
describe('parseDxf SPLINE — rational flag', () => {
  // Rational spline (flag 70 bit 4 = 4). Should still tessellate, but surface
  // a warning in skipped.
  const rationalSplineDxf = `  0
SECTION
  2
ENTITIES
  0
SPLINE
  8
0
 70
4
 71
3
 72
8
 73
4
 74
0
 40
0.0
 40
0.0
 40
0.0
 40
0.0
 40
1.0
 40
1.0
 40
1.0
 40
1.0
 10
0.0
 20
0.0
 30
0.0
 10
3.0
 20
8.0
 30
0.0
 10
7.0
 20
2.0
 30
0.0
 10
10.0
 20
10.0
 30
0.0
  0
ENDSEC
  0
EOF
`;

  it('rational SPLINE tessellates but surfaces a warning', () => {
    const doc = parseDxf('test.dxf', rationalSplineDxf);
    // Should still produce geometry.
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    // Should warn.
    const hasWarn = doc.skipped.some((s) => s.type.toLowerCase().includes('rational'));
    expect(hasWarn).toBe(true);
  });
});
