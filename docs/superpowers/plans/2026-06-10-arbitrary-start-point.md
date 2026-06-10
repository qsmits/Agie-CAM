# Arbitrary Start Point Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow the user to drag the start dot anywhere along a closed contour, not just to entity endpoints. The DXF document is never mutated — the resolver synthesises two entities from the step containing the override point. All downstream consumers (orientation, offset, emitters, validation, pierce, tab marker) read resolved-walk geometry and require zero changes.

**Architecture:** A new pure module `src/chain/split.ts` adds two exported functions: `projectOntoWalk` and `splitStepAt`. The closed-chain branch of `resolve.ts` is updated to call these instead of snap-to-nearest-node. A stale-override warning is added to the export path. The Viewer start dot becomes a drag handle following the existing pierce-drag pattern. A new Help dialog row documents the gesture.

**Tech Stack:** Svelte 5 runes (no Options API), TypeScript strict, vitest (unit tests in `tests/`), SVG viewer (pan/zoom via pointer events), no external UI library.

---

## T1 — `src/chain/split.ts` — `projectOntoWalk` and `splitStepAt`

**Files:**
- Modify: `src/chain/split.ts` (add exports; existing `expandClosedEntities` and its helpers are untouched)
- Create: `tests/split-project.test.ts`

### Background

`split.ts` already exists and exports `expandClosedEntities`. We append two new pure exports to the same file. They must not disturb the existing export surface.

**Entity kinds in scope:**
- `LINE` — parameter `t` is fraction along the line; split point = `start + t*(end-start)` in traversal direction.
- `ARC` — DXF arcs are always CCW from `startAngle` to `endAngle`. `t` is fraction of the DXF CCW sweep. When `reversed=true` the traversal goes CW (from `endAngle` back to `startAngle`); `t` is still measured along traversal direction — the fraction of the CW sweep from the traversal's entry angle back toward the traversal's exit angle. Split angle in DXF coordinates: `reversed ? endAngle - t*sweep : startAngle + t*sweep` where `sweep = normalizeSweep(endAngle - startAngle)`.
- `LWPOLYLINE`/`POLYLINE` — accumulate arc-length per segment (reuse the inline bulge-arc formula already in `tab-marker.ts`); find the segment containing the split fraction; split at that segment. If the target sub-segment has a nonzero bulge, split the bulge arc keeping the same `center`/`radius`; recompute the new bulge value for each half: `bulge = tan(sweep/4)` where sweep is the sub-arc's included angle (positive for CCW, negative for CW). Derive: the bulge of an arc from A to B with a known center is `tan(θ/4)` where `θ` = the included angle (with sign). For the first half (A to split point): `θ₁ = signed arc from startAngle to splitAngle`. For the second half (split point to B): `θ₂ = signed arc from splitAngle to endAngle`. `bulge₁ = tan(θ₁/4)`, `bulge₂ = tan(θ₂/4)`.
- `CIRCLE` — excluded from `splitStepAt`. Lone circles use the existing angle-override path in `resolve.ts` and never reach the split code path.

**Synthesised entity IDs:** `<origId>#a` (from traversal start to split point) and `<origId>#b` (from split point to traversal end). These exist only inside the resolved walk — never written to the document.

**`projectOntoWalk(walk, p)` contract:**
- Walk is `ResolvedStep[]` (entity + reversed flag).
- Returns `{ stepIndex, t, point, distance }`.
- `t ∈ [0, 1]` — fraction along traversal direction of step `stepIndex`.
- For ties (equidistant points on different steps), return the one with the smallest `stepIndex` (deterministic, matches existing test contract).
- Searches all steps; for each step, finds the nearest point on the geometric primitive in traversal direction.
- Line nearest point: standard perpendicular-foot clamped to [0,1].
- Arc nearest point: project `p` onto the circle, check if the angle falls within the traversal arc span; if so, that is the nearest point; if not, the nearer endpoint.
- Polyline: iterate segments, accumulate arc-length, find the nearest point per segment, pick global minimum.

### Steps

- [ ] **Write failing tests** in `tests/split-project.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { projectOntoWalk, splitStepAt } from '../src/chain/split';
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
    const { normalizeSweep } = require('../src/chain/geometry');
    const sweepA = normalizeSweep(a.entity.endAngle - a.entity.startAngle);
    const sweepB = normalizeSweep(b.entity.endAngle - b.entity.startAngle);
    expect(sweepA + sweepB).toBeCloseTo(Math.PI, 6);
  });

  it('arc lengths sum to parent arc length (PI * r = 10PI)', () => {
    const [a, b] = splitStepAt(s, 0.4);
    if (a.entity.type !== 'ARC' || b.entity.type !== 'ARC') throw new Error();
    const { normalizeSweep } = require('../src/chain/geometry');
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
    // The split point is the midpoint of the arc arc-length — for a CCW semicircle
    // centered at (1,0) with r=1, the top is at (1,1).
    const aLastVert = a.entity.vertices[a.entity.vertices.length - 1];
    const bFirstVert = b.entity.vertices[0];
    expect(dist(aLastVert, bFirstVert)).toBeCloseTo(0, 5);
    // Both halves should be near (1,1) for t=0.5.
    expect(aLastVert.x).toBeCloseTo(1, 3);
    expect(aLastVert.y).toBeCloseTo(1, 3);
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
```

- [ ] **Run tests to confirm failure:**
```
npx vitest run tests/split-project.test.ts
```
Expected: `Cannot find 'projectOntoWalk'` / `Cannot find 'splitStepAt'` (named exports missing from split.ts).

- [ ] **Implement `projectOntoWalk` and `splitStepAt` in `src/chain/split.ts`** — append after the last line of the existing file:

```typescript
// ── Types shared with resolve.ts ─────────────────────────────────────────────

import { normalizeSweep } from './geometry';

export type ResolvedStepLike = { entity: Entity; reversed: boolean };

export type ProjectionResult = {
  stepIndex: number;
  /** Fraction along the TRAVERSAL direction (0 = start of traversal, 1 = end). */
  t: number;
  /** The nearest point on the walk geometry. */
  point: Point;
  /** Distance from p to point (mm). */
  distance: number;
};

// ── projectOntoWalk ───────────────────────────────────────────────────────────

/**
 * Find the nearest point on `walk` to query point `p`.
 *
 * Returns the step index, the traversal-direction fraction t ∈ [0,1],
 * the nearest world point, and the distance.  Ties go to the lower step index.
 */
export function projectOntoWalk(
  walk: ResolvedStepLike[],
  p: Point,
): ProjectionResult {
  let best: ProjectionResult = { stepIndex: 0, t: 0, point: { x: 0, y: 0 }, distance: Infinity };

  for (let i = 0; i < walk.length; i++) {
    const r = projectOntoStep(walk[i], p);
    if (r.distance < best.distance) {
      best = { stepIndex: i, t: r.t, point: r.point, distance: r.distance };
    }
  }
  return best;
}

type StepProjection = { t: number; point: Point; distance: number };

function projectOntoStep(step: ResolvedStepLike, p: Point): StepProjection {
  const e = step.entity;
  switch (e.type) {
    case 'LINE':    return projectOntoLine(e, step.reversed, p);
    case 'ARC':     return projectOntoArc(e, step.reversed, p);
    case 'CIRCLE':  return projectOntoCircleStep(e, step.reversed, p);
    case 'LWPOLYLINE':
    case 'POLYLINE': return projectOntoPolyline(e, step.reversed, p);
  }
}

function projectOntoLine(
  e: Extract<Entity, { type: 'LINE' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  const [start, end] = reversed ? [e.end, e.start] : [e.start, e.end];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) {
    const d = distance(start, p);
    return { t: 0, point: { x: start.x, y: start.y }, distance: d };
  }
  const t = Math.max(0, Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / lenSq));
  const nx = start.x + t * dx;
  const ny = start.y + t * dy;
  return { t, point: { x: nx, y: ny }, distance: Math.hypot(p.x - nx, p.y - ny) };
}

function projectOntoArc(
  e: Extract<Entity, { type: 'ARC' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  // DXF arc is CCW from startAngle to endAngle.
  // Traversal: forward = CCW (start→end), reversed = CW (end→start).
  const sweep = normalizeSweep(e.endAngle - e.startAngle); // always positive, CCW sweep of the DXF arc.
  const entryAngle = reversed ? e.endAngle : e.startAngle;

  // Angle of p relative to center, in [0, 2π).
  const pAngle = Math.atan2(p.y - e.center.y, p.x - e.center.x);

  // Find the offset from entryAngle in traversal direction.
  // For forward (CCW): offset = CCW angular distance from startAngle to pAngle.
  // For reversed (CW): offset = CW angular distance from endAngle to pAngle.
  let offset: number;
  if (!reversed) {
    offset = normalizeSweep(pAngle - e.startAngle);
  } else {
    offset = normalizeSweep(e.endAngle - pAngle);
  }

  if (offset <= sweep) {
    // p's projection falls within the arc span.
    const t = sweep > 0 ? offset / sweep : 0;
    const projAngle = reversed
      ? e.endAngle - t * sweep
      : e.startAngle + t * sweep;
    const px = e.center.x + e.radius * Math.cos(projAngle);
    const py = e.center.y + e.radius * Math.sin(projAngle);
    return { t, point: { x: px, y: py }, distance: Math.hypot(p.x - px, p.y - py) };
  }

  // Outside the arc span: return nearer endpoint.
  const startPt = pointOnCircle(e.center, e.radius, entryAngle);
  const exitAngle = reversed ? e.startAngle : e.endAngle;
  const endPt = pointOnCircle(e.center, e.radius, exitAngle);
  const dStart = distance(p, startPt);
  const dEnd = distance(p, endPt);
  if (dStart <= dEnd) {
    return { t: 0, point: startPt, distance: dStart };
  }
  return { t: 1, point: endPt, distance: dEnd };
}

function projectOntoCircleStep(
  e: Extract<Entity, { type: 'CIRCLE' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  // Full circle: every point projects to its nearest point on the circumference.
  const pAngle = Math.atan2(p.y - e.center.y, p.x - e.center.x);
  const entryAngle = reversed ? 0 : 0; // circle uses 0 as start
  let offset = normalizeSweep(reversed ? entryAngle - pAngle : pAngle - entryAngle);
  const t = offset / (2 * Math.PI);
  const projAngle = reversed ? entryAngle - t * 2 * Math.PI : entryAngle + t * 2 * Math.PI;
  const px = e.center.x + e.radius * Math.cos(projAngle);
  const py = e.center.y + e.radius * Math.sin(projAngle);
  return { t, point: { x: px, y: py }, distance: Math.hypot(p.x - px, p.y - py) };
}

function projectOntoPolyline(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const n = vs.length;
  if (n < 2) return { t: 0, point: { x: vs[0]?.x ?? 0, y: vs[0]?.y ?? 0 }, distance: Infinity };

  const segCount = e.closed ? n : n - 1;

  // Build cumulative arc-lengths.
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
    segLens.push(segArcLen(a, b, bulge));
    total += segLens[i];
  }
  if (total < 1e-12) return { t: 0, point: { x: vs[0].x, y: vs[0].y }, distance: distance(p, vs[0]) };

  let best: StepProjection = { t: 0, point: { x: vs[0].x, y: vs[0].y }, distance: Infinity };
  let cum = 0;

  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
    const segResult = bulge === 0
      ? projectOntoLineSegment(a, b, p)
      : projectOntoBulgeArc(a, b, bulge, p);
    const globalT = total > 0 ? (cum + segResult.t * segLens[i]) / total : 0;
    if (segResult.distance < best.distance) {
      best = { t: globalT, point: segResult.point, distance: segResult.distance };
    }
    cum += segLens[i];
  }
  return best;
}

function projectOntoLineSegment(
  a: { x: number; y: number },
  b: { x: number; y: number },
  p: Point,
): { t: number; point: Point; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) return { t: 0, point: { x: a.x, y: a.y }, distance: distance(p, a) };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const nx = a.x + t * dx;
  const ny = a.y + t * dy;
  return { t, point: { x: nx, y: ny }, distance: Math.hypot(p.x - nx, p.y - ny) };
}

function projectOntoBulgeArc(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bulge: number,
  p: Point,
): { t: number; point: Point; distance: number } {
  const { center, radius, startAngle, endAngle, ccw } = bulgeToArc(a, b, bulge);
  const sweep = ccw
    ? normalizeSweep(endAngle - startAngle)
    : normalizeSweep(startAngle - endAngle);
  const entryAngle = startAngle; // bulgeToArc always gives startAngle at vertex a
  const pAngle = Math.atan2(p.y - center.y, p.x - center.x);
  const offset = ccw
    ? normalizeSweep(pAngle - entryAngle)
    : normalizeSweep(entryAngle - pAngle);
  if (offset <= sweep) {
    const t = sweep > 0 ? offset / sweep : 0;
    const projAngle = ccw ? entryAngle + t * sweep : entryAngle - t * sweep;
    const px = center.x + radius * Math.cos(projAngle);
    const py = center.y + radius * Math.sin(projAngle);
    return { t, point: { x: px, y: py }, distance: Math.hypot(p.x - px, p.y - py) };
  }
  const startPt = { x: a.x, y: a.y };
  const endPt = { x: b.x, y: b.y };
  const dA = distance(p, startPt);
  const dB = distance(p, endPt);
  return dA <= dB
    ? { t: 0, point: startPt, distance: dA }
    : { t: 1, point: endPt, distance: dB };
}

function segArcLen(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bulge: number,
): number {
  if (bulge === 0) return distance(a, b);
  const chord = distance(a, b);
  const half = chord / 2;
  const s = half * Math.abs(bulge);
  const r = (half * half + s * s) / (2 * s);
  return 4 * Math.atan(Math.abs(bulge)) * r;
}

// ── splitStepAt ───────────────────────────────────────────────────────────────

/**
 * Split a resolved walk step at traversal-direction fraction `t` (0 < t < 1).
 * Returns [stepA, stepB] where:
 *   - stepA traverses from the step's traversal start to the split point.
 *   - stepB traverses from the split point to the step's traversal end.
 * Synthesised entity ids: `<origId>#a` and `<origId>#b`.
 * CIRCLE steps are not supported and will throw.
 */
