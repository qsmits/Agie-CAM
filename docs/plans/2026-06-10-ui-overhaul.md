# UI Overhaul v0.2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the always-on sidebar settings with a floating dialog system, add auto-placed pierce points, a canvas halo for the active toolpath, pass child rows in the toolpath list, and a reworked multi-section help dialog — while keeping the 380 existing tests green.

**Architecture:** All seven tasks are mostly additive; the only store change is wiring `resolvePiercePoint` into the export and overlay layers — the `Toolpath.piercePoint` type and the store mutation API are unchanged. New components (`FloatingDialog`, `ToolpathDialog`, `PieceDialog`, `PieceCard`) live in `src/components/`; a new pure module `src/chain/pierce.ts` holds all auto-pierce math; a new `src/stores/ui.svelte.ts` holds floating-dialog open/position state.

**Tech Stack:** Svelte 5 runes (no Options API), TypeScript strict, vitest (unit tests in `tests/`), SVG viewer (pan/zoom via pointer events), no external UI library.

---

## T1 — `src/chain/pierce.ts` — pure auto-pierce module

**Files:**
- Create: `src/chain/pierce.ts`
- Create: `tests/pierce.test.ts`

### Background

`App.svelte:51–82` has a `tangentAtStart` helper and a `normalize` helper. They must be duplicated (canonical copy) into `pierce.ts` and re-exported so App.svelte can import them in T2 instead of keeping a local copy.

The waste-side normal depends on comp + ccw:
- `punch` → wire outside → normal points away from the enclosed area → same direction as the outward normal relative to CCW traversal → for CCW: normal = 90° CW from tangent (i.e., right of travel); for CW: 90° CCW from tangent (left of travel). In all cases: waste side = outside = `resolveCompSide(comp, ccw) === 'c_right'` → right of travel normal.
- `die` → wire inside → waste side = left of travel normal (for CCW).
- `left` / `right` → explicit: waste side is whichever direction puts the wire on that side.

In terms of the tangent direction `t` at chain start (unit vector pointing in cut direction), the normal perpendicular to waste side is:
- c_left (die/CCW, punch/CW): `n = { x: -t.y, y: t.x }` (90° CCW from tangent = left normal)
- c_right (punch/CCW, die/CW): `n = { x: t.y, y: -t.x }` (90° CW from tangent = right normal)

Use `resolveCompSide` from `src/sbl/emit.ts` to map (comp, ccw) → c_left/c_right, then pick the normal direction.

**Tangent quarter-circle math:**

For tangent mode, the pierce is placed so the lead-in arc:
- has radius R = `entryLength`
- is tangent to the contour at `chainStart` (arriving along the cut tangent `t`)
- lies on the waste side

The center of such a circle lies on the perpendicular to `t` at `chainStart`:
```
n_waste = wasteSideNormal(...)
center = chainStart + R * n_waste
```
The pierce point is a quarter-arc back from `chainStart`: rotating 90° around `center` in the waste-side direction. Since the center is at `chainStart + R*n_waste`, a quarter arc backward is:
```
pierce = center - R * t
       = chainStart + R*n_waste - R*t
```
Tangency check: the vector from `pierce` to `center` is `R*t` (normalized: `t`). The arc at the pierce point is perpendicular to `t`, meaning the wire arrives at `chainStart` exactly along `t`. ✓

For `left` comp: `n_waste = { x: -t.y, y: t.x }` (left of travel).
For `right` comp: `n_waste = { x: t.y, y: -t.x }` (right of travel).

### Steps

- [ ] **Write failing tests** in `tests/pierce.test.ts`:

```typescript
// tests/pierce.test.ts
import { describe, it, expect } from 'vitest';
import {
  wasteSideNormal,
  autoPiercePoint,
  resolvePiercePoint,
  tangentAtChainStart,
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
  it('punch CW: pierce flips to +y', () => {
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
```

- [ ] **Run tests to confirm failure:**
```
npx vitest run tests/pierce.test.ts
```
Expected: `Cannot find module '../src/chain/pierce'`

- [ ] **Implement `src/chain/pierce.ts`:**

```typescript
// src/chain/pierce.ts
/**
 * Auto-pierce placement for wire EDM lead-in.
 *
 * Rules:
 *   - pierce point = start + wasteSideNormal * entryLength   (perpendicular / library)
 *   - pierce point = start + n*R - t*R = center - t*R        (tangent, quarter-arc)
 *   - degenerate chain (zero-length tangent) → chain start, no NaN
 */
import type { Point } from '../dxf/types';
import type { Entity } from '../dxf/types';
import type { ResolvedToolpath } from './resolve';
import type { CutSetup } from '../sbl/types';
import { resolveCompSide } from '../sbl/emit';

// ── Geometry helpers ────────────────────────────────────────────────────────

export function normalize(p: Point): Point {
  const len = Math.hypot(p.x, p.y);
  return len < 1e-9 ? { x: 1, y: 0 } : { x: p.x / len, y: p.y / len };
}

/**
 * Unit tangent of the cut direction at the very start of a walk step.
 * Handles LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE.
 * Falls back to { x:1, y:0 } on degenerate / zero-length first entity.
 */
export function tangentAtChainStart(
  step: { entity: Entity; reversed: boolean },
  circleStartAngle?: number,
): Point {
  const e = step.entity;
  if (e.type === 'LINE') {
    const [a, b] = step.reversed ? [e.end, e.start] : [e.start, e.end];
    return normalize({ x: b.x - a.x, y: b.y - a.y });
  }
  if (e.type === 'ARC') {
    const ang = step.reversed ? e.endAngle : e.startAngle;
    return step.reversed
      ? { x: Math.sin(ang), y: -Math.cos(ang) }
      : { x: -Math.sin(ang), y: Math.cos(ang) };
  }
  if (e.type === 'CIRCLE') {
    const ang = circleStartAngle ?? 0;
    return step.reversed
      ? { x: Math.sin(ang), y: -Math.cos(ang) }
      : { x: -Math.sin(ang), y: Math.cos(ang) };
  }
  if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
    const vs = step.reversed ? [...e.vertices].reverse() : e.vertices;
    if (vs.length < 2) return { x: 1, y: 0 };
    return normalize({ x: vs[1].x - vs[0].x, y: vs[1].y - vs[0].y });
  }
  return { x: 1, y: 0 };
}

/**
 * The unit normal pointing toward the waste side, given the cut tangent `t`,
 * comp choice, and CCW sense.
 *
 * Waste side resolution:
 *   - Uses resolveCompSide(comp, ccw) to get c_left / c_right.
 *   - c_left  (die/CCW, punch/CW): waste = left of travel  → n = (-t.y,  t.x)
 *   - c_right (punch/CCW, die/CW): waste = right of travel → n = ( t.y, -t.x)
 *
 * For explicit 'left'/'right' comp, ccw is ignored:
 *   - 'left'  → n = (-t.y,  t.x)
 *   - 'right' → n = ( t.y, -t.x)
 */
export function wasteSideNormal(
  t: Point,
  comp: CutSetup['comp'],
  ccw: boolean,
): Point {
  let side: 'left' | 'right';
  if (comp === 'left') {
    side = 'left';
  } else if (comp === 'right') {
    side = 'right';
  } else {
    // punch / die — derive from ccw via SBL emitter logic (c_left / c_right)
    const sblSide = resolveCompSide(comp === 'none' ? 'die' : comp, ccw);
    side = sblSide === 'c_left' ? 'left' : 'right';
  }
  return side === 'left'
    ? { x: -t.y, y:  t.x }   // 90° CCW from t
    : { x:  t.y, y: -t.x };  // 90° CW  from t
}

/**
 * Compute the auto-placed pierce point from lead-in settings.
 *
 * @param resolved   The resolved toolpath (open or closed).
 * @param cut        CutSetup for this toolpath.
 * @param ccw        True if the chain walks CCW. For open chains, ignored (left/right are explicit).
 */
export function autoPiercePoint(
  resolved: Extract<ResolvedToolpath, { kind: 'open' | 'closed' }>,
  cut: CutSetup,
  ccw: boolean,
): Point {
  const start = resolved.startPoint;
  if (resolved.walk.length === 0) return { ...start };

  const circleStartAngle = resolved.kind === 'closed' ? resolved.circleStartAngle : undefined;
  const t = tangentAtChainStart(resolved.walk[0], circleStartAngle);

  // If tangent degenerated (zero-length first entity), fall back to chain start.
  if (Math.abs(t.x) < 1e-9 && Math.abs(t.y) < 1e-9) return { ...start };

  const R = cut.entry.leadLength;

  // library mode: place at same position as perpendicular (the controller
  // generates its own geometry; we just need a valid drill location).
  const mode = cut.entry.mode === 'library' ? 'perpendicular' : cut.entry.mode;

  const n = wasteSideNormal(t, cut.comp, ccw);

  if (mode === 'perpendicular') {
    return { x: start.x + n.x * R, y: start.y + n.y * R };
  }

  // tangent: quarter-circle approach
  // center = start + n*R
  // pierce = center - t*R  = start + n*R - t*R
  const cx = start.x + n.x * R;
  const cy = start.y + n.y * R;
  return { x: cx - t.x * R, y: cy - t.y * R };
}

/**
 * Resolve the effective pierce point for a toolpath:
 *   - if `manualPoint` is set → return it (manual override)
 *   - else → compute auto
 */
export function resolvePiercePoint(
  resolved: Extract<ResolvedToolpath, { kind: 'open' | 'closed' }>,
  cut: CutSetup,
  ccw: boolean,
  manualPoint: Point | null,
): Point {
  if (manualPoint !== null) return manualPoint;
  return autoPiercePoint(resolved, cut, ccw);
}
```

- [ ] **Run tests:**
```
npx vitest run tests/pierce.test.ts
```
Expected: all passing.

- [ ] **Commit:**
```
git add src/chain/pierce.ts tests/pierce.test.ts && \
git commit -m "feat(pierce): pure auto-pierce module with perpendicular/tangent/library modes and full unit tests"
```

---

## T2 — Resolver semantics + migration wiring

**Files:**
- Modify: `src/io/export.ts` (lines ~101–102, pierce computation)
- Modify: `src/App.svelte` (lines ~182–187, overlay pierce point; lines ~51–86, remove local tangentAtStart/normalize; lines ~196–201, leadIn tangent)
- Modify: `src/io/project.ts` (lines ~119–134, applyProject migration block)
- Create: `tests/pierce-resolver.test.ts`

### Steps

- [ ] **Write failing tests** in `tests/pierce-resolver.test.ts`:

```typescript
// tests/pierce-resolver.test.ts
import { describe, it, expect } from 'vitest';
import { buildFiles } from '../src/io/export';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import { DEFAULT_CUT, DEFAULT_PIECE } from '../src/sbl/types';
import type { ResolvedToolpath } from '../src/chain/resolve';

// Minimal closed square, CCW, side 10mm.
const SQUARE_WALK = [
  { entity: { type: 'LINE' as const, id: 'l1', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, reversed: false },
  { entity: { type: 'LINE' as const, id: 'l2', layer: '0', start: { x: 10, y: 0 }, end: { x: 10, y: 10 } }, reversed: false },
  { entity: { type: 'LINE' as const, id: 'l3', layer: '0', start: { x: 10, y: 10 }, end: { x: 0, y: 10 } }, reversed: false },
  { entity: { type: 'LINE' as const, id: 'l4', layer: '0', start: { x: 0, y: 10 }, end: { x: 0, y: 0 } }, reversed: false },
];

function makeToolpath(manualPierce: { x: number; y: number } | null): Toolpath {
  return {
    id: 'tp1',
    name: 'TEST',
    color: '#e6194B',
    entityIds: ['l1', 'l2', 'l3', 'l4'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'pocketing',
      comp: 'punch',
      pierceDiameter: 1.0,
      passes: 1,
      entry: { mode: 'perpendicular', leadLength: 3 },
      exit: { mode: 'perpendicular', leadLength: 0 },
    },
    piercePoint: manualPierce,
  };
}

const resolvedCCW: ResolvedToolpath = {
  kind: 'closed',
  startPoint: { x: 0, y: 0 },
  nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
  walk: SQUARE_WALK,
};

describe('export: manual vs auto pierce produce same SBL stp1 treatment', () => {
  it('auto-pierce (null) → pierce exported as non-chain-start point', () => {
    const files = buildFiles([makeToolpath(null)], {
      doc: { filename: 'test.dxf', entities: [], bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } }, skipped: [], points: [], annotations: [] },
      piece: { ...DEFAULT_PIECE, partName: 'TEST' },
      resolveToolpathFn: () => resolvedCCW,
    });
    // Should not be an error result (auto-pierce is valid)
    expect('kind' in files ? (files as { kind: string }).kind : 'ok').not.toBe('invalid');
    if (!('kind' in files)) {
      const sbl = files.get('TEST.SBL') ?? '';
      // SBL must contain a stp1 with the auto-pierce coordinate
      // auto pierce = start(0,0) + n(0,-1)*3 = (0,-3)
      expect(sbl).toContain('stp1');
    }
  });

  it('manual pierce → that exact point in SBL stp1', () => {
    const files = buildFiles([makeToolpath({ x: 5, y: -5 })], {
      doc: { filename: 'test.dxf', entities: [], bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } }, skipped: [], points: [], annotations: [] },
      piece: { ...DEFAULT_PIECE, partName: 'TEST' },
      resolveToolpathFn: () => resolvedCCW,
    });
    if (!('kind' in files)) {
      const sbl = files.get('TEST.SBL') ?? '';
      expect(sbl).toContain('5.000');
      expect(sbl).toContain('-5.000');
    }
  });
});

describe('applyProject migration warning for null piercePoints', () => {
  it('emits warning when project has toolpaths with null piercePoints', () => {
    const { applyProject } = require('../src/io/project');
    const { DEFAULT_PIECE } = require('../src/sbl/types');
    const result = applyProject({
      version: 2,
      dxfFilename: 'test.dxf',
      dxfHash: 'abc123',
      piece: { ...DEFAULT_PIECE },
      tolerance: 0.01,
      hiddenLayers: [],
      toolpaths: [
        {
          id: 'tp1', name: 'test', color: '#e6194B', entityIds: [],
          startOverride: null, direction: 'forward', selectedForExport: true,
          cut: { ...require('../src/sbl/types').DEFAULT_CUT, cutType: 'pocketing', comp: 'punch' },
          piercePoint: null,
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const hasWarning = result.warnings.some((w: string) =>
        w.toLowerCase().includes('pierce') && w.toLowerCase().includes('auto'),
      );
      expect(hasWarning).toBe(true);
    }
  });
});
```

- [ ] **Run tests to confirm failure:**
```
npx vitest run tests/pierce-resolver.test.ts
```
Expected: export test may partially pass, migration warning test fails (no such warning in applyProject yet).

- [ ] **Wire `resolvePiercePoint` into `src/io/export.ts`** — replace lines ~99–102:

Before:
```typescript
    // Effective pierce point: explicit override else chain start. Both the
    // .SBL start point and the drilling sheet reference this.
    const piercePoint = t.piercePoint ?? resolved.startPoint;
```

After:
```typescript
    // Effective pierce point: manual override or auto-placed from lead-in.
    // null piercePoint means auto: computed from comp + ccw + entry mode.
    // We need ccw for punch/die comp; for open chains we skip punch/die → ccw
    // not known yet at this point, so we compute a preliminary ccw for pierce only.
    let piercePointCcw: boolean = true;
    if (resolved.kind === 'closed') {
      const oriPierce = resolvedWalkOrientation(resolved);
      if (oriPierce) piercePointCcw = oriPierce.ccw;
    }
    const piercePoint = (t.piercePoint !== null && t.piercePoint !== undefined)
      ? t.piercePoint
      : resolvePiercePoint(resolved, t.cut, piercePointCcw, t.piercePoint ?? null);
```

Add import at top of `src/io/export.ts`:
```typescript
import { resolvePiercePoint } from '../chain/pierce';
```

- [ ] **Remove local `tangentAtStart` / `normalize` from `src/App.svelte`** and import from `src/chain/pierce.ts`. Replace lines 51–86 with:

```typescript
  import { tangentAtChainStart, normalize } from '../chain/pierce';
```

Then update the single usage at App.svelte line ~197:
```typescript
          : tangentAtChainStart(
              resolved.walk[0],
              resolved.kind === 'closed' ? resolved.circleStartAngle : undefined,
            )
```

And update the overlay pierce computation (lines ~182–187) in `$derived.by` for overlays. Replace:
```typescript
      // Pierce circle — always visible, in the toolpath's color.  The pierce
      // hole itself is a physical drilled location and is NOT offset; the
      // operator drills at the literal coordinate the SBL specifies.
      const piercePoint = t.piercePoint ?? resolved.startPoint;
      const pierce = {
        point: piercePoint,
        diameter: t.cut.pierceDiameter,
        isOffContour: !!t.piercePoint,
      };
```
With:
```typescript
      // Pierce circle — always visible, in the toolpath's color.
      // Auto-placed from lead-in settings when piercePoint is null.
      const ccwForPierce = resolved.kind === 'closed'
        ? (resolvedWalkOrientation(resolved)?.ccw ?? true)
        : true;
      import { resolvePiercePoint, autoPiercePoint } from '../chain/pierce';
      const resolvedPierce = resolvePiercePoint(resolved, t.cut, ccwForPierce, t.piercePoint ?? null);
      const autoPierce = t.piercePoint !== null
        ? autoPiercePoint(resolved, t.cut, ccwForPierce)
        : null;
      const pierce = {
        point: resolvedPierce,
        diameter: t.cut.pierceDiameter,
        isOffContour: t.piercePoint !== null,
        autoPoint: autoPierce,  // ghost position when manual is set
      };
```

Note: The `import` statement above is pseudo-code for the script block location. Place the actual import at the top of the `<script>` block alongside other imports.

Also update the `ViewerOverlay` type definition (lines ~29–46) to add `autoPoint?` to the pierce field:
```typescript
    pierce?: { point: Point; diameter: number; isOffContour: boolean; autoPoint?: Point | null };
```

- [ ] **Add migration warning to `src/io/project.ts`** in the `applyProject` migration loop (after line ~134):

After the existing migration block for each `tp`, add:
```typescript
    // Warn that null piercePoints will be treated as auto-placed (semantic change from v1).
    // We warn once per applyProject call (not per toolpath) to avoid message flooding.
```
And after the loop (around line ~135, before the "Check for safety-relevant fields" block), add:
```typescript
  // Semantic change: null piercePoint now means "auto-placed" rather than "chain start".
  // Warn the user so they can verify auto placement is acceptable.
  const hasNullPierce = cloned.some((tp) => tp.piercePoint === null || tp.piercePoint === undefined);
  if (hasNullPierce) {
    migrationWarnings.push(
      'Pierce points recomputed as auto — toolpaths with no explicit pierce hole will now ' +
      'place the drill hole automatically based on the lead-in direction and entry length. ' +
      'Verify each pierce location in the viewer before exporting.',
    );
  }
```

- [ ] **Run all tests:**
```
npx vitest run tests/pierce-resolver.test.ts tests/export.test.ts tests/pierce-sheet.test.ts
```
Expected: pierce-resolver tests pass, export tests still pass.

- [ ] **Full regression:**
```
npx vitest run
```
Expected: 380+ tests pass.

- [ ] **Commit:**
```
git add src/chain/pierce.ts src/io/export.ts src/App.svelte src/io/project.ts tests/pierce-resolver.test.ts && \
git commit -m "feat(pierce): wire resolvePiercePoint into export and overlay; add applyProject migration warning"
```

---

## T3 — `src/stores/ui.svelte.ts` + `FloatingDialog.svelte`

**Files:**
- Create: `src/stores/ui.svelte.ts`
- Create: `src/components/FloatingDialog.svelte`

### Steps

- [ ] **Create `src/stores/ui.svelte.ts`:**

```typescript
// src/stores/ui.svelte.ts
/**
 * Global floating-dialog state.
 *
 * Invariant: only one dialog open at a time.
 * Opening 'toolpath' while 'piece' is open automatically closes 'piece', and vice versa.
 *
 * positions: remembers the last drag position per dialog kind within the session.
 * Default position is set by FloatingDialog.svelte on first mount (top-right of viewer).
 */

export type DialogKind = 'toolpath' | 'piece';

class UiStore {
  open = $state<DialogKind | null>(null);
  /** ID of the toolpath whose dialog is open (for 'toolpath' kind). */
  toolpathId = $state<string | null>(null);
  /** Per-kind remembered positions (screen px from top-left of viewport). */
  positions = $state<Record<string, { x: number; y: number }>>({});

  openToolpath(id: string) {
    this.toolpathId = id;
    this.open = 'toolpath';
  }

  openPiece() {
    this.toolpathId = null;
    this.open = 'piece';
  }

  close() {
    this.open = null;
    this.toolpathId = null;
  }

  setPosition(kind: DialogKind, x: number, y: number) {
    this.positions = { ...this.positions, [kind]: { x, y } };
  }

  positionFor(kind: DialogKind): { x: number; y: number } | null {
    return this.positions[kind] ?? null;
  }
}

export const uiStore = new UiStore();
```

- [ ] **Create `src/components/FloatingDialog.svelte`:**

