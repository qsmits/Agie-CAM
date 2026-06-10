// tests/pierce.test.ts
import { describe, it, expect } from 'vitest';
import {
  normalize,
  wasteSideNormal,
  tangentAtChainStart,
  autoPiercePoint,
  resolvePiercePoint,
  pierceInsideExpected,
} from '../src/chain/pierce';
import type { ResolvedClosed, ResolvedOpen } from '../src/chain/resolve';
import type { CutSetup } from '../src/sbl/types';
import { DEFAULT_CUT } from '../src/sbl/types';
import { isInsideClosedChain } from '../src/chain/contain';

// Minimal resolved closed chain: CCW square 10x10
function makeClosedCCW(): ResolvedClosed {
  return {
    kind: 'closed',
    startPoint: { x: 0, y: 0 },
    nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    walk: [
      { entity: { type: 'LINE', id: 'l1', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, reversed: false },
    ],
  };
}
// Minimal resolved closed chain: CW square (reversed walk)
function makeClosedCW(): ResolvedClosed {
  return {
    kind: 'closed',
    startPoint: { x: 0, y: 0 },
    nodePoints: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }],
    walk: [
      { entity: { type: 'LINE', id: 'l1', layer: '0', start: { x: 0, y: 0 }, end: { x: 0, y: 10 } }, reversed: false },
    ],
  };
}

const cutPerp = (comp: CutSetup['comp']): CutSetup => ({
  ...DEFAULT_CUT,
  comp,
  entry: { mode: 'perpendicular', leadLength: 5 },
});
const cutTangent = (comp: CutSetup['comp']): CutSetup => ({
  ...DEFAULT_CUT,
  comp,
  entry: { mode: 'tangent', leadLength: 5 },
});

// ── normalize ────────────────────────────────────────────────────────────────

describe('normalize', () => {
  it('returns (1,0) for zero-length input (not a zero vector)', () => {
    const r = normalize({ x: 0, y: 0 });
    expect(r.x).toBeCloseTo(1);
    expect(r.y).toBeCloseTo(0);
  });
  it('normalizes a non-zero vector', () => {
    const r = normalize({ x: 3, y: 4 });
    expect(r.x).toBeCloseTo(0.6);
    expect(r.y).toBeCloseTo(0.8);
  });
});

// ── tangentAtChainStart ───────────────────────────────────────────────────────