export function splitStepAt(
  step: ResolvedStepLike,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const e = step.entity;
  const rev = step.reversed;
  switch (e.type) {
    case 'LINE':    return splitLineStep(e, rev, t);
    case 'ARC':     return splitArcStep(e, rev, t);
    case 'CIRCLE':  throw new Error('splitStepAt: CIRCLE steps cannot be split (use lone-circle override path)');
    case 'LWPOLYLINE':
    case 'POLYLINE': return splitPolylineStep(e, rev, t);
  }
}

function splitLineStep(
  e: Extract<Entity, { type: 'LINE' }>,
  reversed: boolean,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const [start, end] = reversed ? [e.end, e.start] : [e.start, e.end];
  const splitPt: Point = {
    x: start.x + t * (end.x - start.x),
    y: start.y + t * (end.y - start.y),
  };
  if (!reversed) {
    const entA: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#a`, start: e.start, end: splitPt };
    const entB: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#b`, start: splitPt, end: e.end };
    return [{ entity: entA, reversed: false }, { entity: entB, reversed: false }];
  } else {
    // Reversed: traversal goes e.end → e.start.  Split at t means we travel t*len from e.end.
    // stepA: from e.end to splitPt (reversed traversal of the sub-line [splitPt→e.end]).
    // stepB: from splitPt to e.start (reversed traversal of [e.start→splitPt]).
    const entA: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#a`, start: splitPt, end: e.end };
    const entB: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#b`, start: e.start, end: splitPt };
    return [{ entity: entA, reversed: true }, { entity: entB, reversed: true }];
  }
}

function splitArcStep(
  e: Extract<Entity, { type: 'ARC' }>,
  reversed: boolean,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const sweep = normalizeSweep(e.endAngle - e.startAngle);
  // Split angle in DXF coordinates (CCW = positive angle direction).
  const splitAngle = reversed
    ? e.endAngle - t * sweep   // CW traversal: from endAngle stepping backwards
    : e.startAngle + t * sweep; // CCW traversal: from startAngle stepping forwards
  if (!reversed) {
    const entA: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#a`, startAngle: e.startAngle, endAngle: splitAngle };
    const entB: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#b`, startAngle: splitAngle, endAngle: e.endAngle };
    return [{ entity: entA, reversed: false }, { entity: entB, reversed: false }];
  } else {
    // CW traversal: stepA covers the CW segment from e.endAngle to splitAngle.
    // In DXF coords: entA's CCW arc is from splitAngle to e.endAngle (reversed gives CW traversal).
    const entA: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#a`, startAngle: splitAngle, endAngle: e.endAngle };
    const entB: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#b`, startAngle: e.startAngle, endAngle: splitAngle };
    return [{ entity: entA, reversed: true }, { entity: entB, reversed: true }];
  }
}

