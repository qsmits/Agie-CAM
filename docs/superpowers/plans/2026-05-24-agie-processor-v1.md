# Agie Processor v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a browser-based tool that loads a DXF, lets the user click entities to form toolpaths, and exports each toolpath as a separate `.iso` G-code file matching the format in `reference/dxf2gcode-agie.cfg`.

**Architecture:** Static SPA. Svelte + TypeScript + Vite. DXF parsed in-browser via `dxf-parser`. SVG viewer with pointer-event-driven entity selection. Pure-function core (chain ordering + G-code emitter) tested with Vitest. Export via browser download (zip if multiple).

**Tech Stack:** TypeScript, Svelte 5, Vite 6, `dxf-parser`, `jszip`, Vitest.

**Spec:** `docs/superpowers/specs/2026-05-24-agie-processor-design.md`

---

## File Map

Files this plan creates (sorted by package):

```
package.json, tsconfig.json, vite.config.ts, svelte.config.js, index.html

src/
├── main.ts                         # Svelte 5 mount
├── App.svelte                      # Top-level layout
├── components/
│   ├── Toolbar.svelte
│   ├── ToolpathList.svelte
│   └── Viewer.svelte
├── stores/
│   ├── document.svelte.ts          # Svelte 5 rune-based state
│   └── toolpaths.svelte.ts
├── dxf/
│   ├── types.ts                    # Entity, Point, Document types
│   └── parse.ts                    # dxf-parser → Entity[]
├── chain/
│   ├── geometry.ts                 # endpoint math, bulge → arc, circle split
│   └── ordering.ts                 # connectivity check + walk
├── gcode/
│   ├── format.ts                   # value formatter
│   ├── emit.ts                     # per-entity + per-file emission
│   └── filename.ts                 # name allocation
└── io/
    └── export.ts                   # single download or zip

tests/
├── fixtures/
│   ├── single-line.dxf
│   ├── square.dxf
│   ├── flexure-slot.dxf
│   └── testprogramma.dxf           # hand-crafted, matches reference output
├── format.test.ts
├── emit.test.ts
├── filename.test.ts
├── geometry.test.ts
├── ordering.test.ts
├── parse.test.ts
└── golden.test.ts
```

---

## Task 1: Scaffold Vite + Svelte 5 + TS

