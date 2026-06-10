# Audit Fixes (split.ts + export.ts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix three confirmed geometry bugs in `src/chain/split.ts` and one structural cleanup in `src/io/export.ts`, plus one doc line update, keeping 595 existing tests green and adding regression tests for each bug.

**Architecture:** All changes are isolated — two source files (`split.ts`, `export.ts`), two test files (`tests/split-project.test.ts`, `tests/export.test.ts`), one spec doc. `export.ts` refactor changes the return type of `buildFiles` which requires updating every caller that destructures or reads from the returned Map; callers in `tests/pierce-resolver.test.ts` and `tests/export.test.ts` use `'kind' in result` guards or direct `.get()` calls — they need to switch to `result.files.get()` after the refactor. The three geometry fixes are independent of the export refactor but share the same commit.

**Tech Stack:** TypeScript, Vitest, `src/chain/geometry.ts` helpers (`bulgeToArc`, `normalizeSweep`), no new dependencies.

---

## Orientation: The Bulge Convention

Before touching any code, internalize this. It is the ground truth verified in `src/chain/offset.ts:105`:

```
reversed ? -(vs[i + 1].bulge ?? 0) : (a.bulge ?? 0)
```

When iterating over a **reversed** vertex array (i.e. `vs = [...e.vertices].reverse()`), the bulge for traversal segment `vs[i] → vs[i+1]` comes from `-(vs[i+1].bulge ?? 0)` in the **original** reversed array, which is `-(arr[i+1].bulge ?? 0)` where `arr` is the reversed array. The **current** vertex's bulge is wrong because after reversal, the bulge "shifts forward" by one position and negates.

In `splitPolylineStep`, `vs` is already the reversed array when `reversed=true`. So the rule is:

- **Forward**: `bulge = vs[i].bulge ?? 0`  
- **Reversed** (vs is already reversed): `bulge = -(vs[i+1].bulge ?? 0)`

This applies to segment `vs[i] → vs[i+1]` in every loop over `vs`.

---

## File Map

| File | Action | What changes |
|------|--------|-------------|
| `src/chain/split.ts` | Modify | BUG 1 (lines ~634–638), BUG 2 (lines 383, 395, 554, 577), BUG 3 (line ~649) |
| `src/io/export.ts` | Modify | CLEANUP 4 — return `{ files, warnings }` instead of annotated Map |
| `tests/split-project.test.ts` | Modify | Add regression tests for BUG 1 + BUG 2/3 |
| `tests/export.test.ts` | Modify | Update all `buildFiles` call sites to use `.files`; add/update warnings assertions |
| `tests/pierce-resolver.test.ts` | Modify | Update `buildFiles` callers to use `.files` |
| `docs/superpowers/specs/2026-06-10-arbitrary-start-point-design.md` | Modify | CLEANUP 5 — replace live-follow sentence |

---

## Task 1: BUG 1 — Fix closed-polyline closing-segment split

**Files:**
- Modify: `src/chain/split.ts` — `splitPolylineStep` function (~lines 539–667)
- Modify: `tests/split-project.test.ts` — add a new describe block

### Background

When `e.closed=true`, `segCount = n`. The closing segment is `vs[n-1] → vs[0]` (in traversal order). When the split falls on this segment (`splitSegIdx === segCount - 1 === n - 1`), the loop:

```ts
for (let i = splitSegIdx + 1; i < n; i++) { ... }  // i = n; i < n → NEVER RUNS
```

…runs zero times. `vertsB` contains only the `splitPt` vertex — a degenerate single-vertex polyline. The caller gets an entity with one vertex and silently drops half the contour.

**Fix logic:** After the split-segment calculation, check `if (e.closed && splitSegIdx === segCount - 1)`:
- `vertsA` is built normally (vs[0..splitSegIdx], then splitPt). The closing segment was the last one, so vs[0..n-1] is ALL vertices; the loop `for i=0; i<=splitSegIdx` hits all of them. Correct.
- `vertsB` must be: `[splitPt (with secondHalfBulge), vs[0]]` — the remainder of the wrap from splitPt to vs[0].