function splitPolylineStep(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const n = vs.length;
  const segCount = e.closed ? n : n - 1;

  // Build cumulative lengths.
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
    const len = segArcLen(a, b, bulge);
    segLens.push(len);
    total += len;
  }

  const targetLen = t * total;
  let cum = 0;
  let splitSegIdx = segCount - 1;
  let segT = 1;

  for (let i = 0; i < segCount; i++) {
    const next = cum + segLens[i];
    if (next >= targetLen || i === segCount - 1) {
      splitSegIdx = i;
      segT = segLens[i] > 0 ? (targetLen - cum) / segLens[i] : 0;
      break;
    }
    cum += segLens[i];
  }

  const segA = vs[splitSegIdx];
  const segB = vs[(splitSegIdx + 1) % n];
  const bulge = reversed ? -(segA.bulge ?? 0) : (segA.bulge ?? 0);

  // Compute the geometric split point on this segment.
  let splitPt: { x: number; y: number; bulge?: number };
  let halfBulge: number;  // |bulge| for the first half

  if (bulge === 0) {
    splitPt = { x: segA.x + segT * (segB.x - segA.x), y: segA.y + segT * (segB.y - segA.y) };
    halfBulge = 0;
  } else {
    // Split a bulge arc at fraction segT.
    const arc = bulgeToArc(segA, segB, bulge);
    const arcSweep = arc.ccw
      ? normalizeSweep(arc.endAngle - arc.startAngle)
      : normalizeSweep(arc.startAngle - arc.endAngle);
    const splitArcAngle = arc.ccw
      ? arc.startAngle + segT * arcSweep
      : arc.startAngle - segT * arcSweep;
    const sx = arc.center.x + arc.radius * Math.cos(splitArcAngle);
    const sy = arc.center.y + arc.radius * Math.sin(splitArcAngle);
    splitPt = { x: sx, y: sy };
    // Bulge of each half: bulge = tan(theta/4), theta = included angle of half.
    // First half sweep = segT * arcSweep, second = (1 - segT) * arcSweep.
    const sign = arc.ccw ? 1 : -1;
    halfBulge = Math.tan(sign * segT * arcSweep / 4);
  }

  // Build vertex arrays for the two halves.
  // First half: vs[0..splitSegIdx] then splitPt.
  // Second half: splitPt then vs[splitSegIdx+1..end].

  // Vertices for partA (in traversal order, forward direction).
  const vertsA: Array<{ x: number; y: number; bulge?: number }> = [];
  for (let i = 0; i <= splitSegIdx; i++) {
    const bv = reversed ? -(vs[i].bulge ?? 0) : (vs[i].bulge ?? 0);
    vertsA.push({ x: vs[i].x, y: vs[i].y, bulge: bv !== 0 ? bv : undefined });
  }
  // Override bulge of the segment being split: first half's bulge.
  if (bulge !== 0) {
    vertsA[vertsA.length - 1].bulge = halfBulge;
  } else {
    delete vertsA[vertsA.length - 1].bulge;
  }
  vertsA.push({ x: splitPt.x, y: splitPt.y });

  // Vertices for partB (in traversal order, forward direction).
  const secondHalfBulge = bulge !== 0
    ? (() => {
        const arc = bulgeToArc(segA, segB, bulge);
        const arcSweep = arc.ccw
          ? normalizeSweep(arc.endAngle - arc.startAngle)
          : normalizeSweep(arc.startAngle - arc.endAngle);
        const sign = arc.ccw ? 1 : -1;
        return Math.tan(sign * (1 - segT) * arcSweep / 4);
      })()
    : 0;

  const vertsB: Array<{ x: number; y: number; bulge?: number }> = [];
  vertsB.push({ x: splitPt.x, y: splitPt.y, bulge: secondHalfBulge !== 0 ? secondHalfBulge : undefined });
  for (let i = splitSegIdx + 1; i < n; i++) {
    const bv = reversed ? -(vs[i].bulge ?? 0) : (vs[i].bulge ?? 0);
    vertsB.push({ x: vs[i].x, y: vs[i].y, bulge: bv !== 0 ? bv : undefined });
  }

  // If reversed, we need to convert traversal-order vertices back to DXF order.
  // The traversal-order vertices are in forward-traversal coordinates (because
  // we reversed vs at the start). The resulting entities must store DXF
  // vertices (non-reversed) with reversed=true flag restored.
  const toEntityVerts = (tv: typeof vertsA): typeof vertsA =>
    reversed ? [...tv].reverse().map((v, i, arr) => {
      // When reversing vertex order, bulge signs flip and the bulge attribute
      // moves to the preceding vertex (now the next in DXF order).
      const nextBulge = i > 0 ? -(arr[i - 1].bulge ?? 0) : 0;
      return { x: v.x, y: v.y, bulge: nextBulge !== 0 ? nextBulge : undefined };
    }) : tv;

  const entA: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }> = {
    ...e, id: `${e.id}#a`,
    vertices: toEntityVerts(vertsA),
    closed: false,
  };
  const entB: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }> = {
    ...e, id: `${e.id}#b`,
    vertices: toEntityVerts(vertsB),
    closed: false,
  };
  return [
    { entity: entA, reversed },
    { entity: entB, reversed },
  ];
}
```

> **Implementation note — polyline reversed vertex ordering:** The bulge attribute in DXF belongs to the start vertex of each segment. When `reversed=true`, the traversal-order vertices are the reverse of the entity's stored vertices; flipping them back for the entity requires also negating bulges (because the arc direction reverses) and shifting the attribute to the correct start-vertex. This is the same idiom as `offset.ts` lines 100-105.

- [ ] **Run tests green:**
```
npx vitest run tests/split-project.test.ts
```
Expected: all passing.

- [ ] **Full regression check:**
```
npx vitest run
```
Expected: all existing tests pass, no regressions.

- [ ] **Commit:**
```
git add src/chain/split.ts tests/split-project.test.ts && \
git commit -m "feat(split): projectOntoWalk + splitStepAt — nearest-point projection and virtual entity split"
```

---

## T2 — `resolve.ts` closed-chain branch — project instead of snap-to-node

**Files:**
- Modify: `src/chain/resolve.ts` (closed-chain `startOverride` branch, ~lines 96-109)
- Modify: `tests/resolve.test.ts` (add new cases; keep existing tests unchanged)

### Background

Currently the closed-chain branch (lines 96-109 of `resolve.ts`) snaps `startOverride` to the nearest node. The new behavior:

1. Call `projectOntoWalk(walk, startOverride)` using the ordered walk.
2. If the projection distance from the override to the nearest node is within ε = 1e-6 mm → pure rotation (today's behavior, no split).
3. Otherwise: `splitStepAt(walk[proj.stepIndex], proj.t)` → `[stepA, stepB]`. Rotate the walk so it begins with `stepB`, appends the remaining steps, then appends `stepA`. `nodePoints[0]` = the split point. Set `startPoint` = the split point.

The walk at this point is still `WalkStep[]` (id + reversed), not `ResolvedStep[]` (entity + reversed). The projection and split need the actual entity. The entity lookup uses the existing `resolveEntity(id)` helper which is already in scope.

**Key invariants checked in tests:**
- Total arc length is unchanged (sum of step lengths before and after).
- `resolvedWalkOrientation` signed area and ccw sense are unchanged.
- `nodePoints[0]` = the split point.
- Emission: a split 10×10 square at the midpoint of the first segment produces 5 ISO segments (the split line becomes 2, plus the other 3 original segments). The ISO content is byte-stable for a fixed override point.
- Regression pin: override exactly at a node → byte-identical export to the pre-feature behavior.

**Resolved walk shape for a split square example:**
- Original walk: A(0→10,0), B(10,0→10,10), C(10,10→0,10), D(0,10→0,0), `nodePoints` = [(0,0),(10,0),(10,10),(0,10)].
- Override at (5,0) → stepIndex=0, t=0.5.
- Split A → A#a (0→5,0), A#b (5,0→10,0).
- Rotated walk: [A#b, B, C, D, A#a]. `nodePoints` = [(5,0),(10,0),(10,10),(0,10),(0,0)]. 5 steps → 5 ISO motion blocks.

**Open-chain and lone-circle branches are untouched** — see spec §3.

### Steps

- [ ] **Write failing tests** in `tests/resolve.test.ts` (append after existing tests):

```typescript
// ── T2 new tests — append to existing resolve.test.ts ──────────────────────

import { projectOntoWalk } from '../src/chain/split'; // add at top of file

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
    const { resolvedWalkOrientation } = require('../src/chain/orientation');
    const orig = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'forward' });
    const split = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'forward', startOverride: { x: 5, y: 0 } });
    if (orig.kind !== 'closed' || split.kind !== 'closed') throw new Error();
    const oriOrig = resolvedWalkOrientation(orig);
    const oriSplit = resolvedWalkOrientation(split);
    expect(oriOrig).not.toBeNull();
    expect(oriSplit).not.toBeNull();
    expect(oriSplit!.ccw).toBe(oriOrig!.ccw);
    expect(Math.abs(oriSplit!.area)).toBeCloseTo(Math.abs(oriOrig!.area), 3);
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
```

- [ ] **Run tests to confirm failure:**
```
npx vitest run tests/resolve.test.ts 2>&1 | tail -20
```
Expected: new `virtual split` tests fail; existing tests pass.

- [ ] **Implement the closed-chain branch change in `src/chain/resolve.ts`.**

Before (lines 96-109):
```typescript
  if (chain.kind === 'closed' && input.startOverride) {
    // Snap to nearest node.
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < nodePoints.length; i++) {
      const d = distance(input.startOverride, nodePoints[i]);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    if (bestIdx !== 0) {
      walk = walk.slice(bestIdx).concat(walk.slice(0, bestIdx));
      nodePoints = nodePoints.slice(bestIdx).concat(nodePoints.slice(0, bestIdx));
      startPoint = nodePoints[0];
    }
  }