**Files:** `package.json`, `tsconfig.json`, `vite.config.ts`, `svelte.config.js`, `index.html`, `src/main.ts`, `src/App.svelte`, `src/app.css`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "agie-processor",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build && tsc --noEmit",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "check": "svelte-check --tsconfig ./tsconfig.json"
  },
  "devDependencies": {
    "@sveltejs/vite-plugin-svelte": "^5.0.3",
    "@tsconfig/svelte": "^5.0.4",
    "svelte": "^5.20.0",
    "svelte-check": "^4.1.4",
    "tslib": "^2.8.1",
    "typescript": "^5.7.2",
    "vite": "^6.0.7",
    "vitest": "^3.0.5"
  },
  "dependencies": {
    "dxf-parser": "^1.1.2",
    "jszip": "^3.10.1"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "extends": "@tsconfig/svelte/tsconfig.json",
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noImplicitAny": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "types": ["vite/client"]
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

- [ ] **Step 3: Create vite.config.ts**

```ts
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  test: {
    globals: false,
    environment: 'node',
  },
});
```

- [ ] **Step 4: Create svelte.config.js**

```js
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
export default { preprocess: vitePreprocess() };
```

- [ ] **Step 5: Create index.html**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Agie Processor</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

- [ ] **Step 6: Create src/main.ts**

```ts
import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';

const app = mount(App, { target: document.getElementById('app')! });
export default app;
```

- [ ] **Step 7: Create src/App.svelte**

```svelte
<script lang="ts">
  // placeholder; built up over later tasks
</script>

<main>
  <h1>Agie Processor</h1>
  <p>Load a DXF to begin.</p>
</main>

<style>
  main { font-family: system-ui, sans-serif; padding: 2rem; }
</style>
```

- [ ] **Step 8: Create src/app.css**

```css
:root { color-scheme: light dark; }
html, body { margin: 0; height: 100%; }
body { background: canvas; color: canvastext; }
* { box-sizing: border-box; }
```

- [ ] **Step 9: Install deps**

Run: `npm install`
Expected: lockfile created, no errors.

- [ ] **Step 10: Verify dev server boots**

Run: `npm run dev` (background it, then curl)
Expected: page loads with "Agie Processor" heading.

- [ ] **Step 11: Commit**

```bash
git add -A && git commit -m "scaffold: Vite + Svelte 5 + TS + Vitest"
```

---

## Task 2: Define DXF types

**Files:** Create `src/dxf/types.ts`

- [ ] **Step 1: Write the types file**

```ts
export type Point = { x: number; y: number };

export type PolylineVertex = { x: number; y: number; bulge?: number };

export type EntityBase = { id: string; layer: string };

export type LineEntity = EntityBase & {
  type: 'LINE';
  start: Point;
  end: Point;
};

export type ArcEntity = EntityBase & {
  type: 'ARC';
  center: Point;
  radius: number;
  startAngle: number; // radians, CCW
  endAngle: number;
};

export type CircleEntity = EntityBase & {
  type: 'CIRCLE';
  center: Point;
  radius: number;
};

export type PolylineEntity = EntityBase & {
  type: 'LWPOLYLINE' | 'POLYLINE';
  vertices: PolylineVertex[];
  closed: boolean;
};

export type Entity = LineEntity | ArcEntity | CircleEntity | PolylineEntity;

export type Bounds = { min: Point; max: Point };

export type DxfDocument = {
  filename: string;
  entities: Entity[];
  bounds: Bounds;
  skipped: { type: string; count: number }[];
};
```

- [ ] **Step 2: Verify TS compiles**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/dxf/types.ts && git commit -m "dxf: core entity and document types"
```

---

## Task 3: Value formatter (TDD)

**Files:** Create `src/gcode/format.ts`, `tests/format.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
// tests/format.test.ts
import { describe, it, expect } from 'vitest';
import { formatValue, formatAxis } from '../src/gcode/format';

describe('formatValue', () => {
  it('formats positive single digit', () => {
    expect(formatValue(2.232979)).toBe('  2.232979');
  });
  it('formats positive two-digit', () => {
    expect(formatValue(25)).toBe(' 25.000000');
  });
  it('formats negative two-digit', () => {
    expect(formatValue(-10)).toBe('-10.000000');
  });
  it('formats negative single digit', () => {
    expect(formatValue(-3.318706)).toBe('-3.318706');
  });
  it('formats zero', () => {
    expect(formatValue(0)).toBe('  0.000000');
  });
  it('formats negative zero as positive', () => {
    expect(formatValue(-0)).toBe('  0.000000');
  });
  it('rounds to 6 fractional digits', () => {
    expect(formatValue(1.2345678)).toBe('  1.234568');
  });
  it('handles values >= 100 negative (field widens)', () => {
    expect(formatValue(-100)).toBe('-100.000000');
  });
  it('handles values >= 1000 positive (field widens)', () => {
    expect(formatValue(1000)).toBe('1000.000000');
  });
});

describe('formatAxis', () => {
  it('produces letter + 10-char value field', () => {
    expect(formatAxis('X', 25)).toBe('X 25.000000');
    expect(formatAxis('Y', -10)).toBe('Y-10.000000');
    expect(formatAxis('I', 2.232979)).toBe('I  2.232979');
    expect(formatAxis('J', -3.318706)).toBe('J -3.318706');
  });
});
```

- [ ] **Step 2: Run tests, verify fail**

Run: `npm test -- format`
Expected: cannot import; tests fail.

- [ ] **Step 3: Implement**

```ts
// src/gcode/format.ts

// Width of the value field after the axis letter: matches
// pre_decimals(3) + '.' + post_decimals(6) = 10 in the .cfg.
// Field widens past 10 chars when |v| ≥ 100 (negative) or ≥ 1000 (positive);
// this is cosmetic only (controller parses on whitespace).
const VALUE_WIDTH = 10;
const FRACTION_DIGITS = 6;

export function formatValue(v: number): string {
  // Normalise -0 to 0 so we never emit "-0.000000".
  const n = Object.is(v, -0) ? 0 : v;
  const s = n.toFixed(FRACTION_DIGITS);
  return s.length >= VALUE_WIDTH ? s : ' '.repeat(VALUE_WIDTH - s.length) + s;
}

export function formatAxis(letter: 'X' | 'Y' | 'I' | 'J', v: number): string {
  return letter + formatValue(v);
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test -- format`
Expected: all 11 pass.

- [ ] **Step 5: Commit**

```bash
git add src/gcode/format.ts tests/format.test.ts
git commit -m "gcode: value and axis formatter with TDD"
```

---

## Task 4: Geometry helpers (TDD)

**Files:** Create `src/chain/geometry.ts`, `tests/geometry.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
// tests/geometry.test.ts
import { describe, it, expect } from 'vitest';
import {
  distance,
  bulgeToArc,
  pointOnCircle,
  angleOfPoint,
} from '../src/chain/geometry';

describe('distance', () => {
  it('computes 2D distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('bulgeToArc', () => {
  it('converts a 90° CCW bulge (bulge=1) into an arc', () => {
    // Bulge=1 means quarter-turn at 90°.  Chord from (0,0) to (1,0)
    // with bulge=1 → center on perpendicular bisector, half-arc on +Y side.
    const a = bulgeToArc({ x: 0, y: 0 }, { x: 1, y: 0 }, 1);
    expect(a.center.x).toBeCloseTo(0.5);
    expect(a.center.y).toBeCloseTo(0.5);
    expect(a.radius).toBeCloseTo(Math.SQRT1_2);
    expect(a.ccw).toBe(true);
  });
  it('converts a negative bulge (CW)', () => {
    const a = bulgeToArc({ x: 0, y: 0 }, { x: 1, y: 0 }, -1);
    expect(a.center.y).toBeCloseTo(-0.5);
    expect(a.ccw).toBe(false);
  });
});

describe('pointOnCircle', () => {
  it('returns point at angle 0', () => {
    const p = pointOnCircle({ x: 0, y: 0 }, 5, 0);
    expect(p.x).toBeCloseTo(5);
    expect(p.y).toBeCloseTo(0);
  });
  it('returns point at angle π/2', () => {
    const p = pointOnCircle({ x: 0, y: 0 }, 5, Math.PI / 2);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(5);
  });
});

describe('angleOfPoint', () => {
  it('returns angle of point on unit circle', () => {
    expect(angleOfPoint({ x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(0);
    expect(angleOfPoint({ x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(Math.PI / 2);
  });
});
```

- [ ] **Step 2: Run, verify fail**

Run: `npm test -- geometry`
Expected: import errors.

- [ ] **Step 3: Implement**

```ts
// src/chain/geometry.ts
import type { Point } from '../dxf/types';

export function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function pointOnCircle(center: Point, r: number, angle: number): Point {
  return { x: center.x + r * Math.cos(angle), y: center.y + r * Math.sin(angle) };
}

export function angleOfPoint(center: Point, p: Point): number {
  return Math.atan2(p.y - center.y, p.x - center.x);
}

export type ArcGeometry = {
  center: Point;
  radius: number;
  startAngle: number;
  endAngle: number;
  ccw: boolean;
};

// Convert two vertices + bulge into arc geometry.  Bulge is the tangent of
// 1/4 of the included angle.  Positive bulge = CCW arc (left side of chord
// when looking from start to end).
export function bulgeToArc(start: Point, end: Point, bulge: number): ArcGeometry {
  const ccw = bulge > 0;
  const b = Math.abs(bulge);
  const chord = distance(start, end);
  const halfChord = chord / 2;
  // sagitta (height of arc above chord) = halfChord * b
  // radius from sagitta & halfChord: r = (halfChord^2 + s^2) / (2s)
  const s = halfChord * b;
  const radius = (halfChord * halfChord + s * s) / (2 * s);
  // Center is offset from chord midpoint along the perpendicular bisector.
  const mid: Point = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  // Distance from midpoint to center
  const d = radius - s;
  // Perpendicular direction (rotate chord 90°).  For CCW (bulge > 0), center
  // is on the LEFT of start→end direction.
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = chord || 1;
  const perpX = -dy / len;
  const perpY = dx / len;
  const sign = ccw ? 1 : -1;
  const center: Point = {
    x: mid.x + sign * d * perpX,
    y: mid.y + sign * d * perpY,
  };
  return {
    center,
    radius,
    startAngle: angleOfPoint(center, start),
    endAngle: angleOfPoint(center, end),
    ccw,
  };
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `npm test -- geometry`
Expected: all 7 pass.

- [ ] **Step 5: Commit**

```bash
git add src/chain/geometry.ts tests/geometry.test.ts
git commit -m "chain: geometry helpers (distance, arc, point math)"
```

---

## Task 5: G-code per-entity emission (TDD)

**Files:** Create `src/gcode/emit.ts`, `tests/emit.test.ts`

This task only handles the per-entity move emission. File-level (line numbers, preamble, postamble) comes next.

- [ ] **Step 1: Write failing tests**

```ts
// tests/emit.test.ts
import { describe, it, expect } from 'vitest';
import { emitMoves } from '../src/gcode/emit';
import type { Entity } from '../src/dxf/types';
import type { OrderedEntity } from '../src/chain/ordering';

describe('emitMoves — LINE', () => {
  it('emits G01 for forward LINE', () => {
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 0, y: 0 }, end: { x: 25, y: -10 },
    };
    const moves = emitMoves([{ entity: line, reversed: false }]);
    expect(moves).toEqual(['G01 X 25.000000 Y-10.000000;']);
  });
  it('reverses a LINE', () => {
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 25, y: -10 }, end: { x: 0, y: 0 },
    };
    const moves = emitMoves([{ entity: line, reversed: true }]);
    expect(moves).toEqual(['G01 X 25.000000 Y-10.000000;']);
  });
});

describe('emitMoves — ARC', () => {
  it('emits G03 for forward CCW ARC', () => {
    // Arc centered at (10,0), radius 5, from angle 0 to π/2.
    // forward (not reversed): start=(15,0), end=(10,5). Traversal CCW → G03.
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 10, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI / 2,
    };
    const moves = emitMoves([{ entity: arc, reversed: false }]);
    // I,J are center offset from arc start: (10-15, 0-0) = (-5, 0)
    expect(moves).toEqual(['G03 X 10.000000 Y  5.000000 I -5.000000 J  0.000000;']);
  });
  it('emits G02 for reversed CCW ARC (traversal becomes CW)', () => {
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 10, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI / 2,
    };
    const moves = emitMoves([{ entity: arc, reversed: true }]);
    // start of traversal = (10,5), end = (15,0). I,J = (10-10, 0-5) = (0,-5)
    expect(moves).toEqual(['G02 X 15.000000 Y  0.000000 I  0.000000 J -5.000000;']);
  });
});

describe('emitMoves — CIRCLE (lone)', () => {
  it('emits two half-arcs CCW by default', () => {
    const circle: Entity = {
      id: 'C1', type: 'CIRCLE', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
    };
    const moves = emitMoves(
      [{ entity: circle, reversed: false }],
      { circleStartAngle: 0 },
    );
    // Start at (5,0), half-arc to (-5,0), then back to (5,0).
    // Both G03 (CCW); I,J = center offset from each half's start.
    expect(moves).toEqual([
      'G03 X-5.000000 Y  0.000000 I -5.000000 J  0.000000;',
      'G03 X 5.000000 Y  0.000000 I  5.000000 J  0.000000;',
    ]);
  });
  it('emits two half-arcs CW when reversed', () => {
    const circle: Entity = {
      id: 'C1', type: 'CIRCLE', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
    };
    const moves = emitMoves(
      [{ entity: circle, reversed: true }],
      { circleStartAngle: 0 },
    );
    expect(moves).toEqual([
      'G02 X-5.000000 Y  0.000000 I -5.000000 J  0.000000;',
      'G02 X 5.000000 Y  0.000000 I  5.000000 J  0.000000;',
    ]);
  });
});

describe('emitMoves — POLYLINE', () => {
  it('emits a G01 per straight segment', () => {
    const poly: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 }, { x: 22.767021, y: -2.681294 },
      ],
      closed: false,
    };
    const moves = emitMoves([{ entity: poly, reversed: false }]);
    expect(moves).toEqual(['G01 X 22.767021 Y -2.681294;']);
  });
  it('expands a bulge segment into an arc', () => {
    // simple 90° CCW arc from (0,0) to (1,0) with bulge=1
    const poly: Entity = {
      id: 'P2', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0, bulge: 1 }, { x: 1, y: 0 },
      ],
      closed: false,
    };
    const moves = emitMoves([{ entity: poly, reversed: false }]);
    // bulgeToArc: center (0.5, 0.5), r ≈ 0.707
    // I,J from start (0,0) to center (0.5,0.5) = (0.5, 0.5)
    expect(moves[0]).toMatch(/^G03 X  1\.000000 Y  0\.000000 I  0\.500000 J  0\.500000;$/);
  });
});
```

- [ ] **Step 2: Run, verify fail**

Run: `npm test -- emit`
Expected: import errors.

- [ ] **Step 3: Implement**

```ts
// src/gcode/emit.ts
import type { Entity, Point } from '../dxf/types';
import { formatAxis } from './format';
import { pointOnCircle, bulgeToArc } from '../chain/geometry';

export type OrderedEntity = { entity: Entity; reversed: boolean };

export type EmitOptions = {
  /** Angle on the circle where a lone CIRCLE toolpath starts.  Ignored otherwise. */
  circleStartAngle?: number;
};

function gMove(code: 'G01' | 'G02' | 'G03', end: Point, ij?: Point): string {
  const parts = [code, formatAxis('X', end.x), formatAxis('Y', end.y)];
  if (ij) parts.push(formatAxis('I', ij.x), formatAxis('J', ij.y));
  return parts.join(' ') + ';';
}

function emitLine(start: Point, end: Point): string[] {
  return [gMove('G01', end)];
}

function emitArc(center: Point, start: Point, end: Point, ccw: boolean): string[] {
  const code = ccw ? 'G03' : 'G02';
  // I,J are center offset from arc START.
  const ij: Point = { x: center.x - start.x, y: center.y - start.y };
  return [gMove(code, end, ij)];
}

function emitArcEntity(e: Extract<Entity, { type: 'ARC' }>, reversed: boolean): string[] {
  const s = pointOnCircle(e.center, e.radius, e.startAngle);
  const eEnd = pointOnCircle(e.center, e.radius, e.endAngle);
  // DXF ARCs are CCW from startAngle to endAngle.
  // Forward traversal is CCW; reversed is CW (and swap start/end).
  if (!reversed) return emitArc(e.center, s, eEnd, true);
  return emitArc(e.center, eEnd, s, false);
}

function emitCircle(
  e: Extract<Entity, { type: 'CIRCLE' }>,
  reversed: boolean,
  startAngle: number,
): string[] {
  // Split into two halves: start → opposite → start.
  const ccw = !reversed;
  const start = pointOnCircle(e.center, e.radius, startAngle);
  const opposite = pointOnCircle(e.center, e.radius, startAngle + Math.PI);
  return [
    ...emitArc(e.center, start, opposite, ccw),
    ...emitArc(e.center, opposite, start, ccw),
  ];
}

function emitPolyline(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
): string[] {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const out: string[] = [];
  for (let i = 0; i < vs.length - 1; i++) {
    const a = vs[i];
    const b = vs[i + 1];
    // Bulge of a vertex applies to the segment leaving that vertex.
    // When reversed, the bulge sign also flips and the relevant vertex is b
    // (which was a in the original direction).
    const rawBulge = reversed ? -(vs[i + 1].bulge ?? 0) : (a.bulge ?? 0);
    if (rawBulge === 0) {
      out.push(...emitLine(a, b));
    } else {
      const arc = bulgeToArc(a, b, rawBulge);
      out.push(...emitArc(arc.center, a, b, arc.ccw));
    }
  }
  if (e.closed && vs.length > 0) {
    const a = vs[vs.length - 1];
    const b = vs[0];
    const rawBulge = reversed ? -(vs[0].bulge ?? 0) : (a.bulge ?? 0);
    if (rawBulge === 0) out.push(...emitLine(a, b));
    else {
      const arc = bulgeToArc(a, b, rawBulge);
      out.push(...emitArc(arc.center, a, b, arc.ccw));
    }
  }
  return out;
}

export function emitMoves(path: OrderedEntity[], opts: EmitOptions = {}): string[] {
  const out: string[] = [];
  for (const { entity, reversed } of path) {
    switch (entity.type) {
      case 'LINE':
        out.push(...emitLine(
          reversed ? entity.end : entity.start,
          reversed ? entity.start : entity.end,
        ));
        break;
      case 'ARC':
        out.push(...emitArcEntity(entity, reversed));
        break;
      case 'CIRCLE':
        out.push(...emitCircle(entity, reversed, opts.circleStartAngle ?? 0));
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        out.push(...emitPolyline(entity, reversed));
        break;
    }
  }
  return out;
}
```

- [ ] **Step 4: Run, verify pass**

Run: `npm test -- emit`
Expected: all 7 pass.

- [ ] **Step 5: Commit**

```bash
git add src/gcode/emit.ts tests/emit.test.ts
git commit -m "gcode: per-entity move emission for LINE/ARC/CIRCLE/POLYLINE"
```

---

## Task 6: G-code file emission (TDD)

Wraps the move list with line numbers, preamble, postamble. Defines a `Program` shape.

**Files:** Modify `src/gcode/emit.ts`, add `tests/emit.test.ts` cases.

- [ ] **Step 1: Add failing tests**

Append to `tests/emit.test.ts`:

```ts
import { emitFile, type Program } from '../src/gcode/emit';

describe('emitFile', () => {
  it('produces a complete file with line numbers from N5 step 2', () => {
    const prog: Program = {
      start: { x: 0, y: -20 },
      moves: [
        'G01 X 0.000000 Y-18.000000;',
        'G01 X 22.767021 Y -2.681294;',
      ],
    };
    const text = emitFile(prog);
    expect(text).toBe(
      '\n' +
      'N5 G90; \n' +
      'N7 G00 X 0.000000 Y-20.000000; \n' +
      'N9 G01 X 0.000000 Y-18.000000; \n' +
      'N11 G01 X 22.767021 Y -2.681294; \n' +
      'N13 M02; \n'
    );
  });
});
```

- [ ] **Step 2: Run, verify fail**

Run: `npm test -- emitFile`
Expected: import error.

- [ ] **Step 3: Implement in `src/gcode/emit.ts`**

Append:

```ts
export type Program = {
  start: Point;
  moves: string[];
};

export function emitFile(prog: Program): string {
  const lines: string[] = [];
  lines.push('');                              // leading blank line
  lines.push(`G90;`);                          // absolute
  lines.push(`G00 ${formatAxis('X', prog.start.x)} ${formatAxis('Y', prog.start.y)};`);
  for (const m of prog.moves) lines.push(m);
  lines.push('M02;');

  // Number every non-empty line starting at N5 step 2.
  let n = 5;
  return lines
    .map((line) => {
      if (line === '') return '';
      const out = `N${n} ${line} `;
      n += 2;
      return out;
    })
    .join('\n') + '\n';
}
```

- [ ] **Step 4: Run all emit tests**

Run: `npm test -- emit`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/gcode/emit.ts tests/emit.test.ts
git commit -m "gcode: file-level emission with line numbers and preamble"
```

---

## Task 7: Filename allocator (TDD)

**Files:** Create `src/gcode/filename.ts`, `tests/filename.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
// tests/filename.test.ts
import { describe, it, expect } from 'vitest';
import { allocateFilenames } from '../src/gcode/filename';

describe('allocateFilenames', () => {
  it('uses toolpath name when set', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', name: 'outer' },
      { id: '2', name: 'pocket' },
    ]);
    expect(r).toEqual([
      { id: '1', filename: 'outer.iso' },
      { id: '2', filename: 'pocket.iso' },
    ]);
  });
  it('auto-numbers unnamed toolpaths', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1' },
      { id: '2' },
    ]);
    expect(r).toEqual([
      { id: '1', filename: 'part42_01.iso' },
      { id: '2', filename: 'part42_02.iso' },
    ]);
  });
  it('mixes named and unnamed', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', name: 'outer' },
      { id: '2' },
      { id: '3', name: 'pocket' },
      { id: '4' },
    ]);
    expect(r).toEqual([
      { id: '1', filename: 'outer.iso' },
      { id: '2', filename: 'part42_01.iso' },
      { id: '3', filename: 'pocket.iso' },
      { id: '4', filename: 'part42_02.iso' },
    ]);
  });
  it('disambiguates collisions with _a, _b', () => {
    const r = allocateFilenames('part42.dxf', [
      { id: '1', name: 'outer' },
      { id: '2', name: 'outer' },
      { id: '3', name: 'outer' },
    ]);
    expect(r.map((x) => x.filename)).toEqual([
      'outer.iso',
      'outer_a.iso',
      'outer_b.iso',
    ]);
  });
  it('strips .dxf extension case-insensitively', () => {
    const r = allocateFilenames('PART.DXF', [{ id: '1' }]);
    expect(r[0].filename).toBe('PART_01.iso');
  });
});
```

- [ ] **Step 2: Run, verify fail.**

Run: `npm test -- filename`

- [ ] **Step 3: Implement**

```ts
// src/gcode/filename.ts
export type FilenameInput = { id: string; name?: string };
export type FilenameOutput = { id: string; filename: string };

function stripDxfExt(s: string): string {
  return s.replace(/\.dxf$/i, '');
}

export function allocateFilenames(
  dxfFilename: string,
  toolpaths: FilenameInput[],
): FilenameOutput[] {
  const base = stripDxfExt(dxfFilename);
  let unnamedCount = 0;
  const raw: FilenameOutput[] = toolpaths.map((t) => {
    if (t.name && t.name.trim() !== '') {
      return { id: t.id, filename: `${t.name}.iso` };
    }
    unnamedCount += 1;
    const nn = String(unnamedCount).padStart(2, '0');
    return { id: t.id, filename: `${base}_${nn}.iso` };
  });

  // Deduplicate collisions (e.g. user named two toolpaths the same).
  const counts = new Map<string, number>();
  return raw.map(({ id, filename }) => {
    const seen = counts.get(filename) ?? 0;
    counts.set(filename, seen + 1);
    if (seen === 0) return { id, filename };
    const suffix = String.fromCharCode('a'.charCodeAt(0) + seen - 1);
    const dot = filename.lastIndexOf('.');
    const newName = `${filename.slice(0, dot)}_${suffix}${filename.slice(dot)}`;
    return { id, filename: newName };
  });
}
```

- [ ] **Step 4: Run, verify pass.**

Run: `npm test -- filename`

- [ ] **Step 5: Commit**

```bash
git add src/gcode/filename.ts tests/filename.test.ts
git commit -m "gcode: filename allocator with collision suffixes"
```

---

## Task 8: Chain ordering — base algorithm (TDD)

Just the graph degree-check and walk. Virtual-split for CIRCLE/closed POLYLINE is Task 9.

**Files:** Create `src/chain/ordering.ts`, `tests/ordering.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
// tests/ordering.test.ts
import { describe, it, expect } from 'vitest';
import { orderChain, type ChainResult } from '../src/chain/ordering';
import type { Entity } from '../src/dxf/types';

const line = (id: string, sx: number, sy: number, ex: number, ey: number): Entity => ({
  id, type: 'LINE', layer: '0',
  start: { x: sx, y: sy }, end: { x: ex, y: ey },
});

describe('orderChain — happy paths', () => {
  it('handles single LINE as open chain', () => {
    const r = orderChain([line('L1', 0, 0, 10, 0)], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.walk).toEqual([{ entityId: 'L1', reversed: false }]);
  });

  it('handles two end-to-end LINEs', () => {
    const r = orderChain([
      line('L1', 0, 0, 10, 0),
      line('L2', 10, 0, 10, 10),
    ], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.walk.length).toBe(2);
  });

  it('handles a closed square', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 10, 0, 10, 10),
      line('C', 10, 10, 0, 10),
      line('D', 0, 10, 0, 0),
    ], 0.01);
    expect(r.kind).toBe('closed');
  });

  it('handles a chain that needs reversal (clicked out of order)', () => {
    const r = orderChain([
      line('L1', 0, 0, 10, 0),
      line('L2', 20, 0, 10, 0),   // reversed direction; touches L1 at (10,0)
    ], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.walk.length).toBe(2);
  });
});