For the non-closing-segment case, the existing code is correct.

- [ ] **Step 1.1: Write the failing test first**

Add this `describe` block at the END of `tests/split-project.test.ts`:

```ts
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
```

- [ ] **Step 1.2: Run the test to confirm it fails**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | grep -A3 "closing segment"
```

Expected: at least the "both halves are non-degenerate" and "entB contains remainder" tests FAIL with the existing code.

- [ ] **Step 1.3: Fix `splitPolylineStep` in `src/chain/split.ts`**

Find the `vertsB` construction block (after the `splitPt` computation, around line 634). The current code:

```ts
const vertsB: Array<{ x: number; y: number; bulge?: number }> = [];
vertsB.push({ x: splitPt.x, y: splitPt.y, bulge: secondHalfBulge !== 0 ? secondHalfBulge : undefined });
for (let i = splitSegIdx + 1; i < n; i++) {
  const bv = reversed ? -(vs[i].bulge ?? 0) : (vs[i].bulge ?? 0);
  vertsB.push({ x: vs[i].x, y: vs[i].y, bulge: bv !== 0 ? bv : undefined });
}
```

Replace with:

```ts
const vertsB: Array<{ x: number; y: number; bulge?: number }> = [];
vertsB.push({ x: splitPt.x, y: splitPt.y, bulge: secondHalfBulge !== 0 ? secondHalfBulge : undefined });
if (e.closed && splitSegIdx === segCount - 1) {
  // Closing segment: the segment wraps from vs[n-1] → vs[0]. After splitting,
  // the remainder (splitPt → vs[0]) is the only vertex we need to add.
  // vs[0] in traversal order is the original polyline's start vertex.
  const v0 = vs[0];
  const bv = reversed ? -(vs[1]?.bulge ?? 0) : (v0.bulge ?? 0);
  // vs[0]'s bulge in traversal order describes the segment vs[0]→vs[1], not the
  // closing segment. The closing-segment bulge was already captured in secondHalfBulge
  // (set on splitPt above). vs[0] itself is a terminal vertex with no outgoing segment,
  // so its bulge in the output is 0 / undefined.
  vertsB.push({ x: v0.x, y: v0.y });
} else {
  for (let i = splitSegIdx + 1; i < n; i++) {
    const bv = reversed ? -(vs[i + 1]?.bulge ?? 0) : (vs[i].bulge ?? 0);
    vertsB.push({ x: vs[i].x, y: vs[i].y, bulge: bv !== 0 ? bv : undefined });
  }
}
```

> **Note:** The `bv` local variable in the non-closing branch is also updated to fix BUG 2's shift — `reversed ? -(vs[i+1]?.bulge ?? 0)` instead of `-(vs[i].bulge ?? 0)`. We fix both bugs in the same edit to avoid a double-pass.

- [ ] **Step 1.4: Run the test to confirm it passes**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|closing segment)"
```

Expected: all "closed LWPOLYLINE, split on the closing segment" tests PASS.

- [ ] **Step 1.5: Run the full suite to confirm no regressions**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -8
```

Expected: `Tests 601 passed` (595 + 6 new tests).

---

## Task 2: BUG 2 — Fix reversed polyline bulge reads wrong vertex (projectOntoPolyline)

**Files:**
- Modify: `src/chain/split.ts` — `projectOntoPolyline` (lines 366–406)
- Modify: `tests/split-project.test.ts` — add reversed-polyline projection tests

### Background

`projectOntoPolyline` (line 371) does `const vs = reversed ? [...e.vertices].reverse() : e.vertices`. Then in two loops:

**Line 383 (segLen build loop):**
```ts
const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
```
Here `a = vs[i]`. When `reversed=true`, `vs` is already reversed. Per the convention, `bulge` for traversal segment `vs[i]→vs[i+1]` is `-(vs[i+1].bulge ?? 0)`. **Bug: using `a.bulge` (current vertex) instead of `vs[i+1].bulge` (next vertex).**

**Line 395 (segment projection loop):**
```ts
const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
```
Same bug, same fix needed.

- [ ] **Step 2.1: Write failing tests**

Add this `describe` block to `tests/split-project.test.ts`:

```ts
// ── BUG 2 regression: reversed polyline with bulge — correct arc projected ───