describe('tangentAtChainStart', () => {
  it('CCW ARC at startAngle=0 → tangent (0,1)', () => {
    // center(0,0) r=10 startAngle=0. CCW tangent at angle θ = (-sinθ, cosθ)
    // = (-sin0, cos0) = (0, 1)
    const step = {
      entity: { type: 'ARC' as const, id: 'a1', layer: '0', center: { x: 0, y: 0 }, radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      reversed: false,
    };
    const t = tangentAtChainStart(step);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(1);
  });

  it('reversed ARC traversed from endAngle=π/2 → tangent (sinπ/2, -cosπ/2) = (1,0)', () => {
    // reversed: traversal starts at endAngle. tangent = (sinθ, -cosθ) at θ=π/2
    // = (sin(π/2), -cos(π/2)) = (1, 0)
    const step = {
      entity: { type: 'ARC' as const, id: 'a2', layer: '0', center: { x: 0, y: 0 }, radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      reversed: true,
    };
    const t = tangentAtChainStart(step);
    expect(t.x).toBeCloseTo(1);
    expect(t.y).toBeCloseTo(0);
  });

  it('CIRCLE with explicit circleStartAngle=π/2 (CCW) → tangent (-1, 0)', () => {
    // CCW tangent at θ=π/2: (-sin(π/2), cos(π/2)) = (-1, 0)
    const step = {
      entity: { type: 'CIRCLE' as const, id: 'c1', layer: '0', center: { x: 0, y: 0 }, radius: 5 },
      reversed: false,
    };
    const t = tangentAtChainStart(step, Math.PI / 2);
    expect(t.x).toBeCloseTo(-1);
    expect(t.y).toBeCloseTo(0);
  });

  it('CIRCLE with no circleStartAngle defaults to 0 → tangent (0, 1)', () => {
    // Default angle=0, CCW: (-sin0, cos0) = (0, 1)
    const step = {
      entity: { type: 'CIRCLE' as const, id: 'c2', layer: '0', center: { x: 0, y: 0 }, radius: 5 },
      reversed: false,
    };
    const t = tangentAtChainStart(step);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(1);
  });

  it('zero-length LINE → {0,0} sentinel', () => {
    const step = {
      entity: { type: 'LINE' as const, id: 'l0', layer: '0', start: { x: 3, y: 7 }, end: { x: 3, y: 7 } },
      reversed: false,
    };
    const t = tangentAtChainStart(step);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(0);
  });

  it('polyline with fewer than 2 vertices → {0,0} sentinel', () => {
    const step = {
      entity: { type: 'LWPOLYLINE' as const, id: 'p0', layer: '0', vertices: [{ x: 0, y: 0 }], closed: false },
      reversed: false,
    };
    const t = tangentAtChainStart(step);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(0);
  });

  it('empty polyline → {0,0} sentinel', () => {
    const step = {
      entity: { type: 'LWPOLYLINE' as const, id: 'p1', layer: '0', vertices: [], closed: false },
      reversed: false,
    };
    const t = tangentAtChainStart(step);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(0);
  });
});

// ── wasteSideNormal ───────────────────────────────────────────────────────────

describe('wasteSideNormal', () => {
  it('punch CCW → right of travel (positive x for rightward travel)', () => {
    const t = { x: 1, y: 0 };      // rightward
    const n = wasteSideNormal(t, 'punch', true);
    expect(n.x).toBeCloseTo(0);
    expect(n.y).toBeCloseTo(-1);   // right of rightward travel = downward in Y-up
  });
  it('die CCW → left of travel', () => {
    const t = { x: 1, y: 0 };
    const n = wasteSideNormal(t, 'die', true);
    expect(n.x).toBeCloseTo(0);
    expect(n.y).toBeCloseTo(1);    // left = upward
  });
  it('punch CW → left of travel (flips)', () => {
    const t = { x: 1, y: 0 };
    const n = wasteSideNormal(t, 'punch', false);
    expect(n.y).toBeCloseTo(1);
  });
  it('left comp → left of travel regardless of ccw', () => {
    const t = { x: 0, y: 1 };     // upward travel
    const n = wasteSideNormal(t, 'left', true);
    // left of upward = leftward (-x)
    expect(n.x).toBeCloseTo(-1);
    expect(n.y).toBeCloseTo(0);
  });
  it('right comp → right of travel', () => {
    const t = { x: 0, y: 1 };
    const n = wasteSideNormal(t, 'right', false);
    // right of upward = rightward (+x)
    expect(n.x).toBeCloseTo(1);
  });
  it("comp='none' is mapped to 'die' (safety net — pins the current behavior)", () => {
    // 'none' is rejected by export validation before pierce runs; this test
    // pins the silent 'die' fallback so any future refactor surfaces the change.
    const t = { x: 1, y: 0 }; // rightward
    const nNone = wasteSideNormal(t, 'none', true);  // none/CCW → die/CCW → left
    const nDie  = wasteSideNormal(t, 'die',  true);
    expect(nNone.x).toBeCloseTo(nDie.x);
    expect(nNone.y).toBeCloseTo(nDie.y);
  });
});

describe('autoPiercePoint — perpendicular', () => {
  it('punch CCW: pierce = start + normal*R, no NaN', () => {
    const r = makeClosedCCW();
    const cut = cutPerp('punch');
    const p = autoPiercePoint(r, cut, true);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
    // tangent at start is (1,0), punch CCW → n = (0,-1), pierce = (0,-5)
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-5);
  });
  it('die CCW: pierce on opposite side', () => {
    const r = makeClosedCCW();
    const cut = cutPerp('die');
    const p = autoPiercePoint(r, cut, true);
    expect(p.y).toBeCloseTo(5);    // n = (0,+1)
  });
  it('punch CW: pierce at (-5,0) — left of upward travel', () => {
    const r = makeClosedCW();
    const cut = cutPerp('punch');
    const p = autoPiercePoint(r, cut, false);
    // tangent at start of CW chain is (0,1), punch CW → n = (-1,0) (left of upward)
    // pierce = (0,0) + (-1,0)*5 = (-5, 0)
    expect(p.x).toBeCloseTo(-5);
    expect(p.y).toBeCloseTo(0);
  });
});

describe('autoPiercePoint — tangent', () => {
  it('arrives at chain start along cut tangent (tangency check)', () => {
    const r = makeClosedCCW();
    const cut = cutTangent('punch');
    const pierce = autoPiercePoint(r, cut, true);
    // tangent at start: (1,0). punch CCW → n=(0,-1). R=5
    // center = (0,0) + (0,-1)*5 = (0,-5)
    // pierce = center - R*t = (0,-5) - (1,0)*5 = (-5,-5)
    expect(pierce.x).toBeCloseTo(-5);
    expect(pierce.y).toBeCloseTo(-5);
    // Tangency: vector from pierce to center = (5, 0) = 5*t. Normalized = t ✓
    const toPierceCenter = { x: 0 - pierce.x, y: -5 - pierce.y };
    const len = Math.hypot(toPierceCenter.x, toPierceCenter.y);
    const dot = (toPierceCenter.x / len) * 1 + (toPierceCenter.y / len) * 0;
    expect(dot).toBeCloseTo(1, 5); // arc arrives at chainStart along t
  });
});

describe('autoPiercePoint — library', () => {
  it('library: same result as perpendicular', () => {
    const r = makeClosedCCW();
    const cutL = { ...DEFAULT_CUT, comp: 'punch' as const, entry: { mode: 'library' as const, leadLength: 5 } };
    const cutP = cutPerp('punch');
    const pL = autoPiercePoint(r, cutL, true);
    const pP = autoPiercePoint(r, cutP, true);
    expect(pL.x).toBeCloseTo(pP.x);
    expect(pL.y).toBeCloseTo(pP.y);
  });
});

describe('autoPiercePoint — open contour (left/right explicit)', () => {
  it('open with left comp: places on left of travel', () => {
    const open: ResolvedOpen = {
      kind: 'open',
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 10, y: 0 },
      nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      walk: [{ entity: { type: 'LINE', id: 'l1', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, reversed: false }],
    };
    const cut = cutPerp('left');
    // open chain, left comp — ccw irrelevant but we pass true as placeholder
    const p = autoPiercePoint(open, cut, true);
    expect(p.y).toBeCloseTo(5); // left of (1,0) = +y
  });
});

describe('autoPiercePoint — degenerate chain (zero-length first entity)', () => {
  it('falls back to chain start, no NaN', () => {
    const degenerate: ResolvedClosed = {
      kind: 'closed',
      startPoint: { x: 3, y: 7 },
      nodePoints: [{ x: 3, y: 7 }],
      walk: [
        { entity: { type: 'LINE', id: 'l1', layer: '0', start: { x: 3, y: 7 }, end: { x: 3, y: 7 } }, reversed: false },
      ],
    };
    const p = autoPiercePoint(degenerate, cutPerp('punch'), true);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
    expect(p.x).toBeCloseTo(3);
    expect(p.y).toBeCloseTo(7);
  });
});

describe('autoPiercePoint — spec matrix extended', () => {
  // Helper: quarter-arc tangency check
  // For tangent mode: pierce = start + n*R - t*R
  // Verify: |pierce - (start + n*R - t*R)| < 1e-9
  function checkTangentPierce(
    pierce: { x: number; y: number },
    start: { x: number; y: number },
    n: { x: number; y: number },
    t: { x: number; y: number },
    R: number,
  ) {
    const expected = { x: start.x + n.x * R - t.x * R, y: start.y + n.y * R - t.y * R };
    const dist = Math.hypot(pierce.x - expected.x, pierce.y - expected.y);
    expect(dist).toBeCloseTo(0, 9);
  }

  it('die/CW perpendicular: pierce on waste (right of travel)', () => {
    // CW chain: tangent at start = (0,1) upward. die/CW → c_right → right of travel = +x
    // pierce = (0,0) + (1,0)*5 = (5,0)
    const r = makeClosedCW();
    const cut = cutPerp('die');
    const p = autoPiercePoint(r, cut, false);
    expect(p.x).toBeCloseTo(5);
    expect(p.y).toBeCloseTo(0);
  });

  it('right comp perpendicular: pierce to right of rightward travel', () => {
    // CCW chain: tangent = (1,0). right comp → n = (0,-1)
    // pierce = (0,0) + (0,-1)*5 = (0,-5)
    const r = makeClosedCCW();
    const cut = cutPerp('right');
    const p = autoPiercePoint(r, cut, true);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-5);
  });

  it('die/CCW tangent: quarter-arc, pierce lands on waste side', () => {
    // CCW chain: tangent t=(1,0), die/CCW → n=(0,1). R=5
    // center = (0,5), pierce = (0,5) - (1,0)*5 = (-5,5)
    const r = makeClosedCCW();
    const cut = cutTangent('die');
    const p = autoPiercePoint(r, cut, true);
    expect(p.x).toBeCloseTo(-5);
    expect(p.y).toBeCloseTo(5);
    // Tangency property: |pierce - (start + n*R - t*R)| < 1e-9
    checkTangentPierce(p, { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }, 5);
    // Waste-side check: vector from start to pierce has positive n-component
    const toP = { x: p.x - 0, y: p.y - 0 };
    const nDot = toP.x * 0 + toP.y * 1; // n = (0,1)
    expect(nDot).toBeGreaterThan(0);
  });

  it('punch/CW tangent: quarter-arc, pierce lands on waste side', () => {
    // CW chain: tangent t=(0,1) upward, punch/CW → n=(-1,0) left. R=5
    // center = (-5,0), pierce = (-5,0) - (0,1)*5 = (-5,-5)
    const r = makeClosedCW();
    const cut = cutTangent('punch');
    const p = autoPiercePoint(r, cut, false);
    expect(p.x).toBeCloseTo(-5);
    expect(p.y).toBeCloseTo(-5);
    // Tangency property
    checkTangentPierce(p, { x: 0, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, 5);
    // Waste-side: vector from start to pierce has n-component > 0 (n=(-1,0))
    const toP = { x: p.x - 0, y: p.y - 0 };
    const nDot = toP.x * -1 + toP.y * 0;
    expect(nDot).toBeGreaterThan(0);
  });
});

describe('resolvePiercePoint', () => {
  it('manual point is returned as-is', () => {
    const r = makeClosedCCW();
    const manual = { x: 99, y: 88 };
    const p = resolvePiercePoint(r, cutPerp('punch'), true, manual);
    expect(p).toEqual(manual);
  });
  it('null → auto', () => {
    const r = makeClosedCCW();
    const p = resolvePiercePoint(r, cutPerp('punch'), true, null);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-5);
  });
});