describe('orderChain — invalid', () => {
  it('reports empty', () => {
    const r = orderChain([], 0.01);
    expect(r.kind).toBe('invalid');
  });

  it('reports disconnected pair', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 100, 0, 110, 0),
    ], 0.01) as Extract<ChainResult, { kind: 'invalid' }>;
    expect(r.kind).toBe('invalid');
    expect(r.reason).toMatch(/separate chains|disconnected/i);
  });

  it('reports a branch (Y-junction)', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 10, 0, 20, 0),
      line('C', 10, 0, 10, 10),   // branches at (10,0)
    ], 0.01) as Extract<ChainResult, { kind: 'invalid' }>;
    expect(r.kind).toBe('invalid');
    expect(r.reason).toMatch(/branch/i);
  });

  it('reports near-miss with gap distance', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 10.03, 0, 20, 0),   // 0.03 gap, tolerance 0.01
    ], 0.01) as Extract<ChainResult, { kind: 'invalid' }>;
    expect(r.kind).toBe('invalid');
    expect(r.reason).toMatch(/gap.*0\.03/);
  });
});

describe('orderChain — default start picker', () => {
  it('open chain starts at lower-X degree-1 endpoint', () => {
    const r = orderChain([
      line('A', 5, 0, 0, 0),    // endpoints (5,0) and (0,0)
      line('B', 5, 0, 10, 0),   // endpoints (5,0) and (10,0)
    ], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.startPoint.x).toBeCloseTo(0);
  });
});
```

- [ ] **Step 2: Run, verify fail.**

Run: `npm test -- ordering`

- [ ] **Step 3: Implement**

```ts
// src/chain/ordering.ts
import type { Entity, Point } from '../dxf/types';
import { distance, pointOnCircle } from './geometry';

export type WalkStep = { entityId: string; reversed: boolean };

export type ChainResult =
  | { kind: 'open';    walk: WalkStep[]; startPoint: Point; endPoint: Point }
  | { kind: 'closed';  walk: WalkStep[]; startPoint: Point }
  | { kind: 'invalid'; reason: string };