describe('projectOntoWalk — reversed LWPOLYLINE with bulge', () => {
  // Two-vertex polyline: (0,0)→(2,0) with bulge=1.0 (CCW semicircle, center=(1,0), r=1).
  // Forward traversal: arc bows in -Y direction (center=(1,0), entering from (0,0)).
  // The top of the arc (in the -Y direction) is (1,-1) at t=0.5.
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
    // Forward traversal: from (0,0) to (2,0) with bulge=1.0 (CCW arc).
    // bulgeToArc with bulge=1: center=(1,0), r=1, arc from angle=π to 0 sweeping CCW
    // (DXF CCW convention: start at (0,0)=angle π, end at (2,0)=angle 0,
    //  but actually from the west point (angle π) sweeping CCW through (1,-1) at angle 3π/2 to east (angle 0/2π)).
    // Wait — let's be precise: bulge=1 (positive) → CCW arc.
    // bulgeToArc((0,0),(2,0),1): chord midpoint=(1,0), sagitta=1, r=1, center=(1,0).
    // startAngle = atan2(0-0, 0-1) = π, endAngle = atan2(0-0, 2-1) = 0 (= 2π CCW), ccw=true.
    // The arc nadir at (1,-1) corresponds to angle = 3π/2 = -π/2.
    // t=0.5 along the CCW arc from π to 2π: mid-angle = π + (π/2) = 3π/2. cos(3π/2)=0, sin(3π/2)=-1.
    // So (1+1*0, 0+1*(-1)) = (1,-1). Correct.
    const proj = projectOntoWalk(makeWalk(false), { x: 1, y: -2 });
    expect(proj.point.x).toBeCloseTo(1, 3);
    expect(proj.point.y).toBeCloseTo(-1, 3);
    expect(proj.t).toBeCloseTo(0.5, 3);
  });

  it('reversed: projection of (1,-2) lands on the SAME geometric point (1,-1)', () => {
    // Reversed traversal: from (2,0) to (0,0). The arc is the same geometry (same circle),
    // just traversed in reverse. The nearest point to (1,-2) must still be (1,-1).
    // BUG: with the wrong bulge read, the reversed traversal uses (0,0).bulge=1.0 instead
    // of -(vs[i+1].bulge ?? 0)=0 (since vs[1] in reversed array is (0,0) with bulge=1.0,
    // but vs[i+1] when reversed = original vs[0] = {bulge:1.0}, negated = -1.0).
    // Actually let's just check the geometric result: nearest point must be (1,-1) regardless.
    const proj = projectOntoWalk(makeWalk(true), { x: 1, y: -2 });
    expect(proj.point.x).toBeCloseTo(1, 3);
    expect(proj.point.y).toBeCloseTo(-1, 3);
  });

  it('reversed: t for (1,-2) is complementary to forward t (forward t≈0.5, reversed t≈0.5)', () => {
    // For a symmetric arc split at the midpoint, both forward and reversed should give t≈0.5.
    const fwd = projectOntoWalk(makeWalk(false), { x: 1, y: -2 });
    const rev = projectOntoWalk(makeWalk(true), { x: 1, y: -2 });
    // For this symmetric case, both t values should be ≈0.5
    expect(fwd.t).toBeCloseTo(0.5, 3);
    expect(rev.t).toBeCloseTo(0.5, 3);
  });
});
```

- [ ] **Step 2.2: Run to confirm it fails**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | grep -E "(reversed LWPOLYLINE|FAIL|PASS)" | head -20
```