```

After:
```typescript
  if (chain.kind === 'closed' && input.startOverride) {
    // Project override onto the walk; if it lands within ε of a node → pure
    // rotation (today's behavior); otherwise split that step and rotate.
    const SPLIT_EPS = 1e-6; // mm — within this distance of a node, no split

    // Build a temporary ResolvedStep[] for projection (entity lookup available).
    const tempWalk = walk.map((s) => ({ entity: resolveEntity(s.entityId), reversed: s.reversed }));
    const proj = projectOntoWalk(tempWalk, input.startOverride);

    // Check if the projected point is within ε of any node.
    let nearNodeIdx = -1;
    for (let i = 0; i < nodePoints.length; i++) {
      if (distance(proj.point, nodePoints[i]) <= SPLIT_EPS) { nearNodeIdx = i; break; }
    }

    if (nearNodeIdx >= 0) {
      // Pure rotation: same as before.
      if (nearNodeIdx !== 0) {
        walk = walk.slice(nearNodeIdx).concat(walk.slice(0, nearNodeIdx));
        nodePoints = nodePoints.slice(nearNodeIdx).concat(nodePoints.slice(0, nearNodeIdx));
        startPoint = nodePoints[0];
      }
    } else {
      // Virtual split: synthesise two steps from the step containing the override.
      const si = proj.stepIndex;
      const origStep = tempWalk[si];
      const [stepA, stepB] = splitStepAt(origStep, proj.t);

      // Rotate walk so it begins at stepB (traversal: split→end of original step).
      // Order: stepB, remaining steps after si, steps before si, stepA.
      const before = walk.slice(0, si);
      const after  = walk.slice(si + 1);
      // Synthetic WalkStep entries for split halves (entityId is the synthetic id).
      const synthA: WalkStep = { entityId: stepA.entity.id, reversed: stepA.reversed };
      const synthB: WalkStep = { entityId: stepB.entity.id, reversed: stepB.reversed };
      walk = [synthB, ...after, ...before, synthA];

      // Register synthetic entities in expandedById so resolveEntity can find them.
      expandedById.set(stepA.entity.id, stepA.entity);
      expandedById.set(stepB.entity.id, stepB.entity);

      // Recompute nodePoints: startPoint is the split point; remaining nodes
      // follow traversal order (stepB-end, then original nodes skipping si's boundaries).
      const splitPoint = proj.point;
      // Node after stepB (traversal-end of the original step at si):
      const nextNode = nodePoints[(si + 1) % nodePoints.length];
      // Remaining nodes: from (si+1) wrapping to si (exclusive on both sides of the split).
      const rotatedOldNodes: Point[] = [];
      for (let k = 1; k < nodePoints.length; k++) {
        rotatedOldNodes.push(nodePoints[(si + 1 + k - 1) % nodePoints.length]);
      }
      // nodePoints layout: [splitPoint, nextNode, ...rotatedOldNodes-without-nextNode-or-siStart]
      // Actually: walk is [stepB, after..., before..., stepA].
      // nodePoints should have length = walk.length (each entry = start of that step).
      // = [splitPt, nodes for after-steps..., nodes for before-steps..., splitPt-again-is-end-of-stepA-but-nodePoints-for-closed-means-start-of-each-step]
      // For closed resolved walk, nodePoints[i] = start of walk[i], and length = walk.length.
      // Recompute all from scratch using the new walk order:
      const newNodePoints: Point[] = [splitPoint];
      // After stepB: the original nodes from si+1 onward, then si's start (before split).
      for (let k = si + 1; k < nodePoints.length; k++) newNodePoints.push(nodePoints[k]);
      for (let k = 0; k < si; k++) newNodePoints.push(nodePoints[k]);
      // Last node = si's original start = nodePoints[si]; this is the START of stepA in the new walk.
      newNodePoints.push(nodePoints[si]);
      // Remove the duplicate splitPoint at end (the walk is closed, nodePoints has length=walk.length).
      // Final nodePoints.length must equal walk.length (= 1 [stepB] + after.length + before.length + 1 [stepA]).
      // Check: newNodePoints has 1 + (nodePoints.length - si - 1) + si + 1 = nodePoints.length + 1 entries.
      // Remove the last (the duplicate of splitPt or si's start — it's the nodePoint for stepA's start):
      // Actually nodePoints[si] IS the correct nodePoint for stepA's start-in-traversal.
      // For the 4-node square split at midpoint of A: si=0, splitPt=(5,0).
      // newNodePoints = [(5,0), nodePoints[1]=(10,0), nodePoints[2]=(10,10), nodePoints[3]=(0,10), nodePoints[0]=(0,0)]
      // walk = [A#b, B, C, D, A#a] → length 5. nodePoints.length should be 5. ✓
      nodePoints = newNodePoints;
      startPoint = splitPoint;
    }
  }
```

Also add the import at the top of `resolve.ts`:
```typescript
import { projectOntoWalk, splitStepAt } from './split';
```

- [ ] **Run tests green:**
```
npx vitest run tests/resolve.test.ts
```
Expected: all tests including new ones pass.

- [ ] **Full regression:**
```
npx vitest run
```
Expected: all existing tests pass.

- [ ] **Commit:**
```
git add src/chain/resolve.ts tests/resolve.test.ts && \
git commit -m "feat(resolve): virtual split on closed chains — project startOverride onto walk, split step at t"
```

---

## T3 — Stale-override validation warning

**Files:**
- Modify: `src/io/export-validation.ts` (add `ExportValidationWarning` type and `validateToolpathStartOverride`)
- Modify: `src/io/export.ts` (surface warnings in `BuildFilesResult`)
- Modify: `src/components/Toolbar.svelte` (display warnings alongside the success message)
- Create: `tests/export-validation-stale.test.ts`

### Background — warning channel design

The existing export path returns either `Map<string, string>` (success) or `{ kind: 'invalid'; errors }` (blocking errors). There is no non-blocking warning channel. The spec says the stale-override check is a WARNING (not an error — the export should succeed).

**Chosen approach:** Extend the success return type of `buildFiles` to `Map<string, string> & { warnings: ExportValidationWarning[] }` by attaching a `warnings` property. `Toolbar.svelte` already checks for `result.warnings` in the project-load path (line 62), so the idiom is familiar. `exportToolpaths` returns `{ kind: 'success'; count: number; warnings?: ExportValidationWarning[] }`.

Why not a second array in the existing `ExportResult`: the existing error path short-circuits with `return { kind: 'invalid', errors }` before building files. Warnings are post-validation non-blocking. A separate `warnings` field on the success result is the cleanest fit.

**Stale threshold:** spec says > 2 mm from the chain. We check: `distance(toolpath.startOverride, resolvedWalk.startPoint) > 2.0`. More precisely: after the virtual split, `resolved.startPoint` IS the projected point; so the stale check is `distance(input.startOverride, resolved.startPoint) > 2.0` where `input.startOverride` is the stored (potentially stale) value and `resolved.startPoint` is where it actually ended up.

**Warning message:** `"start override is far from the contour — re-place it (start is ${dist.toFixed(1)} mm from the projected position)"`.

### Steps

- [ ] **Write failing test** in `tests/export-validation-stale.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { validateToolpathStartOverride } from '../src/io/export-validation';
import type { ResolvedClosed } from '../src/chain/resolve';