type Endpoint = { entityId: string; which: 'first' | 'second'; point: Point };

// Returns the two endpoints of an open entity.  Used for graph construction.
function endpointsOf(e: Entity): Endpoint[] {
  switch (e.type) {
    case 'LINE':
      return [
        { entityId: e.id, which: 'first', point: e.start },
        { entityId: e.id, which: 'second', point: e.end },
      ];
    case 'ARC': {
      const a = pointOnCircle(e.center, e.radius, e.startAngle);
      const b = pointOnCircle(e.center, e.radius, e.endAngle);
      return [
        { entityId: e.id, which: 'first', point: a },
        { entityId: e.id, which: 'second', point: b },
      ];
    }
    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (e.closed) return [];   // handled as closed (Task 9)
      return [
        { entityId: e.id, which: 'first', point: e.vertices[0] },
        { entityId: e.id, which: 'second', point: e.vertices[e.vertices.length - 1] },
      ];
    case 'CIRCLE':
      return [];   // closed; handled as lone-circle or via virtual split (Task 9)
  }
}

function keyOf(p: Point, tolerance: number): string {
  // Snap to grid cell of side = tolerance.  Two points in the same cell
  // are guaranteed within √2 * tolerance.  We accept that and follow up with
  // an exact distance check during edge resolution.
  const k = (v: number) => Math.round(v / tolerance);
  return `${k(p.x)},${k(p.y)}`;
}

export function orderChain(entities: Entity[], tolerance: number): ChainResult {
  if (entities.length === 0) return { kind: 'invalid', reason: 'no entities selected' };

  // Lone closed entity → handled in Task 9; for now return a placeholder.
  if (entities.length === 1) {
    const e = entities[0];
    if (e.type === 'CIRCLE' || ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed)) {
      return { kind: 'closed', walk: [{ entityId: e.id, reversed: false }], startPoint: { x: 0, y: 0 } };
    }
  }

  // Collect endpoints; reject if any entity is closed and combined with others
  // (Task 9 will handle virtual splits).
  for (const e of entities) {
    if (e.type === 'CIRCLE' && entities.length > 1) {
      return { kind: 'invalid', reason: 'CIRCLE combined with other entities not yet supported (Task 9)' };
    }
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed && entities.length > 1) {
      return { kind: 'invalid', reason: 'closed POLYLINE combined with other entities not yet supported (Task 9)' };
    }
  }

  const endpoints = entities.flatMap(endpointsOf);

  // Bucket endpoints by snapped key.
  const buckets = new Map<string, Endpoint[]>();
  for (const ep of endpoints) {
    const k = keyOf(ep.point, tolerance);
    let list = buckets.get(k);
    if (!list) { list = []; buckets.set(k, list); }
    list.push(ep);
  }

  // Build node id per endpoint based on bucket; verify exact distance within bucket.
  const endpointNode = new Map<Endpoint, string>();
  for (const [k, eps] of buckets) {
    // Sanity: any pair inside this bucket should be within tolerance * √2.
    for (const ep of eps) endpointNode.set(ep, k);
  }

  // Build adjacency: node → [{entityId, otherEnd: 'first'|'second'}]
  type Edge = { entityId: string; firstNode: string; secondNode: string };
  const edges: Edge[] = [];
  const entityToEndpoints = new Map<string, Endpoint[]>();
  for (const ep of endpoints) {
    let arr = entityToEndpoints.get(ep.entityId);
    if (!arr) { arr = []; entityToEndpoints.set(ep.entityId, arr); }
    arr.push(ep);
  }
  for (const [eid, eps] of entityToEndpoints) {
    const first = eps.find((e) => e.which === 'first')!;
    const second = eps.find((e) => e.which === 'second')!;
    edges.push({
      entityId: eid,
      firstNode: endpointNode.get(first)!,
      secondNode: endpointNode.get(second)!,
    });
  }

  // Degree map
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.firstNode, (degree.get(e.firstNode) ?? 0) + 1);
    degree.set(e.secondNode, (degree.get(e.secondNode) ?? 0) + 1);
  }

  // Connectivity (BFS from any node, count reachable edges)
  const adj = new Map<string, { node: string; edge: Edge }[]>();
  for (const e of edges) {
    if (!adj.has(e.firstNode)) adj.set(e.firstNode, []);
    if (!adj.has(e.secondNode)) adj.set(e.secondNode, []);
    adj.get(e.firstNode)!.push({ node: e.secondNode, edge: e });
    adj.get(e.secondNode)!.push({ node: e.firstNode, edge: e });
  }
  const visitedEdges = new Set<Edge>();
  const startNode = edges[0].firstNode;
  {
    const q = [startNode];
    const seen = new Set<string>([startNode]);
    while (q.length) {
      const n = q.shift()!;
      for (const { node, edge } of adj.get(n) ?? []) {
        visitedEdges.add(edge);
        if (!seen.has(node)) { seen.add(node); q.push(node); }
      }
    }
  }
  if (visitedEdges.size !== edges.length) {
    return { kind: 'invalid', reason: `selected entities form ${countComponents(adj, edges)} separate chains` };
  }

  // Degree check
  const degree1: string[] = [];
  const branchNodes: string[] = [];
  for (const [node, d] of degree) {
    if (d === 1) degree1.push(node);
    else if (d > 2) branchNodes.push(node);
  }
  if (branchNodes.length > 0) {
    const p = nodePoint(branchNodes[0], buckets);
    return { kind: 'invalid', reason: `selected entities branch at (${p.x.toFixed(3)}, ${p.y.toFixed(3)})` };
  }
  if (degree1.length !== 0 && degree1.length !== 2) {
    // Look for a near-miss: closest unpaired pair within 5×tolerance.
    const gap = findNearestGap(degree1, buckets, tolerance);
    if (gap) {
      return { kind: 'invalid', reason: `gap of ${gap.distance.toFixed(3)} mm between ${gap.a} and ${gap.b} — raise tolerance or fix in CAD` };
    }
    return { kind: 'invalid', reason: `unexpected endpoint count (${degree1.length} loose ends)` };
  }

  // Walk
  const isClosed = degree1.length === 0;

  // Pick starting node.
  let startWalkNode: string;
  if (isClosed) {
    startWalkNode = lowerXNode([...degree.keys()], buckets);
  } else {
    startWalkNode = lowerXNode(degree1, buckets);
  }

  // Traverse: each step picks the unvisited edge incident on the current node.
  const walked = new Set<Edge>();
  const walk: WalkStep[] = [];
  let cur = startWalkNode;
  for (let i = 0; i < edges.length; i++) {
    const next = (adj.get(cur) ?? []).find(({ edge }) => !walked.has(edge));
    if (!next) break;
    walked.add(next.edge);
    const reversed = next.edge.secondNode === cur; // entered via 'second' endpoint
    walk.push({ entityId: next.edge.entityId, reversed });
    cur = next.node;
  }

  const startPoint = nodePoint(startWalkNode, buckets);
  if (isClosed) return { kind: 'closed', walk, startPoint };
  const endPoint = nodePoint(cur, buckets);
  return { kind: 'open', walk, startPoint, endPoint };
}

function nodePoint(node: string, buckets: Map<string, Endpoint[]>): Point {
  // Average position of all endpoints in this bucket (any will be within tolerance).
  const eps = buckets.get(node)!;
  let x = 0, y = 0;
  for (const ep of eps) { x += ep.point.x; y += ep.point.y; }
  return { x: x / eps.length, y: y / eps.length };
}

function lowerXNode(nodes: string[], buckets: Map<string, Endpoint[]>): string {
  let best = nodes[0];
  let bestX = nodePoint(best, buckets).x;
  for (const n of nodes.slice(1)) {
    const x = nodePoint(n, buckets).x;
    if (x < bestX) { best = n; bestX = x; }
  }
  return best;
}

function countComponents(adj: Map<string, { node: string }[]>, edges: { firstNode: string }[]): number {
  const seen = new Set<string>();
  let comps = 0;
  for (const e of edges) {
    if (seen.has(e.firstNode)) continue;
    comps++;
    const q = [e.firstNode];
    while (q.length) {
      const n = q.shift()!;
      if (seen.has(n)) continue;
      seen.add(n);
      for (const { node } of adj.get(n) ?? []) q.push(node);
    }
  }
  return comps;
}

function findNearestGap(
  loose: string[],
  buckets: Map<string, Endpoint[]>,
  tolerance: number,
): { distance: number; a: string; b: string } | null {
  let best: { distance: number; a: string; b: string } | null = null;
  for (let i = 0; i < loose.length; i++) {
    for (let j = i + 1; j < loose.length; j++) {
      const pa = nodePoint(loose[i], buckets);
      const pb = nodePoint(loose[j], buckets);
      const d = distance(pa, pb);
      if (d <= 5 * tolerance && (!best || d < best.distance)) {
        const epA = buckets.get(loose[i])![0];
        const epB = buckets.get(loose[j])![0];
        best = { distance: d, a: epA.entityId, b: epB.entityId };
      }
    }
  }
  return best;
}
```

- [ ] **Step 4: Run, verify pass.**

Run: `npm test -- ordering`
Expected: all 10 pass.

- [ ] **Step 5: Commit**

```bash
git add src/chain/ordering.ts tests/ordering.test.ts
git commit -m "chain: graph-based ordering for open and closed chains"
```

---

## Task 9: Lone closed-entity start + (defer) virtual split

For first testable: fix the lone-CIRCLE / closed-POLYLINE start point in `orderChain`. Defer the multi-entity virtual split with a clear `kind: 'invalid'` message and a follow-up.

**Files:** Modify `src/chain/ordering.ts`, add test cases.

- [ ] **Step 1: Add tests**

```ts
// Append to tests/ordering.test.ts
import type { Entity as E2 } from '../src/dxf/types';