Expected: "reversed: projection of (1,-2) lands on the SAME geometric point (1,-1)" FAILS or produces wrong coordinates.

- [ ] **Step 2.3: Fix lines 383 and 395 in `src/chain/split.ts`**

In `projectOntoPolyline`, the two `bulge` reads in the `for (let i = 0; i < segCount; i++)` loop. Current code at both lines 383 and 395:

```ts
const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
```

Replace **both** with (note: `a = vs[i]`, `b = vs[(i+1)%n]`):

```ts
// Convention (matches offset.ts:105): for reversed traversal, the bulge for
// segment vs[i]→vs[i+1] lives on vs[i+1] in the (already-reversed) array,
// negated. For forward, it lives on vs[i] (= a).
const bulge = reversed ? -(vs[(i + 1) % n]?.bulge ?? 0) : (a.bulge ?? 0);
```

There are exactly two places to change — one in the `segLens` build loop, one in the `segResult` loop.

- [ ] **Step 2.4: Run the tests to confirm they pass**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | grep -E "(reversed LWPOLYLINE|FAIL|PASS)" | head -20
```

Expected: all three "reversed LWPOLYLINE with bulge" tests PASS.

- [ ] **Step 2.5: Run the full suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -8
```

Expected: all tests pass (count grows by 3).

---

## Task 3: BUG 2 (cont.) — Fix reversed bulge reads in `splitPolylineStep` (lines 554, 577)

**Files:**
- Modify: `src/chain/split.ts` — `splitPolylineStep` function (lines 554, 577)
- Modify: `tests/split-project.test.ts` — add split-reversed tests

### Background

Inside `splitPolylineStep`, `vs` is already reversed when `reversed=true`. The same convention applies:

**Line 554 (segLen build loop, same structure as projectOntoPolyline):**
```ts
const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
```

**Line 577 (split-segment bulge):**
```ts
const bulge = reversed ? -(segA.bulge ?? 0) : (segA.bulge ?? 0);
```
`segA = vs[splitSegIdx]`. When reversed, the correct bulge for the segment `segA → segB` (where `segB = vs[splitSegIdx+1]`) is `-(segB.bulge ?? 0)` i.e. `-(vs[splitSegIdx+1].bulge ?? 0)`.

**Also line 611 (vertsA vertex bulge read):**
```ts
const bv = reversed ? -(vs[i].bulge ?? 0) : (vs[i].bulge ?? 0);
```
This reads the bulge for segment `vs[i] → vs[i+1]` in traversal-forward coordinates. When reversed, the bulge for segment `vs[i] → vs[i+1]` (traversal direction) lives on `vs[i+1]` (next vertex in the already-reversed array), negated: `-(vs[i+1]?.bulge ?? 0)`.

> Line 611 is inside `vertsA` construction: `for (let i = 0; i <= splitSegIdx; i++)`. The bulge on `vertsA[k]` describes the segment from `vertsA[k]` to `vertsA[k+1]`, i.e. `vs[i]→vs[i+1]` in traversal order. The same convention applies.

- [ ] **Step 3.1: Write failing tests for split reversed bulge**

Add to `tests/split-project.test.ts`:

```ts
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
    // For reversed, traversal end of entA is the split point.
    // reversed=true: DXF order is original; traversal end of entA is DXF start (vs[0]).
    // Actually after toEntityVerts, the DXF entity is stored in DXF order.
    // entA traversal: (2,0) → splitPt, reversed=true → DXF start=splitPt, DXF end=(2,0).
    // So traversal end = DXF start = entA.entity.vertices[0].
    // entB traversal: splitPt → (0,0), reversed=true → DXF start=(0,0), DXF end=splitPt.
    // So traversal start = DXF end = entB.entity.vertices[last].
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
```

