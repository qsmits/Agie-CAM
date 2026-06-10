// tests/pierce.test.ts
import { describe, it, expect } from 'vitest';
import {
  normalize,
  wasteSideNormal,
  tangentAtChainStart,
  autoPiercePoint,
  resolvePiercePoint,
} from '../src/chain/pierce';
import type { ResolvedClosed, ResolvedOpen } from '../src/chain/resolve';
import type { CutSetup } from '../src/sbl/types';
import { DEFAULT_CUT } from '../src/sbl/types';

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