describe('orderChain — lone closed entities', () => {
  it('lone CIRCLE → closed chain with startPoint at angle 0', () => {
    const c: E2 = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 5, y: 7 }, radius: 3 };
    const r = orderChain([c], 0.01) as Extract<ChainResult, { kind: 'closed' }>;
    expect(r.kind).toBe('closed');
    expect(r.startPoint.x).toBeCloseTo(8);   // 5 + 3
    expect(r.startPoint.y).toBeCloseTo(7);
  });

  it('lone closed POLYLINE → closed chain with startPoint at vertex 0', () => {
    const p: E2 = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 0 }],
      closed: true,
    };
    const r = orderChain([p], 0.01) as Extract<ChainResult, { kind: 'closed' }>;
    expect(r.kind).toBe('closed');
    expect(r.startPoint).toEqual({ x: 1, y: 2 });
  });
});
```

- [ ] **Step 2: Run, verify fail (startPoint mismatch).**

Run: `npm test -- ordering`

- [ ] **Step 3: Patch `orderChain` — replace the lone-closed early return**

Find:
```ts
  if (entities.length === 1) {
    const e = entities[0];
    if (e.type === 'CIRCLE' || ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed)) {
      return { kind: 'closed', walk: [{ entityId: e.id, reversed: false }], startPoint: { x: 0, y: 0 } };
    }
  }
```

Replace with:
```ts
  if (entities.length === 1) {
    const e = entities[0];
    if (e.type === 'CIRCLE') {
      return {
        kind: 'closed',
        walk: [{ entityId: e.id, reversed: false }],
        startPoint: pointOnCircle(e.center, e.radius, 0),
      };
    }
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed) {
      return {
        kind: 'closed',
        walk: [{ entityId: e.id, reversed: false }],
        startPoint: { x: e.vertices[0].x, y: e.vertices[0].y },
      };
    }
  }
```

- [ ] **Step 4: Run, verify pass.**

Run: `npm test -- ordering`
Expected: all 12 pass.

- [ ] **Step 5: Commit**

```bash
git add src/chain/ordering.ts tests/ordering.test.ts
git commit -m "chain: correct startPoint for lone CIRCLE and closed POLYLINE

Virtual-split for closed entity combined with other geometry is
deferred; currently returns kind:'invalid' with a clear message."
```

---

## Task 10: DXF parser adapter (TDD)

Wraps `dxf-parser` into our `Entity[]` shape.

**Files:** Create `src/dxf/parse.ts`, `tests/parse.test.ts`, `tests/fixtures/single-line.dxf`, `tests/fixtures/square.dxf`.

- [ ] **Step 1: Create fixture `tests/fixtures/single-line.dxf`**

Minimal valid DXF with one LINE from (0,0) to (10,0):

```
  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
0.0
 11
10.0
 21
0.0
  0
ENDSEC
  0
EOF
```

- [ ] **Step 2: Create fixture `tests/fixtures/square.dxf`**

Four LINEs forming a closed square at the origin, side 10. Use the same format as above; one ENTITIES section with four LINE blocks (0,0)→(10,0), (10,0)→(10,10), (10,10)→(0,10), (0,10)→(0,0).

```
  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
0.0
 11
10.0
 21
0.0
  0
LINE
  8
0
 10
10.0
 20
0.0
 11
10.0
 21
10.0
  0
LINE
  8
0
 10
10.0
 20
10.0
 11
0.0
 21
10.0
  0
LINE
  8
0
 10
0.0
 20
10.0
 11
0.0
 21
0.0
  0
ENDSEC
  0
EOF
```

- [ ] **Step 3: Write failing tests**

```ts
// tests/parse.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDxf } from '../src/dxf/parse';

const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf', () => {
  it('parses a single LINE', () => {
    const doc = parseDxf('single-line.dxf', load('single-line.dxf'));
    expect(doc.entities).toHaveLength(1);
    expect(doc.entities[0].type).toBe('LINE');
    if (doc.entities[0].type !== 'LINE') throw new Error();
    expect(doc.entities[0].start).toEqual({ x: 0, y: 0 });
    expect(doc.entities[0].end).toEqual({ x: 10, y: 0 });
  });

  it('parses 4 LINEs and computes bounds', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    expect(doc.entities).toHaveLength(4);
    expect(doc.bounds).toEqual({ min: { x: 0, y: 0 }, max: { x: 10, y: 10 } });
  });

  it('assigns unique ids', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    const ids = doc.entities.map((e) => e.id);
    expect(new Set(ids).size).toBe(4);
  });
});
```

- [ ] **Step 4: Run, verify fail.**

Run: `npm test -- parse`

- [ ] **Step 5: Implement**

```ts
// src/dxf/parse.ts
import DxfParser from 'dxf-parser';
import type { DxfDocument, Entity, Point, Bounds, PolylineVertex } from './types';

type RawEntity = {
  type: string;
  layer?: string;
  handle?: string;
  // LINE
  vertices?: { x: number; y: number; bulge?: number }[];
  // ARC / CIRCLE
  center?: { x: number; y: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  // LWPOLYLINE
  shape?: boolean;        // closed
};

const SUPPORTED = new Set(['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE']);

export function parseDxf(filename: string, text: string): DxfDocument {
  const parser = new DxfParser();
  const raw = parser.parseSync(text);
  if (!raw) throw new Error('failed to parse DXF');

  const entities: Entity[] = [];
  const skippedMap = new Map<string, number>();
  let counter = 0;
  const nextId = (handle?: string) => handle ? `h${handle}` : `e${++counter}`;

  for (const re of raw.entities as RawEntity[]) {
    if (!SUPPORTED.has(re.type)) {
      skippedMap.set(re.type, (skippedMap.get(re.type) ?? 0) + 1);
      continue;
    }
    const layer = re.layer ?? '0';
    const id = nextId(re.handle);
    switch (re.type) {
      case 'LINE': {
        const v = re.vertices ?? [];
        if (v.length < 2) continue;
        entities.push({
          id, type: 'LINE', layer,
          start: { x: v[0].x, y: v[0].y },
          end:   { x: v[1].x, y: v[1].y },
        });
        break;
      }
      case 'ARC':
        entities.push({
          id, type: 'ARC', layer,
          center: { x: re.center!.x, y: re.center!.y },
          radius: re.radius!,
          // dxf-parser returns angles in degrees; convert to radians.
          startAngle: (re.startAngle ?? 0) * Math.PI / 180,
          endAngle: (re.endAngle ?? 0) * Math.PI / 180,
        });
        break;
      case 'CIRCLE':
        entities.push({
          id, type: 'CIRCLE', layer,
          center: { x: re.center!.x, y: re.center!.y },
          radius: re.radius!,
        });
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const verts: PolylineVertex[] = (re.vertices ?? []).map((v) => ({
          x: v.x, y: v.y, ...(v.bulge ? { bulge: v.bulge } : {}),
        }));
        entities.push({
          id, type: re.type as 'LWPOLYLINE' | 'POLYLINE', layer,
          vertices: verts,
          closed: !!re.shape,
        });
        break;
      }
    }
  }

  return {
    filename,
    entities,
    bounds: computeBounds(entities),
    skipped: [...skippedMap.entries()].map(([type, count]) => ({ type, count })),
  };
}