// ── Containment-aware retry — tight-arc pockets ──────────────────────────────
//
// Fixture: a closed CCW "lobe" whose chain start sits on a tight arc.
// The lobe is a narrow oval: a right-semicircle (r=1.5 mm) + a left-semicircle
// (r=1.5 mm), total width 3 mm, height 6 mm (radius 3). Chain start is at the
// rightmost point of the right arc (3, 0), tangent pointing upward (+y).
//
//   Arc A (right, CCW): center (1.5, 0), r=1.5. Start angle=0 (point 3,0),
//                       end angle=π (point 0,0).
//   Arc B (left,  CCW): center (1.5, 0) ... wait, we need a CLOSED shape.
//
// Simpler: a thin pill-shaped pocket:
//   center A at (0, 0), r=1.5  → right half: start=−π/2 to +π/2 (CCW)
//   center B at (0, 3), r=1.5  → left half:  start=+π/2 to +3π/2 (CCW)
//
// Width = 3 mm, R_local = 1.5 mm. entryLength = 3 mm > R_local.
// Die comp + CCW → waste side = inside (left of travel).
// Uncorrected tangent pierce lands outside the narrow pocket.
// The halving ladder should find a valid inside point.

/**
 * Build a closed CCW "pill" contour composed of two semicircular arcs, both
 * centred on the origin with r=1.5 mm:
 *
 *   arc_right: center=(0,0), r=1.5, CCW from −π/2 to +π/2  — right half of circle
 *   arc_left:  center=(0,0), r=1.5, CCW from +π/2 to −π/2  — left  half of circle
 *
 * Together they trace a full circle CCW, giving a closed contour with maximum
 * inscribed radius 1.5 mm. The two-arc construction avoids the lone-circle
 * fast-path in autoPiercePoint.
 *
 * Chain start = (0, −1.5), tangent = (+1, 0) rightward.
 * Key test property: entryLength R=3 > r=1.5, so the uncorrected tangent pierce
 * (at (−3, 1.5)) lands outside — the halving ladder must correct it.
 */