function makeClosed(startPoint: { x: number; y: number }): ResolvedClosed {
  return {
    kind: 'closed',
    walk: [{ entity: { type: 'LINE', id: 'L', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, reversed: false }],
    startPoint,
    nodePoints: [startPoint],
  };
}

describe('validateToolpathStartOverride', () => {
  it('no override → no warning', () => {
    const w = validateToolpathStartOverride(null, makeClosed({ x: 0, y: 0 }));
    expect(w).toBeNull();
  });

  it('override within 2mm of resolved start → no warning', () => {
    const w = validateToolpathStartOverride({ x: 1.5, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).toBeNull();
  });

  it('override exactly 2mm away → no warning (threshold is strictly >)', () => {
    const w = validateToolpathStartOverride({ x: 2, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).toBeNull();
  });

  it('override 2.1mm away → warning with distance', () => {
    const w = validateToolpathStartOverride({ x: 2.1, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).not.toBeNull();
    expect(w!).toMatch(/re-place/i);
    expect(w!).toMatch(/2\.1/);
  });

  it('override 10mm away → warning', () => {
    const w = validateToolpathStartOverride({ x: 10, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).not.toBeNull();
  });
});
```

- [ ] **Run tests to confirm failure:**
```
npx vitest run tests/export-validation-stale.test.ts
```
Expected: `Cannot find 'validateToolpathStartOverride'`.

- [ ] **Add `ExportValidationWarning` type and `validateToolpathStartOverride` to `src/io/export-validation.ts`** (append after the `ExportValidationError` type near line 20):

```typescript
export type ExportValidationWarning = { toolpath: string; reason: string };

/**
 * Check whether a stored startOverride is more than 2 mm from the resolved
 * chain start. Returns a warning string if stale, null otherwise.
 * Called by buildFiles per-toolpath after resolving.
 */
export function validateToolpathStartOverride(
  startOverride: import('../dxf/types').Point | null,
  resolved: import('../chain/resolve').ResolvedClosed | import('../chain/resolve').ResolvedOpen,
): string | null {
  if (!startOverride) return null;
  const d = distance(startOverride, resolved.startPoint);
  if (d <= 2.0) return null;
  return `start override is far from the contour — re-place it (start is ${d.toFixed(1)} mm from the projected position)`;
}
```

- [ ] **Extend `buildFiles` return type and threading in `src/io/export.ts`:**

Add `ExportValidationWarning` to the import at the top:
```typescript
import { validatePieceSetup, validateToolpathExport, validateCrossToolpaths, validateToolpathStartOverride, type ExportValidationError, type ExportValidationWarning } from './export-validation';
```

Extend the `ExportResult` type (after line ~22):
```typescript
export type ExportResult =
  | { kind: 'success'; count: number; warnings?: ExportValidationWarning[] }
  | { kind: 'no-toolpaths' }
  | { kind: 'invalid'; errors: ExportValidationError[] };
```

In `buildFiles`, add a `warnings` accumulator after the `errors` array (after line ~54):
```typescript
  const warnings: ExportValidationWarning[] = [];
```

In the per-toolpath loop (after `validateToolpathExport` check, before `emitMoves`), add the stale-override check (after line ~113):
```typescript
    // Stale-override warning: if startOverride is >2mm from the resolved start.
    if (t.startOverride && (resolved.kind === 'closed' || resolved.kind === 'open')) {
      const warnMsg = validateToolpathStartOverride(t.startOverride, resolved);
      if (warnMsg) warnings.push({ toolpath: t.name || t.id, reason: warnMsg });
    }
```

After `return out;` at the end of `buildFiles` (line ~226), attach warnings to the returned Map:
```typescript
  // Attach non-blocking warnings to the file map.
  (out as Map<string, string> & { warnings: ExportValidationWarning[] }).warnings = warnings;
  return out;
```

In `exportToolpaths`, after the `buildFiles` call succeeds, surface the warnings in the result:
```typescript
  // Propagate non-blocking warnings from the file-build step.
  const builtWarnings = (built as Map<string, string> & { warnings?: ExportValidationWarning[] }).warnings;
  return { kind: 'success', count: built.size, warnings: builtWarnings?.length ? builtWarnings : undefined };
```

- [ ] **Update `Toolbar.svelte` to display warnings alongside the success message** (in `onExport`, after the success message line ~108):

Before:
```typescript
    if (r.kind === 'success') message = `Exported ${r.count} file(s).`;
```

After:
```typescript
    if (r.kind === 'success') {
      const warnText = r.warnings?.length
        ? ` — Warning: ${r.warnings.map((w) => `${w.toolpath}: ${w.reason}`).join('; ')}`
        : '';
      message = `Exported ${r.count} file(s).${warnText}`;
    }
```

- [ ] **Run tests green:**
```
npx vitest run tests/export-validation-stale.test.ts
```
Expected: all passing.

- [ ] **Full regression:**
```
npx vitest run
```
Expected: all tests pass.

- [ ] **Commit:**
```
git add src/io/export-validation.ts src/io/export.ts src/components/Toolbar.svelte tests/export-validation-stale.test.ts && \
git commit -m "feat(validation): stale start-override warning at export — >2mm from contour triggers advisory"
```

---

## T4 — Viewer start-dot drag

**Files:**
- Modify: `src/components/Viewer.svelte` (drag state, `onPointerMove`, `onPointerUp`, SVG template)
- Modify: `src/App.svelte` (add `onStartSet` prop wiring; overlay `start` candidates shape; snap candidates)

### Background — design decisions

**Live preview strategy (spec tradeoff):** During drag, we update a local `$state` for the preview dot position only. The resolved walk and all derived overlays (direction arrow, tab marker, offset segs, lead-in) are re-derived only on release (when `setStartOverride` commits to the store and Svelte re-derives everything). This is the simplest and most responsive approach: no expensive chain re-resolution on every pointer-move tick. The user sees the dot sliding along the contour in real time; all other overlays update on release.

**Lone circle drag:** `projectOntoWalk` supports CIRCLE steps (see `projectOntoCircleStep`). The lone-circle path in `resolve.ts` uses angle-override (`angleOfPoint`), not `projectOntoWalk`. For the Viewer drag, we commit the projected `point` from `projectOntoWalk` as the new `startOverride`; `resolve.ts` then calls `angleOfPoint(circle.center, startOverride)` → the angle is re-derived from the stored point. This works without any special-casing in the Viewer.

**Snap to entity endpoints (8 px):** Candidate dots are the current `nodePoints` of the resolved walk. During drag, the Viewer computes snap: for each candidate, convert to screen coords, check distance. If within `START_SNAP_PX = 8`, snap the live preview to that candidate and set a `startSnapActive` flag. On release, if snapping, commit the snapped world point.

**Open chains:** The spec says drag is disabled for open chains. The start dot for open chains only shows the two endpoint candidates (click-to-jump behavior stays). No drag handle is added for open chains. The hit-box test checks `resolved.kind === 'closed'` (or `lone-circle` which becomes `closed` after resolution).

**Prop shape:** Viewer already has `onPierceSet`; we add `onStartSet: (p: Point) => void`. The Viewer fires `onStartSet(p)` on release; App wires it to `toolpathsStore.setStartOverride(active.id, p)`.

**Overlay start field:** The existing `start.candidates` in the overlay includes all `nodePoints` for closed chains (used as click targets). We pass the same array to the drag snap logic — no overlay shape change needed.

### Steps

- [ ] **Add drag state and handlers to `src/components/Viewer.svelte`** — add new prop `onStartSet` alongside `onPierceSet`:

In the props destructuring block (after `onPierceSet`):
```typescript
    /** Fired when the active toolpath's start dot is dragged and released. */
    onStartSet?: (p: Point) => void;
```

Add drag state after the pierce drag block (after line ~151):
```typescript
  // Start-dot drag handle state (mirrors pierce drag).
  let startDragging = $state(false);
  let startSnapActive = $state(false);
  let startLivePos = $state<Point | null>(null);
  let startDragCandidates = $state<Point[]>([]);
  let startDragOverlayId = $state<string | null>(null);
  const START_SNAP_PX = 8;

  function startStartDrag(e: PointerEvent, overlay: typeof overlays[number]) {
    if (e.button !== 0) return;
    if (!overlay?.start) return;
    startDragging = true;
    startDragOverlayId = overlay.toolpathId ?? null;
    startDragCandidates = overlay.start.candidates.slice();
    startSnapActive = false;
    startLivePos = null;
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    e.stopPropagation();
    e.preventDefault();
  }
```

In `onPointerMove` — add start-drag tracking (after the pierce-drag block, before the pan block):
```typescript
    if (startDragging) {
      if (rect) {
        const cursorW = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        // Snap to candidate nodes in screen space.
        let snapped = false;
        for (const cand of startDragCandidates) {
          const csx = tx(cand.x);
          const csy = ty(cand.y);
          const dsx = e.clientX - rect.left - csx;
          const dsy = e.clientY - rect.top  - csy;
          if (Math.hypot(dsx, dsy) <= START_SNAP_PX) {
            startLivePos = { x: cand.x, y: cand.y };
            startSnapActive = true;
            snapped = true;
            break;
          }
        }
        if (!snapped) {
          startSnapActive = false;
          startLivePos = cursorW;
        }
      }
      return; // don't pan while start-dragging
    }
```

In `onPointerUp` — add start-drag commit (before the pierce-drag commit block):
```typescript
    if (startDragging) {
      if (startSnapActive && startLivePos) {
        onStartSet?.(startLivePos); // snapped to a node
      } else {
        const finalPos = startLivePos ?? cursorWorld;
        if (finalPos) onStartSet?.(finalPos);
      }
      startDragging = false;
      startDragOverlayId = null;
      startDragCandidates = [];
      startSnapActive = false;
      startLivePos = null;
    }
```

In the SVG template — make the start dot a drag handle for the ACTIVE closed toolpath. Find the existing start-dot rendering block (around line ~663):

Before (the current non-interactive filled dot):
```svelte
      <!-- current start: filled dot, no interaction -->
      <circle
        cx={tx(start.point.x)} cy={ty(start.point.y)} r="6"
        fill={overlay.color} stroke="white" stroke-width="2"
        pointer-events="none"
      />
```

After (drag handle for active toolpath, pointer-events otherwise none):
```svelte
      <!-- current start: drag handle for active closed toolpath; non-interactive otherwise -->
      {@const startIsActive = overlay.toolpathId === activeToolpathId}
      {@const livePt = startIsActive && startDragging && startLivePos ? startLivePos : start.point}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle
        cx={tx(livePt.x)} cy={ty(livePt.y)} r="6"
        fill={overlay.color} stroke="white" stroke-width="2"
        style:cursor={startIsActive ? 'grab' : 'default'}
        pointer-events={startIsActive ? 'auto' : 'none'}
        onpointerdown={startIsActive ? (e) => startStartDrag(e, overlay) : undefined}
      />
```

- [ ] **Wire `onStartSet` in `src/App.svelte`:**

In the `<Viewer ...>` block, add:
```svelte
          onStartSet={(p) => {
            const active = toolpathsStore.active();
            if (active) toolpathsStore.setStartOverride(active.id, p);
          }}
```

- [ ] **Manual verification checklist (drag UX):**

After implementing, open a DXF with a closed contour. Perform each check:

1. **Drag starts:** Click-and-hold the filled start dot of the active (colored) toolpath → cursor changes to `grab`, the dot follows the cursor along the canvas (not locked to the contour yet — live-pos is cursor-world during this phase).
2. **Snap to nodes:** Drag near a candidate hollow dot (entity endpoint) → dot snaps to that endpoint (8 px screen threshold). Release → start dot stays at the node; direction arrow updates.
3. **Mid-contour placement:** Drag to a location that is NOT on an entity endpoint and release → start dot moves to the committed world position; `resolve.ts` projects it onto the nearest contour point and splits; direction arrow, tab marker, and lead-in all update to reflect the new chain start.
4. **Lone circle:** Assign a CIRCLE entity as a toolpath. Drag the start dot around the circle → on release, the angle is re-derived from the committed position.
5. **Open chain:** Start dot for an open chain is NOT draggable (pointer-events: none, cursor: default). Click-to-jump on candidates still works.
6. **Inactive toolpath:** Start dot for a non-active toolpath is NOT draggable.
7. **Pan still works:** Drag on empty background still pans; start-dot drag does not trigger pan (`e.stopPropagation()` in `startStartDrag`).

- [ ] **Commit:**
```
git add src/components/Viewer.svelte src/App.svelte && \
git commit -m "feat(viewer): start-dot drag handle — slide cut start along closed contour with node snap"
```

---

## T5 — Help dialog row

**Files:**
- Modify: `src/components/HelpDialog.svelte`

### Steps

- [ ] **Add "drag start dot" row to the Canvas mouse table** in `src/components/HelpDialog.svelte`.

Find the existing last row of the Canvas mouse table (the pierce circle drag row, around line 43):
```html
              <tr><td><kbd>drag</kbd> pierce circle</td><td>Set manual pierce location; drag near auto position to snap back</td></tr>
```

After it, add:
```html
              <tr><td><kbd>drag</kbd> start dot</td><td>Slide cut start (and tab) along the closed contour; snaps to entity endpoints</td></tr>
```

- [ ] **Manual verification:** Open help dialog (`?` key), navigate to "Mouse & keyboard" page → confirm the new row appears in the Canvas mouse table between "drag pierce circle" and the end of the table.

- [ ] **Commit:**
```
git add src/components/HelpDialog.svelte && \
git commit -m "docs(help): add drag start dot row to mouse & keyboard reference"
```

---

## T6 — Finalize: full suite, tsc, build, corpus spot check

**Files:** (none — verification only)

### Steps

- [ ] **Run full test suite:**
```
npx vitest run
```
Expected: all tests pass (existing ~380+ plus new tests from T1–T3).

- [ ] **TypeScript type-check:**
```
npx tsc --noEmit
```
Expected: zero errors.

- [ ] **Build:**
```
npm run build
```
Expected: clean build, no errors.

- [ ] **Corpus-fidelity spot check — regression pin (node-exact override):**

Using the existing test infrastructure in `tests/export.test.ts` or `tests/resolve.test.ts` — verify that a `startOverride` exactly at a node (e.g., `{ x: 10, y: 0 }` on the 10×10 square) produces an identical resolved walk entity sequence to the pre-feature behavior. The T2 regression pin test already covers this in unit form. For the corpus spot check: run the integration test fixture that exercises the full export pipeline to confirm byte-stable output. If an integration test fixture exists in `tests/fixtures/`, run it; otherwise confirm by inspecting the T2 regression pin output manually.

```
npx vitest run tests/resolve.test.ts tests/export.test.ts tests/integration-split.test.ts
```
Expected: all pass; spot-check that the regression-pin test result matches the snap-to-node output from the pre-feature branch.

- [ ] **Final commit if any fixups were needed:**
```
git add -p && \
git commit -m "fix(arbitrary-start): post-integration fixups from finalize pass"
```

---

## Spec Coverage Map

| Spec section | Covered by |
|---|---|
| §1 `projectOntoWalk` (nearest point, t parameter, tie case) | T1 tests |
| §1 `splitStepAt` (line / arc / reversed arc / polyline-with-bulge) | T1 tests |
| §1 Synthesised IDs `#a` / `#b` | T1 tests |
| §1 CIRCLE excluded from `splitStepAt` | T1 implementation (throws) |
| §2 Closed-chain resolve: project → node-within-ε → rotation | T2 test (`1e-7` near node) |
| §2 Closed-chain resolve: project → split → rotate | T2 tests (midpoint split) |
| §2 `nodePoints[0]` = split point | T2 test |
| §2 Invariants: total length, area/ccw unchanged | T2 tests |
| §2 Open-chain branch untouched | T2 (no new open-chain tests needed; existing pass) |
| §2 Lone-circle branch untouched | T2 (existing lone-circle test keeps passing) |
| §3 Split within ε of node → rotation only | T2 test |
| §3 Lone circle → angle-override path, untouched | T2 regression (existing test) |
| §3 Open chains → start-dot drag disabled | T4 (pointer-events: none for open chains) |
| §3 Direction reverse after placement → override stays | T2 (direction=reverse existing test still passes) |
| §3 Stale override > 2mm → WARNING at export | T3 tests + Toolbar display |
| §4 Unit tests for `splitStepAt` (all cases) | T1 tests |
| §4 Unit tests for `projectOntoWalk` (nearest-point, tie) | T1 tests |
| §4 Resolver: length invariant | T2 test |
| §4 Resolver: area/ccw invariant | T2 test |
| §4 Emission: split square → 5 segments | T2 test (walk.length=5) |
| §4 Regression pin: node-exact → byte-identical | T2 test (entity IDs match pre-feature) |
| §4 Drag interaction → manual checklist | T4 (7-item manual checklist) |
| Help dialog row | T5 |

---

## Spec Ambiguities Resolved

1. **Lone circle during drag (spec §2 UI / §3 edge cases):** Spec says "existing angle-override path, untouched" but does not say whether the start dot is draggable for lone circles. Resolution: lone circles resolve to `kind: 'closed'` with one CIRCLE step in the walk; the Viewer's `startIsActive` condition applies to all closed toolpaths. The committed point is passed as `startOverride`; `resolve.ts` calls `angleOfPoint(center, startOverride)` to derive the angle. No Viewer special-casing needed — drag is enabled for lone circles by construction.

2. **Live preview during drag (spec §2 "Direction arrow, lead-in preview... live-follow during the drag"):** The spec implies all overlays update during drag. However, re-running `resolveToolpath` on every pointermove tick would be expensive (chain projection + split on every frame). Resolution: the plan uses dot-only live preview (the dot moves; direction arrow, tab marker, lead-in, and offset segs update on release when the store commits). This is documented in the plan (T4 background). If the spec's "live-follow" requirement is interpreted strictly, a future enhancement can add derived re-resolution on a `$derived` from a transient drag state, but the tradeoff is frame-rate vs. accuracy — the dot-only approach is chosen for v1.

3. **Warning channel (spec §3 "export validation adds a WARNING"):** The existing export pipeline has only blocking errors, no warning tier. Resolution: extend `buildFiles` return type with a `warnings` property (non-blocking, attached to the successful `Map<string, string>`), propagate to `ExportResult.success.warnings`, and surface in Toolbar's export status message. This is the cleanest fit with the existing code without restructuring the error/success dichotomy.

4. **`projectOntoWalk` for CIRCLE steps:** The spec excludes CIRCLE from `splitStepAt` but does not address whether `projectOntoWalk` should handle it. Resolution: `projectOntoWalk` handles CIRCLE steps (projects to nearest point on circumference, `t ∈ [0,1]` measuring the full circle fraction). This covers lone-circle drag without special-casing in the Viewer.

5. **Node-within-ε check uses projected point vs. original override:** The spec says "projection within ε (1e-6 mm) of a node → pure rotation". The plan implements this as: after projecting the override onto the walk, check if `distance(proj.point, nodePoints[i]) <= 1e-6` for any node. This is correct — the projection finds the nearest contour point, and if that point happens to lie within ε of a node, we treat it as a node hit.