```svelte
<!--
  FloatingDialog.svelte
  Draggable-by-header floating panel. Canvas stays interactive (no backdrop).
  Defaults to top-right of viewport. Position clamped to viewport on drag.
  Esc / ✕ close the dialog via onClose prop.

  Props:
    kind        — 'toolpath' | 'piece' (used to key position memory in uiStore)
    title       — header text
    open        — controlled open state (parent drives this)
    onClose     — called when user clicks ✕ or presses Esc
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { uiStore, type DialogKind } from '../stores/ui.svelte';

  let { kind, title, open, onClose }: {
    kind: DialogKind;
    title: string;
    open: boolean;
    onClose: () => void;
  } = $props();

  // Position state (screen px). Initialized on mount from store or top-right default.
  let posX = $state(0);
  let posY = $state(0);
  let initialized = $state(false);

  let dialogEl: HTMLDivElement | null = null;

  onMount(() => {
    const saved = uiStore.positionFor(kind);
    if (saved) {
      posX = saved.x;
      posY = saved.y;
    } else {
      // Default: top-right of viewport, 16px from edges.
      const W = window.innerWidth;
      posX = W - 380 - 16;  // 380px dialog width
      posY = 60;             // below toolbar
    }
    initialized = true;
  });

  // Clamp to viewport whenever window resizes.
  $effect(() => {
    if (!initialized) return;
    const clamp = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const dw = dialogEl?.offsetWidth ?? 360;
      const dh = dialogEl?.offsetHeight ?? 300;
      posX = Math.max(0, Math.min(W - dw, posX));
      posY = Math.max(0, Math.min(H - dh, posY));
      uiStore.setPosition(kind, posX, posY);
    };
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  });

  // Esc key closes.
  function onKey(e: KeyboardEvent) {
    if (open && e.key === 'Escape') {
      onClose();
      e.stopPropagation();
    }
  }

  // Drag state.
  let dragging = $state(false);
  let dragOrigin = { mx: 0, my: 0, px: 0, py: 0 };

  function onHeaderPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    dragging = true;
    dragOrigin = { mx: e.clientX, my: e.clientY, px: posX, py: posY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    const rawX = dragOrigin.px + (e.clientX - dragOrigin.mx);
    const rawY = dragOrigin.py + (e.clientY - dragOrigin.my);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dw = dialogEl?.offsetWidth ?? 360;
    const dh = dialogEl?.offsetHeight ?? 300;
    posX = Math.max(0, Math.min(W - dw, rawX));
    posY = Math.max(0, Math.min(H - dh, rawY));
  }

  function onPointerUp() {
    if (dragging) {
      dragging = false;
      uiStore.setPosition(kind, posX, posY);
    }
  }
</script>

<svelte:window onkeydown={onKey} onpointermove={onPointerMove} onpointerup={onPointerUp} />

{#if open && initialized}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="floating-dialog"
    class:dragging
    style="left: {posX}px; top: {posY}px;"
    bind:this={dialogEl}
    role="dialog"
    aria-modal="false"
    aria-label={title}
  >
    <div
      class="dialog-header"
      onpointerdown={onHeaderPointerDown}
      role="banner"
    >
      <span class="dialog-title">{title}</span>
      <button class="close-btn" onclick={onClose} title="Close (Esc)" aria-label="Close">×</button>
    </div>
    <div class="dialog-body">
      <slot />
    </div>
  </div>
{/if}

<style>
  .floating-dialog {
    position: fixed;
    z-index: 200;
    background: white;
    color: #222;
    border-radius: 6px;
    box-shadow: 0 4px 24px rgba(0, 0, 0, 0.18);
    width: 360px;
    max-height: calc(100vh - 80px);
    display: flex;
    flex-direction: column;
    font-size: 0.9rem;
    line-height: 1.4;
    /* No pointer-events: block so canvas behind is still clickable when dialog is open */
    pointer-events: auto;
  }
  .dragging { user-select: none; }
  .dialog-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0.75rem;
    background: #f4f4f4;
    border-bottom: 1px solid #ddd;
    border-radius: 6px 6px 0 0;
    cursor: grab;
    flex-shrink: 0;
  }
  .dragging .dialog-header { cursor: grabbing; }
  .dialog-title {
    font-weight: 600;
    font-size: 0.85rem;
    color: #333;
    user-select: none;
  }
  .close-btn {
    border: none;
    background: none;
    font-size: 1.3rem;
    cursor: pointer;
    color: #888;
    padding: 0 0.25rem;
    line-height: 1;
  }
  .close-btn:hover { color: #222; }
  .dialog-body {
    overflow-y: auto;
    padding: 0.75rem 1rem;
    flex: 1;
  }
</style>
```

- [ ] **Manual verification:** No automated test (drag interaction is UI-only). After implementing T4, open a toolpath dialog and verify:
  1. Dialog appears in the top-right of the viewer pane.
  2. Drag the header: dialog follows cursor, stays inside viewport, does not snap back.
  3. Open a second dialog (e.g., piece dialog): first dialog closes.
  4. Press Esc: dialog closes.
  5. Reopen same dialog: appears at the position it was last dragged to.
  6. Resize the browser window: dialog is clamped back inside the viewport.

- [ ] **Commit:**
```
git add src/stores/ui.svelte.ts src/components/FloatingDialog.svelte && \
git commit -m "feat(ui-store): floating dialog store + draggable FloatingDialog component"
```

---

## T4 — Dialog extraction + sidebar slim-down

**Files:**
- Create: `src/components/ToolpathDialog.svelte`
- Create: `src/components/PieceDialog.svelte`
- Create: `src/components/PieceCard.svelte`
- Modify: `src/components/ToolpathList.svelte` (slim to rows + pass child rows)
- Modify: `src/App.svelte` (replace PieceSetup with PieceCard; import new dialogs; add dblclick-to-open handler)
- Create: `tests/pass-rows.test.ts`
- Modify: `src/components/Toolbar.svelte` (add ? to far right via CSS reorder)

### Background

Pass child rows are display-only derived labels. Extract the derivation as a pure exported function `passRowLabels(cutType, passes): string[]` so it can be unit-tested.

Label rules (from spec):
- pocket with passes ≥ 2: `['1 · rough', '2 · finish', '3 · finish', ...]`
- pocket with 1 pass: `['1 · cut']`
- open_contour or non_collar_contour, any passes: `['1 · cut', '2 · cut', ...]`

### Steps

- [ ] **Write failing test** for pass row labels in `tests/pass-rows.test.ts`:

```typescript
// tests/pass-rows.test.ts
import { describe, it, expect } from 'vitest';
import { passRowLabels } from '../src/components/ToolpathList.svelte';
// Note: vitest can import named exports from .svelte files when configured.
// If not available, move passRowLabels to src/lib/pass-rows.ts and import from there.

describe('passRowLabels', () => {
  it('pocket 1 pass → [1 · cut]', () => {
    expect(passRowLabels('pocketing', 1)).toEqual(['1 · cut']);
  });
  it('pocket 2 passes → [1 · rough, 2 · finish]', () => {
    expect(passRowLabels('pocketing', 2)).toEqual(['1 · rough', '2 · finish']);
  });
  it('pocket 3 passes → [1 · rough, 2 · finish, 3 · finish]', () => {
    expect(passRowLabels('pocketing', 3)).toEqual(['1 · rough', '2 · finish', '3 · finish']);
  });
  it('open_contour 2 passes → [1 · cut, 2 · cut]', () => {
    expect(passRowLabels('open_contour', 2)).toEqual(['1 · cut', '2 · cut']);
  });
  it('non_collar_contour 1 pass → [1 · cut]', () => {
    expect(passRowLabels('non_collar_contour', 1)).toEqual(['1 · cut']);
  });
  it('pocket 0 passes → [] (degenerate)', () => {
    expect(passRowLabels('pocketing', 0)).toEqual([]);
  });
});
```

> **Note on vitest + .svelte exports:** If `import { passRowLabels } from '*.svelte'` fails (Svelte preprocessor issue in vitest), extract the function to `src/lib/pass-rows.ts` and import from there. The plan step below creates it in `pass-rows.ts` to be safe.

- [ ] **Create `src/lib/pass-rows.ts`** (pure, testable):

```typescript
// src/lib/pass-rows.ts
import type { CutSetup } from '../sbl/types';

/**
 * Derive display labels for pass child rows.
 *
 * Rules:
 *   - pocket, passes >= 2: '1 · rough', '2 · finish', '3 · finish', ...
 *   - pocket, 1 pass (or any other type, any passes): '1 · cut', '2 · cut', ...
 */
export function passRowLabels(
  cutType: CutSetup['cutType'],
  passes: number,
): string[] {
  const n = Math.max(0, Math.floor(passes));
  if (n === 0) return [];
  if (cutType === 'pocketing' && n >= 2) {
    return Array.from({ length: n }, (_, i) =>
      i === 0 ? `${i + 1} · rough` : `${i + 1} · finish`,
    );
  }
  return Array.from({ length: n }, (_, i) => `${i + 1} · cut`);
}
```

- [ ] **Update test import in `tests/pass-rows.test.ts`** to use `../src/lib/pass-rows`:

```typescript
import { passRowLabels } from '../src/lib/pass-rows';
```

- [ ] **Run tests:**
```
npx vitest run tests/pass-rows.test.ts
```
Expected: all passing.

- [ ] **Create `src/components/ToolpathDialog.svelte`** — contains the four settings sections verbatim from ToolpathList.svelte lines 138–334, with live-apply and the "reset to auto" start hole link:

```svelte
<!--
  ToolpathDialog.svelte
  Floating settings dialog for one toolpath. Wraps FloatingDialog.
  All edits are live-applied via store mutation (no OK/Cancel).
-->
<script lang="ts">
  import FloatingDialog from './FloatingDialog.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { uiStore } from '../stores/ui.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { autoPiercePoint } from '../chain/pierce';
  import { resolvedWalkOrientation } from '../chain/orientation';

  const store = toolpathsStore;
  const PRESET_NAMES = Object.keys(QUALITY_PRESETS);

  let open = $derived(uiStore.open === 'toolpath');
  let t = $derived(
    uiStore.toolpathId
      ? store.toolpaths.find((x) => x.id === uiStore.toolpathId) ?? null
      : null,
  );

  /** The auto pierce position for the current toolpath (used in 'reset to auto' hint). */
  let autoPierceDisplay = $derived.by(() => {
    if (!t) return null;
    const resolved = store.resolveFull(t);
    if (resolved.kind === 'invalid') return null;
    const ccw = resolved.kind === 'closed'
      ? (resolvedWalkOrientation(resolved)?.ccw ?? true)
      : true;
    const ap = autoPiercePoint(resolved, t.cut, ccw);
    return ap;
  });
</script>

<FloatingDialog
  kind="toolpath"
  title={t ? (t.name || 'Toolpath') + ' — settings' : 'Toolpath settings'}
  open={open && t !== null}
  onClose={() => uiStore.close()}
>
  {#if t}
    <!-- CUT -->
    <section class="group">
      <h4>Cut</h4>
      <div class="row">
        <label class="field" title="Open contour = leaves wire in air at both ends. Pocket = closed loop, slug inside is the discard. Non-collar = closed loop, the contour encloses the kept part (wire automatically offset to the punch side).">
          <span class="lbl">cut</span>
          <select bind:value={t.cut.cutType}>
            <option value="open_contour">open contour</option>
            <option value="pocketing">pocket</option>
            <option value="non_collar_contour">non-collar contour</option>
          </select>
        </label>
        {#if t.cut.cutType !== 'non_collar_contour'}
          <label class="field" title="Wire-diameter compensation.">
            <span class="lbl">compensation</span>
            <select bind:value={t.cut.comp}>
              {#if t.cut.comp === 'none'}
                <option value="none" disabled>(legacy) none — not supported</option>
              {/if}
              <option value="punch">punch (intent)</option>
              <option value="die">die (intent)</option>
              <option value="left">left (explicit)</option>
              <option value="right">right (explicit)</option>
            </select>
          </label>
        {:else}
          <label class="field" title="Non-collar contours always emit c_punch.">
            <span class="lbl">punch/die</span>
            <span class="fixed-value">c_punch (auto)</span>
          </label>
        {/if}
      </div>
      <div class="row">
        <label class="field narrow" title="Slug-retention tab length in mm (ID_SEPCUT). 0 = no tab.">
          <span class="lbl">tab (sepCut)</span>
          <span class="with-unit">
            <input type="number" step="0.1" min="0" bind:value={t.cut.sepCut} />
            <span class="unit">mm</span>
          </span>
        </label>
        <label class="field narrow" title="Number of cut passes (1-4). First pass = rough, later = finish for pockets.">
          <span class="lbl">passes</span>
          <input type="number" step="1" min="1" max="4" bind:value={t.cut.passes} />
        </label>
      </div>
    </section>

    <!-- START HOLE -->
    <section class="group">
      <h4>
        Start hole
        {#if t.cut.cutType === 'open_contour'}
          <span class="optional-tag">optional for open contours</span>
        {:else}
          <span class="required-tag">required for pockets</span>
        {/if}
        {#if t.piercePoint}
          <button
            class="link-reset"
            onclick={() => store.setPiercePoint(t!.id, null)}
            title="Reset to auto-placed position based on lead-in settings."
          >reset to auto</button>
        {/if}
      </h4>
      {#if !t.piercePoint && autoPierceDisplay}
        <p class="hint-line">
          auto: ({autoPierceDisplay.x.toFixed(3)}, {autoPierceDisplay.y.toFixed(3)}) — drag pierce circle or type below to override
        </p>
      {/if}
      <div class="row">
        <label class="field narrow" title="Drilled diameter of the starter hole (mm).">
          <span class="lbl">diameter</span>
          <span class="with-unit">
            <input type="number" step="0.1" min="0.1" bind:value={t.cut.pierceDiameter} />
            <span class="unit">mm</span>
          </span>
        </label>
      </div>
      <div class="row">
        <label class="field" title="Start-hole X (mm). Blank = auto from lead-in.">
          <span class="lbl">X</span>
          <input
            type="number" step="0.001"
            value={t.piercePoint?.x ?? ''}
            onchange={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              if (raw === '') { store.setPiercePoint(t!.id, null); return; }
              const x = Number(raw);
              const y = t!.piercePoint?.y ?? 0;
              if (Number.isFinite(x)) store.setPiercePoint(t!.id, { x, y });
            }}
          />
        </label>
        <label class="field" title="Start-hole Y (mm). Blank = auto from lead-in.">
          <span class="lbl">Y</span>
          <input
            type="number" step="0.001"
            value={t.piercePoint?.y ?? ''}
            onchange={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              if (raw === '') { store.setPiercePoint(t!.id, null); return; }
              const y = Number(raw);
              const x = t!.piercePoint?.x ?? 0;
              if (Number.isFinite(y)) store.setPiercePoint(t!.id, { x, y });
            }}
          />
        </label>
      </div>
    </section>

    <!-- LEAD-IN / LEAD-OUT -->
    <section class="group">
      <h4>Lead-in / lead-out</h4>
      <div class="row">
        <label class="field" title="Shape the controller draws between pierce and contour.">
          <span class="lbl">entry mode</span>
          <select bind:value={t.cut.entry.mode}>
            <option value="perpendicular">perpendicular</option>
            <option value="tangent">tangent</option>
            <option value="library">library (operator-defined)</option>
          </select>
        </label>
        <label class="field narrow" title="ID_COMMPOINTENTRY — overshoot length in mm past contour entry.">
          <span class="lbl">entry length</span>
          <span class="with-unit">
            <input type="number" step="0.1" min="0" bind:value={t.cut.entry.leadLength} />
            <span class="unit">mm</span>
          </span>
        </label>
      </div>
      <div class="row">
        <label class="field" title="Lead-out shape on exit from the contour.">
          <span class="lbl">exit mode</span>
          <select bind:value={t.cut.exit.mode}>
            <option value="perpendicular">perpendicular</option>
            <option value="tangent">tangent</option>
            <option value="library">library (operator-defined)</option>
          </select>
        </label>
        <label class="field narrow" title="ID_COMMPOINTEXIT — overshoot length in mm past contour exit.">
          <span class="lbl">exit length</span>
          <span class="with-unit">
            <input type="number" step="0.1" min="0" bind:value={t.cut.exit.leadLength} />
            <span class="unit">mm</span>
          </span>
        </label>
      </div>
    </section>

    <!-- SURFACE QUALITY -->
    <section class="group">
      <h4>Surface quality</h4>
      <label class="field" title="Surface-quality preset.">
        <span class="lbl">preset</span>
        <select
          value={PRESET_NAMES.includes(t.cut.quality.name) ? t.cut.quality.name : ''}
          onchange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            if (v && t) {
              t.cut.quality.name = v;
              t.cut.quality.params = { ...QUALITY_PRESETS[v] };
            }
          }}
        >
          {#if !PRESET_NAMES.includes(t.cut.quality.name)}
            <option value="" disabled>(custom: {t.cut.quality.name})</option>
          {/if}
          {#each PRESET_NAMES as n (n)}
            <option value={n}>{n}</option>
          {/each}
        </select>
      </label>
      <div class="row">
        <label class="field" title="Surface roughness target Ra (μm).">
          <span class="lbl">roughness</span>
          <span class="with-unit">
            <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.roughness} />
            <span class="unit">μm</span>
          </span>
        </label>
        <label class="field" title="Machining allowance (μm).">
          <span class="lbl">allowance</span>
          <span class="with-unit">
            <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.allowance} />
            <span class="unit">μm</span>
          </span>
        </label>
      </div>
      <div class="row">
        <label class="field narrow" title="Cut-sequencing parameter.">
          <span class="lbl">sequencing</span>
          <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.sequencing} />
        </label>
      </div>
      <div class="flags">
        <label class="flag"><input type="checkbox" bind:checked={t.cut.quality.params.flagA} />flag A</label>
        <label class="flag"><input type="checkbox" bind:checked={t.cut.quality.params.flagB} />flag B</label>
        <label class="flag"><input type="checkbox" bind:checked={t.cut.quality.params.flagC} />flag C</label>
      </div>
    </section>
  {/if}
</FloatingDialog>

<style>
  .group { margin-bottom: 0.75rem; }
  .group h4 {
    font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.06em;
    color: #888; font-weight: 600; margin: 0 0 0.35rem;
    display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap;
  }
  .optional-tag, .required-tag {
    text-transform: none; letter-spacing: 0; font-weight: 400;
    font-size: 0.65rem; padding: 0 0.35rem; border-radius: 8px;
  }
  .optional-tag { color: #888; background: #f0f0f0; }
  .required-tag { color: #b85510; background: #fff3e8; }
  .row { display: flex; gap: 0.5rem; align-items: flex-end; margin-bottom: 0.35rem; }
  .field { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; }
  .field.narrow { flex: 0 0 8rem; max-width: 8rem; }
  .lbl { font-size: 0.7rem; color: #666; }
  .field input, .field select { font-size: 0.85rem; padding: 0.2rem 0.35rem; width: 100%; min-width: 0; box-sizing: border-box; }
  .with-unit { display: flex; align-items: center; gap: 0.25rem; }
  .with-unit input { flex: 1; }
  .unit { font-size: 0.75rem; color: #888; }
  .fixed-value { font-size: 0.85rem; padding: 0.2rem 0.35rem; background: #f4f4f4; border: 1px solid #ddd; border-radius: 3px; color: #555; font-style: italic; }
  .flags { display: flex; gap: 1rem; margin-top: 0.4rem; }
  .flag { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.8rem; color: #333; cursor: pointer; }
  .hint-line { font-size: 0.7rem; color: #999; margin: 0 0 0.4rem; font-style: italic; }
  .link-reset { background: none; border: none; padding: 0; color: #b85510; font-size: 0.7rem; text-transform: none; letter-spacing: 0; cursor: pointer; font-weight: 500; text-decoration: underline; }
  .link-reset:hover { color: #8b3d0a; }
</style>
```

- [ ] **Create `src/components/PieceDialog.svelte`** — wraps the PieceSetup fields from `PieceSetup.svelte` in a FloatingDialog:

```svelte
<!--
  PieceDialog.svelte
  Floating piece-setup dialog. All fields mirror PieceSetup.svelte exactly.
-->
<script lang="ts">
  import FloatingDialog from './FloatingDialog.svelte';
  import { uiStore } from '../stores/ui.svelte';
  import { pieceStore } from '../stores/piece.svelte';
  import { PROFILES } from '../gcode/profile';

  const PROFILE_ENTRIES = Object.values(PROFILES);
  const MATERIALS: { code: string; label: string; alt?: string }[] = [
    { code: '0001', label: 'Cold die steel (X155CrVMo121)', alt: 'Kaltarb.st. X155CrVMo121' },
    { code: '0011', label: 'Copper (electrolytic)' },
    { code: '0021', label: 'Graphite (<10)' },
    { code: '0031', label: 'Tungsten carbide 85 WC/15Co' },
    { code: '0041', label: 'Aluminium' },
    { code: '0051', label: 'Brass' },
    { code: '0061', label: 'Sialon' },
    { code: '0071', label: 'PKD' },
  ];
  const WIRE_TYPES = ['Cobra Cut A','Cobra Cut D','Berco Cut','Cobra Cut S','Tungsten','Molybden','CCW','SP Wire'];

  let open = $derived(uiStore.open === 'piece');
  let p = $derived(pieceStore.setup);

  function parseThread(s: string): { type: string; diameter: number } {
    const m = s.match(/^(.*?)\s+(\d+(?:\.\d+)?)\s*$/);
    if (m) return { type: m[1].trim(), diameter: parseFloat(m[2]) };
    return { type: s.trim(), diameter: 0.25 };
  }
  let parsed = $derived(parseThread(p.thread));
  let wireType = $derived(parsed.type);
  let wireDiameter = $derived(parsed.diameter);
  function setWireType(t: string) { p.thread = `${t} ${wireDiameter}`; }
  function setWireDiameter(d: number) { if (!Number.isFinite(d) || d <= 0) return; p.thread = `${wireType} ${d}`; }
</script>

<FloatingDialog kind="piece" title="Piece setup" open={open} onClose={() => uiStore.close()}>
  {#if PROFILE_ENTRIES.length > 1}
    <div class="row">
      <label class="col-2">
        post-processor
        <select bind:value={p.profile}>
          {#each PROFILE_ENTRIES as profile (profile.id)}
            <option value={profile.id} title={profile.description}>{profile.name}</option>
          {/each}
        </select>
      </label>
    </div>
  {/if}
  <div class="row">
    <label class="col-2">name <input type="text" bind:value={p.partName} maxlength="20" /></label>
    <label>height (mm) <input type="number" step="0.1" min="0" bind:value={p.height} /></label>
  </div>
  <div class="row">
    <label class="col-2">
      material
      <select bind:value={p.material}>
        {#each MATERIALS as m (m.code)}
          <option value={m.code} title={m.alt ?? ''}>{m.code} — {m.label}</option>
        {/each}
      </select>
    </label>
  </div>
  <div class="row">
    <label>
      wire
      <select value={WIRE_TYPES.includes(wireType) ? wireType : ''} onchange={(e) => setWireType((e.currentTarget as HTMLSelectElement).value)}>
        {#if !WIRE_TYPES.includes(wireType)}<option value="" disabled>(custom: {wireType})</option>{/if}
        {#each WIRE_TYPES as w (w)}<option value={w}>{w}</option>{/each}
      </select>
    </label>
    <label>⌀ (mm) <input type="number" step="0.01" min="0.01" max="1" value={wireDiameter} onchange={(e) => setWireDiameter(Number((e.currentTarget as HTMLInputElement).value))} /></label>
  </div>
  <div class="row">
    <label>pos X <input type="number" step="0.1" bind:value={p.posX} /></label>
    <label>pos Y <input type="number" step="0.1" bind:value={p.posY} /></label>
  </div>
  <div class="row">
    <label title="Upper-guide clearance DURING a cut (ID_VALSECP). Typical 2–3 mm.">safe Z (mm) <input type="number" step="0.1" min="0" bind:value={p.safeZ} /></label>
    <label title="Upper-guide retract Z BETWEEN cuts (ID_VALRETP). Must clear fixtures.">retract Z (mm) <input type="number" step="0.5" min="0" bind:value={p.retractZ} /></label>
  </div>
</FloatingDialog>

<style>
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-bottom: 0.4rem; }
  .col-2 { grid-column: span 2; }
  label { display: flex; flex-direction: column; font-size: 0.75rem; color: #666; gap: 0.15rem; min-width: 0; }
  input, select { font-size: 0.85rem; padding: 0.2rem 0.3rem; width: 100%; min-width: 0; box-sizing: border-box; }
</style>
```

- [ ] **Create `src/components/PieceCard.svelte`** — compact one-line summary:

```svelte
<!--
  PieceCard.svelte
  Compact summary line for piece setup. Click → open PieceDialog.
-->
<script lang="ts">
  import { pieceStore } from '../stores/piece.svelte';
  import { uiStore } from '../stores/ui.svelte';
  let p = $derived(pieceStore.setup);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="piece-card" onclick={() => uiStore.openPiece()} title="Click to edit piece setup">
  <span class="label">Piece</span>
  <span class="summary">
    {p.partName || '(no name)'}
    {#if p.material}&nbsp;· {p.material}{/if}
    {#if p.thread}&nbsp;· {p.thread}{/if}
    {#if p.height}&nbsp;· {p.height} mm{/if}
  </span>
  <button class="edit-btn" title="Edit piece setup">✎</button>
</div>

<style>
  .piece-card {
    display: flex; align-items: center; gap: 0.5rem;
    padding: 0.4rem 1rem;
    border-bottom: 1px solid #ddd;
    cursor: pointer;
    background: white;
    font-size: 0.8rem;
  }
  .piece-card:hover { background: #f5f5ff; }
  .label { font-weight: 600; color: #444; flex-shrink: 0; }
  .summary { color: #666; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .edit-btn { background: none; border: none; color: #888; cursor: pointer; font-size: 0.9rem; padding: 0 0.2rem; flex-shrink: 0; }
  .edit-btn:hover { color: #4a6fcc; }
</style>
```

- [ ] **Slim `src/components/ToolpathList.svelte`** — remove the `{#if isExpanded(t.id)}` block entirely (lines 137–334); add ✎ button, pass child rows, import `passRowLabels`; wire single-click to activate, dblclick / ✎ to open dialog:

Replace the content of ToolpathList.svelte with the slimmed version. Key diff regions (show only changed regions):

Remove expanded state, `toggleExpanded`, `isExpanded`, and the auto-expand `$effect` (lines 14–35). Remove `{#if isExpanded(t.id)}...{/if}` block (lines 137–334).

In the `<head>` grid, replace the chevron button with a ✎ button:
```svelte
<!-- Before (line 75–77): -->
          <button
            class="chevron"
            title={isExpanded(t.id) ? 'Collapse' : 'Expand'}
            aria-label={isExpanded(t.id) ? 'Collapse' : 'Expand'}
            onclick={(e) => { e.stopPropagation(); toggleExpanded(t.id); }}
          >{isExpanded(t.id) ? '▾' : '▸'}</button>

<!-- After: -->
          <button
            class="edit-btn"
            title="Edit settings"
            aria-label="Edit toolpath settings"
            onclick={(e) => { e.stopPropagation(); uiStore.openToolpath(t.id); }}
          >✎</button>
```

Add `passRowLabels` import and pass child rows after the status-row `</div>`:
```svelte
        <!-- Pass child rows -->
        {#each passRowLabels(t.cut.cutType, t.cut.passes) as label, pi (pi)}
          <div
            class="pass-row"
            onclick={() => store.activeId = t.id}
          >
            <span class="pass-index">{label}</span>
          </div>
        {/each}
```

Add double-click to the card `<li>`:
```svelte
<!-- Before: -->
      <li class="card" class:active={store.activeId === t.id} style="--card-color: {t.color}">

<!-- After: -->
      <li
        class="card"
        class:active={store.activeId === t.id}
        style="--card-color: {t.color}"
        onclick={() => store.activeId = t.id}
        ondblclick={() => { store.activeId = t.id; uiStore.openToolpath(t.id); }}
      >
```

Add to `<script>` imports:
```svelte
  import { uiStore } from '../stores/ui.svelte';
  import { passRowLabels } from '../lib/pass-rows';
```

Add pass-row CSS in `<style>`:
```css
  .pass-row {
    display: flex; align-items: center; gap: 0.5rem;
    padding: 0.15rem 0.4rem 0.15rem 2.2rem;
    font-size: 0.72rem; color: #888;
    cursor: pointer;
  }
  .pass-row:hover { background: rgba(0,0,0,0.03); color: #444; }
  .pass-index { font-variant-numeric: tabular-nums; }
  .edit-btn {
    background: none; border: none; padding: 0 0.2rem;
    color: #888; font-size: 0.85rem; cursor: pointer; line-height: 1;
  }
  .edit-btn:hover { color: #4a6fcc; }
```

- [ ] **Update `src/App.svelte`** to replace `<PieceSetup />` with `<PieceCard />` and mount the floating dialogs. Replace in the `<div class="sidebar">` block:

```svelte
<!-- Before: -->
      <PieceSetup />

<!-- After: -->
      <PieceCard />
```

Add imports:
```typescript
  import PieceCard from './components/PieceCard.svelte';
  import ToolpathDialog from './components/ToolpathDialog.svelte';
  import PieceDialog from './components/PieceDialog.svelte';
  import { uiStore } from './stores/ui.svelte';
```

Remove `import PieceSetup from './components/PieceSetup.svelte';`.

Add double-click-to-open-dialog in `onEntityClick` (lines ~248–252). In `onEntityClick`, after `toolpathsStore.activeId = existing.id;` when clicking an already-assigned entity, we do NOT auto-open the dialog (single click = activate only). Double-click on the entity opens the dialog. Add a new handler passed to Viewer:

In `App.svelte` script section, add:
```typescript
  function onEntityDblClick(entityId: string) {
    const existing = toolpathsStore.toolpaths.find((t) => t.entityIds.includes(entityId));
    if (existing) {
      toolpathsStore.activeId = existing.id;
      uiStore.openToolpath(existing.id);
    }
  }
```

Pass to Viewer as `onEntityDblClick={onEntityDblClick}` and add corresponding prop + handler in Viewer.svelte (add `ondblclick` to entity elements).

Mount dialogs in the template, inside `.viewer-pane` (outside `#if documentStore.doc`, so they survive document unload gracefully):
```svelte
      <ToolpathDialog />
      <PieceDialog />
```

- [ ] **Add `ondblclick` to entity elements in `Viewer.svelte`**. Each entity SVG element currently has an `onclick` event. Add `ondblclick`:

For LINE (line ~392):
```svelte
ondblclick={(evt: MouseEvent) => onEntityDblClick?.(e.id)}
```
Do the same for ARC (`path` at ~399), CIRCLE (~406), and the else polyline path (~413).

Add to Viewer props:
```typescript
    onEntityDblClick?: (entityId: string) => void;
```

- [ ] **Run tests:**
```
npx vitest run tests/pass-rows.test.ts
```
Expected: all passing.

- [ ] **Full regression:**
```
npx vitest run
```
Expected: 380+ tests pass (no component-level tests for this task; behavior verified manually).

- [ ] **Manual verification:**
  1. Load a DXF. Sidebar shows PieceCard summary line; clicking it opens piece floating dialog.
  2. Piece floating dialog: all fields editable live; changes visible immediately in sidebar if PieceCard is visible.
  3. Toolpath list shows only rows (no expanded section). Pass child rows appear under each toolpath.
  4. Single-click toolpath row → activates (radio becomes checked); no dialog opens.
  5. Double-click toolpath row → activates + opens toolpath dialog.
  6. Click ✎ button on a toolpath → opens toolpath dialog for that toolpath.
  7. Double-click an entity on canvas → opens dialog for its toolpath.
  8. Opening toolpath dialog closes piece dialog (and vice versa).

- [ ] **Commit:**
```
git add src/lib/pass-rows.ts src/components/ToolpathDialog.svelte src/components/PieceDialog.svelte src/components/PieceCard.svelte src/components/ToolpathList.svelte src/components/Viewer.svelte src/App.svelte src/stores/ui.svelte.ts tests/pass-rows.test.ts && \
git commit -m "feat(sidebar): floating toolpath/piece dialogs, slim toolpath list with pass child rows, PieceCard summary"
```

---

## T5 — Viewer: halo + pierce drag handle

**Files:**
- Modify: `src/components/Viewer.svelte` (halo underlay; pierce drag handle; ghost circle)
- Modify: `src/App.svelte` (pass `autoPoint` in pierce overlay; pass `activePierceSetHandler`)

### Background

**Halo:** For the active toolpath overlay, before rendering each entity's normal stroke, render a halo element with the same path data, stroke-width 10 (screen-space, i.e., `stroke-width="10"` in SVG screen units — not scaled), opacity 0.2, stroke-linecap round, same color. The halo must be rendered in a separate SVG pass before the normal entity strokes so normal strokes sit on top.