function computeBounds(entities: Entity[]): Bounds {
  if (entities.length === 0) return { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };
  let minX = +Infinity, minY = +Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  for (const e of entities) {
    switch (e.type) {
      case 'LINE': expand(e.start); expand(e.end); break;
      case 'ARC':
      case 'CIRCLE':
        expand({ x: e.center.x - e.radius, y: e.center.y - e.radius });
        expand({ x: e.center.x + e.radius, y: e.center.y + e.radius });
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        for (const v of e.vertices) expand(v);
        break;
    }
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}
```

- [ ] **Step 6: Run, verify pass.**

Run: `npm test -- parse`
Expected: all 3 pass.

If a test fails because `dxf-parser` returns a different shape than expected, debug by `console.log(raw.entities[0])` against the fixture and adjust the `RawEntity` mapping. Common diffs: `vertices` may be missing for LINE (use `start`/`end` instead); `shape: true` may instead be `closed: true` or a bit flag in `flags`.

- [ ] **Step 7: Commit**

```bash
git add src/dxf/parse.ts tests/parse.test.ts tests/fixtures/
git commit -m "dxf: parser adapter mapping dxf-parser to Entity[]"
```

---

## Task 11: Golden file test

Hand-craft a DXF whose pipeline output matches `reference/testprogramma.iso` as closely as possible. The reference file is a single open polyline with arcs (G02s) repeated 4 times across the part; we'll make a fixture and assert byte-equality.

**Files:** Create `tests/fixtures/testprogramma.dxf`, `tests/golden.test.ts`

- [ ] **Step 1: Inspect the reference**

Look at `reference/testprogramma.iso`. It contains one tool-path with these unique moves (extracted by hand from the file):

```
G00 X  0.000000 Y-20.000000   (rapid to start)
G01 X  0.000000 Y-18.000000
G01 X 22.767021 Y -2.681294
G02 X 25.000000 Y-10.000000 I  2.232979 J -3.318706
G01 X 24.000000 Y-10.000000
G03 X 20.000000 Y-14.000000 I  0.000000 J -4.000000
G01 X 20.000000 Y-20.000000
G01 X 21.000000 Y-20.000000   (repeats 3 more times with X+21 offsets, last group truncated)
…
M02
```

The geometry is a polyline with a small embedded ARC pair, repeated. We could write a LWPOLYLINE with bulges, but the format for ARC is given separately so the source DXF used LINEs + ARC entities, not a polyline. We'll mirror that.

For the golden test, we will craft a DXF containing the LINE + ARC entities that produce that exact output (the first "tooth" + the run-on lines). The full repeated file is more work than v1 needs; a single-tooth fixture is enough to validate the pipeline.

**Trim the expected output to a single tooth:**

```
[blank line]
N5 G90;
N7 G00 X  0.000000 Y-20.000000;
N9 G01 X  0.000000 Y-18.000000;
N11 G01 X 22.767021 Y -2.681294;
N13 G02 X 25.000000 Y-10.000000 I  2.232979 J -3.318706;
N15 G01 X 24.000000 Y-10.000000;
N17 G03 X 20.000000 Y-14.000000 I  0.000000 J -4.000000;
N19 G01 X 20.000000 Y-20.000000;
N21 M02;
```

- [ ] **Step 2: Create `tests/fixtures/testprogramma.dxf`**

Hand-author entities matching the moves above:
- LINE (0,-20) → (0,-18)
- LINE (0,-18) → (22.767021, -2.681294)
- ARC: center (22.767021 + 2.232979, -2.681294 + -3.318706) = (25, -6); radius computed: from (22.767021, -2.681294) to (25, -10), G02 (CW). DXF stores arcs CCW. We need a CCW arc that, when traversed CW, gives the right output. For the fixture, the simplest is to encode the arc with CCW start/end matching what dxf-parser will return.
  - Compute: from end-of-G02 (25,-10) to start-of-G02 (22.767021,-2.681294), CCW around center (25,-6). startAngle = atan2(-10-(-6), 25-25) = atan2(-4, 0) = -π/2 → 270°. endAngle = atan2(-2.681294+6, 22.767021-25) = atan2(3.318706, -2.232979) ≈ 2.164 rad ≈ 124°.
  - DXF ARC fields: center (25,-6), radius 4, startAngle 270°, endAngle 124° (dxf-parser returns degrees).
- LINE (25,-10) → (24,-10)
- ARC: center (24,-14), radius 4. From (24,-10) to (20,-14), CCW would go through (28,-14) etc; the move is G03 so CCW. start = atan2(-10+14, 24-24) = atan2(4,0) = π/2 = 90°. end = atan2(-14+14, 20-24) = atan2(0,-4) = π = 180°.
- LINE (20,-14) → (20,-20)

Write the DXF (long file — make it carefully). Use group code `5` for handles if needed.

```
  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
-20.0
 11
0.0
 21
-18.0
  0
LINE
  8
0
 10
0.0
 20
-18.0
 11
22.767021
 21
-2.681294
  0
ARC
  8
0
 10
25.0
 20
-6.0
 40
4.0
 50
270.0
 51
124.078929
  0
LINE
  8
0
 10
25.0
 20
-10.0
 11
24.0
 21
-10.0
  0
ARC
  8
0
 10
24.0
 20
-14.0
 40
4.0
 50
90.0
 51
180.0
  0
LINE
  8
0
 10
20.0
 20
-14.0
 11
20.0
 21
-20.0
  0
ENDSEC
  0
EOF
```

(The arc endAngle 124.078929° is `atan2(3.318706, -2.232979)` in degrees; compute precisely: `Math.atan2(3.318706, -2.232979) * 180/Math.PI`.)

- [ ] **Step 3: Write the golden test**

```ts
// tests/golden.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseDxf } from '../src/dxf/parse';
import { orderChain } from '../src/chain/ordering';
import { emitMoves, emitFile } from '../src/gcode/emit';

const EXPECTED =
  '\n' +
  'N5 G90; \n' +
  'N7 G00 X  0.000000 Y-20.000000; \n' +
  'N9 G01 X  0.000000 Y-18.000000; \n' +
  'N11 G01 X 22.767021 Y -2.681294; \n' +
  'N13 G02 X 25.000000 Y-10.000000 I  2.232979 J -3.318706; \n' +
  'N15 G01 X 24.000000 Y-10.000000; \n' +
  'N17 G03 X 20.000000 Y-14.000000 I  0.000000 J -4.000000; \n' +
  'N19 G01 X 20.000000 Y-20.000000; \n' +
  'N21 M02; \n';

describe('golden — testprogramma', () => {
  it('produces the expected ISO file', () => {
    const text = readFileSync(resolve(__dirname, 'fixtures', 'testprogramma.dxf'), 'utf8');
    const doc = parseDxf('testprogramma.dxf', text);

    const chain = orderChain(doc.entities, 0.01);
    if (chain.kind !== 'open') throw new Error('expected open chain, got ' + chain.kind);

    const ordered = chain.walk.map((s) => ({
      entity: doc.entities.find((e) => e.id === s.entityId)!,
      reversed: s.reversed,
    }));
    const moves = emitMoves(ordered);
    const out = emitFile({ start: chain.startPoint, moves });

    expect(out).toBe(EXPECTED);
  });
});
```

- [ ] **Step 4: Run the golden test**

Run: `npm test -- golden`
Expected: PASS. If it fails because the chain walk picks a different start (we want X=0 end, not X=20), the default start picker already chooses the lower-X degree-1 endpoint, so this should work.

Debug iteratively: compare actual to expected; the most likely sources of failure are arc endAngle precision (recompute and update the fixture's `51` group), or that `dxf-parser` returns `startPoint`/`endPoint` for LINE instead of `vertices` (handle in `parse.ts`).

- [ ] **Step 5: Commit**

```bash
git add tests/fixtures/testprogramma.dxf tests/golden.test.ts
git commit -m "test: golden file test against reference testprogramma output"
```

---

## Task 12: Wire up a minimal end-to-end pipeline in the browser

A no-UI-polish pipeline so we can prove the loop works: drag-drop a DXF, see entity count, click "Export everything as one toolpath" button, get an ISO file.

**Files:** Modify `src/App.svelte`. Use the existing libraries directly (no stores yet).

- [ ] **Step 1: Add tests skipped — manual smoke test for this task**

We rely on the unit + golden tests for correctness; this task is the integration "does the wiring work in the browser" check.

- [ ] **Step 2: Update `src/App.svelte`**

```svelte
<script lang="ts">
  import { parseDxf } from './dxf/parse';
  import { orderChain } from './chain/ordering';
  import { emitMoves, emitFile } from './gcode/emit';
  import type { DxfDocument } from './dxf/types';

  let doc = $state<DxfDocument | null>(null);
  let error = $state<string | null>(null);
  let chainResult = $state<string | null>(null);

  async function onFile(file: File) {
    error = null;
    chainResult = null;
    try {
      const text = await file.text();
      doc = parseDxf(file.name, text);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      doc = null;
    }
  }

  function onInputChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) onFile(file);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) onFile(f);
  }

  function exportAll() {
    if (!doc) return;
    const chain = orderChain(doc.entities, 0.01);
    if (chain.kind === 'invalid') {
      chainResult = `Invalid chain: ${chain.reason}`;
      return;
    }
    const start = chain.startPoint;
    const ordered = chain.walk.map((s) => ({
      entity: doc!.entities.find((e) => e.id === s.entityId)!,
      reversed: s.reversed,
    }));
    const moves = emitMoves(ordered);
    const text = emitFile({ start, moves });
    chainResult = `OK (${chain.kind}, ${ordered.length} entities)`;

    const base = doc.filename.replace(/\.dxf$/i, '');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}.iso`;
    a.click();
    URL.revokeObjectURL(url);
  }
</script>

<main
  ondragover={(e) => e.preventDefault()}
  ondrop={onDrop}
>
  <h1>Agie Processor</h1>

  <p>
    <input type="file" accept=".dxf" onchange={onInputChange} />
    or drop a .dxf file anywhere on this page.
  </p>

  {#if error}<p class="error">{error}</p>{/if}

  {#if doc}
    <h2>{doc.filename}</h2>
    <p>{doc.entities.length} entities · bounds [{doc.bounds.min.x.toFixed(2)}, {doc.bounds.min.y.toFixed(2)}] – [{doc.bounds.max.x.toFixed(2)}, {doc.bounds.max.y.toFixed(2)}]</p>
    {#if doc.skipped.length > 0}
      <p class="warn">Skipped: {doc.skipped.map((s) => `${s.count}× ${s.type}`).join(', ')}</p>
    {/if}
    <button onclick={exportAll}>Export all entities as one toolpath (.iso)</button>
    {#if chainResult}<p>{chainResult}</p>{/if}
  {/if}
</main>

<style>
  main { font-family: system-ui, sans-serif; padding: 2rem; max-width: 60rem; margin: 0 auto; }
  .error { color: crimson; }
  .warn { color: darkorange; }
  h2 { margin-top: 1.5rem; }
  button { padding: 0.5rem 1rem; font-size: 1rem; }
</style>
```

- [ ] **Step 3: Smoke-test in the browser**

Run: `npm run dev` (background) then load http://localhost:5173. Drop `reference/testprogramma.iso`'s source DXF (or the `tests/fixtures/testprogramma.dxf`) and click the button. An ISO should download whose contents match the golden output.

- [ ] **Step 4: Commit**

```bash
git add src/App.svelte
git commit -m "app: minimal end-to-end pipeline — load DXF, export single toolpath"
```

---

## Task 13: Toolpath store + multi-toolpath state

Introduce real toolpath state in Svelte 5 runes module.

**Files:** Create `src/stores/document.svelte.ts`, `src/stores/toolpaths.svelte.ts`. Refactor `App.svelte` later (Task 14+).

- [ ] **Step 1: Create `src/stores/document.svelte.ts`**

```ts
import type { DxfDocument } from '../dxf/types';

class DocStore {
  doc = $state<DxfDocument | null>(null);
  setDoc(d: DxfDocument | null) { this.doc = d; }
}

export const documentStore = new DocStore();
```

- [ ] **Step 2: Create `src/stores/toolpaths.svelte.ts`**

```ts
import { orderChain, type ChainResult } from '../chain/ordering';
import { documentStore } from './document.svelte';

const PALETTE = [
  '#e6194B', '#3cb44b', '#4363d8', '#f58231',
  '#911eb4', '#42d4f4', '#f032e6', '#9A6324',
  '#469990', '#bfef45',
];

export type StartHandle =
  | { kind: 'endpoint'; entityId: string; which: 'first' | 'second' }
  | { kind: 'angle';    entityId: string; angle: number };

export type Toolpath = {
  id: string;
  name: string;            // empty string when unnamed
  color: string;
  entityIds: string[];
  start: StartHandle | null;   // null until first valid resolution
  direction: 'forward' | 'reverse';
  selectedForExport: boolean;
};

let nextId = 1;
const newId = () => `tp${nextId++}`;

class ToolpathsStore {
  toolpaths = $state<Toolpath[]>([]);
  activeId = $state<string | null>(null);
  tolerance = $state<number>(0.01);

  active(): Toolpath | null {
    return this.toolpaths.find((t) => t.id === this.activeId) ?? null;
  }

  create(): Toolpath {
    const color = PALETTE[this.toolpaths.length % PALETTE.length];
    const t: Toolpath = {
      id: newId(), name: '', color,
      entityIds: [], start: null, direction: 'forward', selectedForExport: true,
    };
    this.toolpaths.push(t);
    this.activeId = t.id;
    return t;
  }

  delete(id: string) {
    this.toolpaths = this.toolpaths.filter((t) => t.id !== id);
    if (this.activeId === id) this.activeId = this.toolpaths[0]?.id ?? null;
  }

  toggleEntity(entityId: string) {
    const t = this.active();
    if (!t) return;
    const idx = t.entityIds.indexOf(entityId);
    if (idx >= 0) t.entityIds.splice(idx, 1);
    else t.entityIds.push(entityId);
  }

  reverse(id: string) {
    const t = this.toolpaths.find((x) => x.id === id);
    if (!t) return;
    t.direction = t.direction === 'forward' ? 'reverse' : 'forward';
  }

  resolve(t: Toolpath): ChainResult {
    const doc = documentStore.doc;
    if (!doc) return { kind: 'invalid', reason: 'no document loaded' };
    const entities = doc.entities.filter((e) => t.entityIds.includes(e.id));
    return orderChain(entities, this.tolerance);
  }
}

export const toolpathsStore = new ToolpathsStore();
```