- [ ] **Step 3.2: Run to confirm failures**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | grep -E "(reversed LWPOLYLINE with bulge|FAIL)" | head -20
```

Expected: "t=0.5: halves meet at arc midpoint" and "half lengths sum" FAIL.

- [ ] **Step 3.3: Fix lines 554, 577, and 611 in `src/chain/split.ts`**

**Line 554** — in the `segLens` build loop inside `splitPolylineStep`:

Current:
```ts
const bulge = reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0);
```

Replace with:
```ts
// Convention (matches offset.ts:105 + projectOntoPolyline): for reversed vs
// (already reversed array), bulge for segment vs[i]→vs[i+1] lives on vs[i+1], negated.
const bulge = reversed ? -(vs[(i + 1) % n]?.bulge ?? 0) : (a.bulge ?? 0);
```

**Line 577** — the split-segment bulge (`segA = vs[splitSegIdx]`, `segB = vs[(splitSegIdx+1)%n]`):

Current:
```ts
const bulge = reversed ? -(segA.bulge ?? 0) : (segA.bulge ?? 0);
```

Replace with:
```ts
// Convention: for reversed traversal, bulge for segment segA→segB lives on segB, negated.
const bulge = reversed ? -(segB.bulge ?? 0) : (segA.bulge ?? 0);
```

**Line 611** — in the `vertsA` build loop (`for (let i = 0; i <= splitSegIdx; i++)`):

Current:
```ts
const bv = reversed ? -(vs[i].bulge ?? 0) : (vs[i].bulge ?? 0);
```

Replace with:
```ts
// Convention: for reversed vs, bulge for segment vs[i]→vs[i+1] lives on vs[i+1], negated.
const bv = reversed ? -(vs[i + 1]?.bulge ?? 0) : (vs[i].bulge ?? 0);
```

- [ ] **Step 3.4: Run tests to confirm they pass**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | tail -20
```

Expected: all split-project tests pass.

---

## Task 4: BUG 3 — Fix `toEntityVerts` reversed bulge shift (line ~649)

**Files:**
- Modify: `src/chain/split.ts` — `toEntityVerts` closure inside `splitPolylineStep`

### Background

`toEntityVerts` converts traversal-order vertices back to DXF-order vertices when `reversed=true`. Current code (line ~646–651):

```ts
const toEntityVerts = (tv: typeof vertsA): typeof vertsA =>
  reversed ? [...tv].reverse().map((v, i, arr) => {
    const nextBulge = i > 0 ? -(arr[i - 1].bulge ?? 0) : 0;
    return { x: v.x, y: v.y, bulge: nextBulge !== 0 ? nextBulge : undefined };
  }) : tv;
```

The reversal logic: given traversal-order vertices `[T0, T1, T2, …, Tk]`, DXF order is `[Tk, Tk-1, …, T0]`. In DXF order, the segment at DXF index `i` goes from `arr[i]` to `arr[i+1]`. In traversal order, that segment was `T[k-i] → T[k-i-1]`. The traversal-order bulge for that segment was stored on `T[k-i]`, which in the reversed (DXF) array is `arr[i]`. After negation: `-(arr[i].bulge ?? 0)`.

But the current code uses `arr[i-1]` (previous DXF vertex, not current). Finding: `arr[i-1]` in DXF order = `T[k-(i-1)] = T[k-i+1]` — one step in the wrong direction.

**Fix:** Use `arr[i]` (current DXF vertex, = the traversal-source vertex for this DXF segment), negated:

```ts
const toEntityVerts = (tv: typeof vertsA): typeof vertsA =>
  reversed ? [...tv].reverse().map((v, i, arr) => {
    // DXF segment i (arr[i]→arr[i+1]) corresponds to traversal segment
    // T[k-i]→T[k-i-1]; its traversal-order bulge is stored on arr[i] (= T[k-i]).
    // In DXF storage, bulge sign flips (reversed) and lives on the same vertex.
    const dxfBulge = i < arr.length - 1 ? -(arr[i].bulge ?? 0) : 0;
    return { x: v.x, y: v.y, bulge: dxfBulge !== 0 ? dxfBulge : undefined };
  }) : tv;
```

