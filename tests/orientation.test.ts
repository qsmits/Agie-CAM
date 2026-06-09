/**
 * Orientation helper tests — arc-aware signed area for resolved closed walks.
 *
 * TDD: these tests are written BEFORE the implementation.  They drive the
 * design of src/chain/orientation.ts and verify the audit-identified failure
 * modes:
 *
 *  (a) CW/CCW closed LWPOLYLINE square
 *  (b) lone CIRCLE forward/reversed, agreeing with emitCircle G03/G02
 *  (c) "pac-man" — big reflex arc dominates; chord-shoelace gives wrong sign
 *  (d) 2-entity chain (two semicircle ARCs forming a circle)
 *  (e) closed polyline with mixed bulges
 *  (f) degenerate near-zero area → null
 */
import { describe, it, expect } from 'vitest';
import { resolvedWalkOrientation, AREA_EPS } from '../src/chain/orientation';
import type { ResolvedClosed } from '../src/chain/resolve';
import type { Entity } from '../src/dxf/types';

// ─── helpers ──────────────────────────────────────────────────────────────────

function makeLine(id: string, sx: number, sy: number, ex: number, ey: number): Entity {
  return { id, type: 'LINE', layer: '0', start: { x: sx, y: sy }, end: { x: ex, y: ey } };
}

function makeArc(
  id: string,
  cx: number, cy: number, r: number,
  startAngle: number, endAngle: number,
): Entity {
  return { id, type: 'ARC', layer: '0', center: { x: cx, y: cy }, radius: r, startAngle, endAngle };
}

function makeCircle(id: string, cx: number, cy: number, r: number): Entity {
  return { id, type: 'CIRCLE', layer: '0', center: { x: cx, y: cy }, radius: r };
}

function makePoly(
  id: string,
  vertices: { x: number; y: number; bulge?: number }[],
  closed: boolean,
): Entity {
  return { id, type: 'LWPOLYLINE', layer: '0', vertices, closed };
}

// Build a minimal ResolvedClosed from walk steps + nodePoints
function makeResolved(
  steps: { entity: Entity; reversed: boolean }[],
  nodePoints: { x: number; y: number }[],
): ResolvedClosed {
  return {
    kind: 'closed',
    walk: steps,
    startPoint: nodePoints[0] ?? { x: 0, y: 0 },
    nodePoints,
  };
}

// ─── (a) Square — CW and CCW LWPOLYLINE ───────────────────────────────────────

describe('resolvedWalkOrientation — closed square (line chain)', () => {
  // Square 10×10 walked CCW: (0,0) → (10,0) → (10,10) → (0,10) → back
  const sq: Entity[] = [
    makeLine('A', 0, 0, 10, 0),
    makeLine('B', 10, 0, 10, 10),
    makeLine('C', 10, 10, 0, 10),
    makeLine('D', 0, 10, 0, 0),
  ];
  const nodesCCW = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

  it('CCW square → ccw true, area ≈ +100', () => {
    const resolved = makeResolved(
      sq.map((e) => ({ entity: e, reversed: false })),
      nodesCCW,
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);
    expect(r!.area).toBeCloseTo(100, 1);
  });

  it('CW square (all reversed) → ccw false, area ≈ −100', () => {
    // CW walk: same nodePoints, but each edge reversed; we also reverse the
    // walk order so we traverse (0,0)→(0,10)→(10,10)→(10,0)→(0,0).
    const cwWalk = sq.slice().reverse().map((e) => ({ entity: e, reversed: true }));
    const nodesCW = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }];
    const resolved = makeResolved(cwWalk, nodesCW);
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(false);
    expect(r!.area).toBeCloseTo(-100, 1);
  });
});

// ─── (b) Lone CIRCLE — agrees with emitCircle G03/G02 ────────────────────────