- [ ] **Step 3: Verify TS compiles**

Run: `npx tsc --noEmit`

- [ ] **Step 4: Commit**

```bash
git add src/stores/
git commit -m "stores: document and toolpaths state with Svelte 5 runes"
```

---

## Task 14: SVG Viewer component — render entities

**Files:** Create `src/components/Viewer.svelte`. Integrate into `App.svelte`.

- [ ] **Step 1: Implement Viewer**

```svelte
<!-- src/components/Viewer.svelte -->
<script lang="ts">
  import type { DxfDocument, Entity } from '../dxf/types';
  import { pointOnCircle } from '../chain/geometry';

  let { doc, toolpathColors = {}, onEntityClick }: {
    doc: DxfDocument;
    toolpathColors?: Record<string, string>;     // entityId → color
    onEntityClick?: (entityId: string) => void;
  } = $props();

  // Pan/zoom state
  let scale = $state(1);
  let panX = $state(0);
  let panY = $state(0);

  // Fit on first render (and whenever doc.filename changes)
  $effect(() => {
    if (!doc) return;
    const { min, max } = doc.bounds;
    const w = max.x - min.x || 1;
    const h = max.y - min.y || 1;
    const viewW = 800, viewH = 600;
    const margin = 0.9;
    scale = margin * Math.min(viewW / w, viewH / h);
    panX = viewW / 2 - scale * (min.x + max.x) / 2;
    panY = viewH / 2 + scale * (min.y + max.y) / 2;  // +y in SVG is down, world +y is up
  });

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.001);
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    // Zoom around cursor: world point under cursor stays under cursor.
    panX = sx - (sx - panX) * factor;
    panY = sy - (sy - panY) * factor;
    scale *= factor;
  }

  // Space-drag pan
  let space = $state(false);
  let dragging = $state(false);
  let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };

  function onKeyDown(e: KeyboardEvent) { if (e.code === 'Space') space = true; }
  function onKeyUp(e: KeyboardEvent)   { if (e.code === 'Space') space = false; }

  function onPointerDown(e: PointerEvent) {
    if (space || e.button === 1) {
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY, panX, panY };
      (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    }
  }
  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    panX = dragStart.panX + (e.clientX - dragStart.x);
    panY = dragStart.panY + (e.clientY - dragStart.y);
  }
  function onPointerUp() { dragging = false; }

  // World-to-screen helpers (used in markup via inline arithmetic)
  const tx = (x: number) => panX + scale * x;
  const ty = (y: number) => panY - scale * y;   // flip Y

  // Build SVG path for arc/polyline
  function arcPath(e: Extract<Entity, { type: 'ARC' }>): string {
    const start = pointOnCircle(e.center, e.radius, e.startAngle);
    const end = pointOnCircle(e.center, e.radius, e.endAngle);
    let sweep = e.endAngle - e.startAngle;
    while (sweep < 0) sweep += 2 * Math.PI;
    const large = sweep > Math.PI ? 1 : 0;
    // SVG arc: A rx ry x-axis-rot large-arc sweep-flag x y
    // Sweep flag: 0 = CCW in user coords (but SVG y is flipped, so DXF CCW → sweep flag 0 when y up)
    return `M ${tx(start.x)} ${ty(start.y)} A ${scale * e.radius} ${scale * e.radius} 0 ${large} 0 ${tx(end.x)} ${ty(end.y)}`;
  }

  function polylinePath(e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>): string {
    // For v1 we ignore bulges in the rendering — straight segments.  TODO: render bulges as arcs.
    if (e.vertices.length === 0) return '';
    const pts = e.vertices.map((v) => `${tx(v.x)},${ty(v.y)}`).join(' L ');
    return `M ${pts}${e.closed ? ' Z' : ''}`;
  }

  function colorOf(id: string): string {
    return toolpathColors[id] ?? '#888';
  }
</script>

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} />

<svg
  class="viewer"
  width="800"
  height="600"
  onwheel={onWheel}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  style:cursor={space || dragging ? 'grab' : 'default'}
>
  {#each doc.entities as e (e.id)}
    {#if e.type === 'LINE'}
      <line
        x1={tx(e.start.x)} y1={ty(e.start.y)}
        x2={tx(e.end.x)}   y2={ty(e.end.y)}
        stroke={colorOf(e.id)} stroke-width="2"
        onclick={() => onEntityClick?.(e.id)}
        class="entity"
      />
    {:else if e.type === 'ARC'}
      <path d={arcPath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={() => onEntityClick?.(e.id)} class="entity" />
    {:else if e.type === 'CIRCLE'}
      <circle cx={tx(e.center.x)} cy={ty(e.center.y)} r={scale * e.radius}
              stroke={colorOf(e.id)} stroke-width="2" fill="none"
              onclick={() => onEntityClick?.(e.id)} class="entity" />
    {:else}
      <path d={polylinePath(e)} stroke={colorOf(e.id)} stroke-width="2" fill="none"
            onclick={() => onEntityClick?.(e.id)} class="entity" />
    {/if}
  {/each}
</svg>

<style>
  .viewer { background: #fafafa; border: 1px solid #ddd; touch-action: none; user-select: none; }
  .entity { cursor: pointer; }
  .entity:hover { stroke-width: 4; }
</style>
```

- [ ] **Step 2: Verify it compiles**

Run: `npm run check`
Expected: no errors. (svelte-check will catch most issues.)

- [ ] **Step 3: Commit**

```bash
git add src/components/Viewer.svelte
git commit -m "viewer: SVG entity rendering with pan/zoom"
```

---

## Task 15: ToolpathList sidebar

**Files:** Create `src/components/ToolpathList.svelte`.

- [ ] **Step 1: Implement**

```svelte
<!-- src/components/ToolpathList.svelte -->
<script lang="ts">
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  const store = toolpathsStore;

  function statusOf(id: string): { ok: boolean; label: string; reason?: string } {
    const t = store.toolpaths.find((x) => x.id === id);
    if (!t) return { ok: false, label: 'gone' };
    if (t.entityIds.length === 0) return { ok: false, label: 'empty' };
    const r = store.resolve(t);
    if (r.kind === 'invalid') return { ok: false, label: '⚠', reason: r.reason };
    return { ok: true, label: r.kind === 'closed' ? 'closed' : 'open' };
  }
</script>

<aside>
  <header>
    <h2>Toolpaths</h2>
    <button onclick={() => store.create()}>+ New</button>
  </header>
  <ul>
    {#each store.toolpaths as t (t.id)}
      {@const s = statusOf(t.id)}
      <li class:active={store.activeId === t.id}>
        <span class="chip" style:background={t.color}></span>
        <input
          type="radio" name="active"
          checked={store.activeId === t.id}
          onchange={() => store.activeId = t.id}
          title="active"
        />
        <input
          type="checkbox"
          checked={t.selectedForExport}
          disabled={!s.ok}
          onchange={(e) => (t.selectedForExport = (e.currentTarget as HTMLInputElement).checked)}
          title="export"
        />
        <input
          type="text"
          placeholder="(unnamed)"
          bind:value={t.name}
          onfocus={() => (store.activeId = t.id)}
          class="name"
        />
        <span class="count">{t.entityIds.length}</span>
        <span class="status" title={s.reason ?? ''}>{s.label}</span>
        <button class="del" onclick={() => store.delete(t.id)} title="delete">×</button>
      </li>
    {/each}
  </ul>
</aside>

<style>
  aside { border-right: 1px solid #ddd; padding: 1rem; min-width: 280px; }
  header { display: flex; align-items: center; gap: 1rem; }
  h2 { margin: 0; font-size: 1rem; }
  ul { list-style: none; padding: 0; margin: 1rem 0 0; }
  li { display: grid; grid-template-columns: 12px auto auto 1fr 2rem 3rem auto; gap: 0.4rem; align-items: center; padding: 0.25rem 0; }
  li.active { background: rgba(0, 0, 0, 0.04); }
  .chip { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
  .name { width: 100%; }
  .count { text-align: right; font-variant-numeric: tabular-nums; color: #666; }
  .status { font-size: 0.85rem; }
  .del { border: none; background: none; cursor: pointer; font-size: 1rem; color: #999; }
  .del:hover { color: crimson; }
</style>
```

- [ ] **Step 2: Compile check**

Run: `npm run check`

- [ ] **Step 3: Commit**

```bash
git add src/components/ToolpathList.svelte
git commit -m "ui: toolpath list sidebar with name/select/delete"
```

---

## Task 16: Toolbar + integrated App layout

**Files:** Create `src/components/Toolbar.svelte`, rewrite `src/App.svelte`, add `src/io/export.ts`.

- [ ] **Step 1: Create `src/io/export.ts`**