Note: `i < arr.length - 1` prevents the last DXF vertex (which has no outgoing segment) from carrying a stale bulge.

- [ ] **Step 4.1: Verify the BUG 2/3 tests from Task 3 still fail on this**

The `toEntityVerts` bug means the synthesized entity stored for reversed polylines carries wrong bulge values — the BUG 2/3 regression tests already exercise this (the "arc midpoint" test checks the entity geometry produced by `splitStepAt`).

If the Task 3 tests pass after Steps 3.3, it means the `toEntityVerts` bug may have been partially masked. Re-run to check:

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/split-project.test.ts --reporter=verbose 2>&1 | grep -E "(reversed LWPOLYLINE with bulge|FAIL|PASS)"
```

If any test still fails after Task 3's fixes, it is due to `toEntityVerts`. Proceed to Step 4.2.

- [ ] **Step 4.2: Apply the `toEntityVerts` fix**

In `src/chain/split.ts`, find the `toEntityVerts` closure (around line 645):

Current:
```ts
const toEntityVerts = (tv: typeof vertsA): typeof vertsA =>
  reversed ? [...tv].reverse().map((v, i, arr) => {
    // When reversing vertex order, bulge signs flip and the bulge attribute
    // moves to the preceding vertex (now the next in DXF order).
    const nextBulge = i > 0 ? -(arr[i - 1].bulge ?? 0) : 0;
    return { x: v.x, y: v.y, bulge: nextBulge !== 0 ? nextBulge : undefined };
  }) : tv;
```

Replace with:
```ts
const toEntityVerts = (tv: typeof vertsA): typeof vertsA =>
  reversed ? [...tv].reverse().map((v, i, arr) => {
    // DXF segment at index i (arr[i]→arr[i+1]) corresponds to traversal segment
    // T[k-i]→T[k-i-1] (where k = arr.length-1). Its traversal bulge lives on
    // arr[i] (= T[k-i]). DXF convention: negate the bulge when reversing direction.
    // The last DXF vertex (terminal) has no outgoing segment → bulge=0.
    const dxfBulge = i < arr.length - 1 ? -(arr[i].bulge ?? 0) : 0;
    return { x: v.x, y: v.y, bulge: dxfBulge !== 0 ? dxfBulge : undefined };
  }) : tv;
```

- [ ] **Step 4.3: Run the full test suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -8
```

Expected: all tests pass.

---

## Task 5: CLEANUP 4 — `buildFiles` returns `{ files, warnings }` instead of annotated Map

**Files:**
- Modify: `src/io/export.ts` — `buildFiles` function signature and body
- Modify: `tests/export.test.ts` — all `buildFiles` result usages
- Modify: `tests/pierce-resolver.test.ts` — all `buildFiles` result usages

### Background

Current: `buildFiles` returns `Map<string,string> | {kind:'invalid', errors}`, and attaches warnings by casting to `Map<string,string> & {warnings: ExportValidationWarning[]}`. This is a type-cast side channel.

**New return type:**

```ts
export type BuildFilesResult =
  | { kind: 'ok'; files: Map<string, string>; warnings: ExportValidationWarning[] }
  | { kind: 'invalid'; errors: ExportValidationError[] };
```

Update `buildFiles` signature:
```ts
export function buildFiles(
  toolpaths: Toolpath[],
  ctx?: BuildFilesContext,
): BuildFilesResult
```

Update `exportToolpaths` caller in `export.ts`.

- [ ] **Step 5.1: Update the `buildFiles` signature and body**

In `src/io/export.ts`:

1. Add `BuildFilesResult` export type after `ExportResult`:

```ts
export type BuildFilesResult =
  | { kind: 'ok'; files: Map<string, string>; warnings: ExportValidationWarning[] }
  | { kind: 'invalid'; errors: ExportValidationError[] };
```

2. Change `buildFiles` signature from:

```ts
export function buildFiles(
  toolpaths: Toolpath[],
  ctx?: BuildFilesContext,
): Map<string, string> | { kind: 'invalid'; errors: ExportValidationError[] } {
```

to:

```ts
export function buildFiles(
  toolpaths: Toolpath[],
  ctx?: BuildFilesContext,
): BuildFilesResult {
```

3. Change the success return at the bottom of `buildFiles` (the two lines that attach warnings):

Current:
```ts
  // Attach non-blocking warnings to the file map.
  (out as Map<string, string> & { warnings: ExportValidationWarning[] }).warnings = warnings;
  return out;
```

Replace with:
```ts
  return { kind: 'ok', files: out, warnings };
```

4. Update all `return { kind: 'invalid', errors }` lines inside `buildFiles` — they already return the right shape, no change needed.

5. Update `exportToolpaths` (the only production caller) in the same file:

Current:
```ts
  const built = buildFiles(selected, { ... });
  if ('kind' in built) return built;

  // Always zip ...
  const zip = new JSZip();
  for (const [name, text] of built) zip.file(name, text);
  // ...
  // Propagate non-blocking warnings from the file-build step.
  const builtWarnings = (built as Map<string, string> & { warnings?: ExportValidationWarning[] }).warnings;
  return { kind: 'success', count: built.size, warnings: builtWarnings?.length ? builtWarnings : undefined };
```

Replace with:
```ts
  const built = buildFiles(selected, { ... });
  if (built.kind === 'invalid') return built;

  // Always zip ...
  const zip = new JSZip();
  for (const [name, text] of built.files) zip.file(name, text);
  // ...
  return { kind: 'success', count: built.files.size, warnings: built.warnings.length ? built.warnings : undefined };
```

- [ ] **Step 5.2: Update `tests/export.test.ts` — all `buildFiles` result usages**

Every usage in `export.test.ts` follows one of these patterns:

**Pattern A** — error path:
```ts
const result = buildFiles([tp], ctx);
expect('kind' in result).toBe(true);
if (!('kind' in result)) throw new Error('expected invalid');
expect(result.kind).toBe('invalid');
```

These stay mostly the same — `buildFiles` now always has `kind` in the result. Update to:
```ts
const result = buildFiles([tp], ctx);
expect(result.kind).toBe('invalid');
if (result.kind !== 'invalid') throw new Error('expected invalid');
```

**Pattern B** — success path (Map usage):
```ts
const result = buildFiles([tp], ctx);
if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
const isoKeys = Array.from(result.keys()).filter(...)
// ...
result.get(...)
result.size
```

Update to:
```ts
const result = buildFiles([tp], ctx);
if (result.kind !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(result)}`);
const isoKeys = Array.from(result.files.keys()).filter(...)
// ...
result.files.get(...)
result.files.size
```

Go through ALL occurrences in `export.test.ts` (I1 through I5 sections) and apply the above.

- [ ] **Step 5.3: Update `tests/pierce-resolver.test.ts` — all `buildFiles` result usages**

The pierce-resolver test uses these patterns:

```ts
const files = buildFiles([makeToolpath(null)], { ... });
expect('kind' in files ? (files as { kind: string }).kind : 'ok').not.toBe('invalid');
if (!('kind' in files)) { ... files.get(...) ... }
```

And:
```ts
expect(autoFiles.size).toBe(manualFiles.size);
for (const [filename, autoText] of autoFiles) { ... }
```

Update to:
```ts
const result = buildFiles([makeToolpath(null)], { ... });
expect(result.kind).not.toBe('invalid');
if (result.kind === 'ok') { ... result.files.get(...) ... }
```

And:
```ts
if (result.kind !== 'ok') throw new Error('expected ok');
const files = result.files;
```

Apply to all occurrences in `pierce-resolver.test.ts`.

- [ ] **Step 5.4: TypeScript check**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
```

Expected: zero errors.