Implementation: Add a `{#each}` loop over the active toolpath's entity IDs, rendering the halo elements before the main entity `{#each}`. Derive the active toolpath's entity IDs from props (pass a new prop `activeEntityIds?: string[]`).

**Pierce drag handle:** The pierce circle for the active toolpath becomes a drag handle. Drag lifecycle:
1. `onpointerdown` on the pierce circle SVG element → start pierce drag (store offset from world origin to pierce point).
2. `onpointermove` → update drag world position; if within 8 screen-px of `autoPoint`, set `snapping = true`.
3. `onpointerup` → if snapping: call `onPierceSet(null)` (auto); else call `onPierceSet({x, y})`.

Pass a new prop `onPierceSet?: (p: Point | null) => void` to Viewer (replaces the old background cmd+click `onPiercePick` for the active toolpath drag). App.svelte wires this to `toolpathsStore.setPiercePoint(activeId, p)`.

**Ghost circle:** When `pierce.autoPoint` is non-null (manual pierce is active), render a second faint circle at `autoPoint` position with `stroke-dasharray="3 2"` and `opacity="0.35"`.

### Steps

- [ ] **Add halo rendering in `Viewer.svelte`** — before the entity `{#each}` block at line ~383, insert:

```svelte
  <!-- Halo underlay for active-toolpath entities.
       Rendered before normal strokes so halos sit under all entity paths.
       stroke-width is in screen pixels (not scaled). -->
  {#if activeEntityIds && activeHaloColor}
    {#each doc.entities.filter(e => activeEntityIds!.includes(e.id) && layersStore.isVisible(e.layer)) as e (e.id + '-halo')}
      {#if e.type === 'LINE'}
        <line
          x1={tx(e.start.x)} y1={ty(e.start.y)}
          x2={tx(e.end.x)}   y2={ty(e.end.y)}
          stroke={activeHaloColor} stroke-width="10" opacity="0.2"
          stroke-linecap="round" pointer-events="none"
        />
      {:else if e.type === 'ARC'}
        <path d={arcPath(e)} stroke={activeHaloColor} stroke-width="10" fill="none"
              opacity="0.2" stroke-linecap="round" pointer-events="none" />
      {:else if e.type === 'CIRCLE'}
        <circle cx={tx(e.center.x)} cy={ty(e.center.y)} r={scale * e.radius}
                stroke={activeHaloColor} stroke-width="10" fill="none"
                opacity="0.2" stroke-linecap="round" pointer-events="none" />
      {:else}
        <path d={polylinePath(e)} stroke={activeHaloColor} stroke-width="10" fill="none"
              opacity="0.2" stroke-linecap="round" pointer-events="none" />
      {/if}
    {/each}
  {/if}
```

Add new props to Viewer:
```typescript
    activeEntityIds?: string[];
    activeHaloColor?: string;
    onPierceSet?: (p: Point | null) => void;
```

- [ ] **Modify pierce circle rendering in `Viewer.svelte`** (lines ~583–603) to add drag handle behavior and ghost circle. Replace the `{#if overlay.pierce}` block with:

```svelte
    {#if overlay.pierce}
      {@const isActive = overlay.toolpathId === activeToolpathId}
      {@const px = tx(overlay.pierce.point.x)}
      {@const py = ty(overlay.pierce.point.y)}
      {@const pr = Math.max(3, scale * overlay.pierce.diameter / 2)}
      <!-- Ghost circle at auto position when pierce is manually overridden -->
      {#if overlay.pierce.autoPoint && isActive}
        {@const gx = tx(overlay.pierce.autoPoint.x)}
        {@const gy = ty(overlay.pierce.autoPoint.y)}
        <circle cx={gx} cy={gy} r={pr}
                fill="none" stroke={overlay.color}
                stroke-width="1.5" stroke-dasharray="3 2" opacity="0.35"
                pointer-events="none" />
        <line x1={gx - pr - 3} y1={gy} x2={gx + pr + 3} y2={gy}
              stroke={overlay.color} stroke-width="0.8" opacity="0.35" pointer-events="none" />
        <line x1={gx} y1={gy - pr - 3} x2={gx} y2={gy + pr + 3}
              stroke={overlay.color} stroke-width="0.8" opacity="0.35" pointer-events="none" />
      {/if}
      <!-- Pierce circle: drag handle when active toolpath, pointer-events otherwise none -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle
        cx={px} cy={py} r={pr}
        fill="none"
        stroke={overlay.color}
        stroke-width={isActive ? 2.5 : 2}
        stroke-dasharray={overlay.pierce.isOffContour ? '' : '3 2'}
        style:cursor={isActive ? 'crosshair' : 'default'}
        pointer-events={isActive ? 'auto' : 'none'}
        onpointerdown={isActive ? (e) => startPierceDrag(e, overlay) : undefined}
      />
      <line x1={px - pr - 3} y1={py} x2={px + pr + 3} y2={py}
            stroke={overlay.color} stroke-width="1" pointer-events="none" />
      <line x1={px} y1={py - pr - 3} x2={px} y2={py + pr + 3}
            stroke={overlay.color} stroke-width="1" pointer-events="none" />
    {/if}
```

Add state and handler for pierce drag in Viewer `<script>`:
```typescript
  let pierceDragging = $state(false);
  let pierceSnapActive = $state(false);
  let pierceDragOverlay: typeof overlays[number] | null = null;
  const PIERCE_SNAP_PX = 8; // screen-px snap threshold

  function startPierceDrag(e: PointerEvent, overlay: typeof overlays[number]) {
    if (e.button !== 0) return;
    pierceDragging = true;
    pierceDragOverlay = overlay;
    pierceSnapActive = false;
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    e.stopPropagation(); // don't start pan
    e.preventDefault();
  }
```

In `onPointerMove`, add pierce drag handling:
```typescript
    if (pierceDragging && pierceDragOverlay?.pierce) {
      const wp = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      // Check snap to auto position
      const auto = pierceDragOverlay.pierce.autoPoint;
      if (auto) {
        const asx = tx(auto.x);
        const asy = ty(auto.y);
        const dsx = e.clientX - rect.left - asx;
        const dsy = e.clientY - rect.top  - asy;
        pierceSnapActive = Math.hypot(dsx, dsy) <= PIERCE_SNAP_PX;
      }
      // Live preview: directly update overlay's pierce point for snappy feedback
      // (actual store update happens on pointerup)
    }
```

In `onPointerUp`, commit the pierce drag:
```typescript
    if (pierceDragging && pierceDragOverlay) {
      if (pierceSnapActive) {
        onPierceSet?.(null); // snap → auto
      } else {
        const rect = svgEl.getBoundingClientRect();
        // Use last known cursor position — store in state
        if (cursorWorld) onPierceSet?.(cursorWorld);
      }
      pierceDragging = false;
      pierceDragOverlay = null;
      pierceSnapActive = false;
    }
    dragging = false;
```

Add `activeToolpathId` prop:
```typescript
    activeToolpathId?: string | null;
```

- [ ] **Update `App.svelte`** to pass new Viewer props:

```svelte
<!-- In the Viewer element, add: -->
        activeEntityIds={toolpathsStore.active()?.entityIds}
        activeHaloColor={toolpathsStore.active()?.color}
        activeToolpathId={toolpathsStore.activeId}
        onPierceSet={(p) => {
          const active = toolpathsStore.active();
          if (active) toolpathsStore.setPiercePoint(active.id, p);
        }}
```

Also update the `ViewerOverlay` type and overlay computation in `App.svelte` to include `toolpathId` in the overlay so Viewer can identify which overlay belongs to the active toolpath (it already does via `overlay.toolpathId`). No structural change needed.

- [ ] **Manual verification:**
  1. Load a DXF, assign a toolpath. Active toolpath entities show a colored glow (halo) around their strokes.
  2. With the active toolpath, the pierce circle has a crosshair cursor.
  3. Drag the pierce circle: it follows the cursor. Releasing sets a manual pierce point (pierce circle becomes solid).
  4. Drag near the auto position (within 8 screen px): a visual indicator shows snap pending; releasing resets to auto (pierce circle becomes dashed).
  5. When manually overridden: a faint dashed ghost circle appears at the auto position.
  6. Inactive toolpaths: pierce circle is not draggable (pointer-events none).

- [ ] **Commit:**
```
git add src/components/Viewer.svelte src/App.svelte && \
git commit -m "feat(viewer): canvas halo for active toolpath; pierce circle drag handle with snap-to-auto"
```

---

## T6 — Help dialog rework + hint bar removal

**Files:**
- Modify: `src/components/HelpDialog.svelte` (full rework: left-nav + 4 pages)
- Modify: `src/App.svelte` (delete hint bar lines 500–512; add `?` key exempt from input guard; add transient snap-pending overlay)
- Modify: `src/components/Toolbar.svelte` (move `?` to far right via CSS flex-order)

### Background

Current `HelpDialog.svelte` is a single-page scrolling dialog. Replace with a left-nav (section labels) + content pages layout. The four pages: Mouse & keyboard, Workflow, Settings reference (existing `<dl>` content moved verbatim), Machine notes.

The `?` key currently opens the help dialog from Toolbar.svelte's `helpOpen` local state. Move the open trigger to a global keydown in `App.svelte` that is exempt from the "ignore shortcuts while typing" input-focus guard (the `e.target instanceof HTMLInputElement` check at line ~406). The `?` key must fire even when focus is inside an input.

Transient contextual overlay: when `snapSource` is non-null in App.svelte (user has clicked the first endpoint for alt+click snap), show a one-liner message `"click second endpoint to snap · Esc to cancel"` as a fixed overlay at the bottom of the viewer pane.

### Steps

- [ ] **Replace `src/components/HelpDialog.svelte`** entirely with the new left-nav version:

```svelte
<!--
  HelpDialog.svelte (rework)
  Left-nav + content pages layout.
  Pages: Mouse & keyboard | Workflow | Settings reference | Machine notes
-->
<script lang="ts">
  type Page = 'keyboard' | 'workflow' | 'settings' | 'machine';
  let { open = false, onClose }: { open?: boolean; onClose?: () => void } = $props();
  let page = $state<Page>('keyboard');

  function onKey(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose?.();
  }
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={onClose}>
    <div class="dialog" onclick={(e) => e.stopPropagation()}>
      <div class="nav">
        <div class="nav-header">Help</div>
        <button class="nav-item" class:active={page === 'keyboard'} onclick={() => page = 'keyboard'}>Mouse &amp; keyboard</button>
        <button class="nav-item" class:active={page === 'workflow'} onclick={() => page = 'workflow'}>Workflow</button>
        <button class="nav-item" class:active={page === 'settings'} onclick={() => page = 'settings'}>Settings reference</button>
        <button class="nav-item" class:active={page === 'machine'} onclick={() => page = 'machine'}>Machine notes</button>
        <div class="nav-spacer"></div>
        <button class="close" onclick={onClose} title="Close (Esc)">×</button>
      </div>

      <div class="content">
        {#if page === 'keyboard'}
          <h3>Mouse &amp; keyboard</h3>
          <h4>Canvas mouse</h4>
          <table>
            <tbody>
              <tr><td><kbd>click</kbd> entity</td><td>Pick up its connected chain (creates toolpath if needed)</td></tr>
              <tr><td><kbd>click</kbd> start dot</td><td>Select that toolpath</td></tr>
              <tr><td><kbd>dbl-click</kbd> entity</td><td>Open toolpath settings dialog</td></tr>
              <tr><td><kbd>shift+click</kbd></td><td>Toggle single entity in active toolpath</td></tr>
              <tr><td><kbd>alt+click</kbd> twice</td><td>Snap endpoint (first click = source, second = target)</td></tr>
              <tr><td><kbd>cmd+click</kbd> background</td><td>Set pierce hole off-contour at cursor</td></tr>
              <tr><td><kbd>right-click</kbd> entity</td><td>Delete entity from document</td></tr>
              <tr><td><kbd>drag</kbd> background</td><td>Pan view</td></tr>
              <tr><td><kbd>wheel</kbd></td><td>Zoom</td></tr>
              <tr><td><kbd>drag</kbd> pierce circle</td><td>Set manual pierce location; drag near auto position to snap back</td></tr>
            </tbody>
          </table>
          <h4>Keyboard shortcuts</h4>
          <table>
            <tbody>
              <tr><td><kbd>R</kbd></td><td>Reverse active toolpath direction</td></tr>
              <tr><td><kbd>N</kbd></td><td>New toolpath</td></tr>
              <tr><td><kbd>Del</kbd></td><td>Delete active toolpath</td></tr>
              <tr><td><kbd>Esc</kbd></td><td>Cancel snap / close dialog</td></tr>
              <tr><td><kbd>?</kbd></td><td>Open this help dialog (works even in input fields)</td></tr>
            </tbody>
          </table>

        {:else if page === 'workflow'}
          <h3>Workflow</h3>
          <ol>
            <li><strong>Open DXF</strong> — drop a <code>.dxf</code> file or use the Open DXF button.</li>
            <li><strong>Assign toolpaths</strong> — click an entity to pick up its connected chain. Each chain becomes one toolpath. Use the layer panel to hide construction geometry.</li>
            <li><strong>Settings</strong> — click a toolpath row (✎ or double-click) to open its floating settings dialog. Set cut type, compensation, passes, lead-in, and quality. Click the Piece summary bar to open piece/machine settings.</li>
            <li><strong>Start hole</strong> — for pockets and non-collar cuts, the auto pierce point is placed from the lead-in direction and entry length. Drag the circle in the viewer or type coordinates in the dialog to override. "Reset to auto" restores auto placement.</li>
            <li><strong>Export</strong> — check the export checkbox on each toolpath you want, then click Export. A zip file with the full five-file bundle is downloaded. Open <code>PARTNAME.MPF</code> on the controller.</li>
            <li><strong>Pierce sheet</strong> — included in the zip as <code>PARTNAME-pierce-holes.txt</code>. Lists every hole with X/Y/diameter. Drill these before loading the job.</li>
            <li><strong>Save / Load project</strong> — Save Project creates a self-contained <code>.agp</code> file (DXF + all settings). Load Project restores it on any machine. Auto-save to browser storage is always active.</li>
          </ol>

        {:else if page === 'settings'}
          <h3>Settings reference</h3>
          <h4>How exports work</h4>
          <p>Each export produces a complete five-file bundle:</p>
          <ul>
            <li><code>&lt;name&gt;.MPF</code> — entry point; select this in the controller's load-workpiece dialog.</li>
            <li><code>&lt;name&gt;.NCL</code> — manifest listing every file in the bundle.</li>
            <li><code>&lt;name&gt;.SBR</code> — IMPORT directives mapping logical ISO names to physical filenames.</li>
            <li><code>&lt;name&gt;.SBL</code> — JEScript that the controller runs (piece setup + WORKs + JE_ClosePiece).</li>
            <li>One <code>&lt;workname&gt;.ISO</code> per toolpath (or per pass for multi-pass).</li>
          </ul>
          <h4>Piece setup</h4>
          <dl>
            <dt>name</dt><dd>Used as the .SBL filename and job name on the controller (ID_NOMEOBJ).</dd>
            <dt>height (mm)</dt><dd>Workpiece thickness (ID_HEIGHT). Used for taper and feed-rate calculations.</dd>
            <dt>material</dt><dd>Code from the machine technology database (ID_MATERIAL). E.g. 0001 = cold-die steel, 0011 = copper.</dd>
            <dt>wire (thread)</dt><dd>Wire description e.g. "Berco Cut 0.25". The number is parsed as wire diameter (mm) for offset preview (ID_THREAD).</dd>
            <dt>pos X / pos Y</dt><dd>Workpiece position on the table relative to machine zero (ID_POSX / ID_POSY).</dd>
            <dt>safe Z (mm)</dt><dd>Upper-guide clearance DURING a cut (ID_VALSECP). Typical 2–3 mm.</dd>
            <dt>retract Z (mm)</dt><dd>Upper-guide retract Z BETWEEN cuts (ID_VALRETP). Must clear the tallest fixture obstacle.</dd>
          </dl>
          <h4>Toolpath cut setup</h4>
          <dl>
            <dt>cut</dt><dd>open contour: wire enters from outside the workpiece. pocket: wire pierces inside a closed contour (slug inside discarded). non-collar: closed contour where the enclosed region is the kept part (c_punch).</dd>
            <dt>compensation</dt><dd>punch/die = intent-based (derived from chain direction). left/right = explicit pass-through. Refer to the offset preview dashes; press R to reverse direction and flip the side.</dd>
            <dt>tab (sepCut)</dt><dd>Slug-retention tab length in mm (ID_SEPCUT). 0 disables.</dd>
            <dt>passes</dt><dd>1–4 cut passes. First pass = rough for pockets; later = finish skim.</dd>
            <dt>entry / exit length</dt><dd>Overshoot length past contour entry/exit point in mm (ID_COMMPOINTENTRY / ID_COMMPOINTEXIT).</dd>
          </dl>
          <h4>SBL constants quick reference</h4>
          <table>
            <thead><tr><th>Constant</th><th>Value</th><th>Meaning</th></tr></thead>
            <tbody>
              <tr><td><code>c_left</code></td><td>"T"</td><td>Wire on left of travel (= c_die)</td></tr>
              <tr><td><code>c_right</code></td><td>"F"</td><td>Wire on right of travel (= c_punch)</td></tr>
              <tr><td><code>c_entlib</code></td><td>"1"</td><td>Auto entry from library</td></tr>
              <tr><td><code>c_entper</code></td><td>"2"</td><td>Perpendicular entry</td></tr>
              <tr><td><code>c_enttan</code></td><td>"3"</td><td>Tangential entry</td></tr>
              <tr><td><code>c_pocketing</code></td><td>"16"</td><td>Pocketing cycle</td></tr>
              <tr><td><code>c_work</code></td><td>"4"</td><td>Start-point mode: for work</td></tr>
            </tbody>
          </table>

        {:else if page === 'machine'}
          <h3>Machine notes</h3>
          <h4>First-test checklist</h4>
          <p>Before running a full job, validate the machine setup with a single open-contour test:</p>
          <ol>
            <li>Generate a single open-contour SBL+ISO pair (one toolpath, open chain, perpendicular lead).</li>
            <li>Verify output file encoding: CRLF line endings, 8.3 uppercase filenames, no G90 block, N-numbers start at N0001.</li>
            <li>Load <code>PARTNAME.MPF</code> on the controller. Confirm the controller recognizes all logical ISO names from the SBR without error.</li>
            <li>Check G00 rapid to the pierce-hole coordinate matches what was drilled.</li>
            <li>Run in air (no workpiece) to verify the machine trajectory matches the viewer preview.</li>
          </ol>
          <h4>Bundle format notes</h4>
          <ul>
            <li><strong>MPF / NCL / SBR formats</strong> are experimental and unverified against real machine loads. The SBL + ISO are corpus-verified (47 real SBL and 256 ISO files).</li>
            <li>Multi-pass: the machine generates passes from quality parameters. Each pass is a separate WORK in the SBL referencing the same ISO or separate pass ISOs depending on the cycle.</li>
            <li>If a generated SBL doesn't load, compare it with a reference SBL in <code>reference/iso_corpus/*.SBL</code>.</li>
          </ul>
          <h4>Acknowledged unknowns</h4>
          <ul>
            <li>Detailed semantics of ID_WORKCOND (we emit "1").</li>
            <li>Whether ID_SEPCUT value is mm of remaining material or something else.</li>
            <li>Full meaning of quality-preset parameters past the first three values (flags A/B/C).</li>
          </ul>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed; inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex; align-items: center; justify-content: center;
    z-index: 100;
  }
  .dialog {
    background: white; color: #222;
    max-width: 860px; max-height: 90vh;
    width: calc(100% - 2rem);
    border-radius: 8px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
    display: flex;
    overflow: hidden;
  }
  /* Left nav */
  .nav {
    width: 160px; flex-shrink: 0;
    background: #f4f4f4;
    border-right: 1px solid #ddd;
    display: flex; flex-direction: column;
    padding: 0.5rem 0;
  }
  .nav-header {
    font-size: 0.7rem; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.08em; color: #888;
    padding: 0.5rem 1rem 0.75rem;
  }
  .nav-item {
    text-align: left; background: none; border: none;
    padding: 0.5rem 1rem; font-size: 0.85rem; color: #444;
    cursor: pointer; border-radius: 0;
  }
  .nav-item:hover { background: #ebebeb; }
  .nav-item.active { background: white; color: #4a6fcc; font-weight: 600; border-right: 2px solid #4a6fcc; }
  .nav-spacer { flex: 1; }
  .close {
    border: none; background: none; font-size: 1.5rem;
    cursor: pointer; color: #888; padding: 0.5rem 1rem;
    text-align: left; line-height: 1;
  }
  .close:hover { color: #222; }
  /* Content area */
  .content {
    flex: 1; overflow-y: auto;
    padding: 1.25rem 1.5rem;
    font-size: 0.9rem; line-height: 1.5;
  }
  h3 { margin: 0 0 0.75rem; font-size: 1.05rem; color: #222; }
  h4 { font-size: 0.85rem; margin: 1rem 0 0.4rem; color: #333; border-bottom: 1px solid #eee; padding-bottom: 0.2rem; }
  table { width: 100%; border-collapse: collapse; margin: 0.5rem 0; font-size: 0.85rem; }
  td, th { padding: 0.3rem 0.5rem; text-align: left; border-bottom: 1px solid #eee; vertical-align: top; }
  th { background: #f4f4f4; font-weight: 600; }
  kbd {
    background: #f0f0f0; border: 1px solid #ccc; border-radius: 3px;
    padding: 0.05em 0.35em; font-family: ui-monospace, monospace;
    font-size: 0.85em; white-space: nowrap;
  }
  code { background: #f0f0f0; padding: 0 4px; border-radius: 3px; font-family: ui-monospace, monospace; font-size: 0.85em; }
  dl { margin: 0; }
  dt { font-weight: 600; color: #2a4fac; margin-top: 0.6rem; }
  dd { margin: 0.15rem 0 0 0; padding-left: 1rem; }
  ul, ol { padding-left: 1.5rem; }
  li { margin: 0.2rem 0; }
</style>
```