function makeTightArcPillCCW(): ResolvedClosed {
  const PI = Math.PI;
  return {
    kind: 'closed',
    startPoint: { x: 0, y: -1.5 },
    nodePoints: [
      { x: 0, y: -1.5 },
      { x: 0, y:  1.5 },
    ],
    walk: [
      {
        entity: {
          type: 'ARC',
          id: 'arc_right',
          layer: '0',
          center: { x: 0, y: 0 },
          radius: 1.5,
          startAngle: -PI / 2,
          endAngle:    PI / 2,
        },
        reversed: false,
      },
      {
        entity: {
          type: 'ARC',
          id: 'arc_left',
          layer: '0',
          center: { x: 0, y: 0 },
          radius: 1.5,
          startAngle:  PI / 2,
          endAngle:   -PI / 2, // = 3π/2 — left half CCW
        },
        reversed: false,
      },
    ],
  };
}

describe('autoPiercePoint — containment-aware retry for tight-arc pockets', () => {
  /**
   * REGRESSION: current code (before fix) places pierce OUTSIDE the pill.
   * After fix: pierce must be INSIDE (isInsideClosedChain returns true).
   *
   * Pill: two CCW semicircles sharing center (0,0), r=1.5.
   * Chain start = (0,−1.5). Tangent t=(+1,0). Die/CCW → n=(0,+1).
   * entryLength R=3 (> local radius 1.5).
   * Uncorrected tangent: pierce = (0,−1.5)+(0,3)−(3,0) = (−3, 1.5) — OUTSIDE.
   */
  it('regression: die/CCW tangent, tight arc (R_local=1.5 < R=3) → pierce inside pill (not outside)', () => {
    const resolved = makeTightArcPillCCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'die',
      entry: { mode: 'tangent', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ true);

    // The uncorrected point (−3, 1.5) is outside; verify the fixed code
    // returns a point inside the pill.
    const inside = isInsideClosedChain(pierce, resolved);
    expect(inside, 'pierce must be inside the closed pill contour').toBe(true);
  });

  it('regression: die/CCW perpendicular, tight arc (R_local=1.5 < R=3) → pierce inside pill', () => {
    const resolved = makeTightArcPillCCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'die',
      entry: { mode: 'perpendicular', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ true);

    // Uncorrected perp: (0,−1.5)+(0,3) = (0,1.5) — ON the boundary, fails.
    // After fix (halving): should land strictly inside.
    const inside = isInsideClosedChain(pierce, resolved);
    expect(inside, 'pierce must be inside the closed pill contour').toBe(true);
  });

  it('halving ladder: result R is strictly less than entryLength (halved at least once)', () => {
    const resolved = makeTightArcPillCCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'die',
      entry: { mode: 'tangent', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ true);
    // The pierce must be closer to the start than entryLength (R was halved)
    const dx = pierce.x - 0;   // startPoint = (0, -1.5)
    const dy = pierce.y - (-1.5);
    const dist = Math.hypot(dx, dy);
    // Full R=3 tangent would put center at (0, 1.5) and pierce at (−3, 1.5),
    // distance from start = sqrt(9+9) ≈ 4.24. With halved R=1.5, much closer.
    // We just verify it's < entryLength * sqrt(2) + epsilon (i.e. not the full shot).
    expect(dist).toBeLessThan(3 * Math.SQRT2 - 0.01);
  });

  it('punch symmetric: narrow outside feature → pierce must be OUTSIDE the closed contour', () => {
    // For punch comp on a CCW contour: waste side = right = −y (outside).
    // The same pill, punch/CCW → n=(0,−1), uncorrected perp pierce = (0,−4.5) outside ✓
    // No halving needed for perp with R=3 here (outside is correct side).
    // But we verify the behaviour is correct regardless.
    const resolved = makeTightArcPillCCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'punch',
      entry: { mode: 'perpendicular', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ true);
    const inside = isInsideClosedChain(pierce, resolved);
    // punch → pierce should be OUTSIDE (inside === false)
    expect(inside, 'punch pierce must be outside the contour').toBe(false);
  });

  it('open chain: containment check skipped — result unchanged vs current behavior', () => {
    // Open chain with left comp, perpendicular R=3.
    // Start=(0,0), tangent=(1,0) (rightward), left → n=(0,1).
    // Expected pierce = (0,3). No containment applied.
    const open: ResolvedOpen = {
      kind: 'open',
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 10, y: 0 },
      nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      walk: [{
        entity: { type: 'LINE', id: 'l1', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
        reversed: false,
      }],
    };
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'left',
      entry: { mode: 'perpendicular', leadLength: 3 },
    };
    const pierce = autoPiercePoint(open, cut, true);
    expect(pierce.x).toBeCloseTo(0);
    expect(pierce.y).toBeCloseTo(3);
  });

  it('existing square fixture: byte-identity preserved (auto pierce unchanged for non-tight geometry)', () => {
    // CCW square 10×10, punch/CCW, perpendicular R=5.
    // Pierce = (0,−5). R=5 < half the square side=5 → borderline but the uncorrected
    // point (0,−5) is OUTSIDE for punch (correct for punch). No halving needed.
    const r = makeClosedCCW();
    const cut = cutPerp('punch');
    const p = autoPiercePoint(r, cut, true);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-5);
  });
});