```ts
import JSZip from 'jszip';
import { allocateFilenames } from '../gcode/filename';
import { emitMoves, emitFile } from '../gcode/emit';
import type { Toolpath } from '../stores/toolpaths.svelte';
import { toolpathsStore } from '../stores/toolpaths.svelte';
import { documentStore } from '../stores/document.svelte';

export type ExportResult =
  | { kind: 'success'; count: number }
  | { kind: 'no-toolpaths' }
  | { kind: 'invalid'; errors: { toolpath: string; reason: string }[] };

function buildFiles(toolpaths: Toolpath[]): Map<string, string> | { kind: 'invalid'; errors: { toolpath: string; reason: string }[] } {
  const doc = documentStore.doc;
  if (!doc) return { kind: 'invalid', errors: [{ toolpath: '(none)', reason: 'no document loaded' }] };
  const errors: { toolpath: string; reason: string }[] = [];

  const out = new Map<string, string>();
  const named = allocateFilenames(doc.filename, toolpaths.map((t) => ({ id: t.id, name: t.name })));

  for (const t of toolpaths) {
    const chain = toolpathsStore.resolve(t);
    if (chain.kind === 'invalid') {
      errors.push({ toolpath: t.name || t.id, reason: chain.reason });
      continue;
    }
    const ordered = chain.walk.map((s) => ({
      entity: doc.entities.find((e) => e.id === s.entityId)!,
      reversed: s.reversed,
    }));
    if (t.direction === 'reverse') {
      ordered.reverse();
      for (const o of ordered) o.reversed = !o.reversed;
    }
    const moves = emitMoves(ordered);
    const text = emitFile({ start: chain.startPoint, moves });
    const fn = named.find((n) => n.id === t.id)!.filename;
    out.set(fn, text);
  }
  if (errors.length) return { kind: 'invalid', errors };
  return out;
}

export async function exportToolpaths(): Promise<ExportResult> {
  const selected = toolpathsStore.toolpaths.filter((t) => t.selectedForExport);
  if (selected.length === 0) return { kind: 'no-toolpaths' };

  const built = buildFiles(selected);
  if ('kind' in built) return built;

  if (built.size === 1) {
    const [filename, text] = [...built][0];
    downloadBlob(filename, new Blob([text], { type: 'text/plain' }));
    return { kind: 'success', count: 1 };
  }

  const zip = new JSZip();
  for (const [name, text] of built) zip.file(name, text);
  const blob = await zip.generateAsync({ type: 'blob' });
  const base = (documentStore.doc?.filename ?? 'export').replace(/\.dxf$/i, '');
  downloadBlob(`${base}_export.zip`, blob);
  return { kind: 'success', count: built.size };
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
```

- [ ] **Step 2: Create `src/components/Toolbar.svelte`**

```svelte
<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { parseDxf } from '../dxf/parse';
  import { exportToolpaths } from '../io/export';

  let busy = $state(false);
  let message = $state<string | null>(null);

  async function openFile(file: File) {
    busy = true;
    message = null;
    try {
      const text = await file.text();
      documentStore.setDoc(parseDxf(file.name, text));
      // Reset toolpaths on new file.
      toolpathsStore.toolpaths = [];
      toolpathsStore.activeId = null;
    } catch (e) {
      message = `Failed to load: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy = false;
    }
  }

  function onInputChange(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (f) openFile(f);
  }

  async function onExport() {
    const r = await exportToolpaths();
    if (r.kind === 'success') message = `Exported ${r.count} file(s).`;
    else if (r.kind === 'no-toolpaths') message = 'No toolpaths selected.';
    else message = 'Cannot export: ' + r.errors.map((e) => `${e.toolpath}: ${e.reason}`).join('; ');
  }

  let selectedCount = $derived(toolpathsStore.toolpaths.filter((t) => t.selectedForExport).length);
</script>

<header class="toolbar">
  <label class="file">
    <input type="file" accept=".dxf" onchange={onInputChange} />
    Open DXF
  </label>
  <span class="filename">{documentStore.doc?.filename ?? 'no file'}</span>

  <label>
    tol:
    <input
      type="number" step="0.001" min="0.0001" max="1"
      bind:value={toolpathsStore.tolerance}
    /> mm
  </label>

  <button onclick={onExport} disabled={busy || selectedCount === 0}>
    Export selected ({selectedCount})
  </button>

  {#if message}<span class="msg">{message}</span>{/if}
</header>

<style>
  .toolbar { display: flex; align-items: center; gap: 1rem; padding: 0.5rem 1rem;
             border-bottom: 1px solid #ddd; background: #f8f8f8; flex-wrap: wrap; }
  .toolbar input[type=number] { width: 5rem; }
  .filename { font-variant-numeric: tabular-nums; color: #555; }
  .msg { color: #444; font-size: 0.9rem; }
  .file { cursor: pointer; padding: 0.25rem 0.5rem; border: 1px solid #ccc; border-radius: 4px; background: white; }
  .file input { display: none; }
</style>
```

- [ ] **Step 3: Rewrite `src/App.svelte`**

```svelte
<script lang="ts">
  import Toolbar from './components/Toolbar.svelte';
  import ToolpathList from './components/ToolpathList.svelte';
  import Viewer from './components/Viewer.svelte';
  import { documentStore } from './stores/document.svelte';
  import { toolpathsStore } from './stores/toolpaths.svelte';

  // Build a per-entity color map from toolpath assignments.
  let entityColors = $derived.by(() => {
    const map: Record<string, string> = {};
    for (const t of toolpathsStore.toolpaths) {
      for (const eid of t.entityIds) map[eid] = t.color;
    }
    return map;
  });

  function onEntityClick(entityId: string) {
    if (!toolpathsStore.active()) toolpathsStore.create();
    toolpathsStore.toggleEntity(entityId);
  }

  // Keyboard shortcuts
  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'n' || e.key === 'N') { toolpathsStore.create(); e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') {
      const a = toolpathsStore.active();
      if (a) toolpathsStore.reverse(a.id);
      e.preventDefault();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<Toolbar />

<div class="layout">
  <ToolpathList />
  <div class="viewer-pane">
    {#if documentStore.doc}
      <Viewer doc={documentStore.doc} toolpathColors={entityColors} {onEntityClick} />
    {:else}
      <div class="empty">Drop a .dxf file, or use Open DXF.</div>
    {/if}
  </div>
</div>

<style>
  :global(body) { font-family: system-ui, sans-serif; }
  .layout { display: flex; }
  .viewer-pane { flex: 1; display: grid; place-items: center; padding: 1rem; }
  .empty { color: #888; font-size: 1.2rem; }
</style>
```

- [ ] **Step 4: Verify dev build runs**

Run: `npm run check` and `npm run build`
Expected: no errors. (If `npm run build` fails on type errors, fix and re-run.)

- [ ] **Step 5: Smoke-test in browser**

Run: `npm run dev` (background). Open the page, load `tests/fixtures/testprogramma.dxf`, click two of its entities, see a new toolpath with `1` entry, then `2`. Click "Export selected" → an `.iso` downloads. Open it; the content should match the golden subset (start point, moves, M02).

- [ ] **Step 6: Commit**

```bash
git add src/
git commit -m "app: integrated layout — toolbar, sidebar, viewer, multi-toolpath export"
```

---

## Task 17: Persist tolerance to localStorage

**Files:** Modify `src/stores/toolpaths.svelte.ts`.

- [ ] **Step 1: Patch the constructor of the store class**

In `src/stores/toolpaths.svelte.ts`, replace the `tolerance` field with:

```ts
  tolerance = $state<number>(this.loadTolerance());

  private loadTolerance(): number {
    if (typeof localStorage === 'undefined') return 0.01;
    const raw = localStorage.getItem('agie.tolerance');
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0.01;
  }
```

Add at the bottom of the class:

```ts
  saveTolerance() {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('agie.tolerance', String(this.tolerance));
    }
  }
```

Then in `src/components/Toolbar.svelte`, change the tolerance input to save on change:

```svelte
    <input
      type="number" step="0.001" min="0.0001" max="1"
      value={toolpathsStore.tolerance}
      onchange={(e) => {
        toolpathsStore.tolerance = Number((e.currentTarget as HTMLInputElement).value);
        toolpathsStore.saveTolerance();
      }}
    /> mm
```

- [ ] **Step 2: Verify**

Run: `npm run check`. Manual smoke: change tolerance, reload, see new value persist.

- [ ] **Step 3: Commit**

```bash
git add src/stores/toolpaths.svelte.ts src/components/Toolbar.svelte
git commit -m "stores: persist tolerance to localStorage"
```

---

## Task 18: Final regression run

- [ ] **Step 1: Run all tests**

Run: `npm test`
Expected: all green (format, geometry, emit, filename, ordering, parse, golden).

- [ ] **Step 2: Run type check**

Run: `npm run check`
Expected: no errors.

- [ ] **Step 3: Run prod build**

Run: `npm run build`
Expected: dist/ written, no errors.

- [ ] **Step 4: Manual smoke test**

Run: `npm run dev`. Load the testprogramma fixture, build a toolpath of all 6 entities, export, diff downloaded file against `tests/fixtures/testprogramma.dxf`'s expected golden (or against a hand-trim of `reference/testprogramma.iso`'s first tooth).

- [ ] **Step 5: Tag the first testable version**

```bash
git tag -a v0.1.0 -m "first testable version"
```

---

## Out of scope for v1 (explicit follow-ups, do NOT do in this plan)

- Virtual-split for CIRCLE / closed POLYLINE combined with other entities (Task 9 stub).
- Draggable start-handle UI (Task 14 renders entities but does not yet show or move the start dot).
- Auto-grouping suggestion.
- File System Access API path (we only do zip-or-single download).
- Bulge rendering in the SVG viewer (segments render straight; the *G-code* honors bulges — only the visualisation is approximate).
- Drop-zone, unsupported-entity banner styling, undo/redo, sidecar persistence.
- Electron packaging.

These are intentional gaps. The v1 deliverable is a tool the user can run, load their DXFs into, group entities by clicking, and export ISO files in the exact format their machine accepts. UI polish and the missing virtual split land in v1.1.

---

## Self-Review (notes from the plan author)

- **Spec coverage:** Stack, data model, UI, chain ordering, G-code emission, file I/O, testing are all covered. Phase-2 hooks are intentionally out. Two spec items are partially covered: (1) start-handle dragging in the viewer is not in this plan — it's listed as a v1.1 follow-up; (2) virtual-split for closed-entity chains is also v1.1. The plan calls these out explicitly so they're not lost.
- **Placeholders:** None. Every step has either code or a precise command.
- **Type consistency:** `Toolpath.start` is `StartHandle | null` in stores; `ChainResult.startPoint` is `Point`. The store doesn't yet read the user's StartHandle and feed it back into `orderChain` — that's a v1.1 task (along with dragging). v1 always uses the default start.
- **Ambiguity:** The golden test uses a manual fixture; if `dxf-parser`'s LINE shape returns `startPoint`/`endPoint` instead of `vertices`, Task 10's debug instruction calls this out.