describe('resolvedWalkOrientation — lone CIRCLE', () => {
  const circle = makeCircle('C1', 0, 0, 5);
  // emitCircle: reversed=false → G03 (CCW); reversed=true → G02 (CW).
  // Our helper must agree: forward (reversed=false) → ccw=true.

  it('forward (not reversed) → ccw true, area = +π·r² ≈ +78.54', () => {
    const resolved = makeResolved(
      [{ entity: circle, reversed: false }],
      [{ x: 5, y: 0 }], // one nodePoint for lone circle
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);
    expect(r!.area).toBeCloseTo(Math.PI * 25, 2);
  });

  it('reversed → ccw false, area = −π·r²', () => {
    const resolved = makeResolved(
      [{ entity: circle, reversed: true }],
      [{ x: 5, y: 0 }],
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(false);
    expect(r!.area).toBeCloseTo(-Math.PI * 25, 2);
  });
});

// ─── (c) Pac-man — big reflex arc; chord-shoelace gives wrong sign ────────────
//
// Construction:
//   Three nodes nearly in a line form a tiny CW triangle by chord-shoelace.
//   A very large CCW arc (> 180°) connects two of those nodes, dominating the
//   actual enclosed area.  The arc-aware helper must report CCW while
//   chord-shoelace reports CW.
//
// Concrete geometry:
//   A = (0, 0), B = (2, 0), C = (1, ε) with ε = 0.001
//   Chord AB = 2 → midpoint = (1, 0); arc center below = (1, −large) chosen
//   such that the arc spans > 180° CCW from A to B.
//
// To get a big CCW arc from A=(0,0) to B=(2,0) bowing far upward:
//   Use a circle of radius R centred at (1, 0) — then the arc from A to B
//   going CCW (upward, through (1, R)) spans 180°. To make it > 180° let's
//   instead go from B to A CCW through the bottom, which is the same circle
//   but the "long way round."
//
// Easier: two-arc chain.
//   Walk: big CCW arc (from A going round through the top to B) + short
//   line/arc back from B to A.  We want the big arc to have θ > π.
//
// Simplest concrete pac-man:
//   Center O = (0, 0), radius R = 5.
//   Node A at angle −10° = (5 cos−10°, 5 sin−10°)
//   Node B at angle +10° = (5 cos+10°, 5 sin+10°)
//   Short chord: line from B back to A (nearly zero area triangle).
//   Big arc: A → B going the long way CCW (350°, i.e., θ = 7π/9·2 ≈ 6.11 rad).
//
// The chord-shoelace on just nodes [O_chord_midpoint, A, B] where the chord
// from A to B is tiny will give a very small or negative area depending on
// orientation.  We deliberately set up the triangle so it's CW by chord.
//
// Let's use a simpler 3-node chain:
//   Node P0 = A = (0, 0), Node P1 = B = (10, 0).
//   The walk has one huge CCW arc from A to B sweeping 340° (long way round)
//   + one short line from B back to A.
//
// The arc center: for arc from A=(0,0) to B=(10,0) sweeping 340° CCW,
// the short chord is 10 mm, included angle = 340°.
// From bulge formula: bulge = tan(θ/4) = tan(85°) ≈ 11.43 (positive = CCW).
// The arc bows way up.

describe('resolvedWalkOrientation — pac-man (reflex arc dominates)', () => {
  // Arc from A=(0,0) to B=(10,0), 340° CCW sweep.
  // Start angle: atan2(0−cy, 0−cx); End angle: atan2(0−cy, 10−cx).
  // For 340° CCW:  shortChord direction = 80° from the center line.
  // Let's compute center directly.
  //
  // Included angle θ = 340° = 17π/9.
  // Half-angle = 170° = 17π/18.
  // chord = 10; R = chord / (2 sin(θ/2)) = 10 / (2 sin(170°)) ≈ 10 / (2·0.1736) ≈ 28.79
  // The center lies on the PERPENDICULAR bisector of AB, on the LEFT of AB for CCW.
  // Left of AB (going A→B = +X direction) is +Y direction.
  // Bisector midpoint = (5, 0).
  // d = sqrt(R² − 5²).  R≈28.79, d≈28.36.
  // Center ≈ (5, 28.36).  Arc bows DOWNWARD (since center is above, the far side
  // of the circle is BELOW — no wait, center above means the arc going CCW from A
  // through angle 0→... hmm let me re-derive).
  //
  // Actually: for CCW arc from A to B sweeping 340° (not 20°):
  //   startAngle = angle of A from center = atan2(0 − cy, 0 − cx)
  //   endAngle   = angle of B from center = atan2(0 − cy, 10 − cx)
  //   CCW sweep from startAngle to endAngle = 340° means the arc goes the long way.
  //
  // Let's place center at (5, −28.36): then A is "above and left", B is "above and right".
  //   angle of A from center = atan2(0−(−28.36), 0−5) = atan2(28.36, −5) ≈ 170° (in 2nd quad)
  //   angle of B from center = atan2(0−(−28.36), 10−5) = atan2(28.36,  5) ≈ 10°
  //   CCW sweep from 170° to 10°: going from 170°→180°→270°→0°→10° = 200° — not right.
  //
  // Let me just use R, startAngle, endAngle directly for the DXF ARC entity.
  // DXF ARC: always CCW from startAngle to endAngle.
  //
  // Choose: center = (5, 0), R = 5.
  //   A at startAngle = 180°: (5 + 5cos180°, 0) = (0, 0) ✓
  //   B at   endAngle = 0°:   (5 + 5cos0°, 0) = (10, 0) ✓
  //   CCW from 180° to 0°: normalizeSweep(0 − π) = normalizeSweep(−π) = π.
  //   That's 180°, not reflex.  We want the OTHER arc (going through the bottom, 180°→270°→0°).
  //   CCW from 180° to 360° (=0°) going the long way: that IS 180°. Same arc.
  //
  // For a truly >180° CCW arc we need startAngle and endAngle where CCW sweeps more.
  //   Center = (5, 0), R = 5 again.
  //   A at startAngle = 190° (just past 180°): (5 + 5cos190°, 5sin190°) ≈ (0.08, −0.87)
  //   B at   endAngle = 170°: (5 + 5cos170°, 5sin170°) ≈ (0.08, 0.87)
  //   CCW from 190° to 170°: normalizeSweep(170°−190°) = normalizeSweep(−20°) = 340°. ✓ That's reflex.
  //   But the chord from A to B is only 1.74mm — barely any chord triangle area.
  //
  // Short line back from B=(0.08, 0.87) to A=(0.08, −0.87): vertical, chord area ≈ 0.
  // Three nodePoints: A, B (two because walk has 2 steps).
  // Chord-shoelace on [A, B] = A.x·B.y − B.x·A.y = 0.08·0.87 − 0.08·(−0.87) = 0.14 > 0.
  // Hmm, that gives CCW even by chord. Let me find a case where chord-shoelace is WRONG.
  //
  // For chord-shoelace to give CW while true is CCW, we need:
  //   the chord polygon formed by nodePoints to wind CW,
  //   but the actual path (with the big arc) winds CCW.
  //
  // 3 nodePoints forming a CW triangle, where a big arc makes the real shape CCW.
  //
  // Setup:
  //   Nodes: P0=(0,0), P1=(6,0), P2=(3, 0.1) — very flat near-collinear triangle.
  //   Chord-shoelace of [P0, P1, P2]:
  //     s = (P0.x·P1.y − P1.x·P0.y) + (P1.x·P2.y − P2.x·P1.y) + (P2.x·P0.y − P0.x·P2.y)
  //       = (0·0 − 6·0) + (6·0.1 − 3·0) + (3·0 − 0·0.1) = 0 + 0.6 + 0 = 0.6 > 0 → CCW.
  //   Still CCW. Need the triangle to be CW.
  //
  //   Swap to P2=(3, −0.1): tiny dip downward.
  //     s = 0 + (6·(−0.1) − 3·0) + (3·0 − 0·(−0.1)) = −0.6 < 0 → CW. ✓
  //   Now the chord-shoelace says CW.
  //
  // Walk: P0→P1 via big CCW arc (arc bowing upward), P1→P2 via line, P2→P0 via line.
  //   The big CCW arc from P0=(0,0) to P1=(6,0) bowing way up dominates → overall CCW.
  //
  // For the big CCW arc from (0,0) to (6,0): center = (3, 0), R=3,
  //   startAngle = π (180°), endAngle = 0° (or 2π).
  //   CCW from π to 2π = π (180°). That's not huge.
  //   To make it >180° bowing upward:
  //     Use startAngle = π + 10° = 190°, endAngle = 360° − 10° = 350°.
  //     But those points aren't (0,0) and (6,0) anymore.
  //
  // Alternative: the "big arc" goes from P0 to P1 the LONG WAY, through the top.
  //   With center=(3,0), R=3: the short CCW arc from 180° to 0° passes BELOW (through 270°).
  //   Wait: CCW from 180° going to 0°:
  //     180°→90°→0°: this passes ABOVE (through the top). Sweep = normalizeSweep(0−π) = π (180°). Bows above.
  //   The arc passing BELOW (270°): that's CW from 180° to 0°, or CCW from 0° to 180° (going through 90°).
  //
  // I need arc from (0,0) to (6,0) sweeping MORE than 180° CCW.
  //   Let the arc be NOT centered on the chord midpoint.
  //   Center = (3, −d) for some d>0.
  //     R = sqrt(9 + d²).
  //     A=(0,0): startAngle = atan2(0−(−d), 0−3) = atan2(d, −3) ≈ π − atan(d/3).
  //     B=(6,0): endAngle   = atan2(0−(−d), 6−3) = atan2(d, 3) ≈ atan(d/3).
  //     CCW sweep = normalizeSweep(endAngle − startAngle)
  //               = normalizeSweep(atan(d/3) − (π − atan(d/3)))
  //               = normalizeSweep(2·atan(d/3) − π).
  //     For d=3: atan(1) = π/4 → sweep = normalizeSweep(π/2 − π) = normalizeSweep(−π/2) = 3π/2 (270°). ✓
  //
  // Center = (3, −3), R = sqrt(18) = 3√2 ≈ 4.243.
  //   startAngle = atan2(3, −3) = 3π/4 (135°).
  //   endAngle   = atan2(3,  3) = π/4  (45°).
  //   CCW sweep = normalizeSweep(π/4 − 3π/4) = normalizeSweep(−π/2) = 3π/2 (270°). ✓
  //   This arc goes from (0,0) to (6,0) sweeping 270° CCW — passing through the TOP
  //   (the far side) of the circle.  The arc bows way upward.
  //
  // Nodes for the walk:
  //   nodePoints: [P0=(0,0), P1=(6,0), P2=(3, −0.1)]
  //   Chord-shoelace:
  //     s = (0·0 − 6·0) + (6·(−0.1) − 3·0) + (3·0 − 0·(−0.1)) = 0 + (−0.6) + 0 = −0.6 < 0.  → CW by chord. ✓
  //
  // Walk steps:
  //   Step 0: big ARC from P0=(0,0) to P1=(6,0), startAngle=135°, endAngle=45°, CCW, reversed=false.
  //   Step 1: LINE from P1=(6,0) to P2=(3,−0.1), reversed=false.
  //   Step 2: LINE from P2=(3,−0.1) to P0=(0,0), reversed=false.
  //
  // The actual closed area = arc segment (large, positive CCW) + tiny CW triangle → net CCW.

  const R_PAC = 3 * Math.SQRT2;
  const PAC_CENTER = { x: 3, y: -3 };
  const PAC_SA = 3 * Math.PI / 4; // 135°
  const PAC_EA = Math.PI / 4;     // 45°

  const pacArc: Entity = {
    id: 'arc1', type: 'ARC', layer: '0',
    center: PAC_CENTER, radius: R_PAC,
    startAngle: PAC_SA, endAngle: PAC_EA,
  };
  const pacLine1: Entity = makeLine('l1', 6, 0, 3, -0.1);
  const pacLine2: Entity = makeLine('l2', 3, -0.1, 0, 0);

  const pacResolved: ResolvedClosed = makeResolved(
    [
      { entity: pacArc,  reversed: false },
      { entity: pacLine1, reversed: false },
      { entity: pacLine2, reversed: false },
    ],
    [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 3, y: -0.1 }],
  );

  it('chord-shoelace of node triangle is NEGATIVE (CW) — showing the bug', () => {
    // Verify our setup: the raw node shoelace IS negative.
    const pts = pacResolved.nodePoints;
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      s += a.x * b.y - b.x * a.y;
    }
    expect(s).toBeLessThan(0); // chord shoelace says CW
  });

  it('arc-aware helper correctly reports CCW (arc dominates)', () => {
    const r = resolvedWalkOrientation(pacResolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);  // correct: the big arc makes it CCW
  });

  it('pac-man area is positive and large (≈ arc segment minus tiny triangle)', () => {
    const r = resolvedWalkOrientation(pacResolved);
    expect(r!.area).toBeGreaterThan(20); // arc segment area >> tiny triangle
  });
});