// ── CW pill fixture ──────────────────────────────────────────────────────────
//
// The CCW pill mirrored to CW by reversing both arc traversals (reversed=true).
// Geometry is identical (same center, same radius), but the walk direction is
// clockwise: chain start = (0, −1.5), tangent = (−1, 0) leftward.
//
// die/CW: waste side is always inside → pierce must be INSIDE.
// punch/CW: waste side is always outside → pierce must be OUTSIDE.

function makeTightArcPillCW(): ResolvedClosed {
  const PI = Math.PI;
  return {
    kind: 'closed',
    startPoint: { x: 0, y: -1.5 },
    nodePoints: [
      { x: 0, y: -1.5 },
      { x: 0, y:  1.5 },
    ],
    walk: [
      {
        // arc_right reversed: traversal starts at endAngle=π/2, walks CW to −π/2.
        // Tangent at endAngle=π/2 reversed = (sin(π/2), -cos(π/2)) = (1, 0)... wait.
        // Actually we want the CW walk to start at (0,−1.5) moving leftward (−1,0).
        // Reversed arc_right: entity startAngle=−π/2, endAngle=π/2, reversed=true →
        // traversal begins at endAngle=π/2, point (0,1.5), tangent = (sin(π/2),−cos(π/2))=(1,0).
        // That starts at the wrong point. Use reversed arc_left instead:
        // arc_left entity: startAngle=π/2, endAngle=−π/2, reversed=true →
        // traversal begins at endAngle=−π/2, point (0,−1.5), CW tangent = (sin(−π/2),−cos(−π/2)) = (−1,0) ✓
        entity: {
          type: 'ARC',
          id: 'arc_left_cw',
          layer: '0',
          center: { x: 0, y: 0 },
          radius: 1.5,
          startAngle:  PI / 2,
          endAngle:   -PI / 2,
        },
        reversed: true,
      },
      {
        // arc_right reversed: entity startAngle=−π/2, endAngle=π/2, reversed=true →
        // traversal starts at (0,1.5) CW to (0,−1.5), closing the loop.
        entity: {
          type: 'ARC',
          id: 'arc_right_cw',
          layer: '0',
          center: { x: 0, y: 0 },
          radius: 1.5,
          startAngle: -PI / 2,
          endAngle:    PI / 2,
        },
        reversed: true,
      },
    ],
  };
}