- [ ] **Step 5.5: Run the full test suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -8
```

Expected: all tests pass.

---

## Task 6: CLEANUP 5 — Update spec doc live-follow sentence

**Files:**
- Modify: `docs/superpowers/specs/2026-06-10-arbitrary-start-point-design.md` — line ~55

- [ ] **Step 6.1: Replace the live-follow sentence**

In `docs/superpowers/specs/2026-06-10-arbitrary-start-point-design.md`, find the section under `## 2. UI — drag interaction`:

Current text (lines 54–55):
```
- Direction arrow, lead-in preview, auto-pierce ghost, and the amber tab
  marker live-follow during the drag (they derive from the resolved walk).
```

Replace with:
```
- During drag only the start dot tracks the cursor (dot-only preview, projected onto the contour); direction arrow, lead-in, tab marker, and pierce ghost update on release (deliberate tradeoff — see plan).
```

- [ ] **Step 6.2: Verify no tests broken**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -5
```

---

## Task 7: Final verification and commit

- [ ] **Step 7.1: Full test suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -8
```

Expected: `Tests NNN passed` where NNN ≥ 595 + new tests (≈ 607+).

- [ ] **Step 7.2: TypeScript strict check**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
```

Expected: zero errors.

- [ ] **Step 7.3: Build check**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1 | tail -15
```

Expected: build succeeds (2 pre-existing Svelte warnings are OK).

- [ ] **Step 7.4: Stage and commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add \
  src/chain/split.ts \
  src/io/export.ts \
  tests/split-project.test.ts \
  tests/export.test.ts \
  tests/pierce-resolver.test.ts \
  docs/superpowers/specs/2026-06-10-arbitrary-start-point-design.md
```

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git commit -m "$(cat <<'EOF'
fix(split): closed-polyline closing-segment split + reversed-bulge convention; buildFiles returns {files,warnings}

BUG 1: splitPolylineStep on the closing segment of a closed polyline produced
a degenerate 1-vertex entB (loop ran 0 times). Fix: explicit closing-segment
case appends [splitPt, vs[0]] as entB.

BUG 2: projectOntoPolyline and splitPolylineStep read bulge from the current
traversal vertex (vs[i]) for reversed walks; convention (established in
offset.ts:105) requires -(vs[i+1].bulge ?? 0). Fixed all four sites (lines
383, 395, 554, 577).

BUG 3: toEntityVerts used arr[i-1] when converting traversal-order back to DXF
order for reversed polylines; correct source is arr[i] (current DXF vertex =
traversal source vertex for that segment).

CLEANUP 4: buildFiles now returns {kind:'ok'|'invalid', files?, warnings?}
instead of an annotated Map side-channel. All callers updated.

CLEANUP 5: spec doc — replace live-follow sentence with dot-only-preview note.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step 7.5: Verify commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git log --oneline -3
```

---

## Self-Review

**Spec coverage check:**

| Spec requirement | Task covering it |
|---|---|
| BUG 1: closed-polyline closing-segment produces degenerate entB | Tasks 1.1–1.5 |
| BUG 2: reversed polyline reads wrong vertex at lines 383, 395, 554, 577 | Tasks 2.3, 3.3 |
| BUG 3: toEntityVerts reversed bulge shift uses arr[i-1] not arr[i+1] | Task 4.2 |
| CLEANUP 4: buildFiles Map side-channel → `{files, warnings}` | Task 5 |
| CLEANUP 5: spec doc live-follow sentence | Task 6 |
| VERIFY: npm test, tsc --noEmit, npm run build | Task 7 |
| Commit message format | Task 7.4 |

**Placeholder scan:** No TBD, no "implement later", no "similar to above" — all code blocks are complete.

**Type consistency:**
- `BuildFilesResult` is introduced in Step 5.1 and used identically in Steps 5.2 and 5.3.
- `result.files` and `result.warnings` are accessed consistently throughout.
- `splitStepAt` signature unchanged — tests import it the same way.