// ─── (d) 2-entity chain: two semicircle ARCs forming a full circle ────────────

describe('resolvedWalkOrientation — 2-entity circle (two semicircular arcs)', () => {
  // Two ARC entities, each a 180° CCW arc, forming a full CCW circle of radius 5.
  // ARC1: center=(0,0), R=5, from 0° to 180° (top half).
  // ARC2: center=(0,0), R=5, from 180° to 360° (bottom half).
  // nodePoints: [(5,0), (−5,0)] — the two junction points.

  const arc1: Entity = makeArc('arc1', 0, 0, 5, 0, Math.PI);
  const arc2: Entity = makeArc('arc2', 0, 0, 5, Math.PI, 2 * Math.PI);

  it('two CCW semicircles → ccw true, area ≈ +π·r² = +78.54', () => {
    const resolved = makeResolved(
      [
        { entity: arc1, reversed: false },
        { entity: arc2, reversed: false },
      ],
      [{ x: 5, y: 0 }, { x: -5, y: 0 }],
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);
    expect(r!.area).toBeCloseTo(Math.PI * 25, 1);
  });

  it('two CW semicircles (reversed) → ccw false, area ≈ −π·r²', () => {
    // CW walk: arc2 reversed then arc1 reversed (so we go CW from (5,0)).
    const resolved = makeResolved(
      [
        { entity: arc2, reversed: true },
        { entity: arc1, reversed: true },
      ],
      [{ x: 5, y: 0 }, { x: -5, y: 0 }],
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(false);
    expect(r!.area).toBeCloseTo(-Math.PI * 25, 1);
  });
});

// ─── (e) Closed polyline with mixed bulges ────────────────────────────────────
//
// A unit square with one convex (CCW) and one concave (CW) fillet.
// The overall shape is still CCW but smaller than the plain square.

describe('resolvedWalkOrientation — closed LWPOLYLINE with mixed bulges', () => {
  // Rectangle (0,0)→(4,0)→(4,4)→(0,4) with:
  //   bulge at vertex 0 (segment 0→1): +tan(π/8) ≈ 0.4142 → quarter-circle CCW fillet
  //   all others: 0 (straight)
  // The CCW fillet on side 0→1 adds positive area.
  // Overall the shape is still CCW.

  const bulge = Math.tan(Math.PI / 8); // 90° CCW arc fillet
  const poly: Entity = makePoly(
    'P1',
    [
      { x: 0, y: 0, bulge },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ],
    true,
  );

  it('CCW square with CCW fillet → ccw true', () => {
    const resolved = makeResolved(
      [{ entity: poly, reversed: false }],
      [{ x: 0, y: 0 }], // lone closed poly has one nodePoint
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);
    expect(r!.area).toBeGreaterThan(0);
  });

  it('reversed (CW) → ccw false', () => {
    const resolved = makeResolved(
      [{ entity: poly, reversed: true }],
      [{ x: 0, y: 0 }],
    );
    const r = resolvedWalkOrientation(resolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(false);
    expect(r!.area).toBeLessThan(0);
  });
});

// ─── (f) Degenerate near-zero area → null ────────────────────────────────────

describe('resolvedWalkOrientation — degenerate zero-area', () => {
  it('a line-only chain that folds back on itself → null', () => {
    // A chain that literally doubles back: A→B then B→A.
    // Both steps with the same entity reversed gives zero area.
    const seg = makeLine('fold', 0, 0, 10, 0);
    const resolved = makeResolved(
      [
        { entity: seg, reversed: false }, // A→B
        { entity: seg, reversed: true },  // B→A
      ],
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
    );
    const r = resolvedWalkOrientation(resolved);
    // Area ≈ 0 → helper returns null
    expect(r).toBeNull();
  });
});

// ─── (g) C2 — ARC reversal: reversed must give exact negative of forward ─────
//
// Geometry: a 90° CCW arc forming a quarter-circle.
//   Center = (5, 5), radius = 5√2 ≈ 7.071
//   startAngle = −π/4  → point (5 + 5√2·cos(−π/4), 5 + 5√2·sin(−π/4)) = (10, 0)
//   endAngle   = +π/4  → point (5 + 5√2·cos(+π/4),  5 + 5√2·sin(+π/4))  = (10, 10)
//   CCW sweep = normalizeSweep(π/4 − (−π/4)) = π/2  (90°)
//
// We close the chain with two line segments back to form a closed loop:
//   arc (10,0)→(10,10) CCW, line (10,10)→(5,5), line (5,5)→(10,0)
//
// Forward: CCW arc + closing lines → positive area.
// Reversed (same chain walked backwards): negative area of identical magnitude.
// The sum of forward and reversed areas must be 0 to 6 decimal places.

describe('resolvedWalkOrientation — 90° ARC reversal (C2)', () => {
  const R = 5 * Math.SQRT2; // 5√2
  const cx = 5, cy = 5;
  const SA = -Math.PI / 4; // startAngle
  const EA = Math.PI / 4;  // endAngle

  // The arc entity: center=(5,5), r=5√2, 90° CCW from −π/4 to +π/4.
  const arc90: Entity = makeArc('arc90', cx, cy, R, SA, EA);
  // Closing lines to form a minimal closed loop.
  // Arc endpoints: start = (10,0), end = (10,10).
  const lineA: Entity = makeLine('la', 10, 10, 5, 5); // arc-end → centroid
  const lineB: Entity = makeLine('lb', 5, 5, 10, 0);  // centroid → arc-start

  // Forward walk (CCW arc + lines):
  const fwdResolved = makeResolved(
    [
      { entity: arc90, reversed: false },
      { entity: lineA, reversed: false },
      { entity: lineB, reversed: false },
    ],
    [{ x: 10, y: 0 }, { x: 10, y: 10 }, { x: 5, y: 5 }],
  );

  // Reversed walk (same chain walked CW):
  const revResolved = makeResolved(
    [
      { entity: lineB, reversed: true },
      { entity: lineA, reversed: true },
      { entity: arc90, reversed: true },
    ],
    [{ x: 10, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 10 }],
  );

  it('forward arc chain: ccw = true', () => {
    const r = resolvedWalkOrientation(fwdResolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);
  });

  it('reversed arc chain: ccw = false', () => {
    const r = resolvedWalkOrientation(revResolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(false);
  });

  it('forward + reversed areas sum to 0 within 6 decimal places (AREA_EPS margin)', () => {
    const fwd = resolvedWalkOrientation(fwdResolved)!;
    const rev = resolvedWalkOrientation(revResolved)!;
    // Both must be non-null (non-degenerate shapes).
    expect(fwd).not.toBeNull();
    expect(rev).not.toBeNull();
    // The sum must be zero — proving the magnitudes are equal and signs are opposite.
    const sum = fwd.area + rev.area;
    expect(Math.abs(sum)).toBeLessThan(AREA_EPS);
  });
});

// ─── (h) C2 — Asymmetric chain (line + 90° arc): both directions exact-negative ─

describe('resolvedWalkOrientation — asymmetric line+arc chain (C2)', () => {
  // Chain: a line from (0,0) to (10,0) + a 90° CCW arc back to (0,0).
  // The arc: from (10,0) CCW 90° to (0,10)? No — we need to close back to (0,0).
  //
  // Let's use a right-angle quarter-circle in the lower-left quadrant:
  //   Line: (0,0) → (5,0)
  //   Arc:  center=(5,5), r=5, from −π/2 (bottom: (5,0)) to π (left: (0,5))  — 90° CCW.
  //     Wait: CCW from −π/2 to π = normalizeSweep(π − (−π/2)) = normalizeSweep(3π/2) = 3π/2? No.
  //     CCW from −π/2 to +π/2 (top: (5,10)): sweep = π. That's 180°.
  //
  // Simpler: unit square's arc-corner.
  //   Line: (0,0) → (4,0)
  //   Arc:  center=(4,4), r=4, from −π/2 to 0  → (8,4)?  No.
  //
  // Cleaner construction:
  //   Line: P0=(0,0) → P1=(4,0)
  //   Arc:  center=(4,4), r=4, startAngle=−π/2 → P1=(4,0), endAngle=π → P2=(0,4). Sweep=3π/2 (270°).
  //   Line: P2=(0,4) → P0=(0,0)
  //
  // That's an L-shape with a 270° arc — too complex.  Use a simple right triangle + quarter-arc:
  //   P0=(0,0), P1=(5,0), P2=(5,5)
  //   Step 1: LINE P0→P1
  //   Step 2: ARC from P1=(5,0) to P2=(5,5), 90° CCW.
  //           center=(5,5), r=5, startAngle=−π/2, endAngle=0? No.
  //           center=(0,5), r=5, startAngle=−π/2? (5+5cos(−π/2), 5+5sin(−π/2)) = (5,0) ✓
  //           endAngle=0: (5+5cos(0), 5+5sin(0)) = (10,5) ✗
  //           Try center=(5,0), r=5, startAngle=0→(10,0) ✗
  //           center=(0,0), r=5, startAngle=0→(5,0)=P1, endAngle=π/2→(0,5)=P2. CCW 90° ✓
  //   Step 3: LINE P2=(0,5) → P0=(0,0)
  //
  // Walk: line (0,0)→(5,0), arc center(0,0) r=5 from 0 to π/2, line (0,5)→(0,0).
  // This encloses a quarter-disk minus a triangle. Area = π·25/4 − 5·5/2 = ~7.27.

  const lineL1: Entity = makeLine('ml1', 0, 0, 5, 0);
  const arcQ: Entity = makeArc('mqa', 0, 0, 5, 0, Math.PI / 2);
  const lineL2: Entity = makeLine('ml2', 0, 5, 0, 0);

  const fwdResolved = makeResolved(
    [
      { entity: lineL1, reversed: false },
      { entity: arcQ,   reversed: false },
      { entity: lineL2, reversed: false },
    ],
    [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }],
  );

  const revResolved = makeResolved(
    [
      { entity: lineL2, reversed: true },
      { entity: arcQ,   reversed: true },
      { entity: lineL1, reversed: true },
    ],
    [{ x: 0, y: 0 }, { x: 0, y: 5 }, { x: 5, y: 0 }],
  );

  it('forward asymmetric chain: ccw = true', () => {
    const r = resolvedWalkOrientation(fwdResolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(true);
  });

  it('reversed asymmetric chain: ccw = false', () => {
    const r = resolvedWalkOrientation(revResolved);
    expect(r).not.toBeNull();
    expect(r!.ccw).toBe(false);
  });

  it('forward + reversed areas sum to 0 (exact-negative magnitudes)', () => {
    const fwd = resolvedWalkOrientation(fwdResolved)!;
    const rev = resolvedWalkOrientation(revResolved)!;
    expect(fwd).not.toBeNull();
    expect(rev).not.toBeNull();
    expect(Math.abs(fwd.area + rev.area)).toBeLessThan(AREA_EPS);
  });

  it('area magnitude matches expected quarter-disk geometry', () => {
    // Quarter-disk area = π·r²/4; minus the right triangle below the chord (0,0)→(5,0)→(0,5).
    // The enclosed region by the walk is exactly the quarter-disk area, because
    // the arc bows outward and the two lines close back to the origin.
    // Area = (1/2)·shoelace + arc_segment.
    // Shoelace contribution: line(0,0→5,0) cross = 0, arc chord (5,0)→(0,5) cross = 5·5−0·0 = 25,
    //   line (0,5)→(0,0) cross = 0·0−0·5 = 0.  shoelace = 25/2 = 12.5.
    // Arc segment (90° CCW, r=5): (25/2)(π/2 − sin(π/2)) = 12.5(π/2 − 1) ≈ 7.073.
    // Total area = 12.5 + 7.073 ≈ 19.573 = π·25/4 = 25π/4.
    const r = resolvedWalkOrientation(fwdResolved)!;
    expect(r.area).toBeCloseTo(Math.PI * 25 / 4, 4);
  });
});