- [ ] **Modify `src/App.svelte`** — delete hint bar and add `?` key + snap overlay:

Delete the `.hint` div (lines 500–512):
```svelte
<!-- Delete this entire block: -->
        <div class="hint">
          <strong>click</strong> entity → ...
        </div>
```

Also delete the `.hint` CSS rule in `<style>`.

In `onKey`, add `?` key handling that is NOT guarded by the input-focus check. The existing guard is at line ~406. Restructure:

```typescript
  function onKey(e: KeyboardEvent) {
    // '?' opens help regardless of input focus.
    if (e.key === '?') {
      helpOpen = true;
      e.preventDefault();
      return;
    }
    // All other shortcuts require focus outside inputs.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Escape') { snapSource = null; uiStore.close(); e.preventDefault(); }
    if (e.key === 'n' || e.key === 'N') { toolpathsStore.create(); e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') {
      const a = toolpathsStore.active();
      if (a) toolpathsStore.reverse(a.id);
      e.preventDefault();
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const a = toolpathsStore.active();
      if (a) toolpathsStore.delete(a.id);
      e.preventDefault();
    }
  }
```

Add `helpOpen` state to App.svelte (currently it lives in Toolbar.svelte):
```typescript
  let helpOpen = $state(false);
```

Pass `helpOpen` and `onHelpOpen` to `<Toolbar>`:
```svelte
<Toolbar helpOpen={helpOpen} onHelpOpen={() => helpOpen = true} onHelpClose={() => helpOpen = false} />
```

Update `Toolbar.svelte` to accept `helpOpen` as a prop and call `onHelpOpen` from the `?` button rather than managing local state:

In Toolbar.svelte, change:
```typescript
  // Before:
  let helpOpen = $state(false);
  // ...
  <button class="help" onclick={() => (helpOpen = true)} title="...">?</button>
  <HelpDialog open={helpOpen} onClose={() => (helpOpen = false)} />

  // After (remove local helpOpen, receive as prop):
  let { helpOpen = false, onHelpOpen, onHelpClose, ...otherProps }: {
    helpOpen?: boolean;
    onHelpOpen?: () => void;
    onHelpClose?: () => void;
  } = $props();
  // ...
  <button class="help" onclick={onHelpOpen} title="Help (?)">?</button>
  <HelpDialog open={helpOpen} onClose={onHelpClose} />
```

Move `?` button to far right by making it `margin-left: auto` or ensuring it appears last in the toolbar flex row. In Toolbar.svelte template, move `<button class="help"...>` to the end of the toolbar (after the message span, or use `order` CSS):
```css
  .help { margin-left: auto; }
```

Add transient snap-pending overlay in `App.svelte`. In the `.viewer-pane` `{#if documentStore.doc}` block, after the `<Viewer>` element:
```svelte
        {#if snapSource}
          <div class="snap-hint">
            click second endpoint to snap · <strong>Esc</strong> to cancel
          </div>
        {/if}
```

Add CSS:
```css
  .snap-hint {
    position: absolute; bottom: 1.5rem; left: 50%; transform: translateX(-50%);
    background: rgba(240, 184, 0, 0.92); color: #3a2a00;
    padding: 0.35rem 0.9rem; border-radius: 4px;
    font-size: 0.8rem; pointer-events: none; white-space: nowrap;
  }
  .snap-hint strong { font-weight: 700; }
```

Note: `.viewer-pane` already has `position: relative` needed for `position: absolute` children. If not, add it to the CSS.

- [ ] **Run full tests:**
```
npx vitest run
```
Expected: 380+ tests pass (no new tests in this task — UI behavior only).

- [ ] **Manual verification:**
  1. The hint bar at the bottom of the viewer pane is gone.
  2. Press `?` while the canvas has focus: help dialog opens.
  3. Press `?` while an input field has focus (e.g., inside toolpath dialog): help dialog still opens.
  4. Help dialog shows four nav sections; clicking each shows the corresponding page.
  5. Press Esc inside help dialog: dialog closes.
  6. Begin an alt+click snap (first click on an entity endpoint): the yellow transient hint "click second endpoint to snap · Esc to cancel" appears at the bottom of the viewer.
  7. Press Esc: hint disappears (snapSource cleared).
  8. The `?` button appears at the far right of the toolbar.

- [ ] **Commit:**
```
git add src/components/HelpDialog.svelte src/App.svelte src/components/Toolbar.svelte && \
git commit -m "feat(help): rework help dialog with left-nav pages; delete hint bar; transient snap overlay; ? key global"
```

---

## T7 — Finalization

**Files:**
- Modify: `README.md` (update UI section if it describes the old sidebar)
- No source code changes in this task.

### Steps

- [ ] **Run full test suite:**
```
npx vitest run
```
Expected: all tests pass (380+ baseline + new pierce and pass-rows tests). Record exact count.

- [ ] **TypeScript check:**
```
npx tsc --noEmit
```
Expected: no errors.

- [ ] **Build:**
```
npm run build
```
Expected: no errors, dist/ artifacts generated.

- [ ] **Update README** if it describes the old sidebar interaction model. Specifically, change any mention of "expand toolpath row to edit settings" to "click ✎ or double-click to open floating settings dialog". Update any mention of "hint bar" to note it has been replaced by the `?` help dialog.

- [ ] **Manual test checklist** (record results in PR description):
  - [ ] Load a pocket DXF; auto pierce placed on waste side; matches expected side from comp setting.
  - [ ] Drag pierce circle to new position; manual coordinates appear in ToolpathDialog Start hole section.
  - [ ] Drag near auto position; snap activates; release → resets to auto (ghost disappears, circle becomes dashed).
  - [ ] "reset to auto" link in ToolpathDialog → auto coords displayed.
  - [ ] Pocket with 3 passes shows child rows: "1 · rough", "2 · finish", "3 · finish".
  - [ ] Open contour with 2 passes shows "1 · cut", "2 · cut".
  - [ ] Double-click entity → opens toolpath dialog; single-click → activates only.
  - [ ] PieceCard click → opens piece dialog; all fields editable.
  - [ ] One-at-a-time: open toolpath dialog, then click PieceCard → toolpath dialog closes.
  - [ ] Help dialog `?` button and `?` key both open; nav pages all render correctly.
  - [ ] Esc closes floating dialogs and help dialog.
  - [ ] Canvas pan/zoom unaffected when floating dialog is open.
  - [ ] Halo visible on active toolpath entities; no halo on inactive toolpaths.
  - [ ] Export: auto-pierced pocket exports without error; SBL contains correct pierce coordinates.
  - [ ] Export: manual pierce point preserved in exported SBL.

- [ ] **Commit:**
```
git add README.md && \
git commit -m "docs: update README UI section for floating dialogs and help dialog"
```

---

## Spec coverage mapping

Every numbered spec requirement → task that implements it:

| Spec section | Requirement | Task |
|---|---|---|
| §1 Layout — Top bar | `?` moves to far right | T6 |
| §1 Layout — Top bar | Hint bar deleted; transient contextual overlay during snap | T6 |
| §1 Layout — Sidebar | PieceCard compact summary line; click → Piece floating dialog | T3, T4 |
| §1 Layout — Sidebar | LayerList unchanged | (no task needed) |
| §1 Layout — Sidebar | ToolpathList slimmed to execution-order rows | T4 |
| §1 Layout — Sidebar | Pass child rows (pocket rough/finish, other cut) | T4 |
| §1 Layout — Sidebar | Single click row → activate; dblclick / ✎ → open dialog | T4 |
| §1 New primitive | FloatingDialog: draggable, Esc/✕ close, clamped, default top-right | T3 |
| §1 New primitive | Position remembered per kind for session | T3 |
| §1 New primitive | Only one dialog open at a time | T3 |
| §1 New primitive | Canvas stays interactive behind dialog | T3 |
| §1 Dialog contents | ToolpathDialog: 4 sections, live-apply | T4 |
| §1 Dialog contents | PieceDialog: PieceSetup fields | T4 |
| §1 Dialog contents | Double-click entity → open toolpath dialog | T4 |
| §2 Data model | null piercePoint = auto-placed | T1, T2 |
| §2 Data model | Migration warning for projects with null piercePoints | T2 |
| §2 Data model | Export/SBL consumes resolved pierce; stp1 / G00 unchanged | T2 |
| §2 pierce.ts | wasteSideNormal (punch/die/left/right × ccw) | T1 |
| §2 pierce.ts | autoPiercePoint: perpendicular mode | T1 |
| §2 pierce.ts | autoPiercePoint: tangent (quarter-circle) mode | T1 |
| §2 pierce.ts | autoPiercePoint: library = same as perpendicular | T1 |
| §2 pierce.ts | Degenerate chain → chain start, no NaN | T1 |
| §2 Drag interaction | Pierce circle is drag handle for active toolpath | T5 |
| §2 Drag interaction | Snap within 8 screen px of auto → release sets null | T5 |
| §2 Drag interaction | Ghost circle at auto position when manual | T5 |
| §2 Drag interaction | "reset to auto" link in dialog Start hole section | T4 |
| §2 Drag interaction | Numeric X/Y fields (typing = manual) | T4 |
| §2 Drag interaction | Cmd+click background unchanged | (unchanged, already in Viewer) |
| §3 Canvas halo | Halo underlay per active-toolpath entity | T5 |
| §3 Canvas halo | stroke-width 10 screen-space, opacity 0.2, linecap round | T5 |
| §3 Canvas halo | Rendered before normal strokes | T5 |
| §4 Help dialog | Left-nav layout with 4 pages | T6 |
| §4 Help dialog | Mouse & keyboard page (all 10 hints + keyboard shortcuts) | T6 |
| §4 Help dialog | Workflow page | T6 |
| §4 Help dialog | Settings reference page (existing content) | T6 |
| §4 Help dialog | Machine notes page (README checklist essentials) | T6 |
| §4 Help dialog | Global `?` key exempt from input guard | T6 |
| §5 Testing | pierce.ts unit tests (lead modes × comp × ccw × tangency) | T1 |
| §5 Testing | Export pipeline: zero changes to existing tests | all tasks (regression) |
| §5 Testing | One new test: manual vs auto pierce resolve into SBL stp | T2 |
| §5 Testing | applyProject warning test for old projects | T2 |
| §5 Testing | Drag/snap manual test checklist | T5, T7 |
| §5 Testing | passRowLabels pure function unit test | T4 |