// ── pierceInsideExpected unit tests ──────────────────────────────────────────

describe('pierceInsideExpected', () => {
  it('die/CCW → true (waste always inside)', () => {
    expect(pierceInsideExpected('die', true)).toBe(true);
  });
  it('die/CW → true (waste always inside, regardless of direction)', () => {
    expect(pierceInsideExpected('die', false)).toBe(true);
  });
  it("none/CCW → true (none mapped to die)", () => {
    expect(pierceInsideExpected('none', true)).toBe(true);
  });
  it("none/CW → true (none mapped to die)", () => {
    expect(pierceInsideExpected('none', false)).toBe(true);
  });
  it('punch/CCW → false (waste always outside)', () => {
    expect(pierceInsideExpected('punch', true)).toBe(false);
  });
  it('punch/CW → false (waste always outside, regardless of direction)', () => {
    expect(pierceInsideExpected('punch', false)).toBe(false);
  });
  it('left/CCW → true (left-of-travel is inward for CCW contour)', () => {
    expect(pierceInsideExpected('left', true)).toBe(true);
  });
  it('left/CW → false (left-of-travel is outward for CW contour)', () => {
    expect(pierceInsideExpected('left', false)).toBe(false);
  });
  it('right/CCW → false (right-of-travel is outward for CCW contour)', () => {
    expect(pierceInsideExpected('right', true)).toBe(false);
  });
  it('right/CW → true (right-of-travel is inward for CW contour)', () => {
    expect(pierceInsideExpected('right', false)).toBe(true);
  });
});

// ── CW regression tests ───────────────────────────────────────────────────────

describe('autoPiercePoint — CW contour regressions (F1 fix)', () => {
  it('regression: die/CW tangent, tight arc → pierce INSIDE pill (was OUTSIDE before fix)', () => {
    // die/CW: the old code resolved c_right → wantInside=false (wrong).
    // Fixed: die always → wantInside=true, so halving ladder targets inside.
    const resolved = makeTightArcPillCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'die',
      entry: { mode: 'tangent', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ false);
    const inside = isInsideClosedChain(pierce, resolved);
    expect(inside, 'die/CW pierce must be inside the contour').toBe(true);
  });

  it('regression: die/CW perpendicular, tight arc → pierce INSIDE pill', () => {
    const resolved = makeTightArcPillCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'die',
      entry: { mode: 'perpendicular', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ false);
    const inside = isInsideClosedChain(pierce, resolved);
    expect(inside, 'die/CW perpendicular pierce must be inside the contour').toBe(true);
  });

  it('regression: punch/CW tangent, tight arc → pierce OUTSIDE pill (was INSIDE before fix)', () => {
    // punch/CW: the old code resolved c_left → wantInside=true (wrong).
    // Fixed: punch always → wantInside=false, so halving ladder targets outside.
    const resolved = makeTightArcPillCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'punch',
      entry: { mode: 'tangent', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ false);
    const inside = isInsideClosedChain(pierce, resolved);
    expect(inside, 'punch/CW pierce must be outside the contour').toBe(false);
  });

  it('regression: punch/CW perpendicular → pierce OUTSIDE pill', () => {
    const resolved = makeTightArcPillCW();
    const cut: CutSetup = {
      ...DEFAULT_CUT,
      comp: 'punch',
      entry: { mode: 'perpendicular', leadLength: 3 },
    };
    const pierce = autoPiercePoint(resolved, cut, /* ccw */ false);
    const inside = isInsideClosedChain(pierce, resolved);
    expect(inside, 'punch/CW perpendicular pierce must be outside the contour').toBe(false);
  });
});
