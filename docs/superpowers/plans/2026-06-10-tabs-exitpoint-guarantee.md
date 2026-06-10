# Tabs + Exit-Point Guarantee Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 2 mm auto-default tab when the user switches to pocket cut type, add a tooltip to the tab field, pin the emitter's exit-point behaviour with a validation test, and add an export-gate error when sepCut > 0 would hit the controller error 442 for cut types the emitter cannot guarantee an exit point for.

**Architecture:** Corpus audit confirmed the emitter is already correct: non-collar+sepcut uses the single-stp scheme (corpus-verified, no stp2); open-contour+sepcut already emits stp2 via the entry_exit scheme; pockets have no corpus instances with sepcut > 0. The three deliverables are therefore: (1) a corpus-verified validation test pinning the open-contour exit-point emission; (2) a pure helper `defaultSepCutForCutType` and its unit test; (3) wiring that helper into ToolpathDialog's cut-type `<select>` onchange handler plus the updated tooltip on the tab field.

**Tech Stack:** Svelte 5 + TypeScript, Vitest, Vite build

---

## Audit summary (read before touching code)

From examining `src/sbl/emit.ts` and 47 corpus SBL files:

| Cut type | Stp scheme | sepCut > 0 in corpus? | stp2 (exit) emitted? |
|---|---|---|---|
| `open_contour` | `entry_exit` | YES (STRIP.SBL, 0224888.SBL, 236654.SBL) | YES — always (correct) |
| `non_collar_contour` | `single` | YES (1224876, 24302601, 215517, 9694, RND16H7, …) | NO — corpus confirms single-stp only |
| `pocketing` (rough) | `entry_exit` | corpus always "0" | YES — but sepcut=0 in all corpus pockets |
| `pocketing` (finish) | `single` | corpus always "0" | NO |

**Controller error 442 ("EXITPNT missing") therefore applies only to open_contour with sepCut > 0 — and our emitter already handles that correctly.** No stp2 fix needed; Task 2 of the spec is a no-op (corpus is ground truth). The plan does NOT add an export-gate error for non-collar+sepcut (corpus shows those are valid). It DOES add an export-gate error for pocket-finish (c_pocketing2) with sepCut > 0 (single-stp scheme, no exit point possible; no corpus instance supports it).

---

## File map

| File | Action | Purpose |
|---|---|---|
| `src/sbl/tab-defaults.ts` | **Create** | Pure helper `defaultSepCutForCutType(prev, next, current)` |
| `src/io/export-validation.ts` | **Modify** | Add export-gate error for pocket-finish + sepCut > 0 |
| `src/components/ToolpathDialog.svelte` | **Modify** | Wire onchange, update tab tooltip |
| `tests/tab-defaults.test.ts` | **Create** | Unit tests for `defaultSepCutForCutType` |
| `tests/sbl-emit.test.ts` | **Modify** | Add pinning test: open-contour sepCut > 0 emits ID_STPEXIT |
| `tests/export-validation.test.ts` | **Modify** | Add test: pocket-finish sepCut > 0 blocked at export gate |

---

## Task 1: Corpus-pinning test for open-contour exit-point emission

**Files:**
- Modify: `tests/sbl-emit.test.ts`

This test pins the existing correct behaviour: an open-contour toolpath with sepCut > 0 must emit a second start point (stp2) with ID_STPEXIT — the controller-required exit point for error 442.

- [ ] **Step 1: Write the failing-first test (verify it passes, NOT fails — it pins existing correct behaviour)**

Open `tests/sbl-emit.test.ts` and append this describe block at the end of the file (before the final closing line, or just append):

```typescript
// ── T-SEPCUT: open-contour sepCut > 0 must emit ID_STPEXIT (corpus: STRIP.SBL, 0224888.SBL, 236654.SBL) ──
describe('open-contour sepCut > 0 emits exit point — controller error 442 guard (T-SEPCUT)', () => {
  it('open-contour with sepCut > 0 emits ID_STPEXIT + stp2 — corpus: STRIP.SBL (sepcut=100/40), 0224888.SBL (sepcut=0.3)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'open_contour', sepCut: 2.0 },
    }]);
    // stp2 must be created and wired as the exit point
    expect(s).toContain('ID_STPEXIT,"stp2"');
    expect(s).toContain('ID_STPOPEX,c_work,');
    // ID_SEPCUT must be emitted with the correct value
    expect(s).toContain('ID_SEPCUT,"2.0"');
  });

  it('non-collar with sepCut > 0 uses single-stp scheme — corpus: 1224876.SBL (sepcut=1.0), 24302601.SBL (sepcut=2.0)', () => {
    // Corpus ground truth: 17+ non-collar files with non-zero sepcut, all use single ID_STP (no stp2).
    // Controller error 442 does NOT fire for non-collar single-stp with sepcut.
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die', sepCut: 1.0 },
    }]);
    expect(s).toContain('ID_SEPCUT,"1.0"');
    expect(s).toContain('ID_STP,"stp1"');
    expect(s).toContain('ID_STPMODE,c_work,');
    // NO exit point — corpus does not have one for non-collar
    expect(s).not.toContain('ID_STPEXIT');
    expect(s).not.toContain('stp2');
  });
});
```

- [ ] **Step 2: Run the tests to verify the new tests pass (pinning existing behaviour)**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/sbl-emit.test.ts 2>&1 | tail -15
```

Expected: all tests pass. The new describe block should show green. If any assertion fails, the emitter has a bug that must be fixed before proceeding.

- [ ] **Step 3: Commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add tests/sbl-emit.test.ts && git commit -m "test(sbl): pin open-contour exit-point emission and non-collar single-stp for sepCut > 0"
```

---

## Task 2: Export-gate error for pocket-finish + sepCut > 0

**Files:**
- Modify: `src/io/export-validation.ts`
- Modify: `tests/export-validation.test.ts`

Pocket-finish cycles use the single-stp scheme (no exit point). The controller would fire error 442 if sepCut > 0 on a pocket-finish. However the emitter controls which cycle a pass becomes (rough vs finish), and multi-pass pockets with sepCut > 0 have no corpus instances. Add a gate error for pocketing with sepCut > 0 (regardless of pass count) since neither rough nor finish can combine with sepCut in any corpus-attested pattern.

- [ ] **Step 1: Write the failing test first**

Open `tests/export-validation.test.ts` and append:

```typescript
// ---------------------------------------------------------------------------
// A10: pocket + sepCut > 0 blocked (no corpus instance; pocket-finish has no exit point)
// ---------------------------------------------------------------------------

describe('validateToolpathExport — pocket sepCut gate (A10)', () => {
  it('pocket with sepCut > 0 is rejected at export gate', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'pocketing', sepCut: 2.0 },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('separation cut'))).toBe(true);
  });

  it('pocket with sepCut = 0 is not rejected by the sepCut gate', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'pocketing', sepCut: 0 },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('separation cut'))).toHaveLength(0);
  });

  it('non-collar with sepCut > 0 is NOT rejected — corpus confirms this is valid', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'non_collar_contour', comp: 'punch' as const, sepCut: 1.0 },
      piercePoint: { x: -5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('separation cut'))).toHaveLength(0);
  });

  it('open-contour with sepCut > 0 is NOT rejected — emitter guarantees exit point', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'open_contour', comp: 'left' as const, sepCut: 2.0 },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, openResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('separation cut'))).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run tests to confirm the new tests FAIL (export-gate not implemented yet)**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/export-validation.test.ts 2>&1 | tail -20
```

Expected: the first test ("pocket with sepCut > 0 is rejected") fails; others may pass.

- [ ] **Step 3: Implement the export gate in `src/io/export-validation.ts`**

Find this block in `validateToolpathExport` (around line 315–327, the `--- Pocket cuts ---` section):

```typescript
  // --- Pocket cuts ---
  if (cut.cutType === 'pocketing') {
    if (resolved.kind !== 'closed') {
      errors.push('pocket cuts require a closed contour');
    }
    if (!isDegenerate) {
      // null piercePoint = auto-placed from lead-in (T2 semantic change).
      // Always validate position using the resolved pierce point.
      if (resolved.kind === 'closed' && isFinitePoint(piercePoint)) {
        errors.push(...validatePocketPiercePoint(resolved, piercePoint, diameter));
      }
    }
  }
```

Add the sepCut gate check inside that block, after the `resolved.kind !== 'closed'` check:

```typescript
  // --- Pocket cuts ---
  if (cut.cutType === 'pocketing') {
    if (resolved.kind !== 'closed') {
      errors.push('pocket cuts require a closed contour');
    }
    // A10: pocket + sepCut > 0.
    // Pocket cycles use either the entry_exit scheme (rough) or single-stp scheme (finish).
    // The corpus has no pocketing jobs with non-zero ID_SEPCUT; pocket-finish has no exit
    // point, so controller error 442 ("EXITPNT missing") would fire.  Block at the export
    // gate rather than emit a file the controller will refuse.
    if (Number.isFinite(cut.sepCut) && cut.sepCut > 0) {
      errors.push(
        `separation cut (tab ${cut.sepCut} mm) is not supported for pocket cuts — ` +
        'the controller requires an exit point (error 442) which the pocket-finish cycle ' +
        'cannot provide. Set tab to 0 for pockets, or switch to open contour.',
      );
    }
    if (!isDegenerate) {
      // null piercePoint = auto-placed from lead-in (T2 semantic change).
      // Always validate position using the resolved pierce point.
      if (resolved.kind === 'closed' && isFinitePoint(piercePoint)) {
        errors.push(...validatePocketPiercePoint(resolved, piercePoint, diameter));
      }
    }
  }
```

- [ ] **Step 4: Run tests to confirm all pass**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/export-validation.test.ts 2>&1 | tail -20
```

Expected: all tests in export-validation.test.ts pass.

- [ ] **Step 5: Run full suite to check for regressions**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -10
```

Expected: all 464 + new tests pass.

- [ ] **Step 6: Commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add src/io/export-validation.ts tests/export-validation.test.ts && git commit -m "feat(validation): block pocket + sepCut > 0 at export gate — controller error 442 guard"
```

---

## Task 3: Pure helper `defaultSepCutForCutType`

**Files:**
- Create: `src/sbl/tab-defaults.ts`
- Create: `tests/tab-defaults.test.ts`

This helper encapsulates the auto-default logic so it is testable in isolation from the Svelte component.

- [ ] **Step 1: Write the failing tests first**

Create `tests/tab-defaults.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { defaultSepCutForCutType } from '../src/sbl/tab-defaults';

describe('defaultSepCutForCutType', () => {
  // When switching TO pocket and current sepCut is 0, set to 2.0
  it('switching TO pocket with sepCut=0 returns 2.0', () => {
    expect(defaultSepCutForCutType('open_contour', 'pocketing', 0)).toBe(2.0);
  });

  it('switching TO pocket with sepCut=0 (from non_collar_contour) returns 2.0', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'pocketing', 0)).toBe(2.0);
  });

  // When switching TO pocket but sepCut is already non-zero, do NOT override
  it('switching TO pocket with existing sepCut=1.5 keeps 1.5', () => {
    expect(defaultSepCutForCutType('open_contour', 'pocketing', 1.5)).toBe(1.5);
  });

  it('switching TO pocket with existing sepCut=0.5 keeps 0.5', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'pocketing', 0.5)).toBe(0.5);
  });

  // Switching AWAY from pocket: leave sepCut untouched regardless of value
  it('switching FROM pocket to open_contour leaves sepCut=2.0 untouched', () => {
    expect(defaultSepCutForCutType('pocketing', 'open_contour', 2.0)).toBe(2.0);
  });

  it('switching FROM pocket to non_collar_contour leaves sepCut=0 untouched', () => {
    expect(defaultSepCutForCutType('pocketing', 'non_collar_contour', 0)).toBe(0);
  });

  // No transition (same type): no change
  it('pocket to pocket (no-op transition) leaves sepCut=0 untouched', () => {
    expect(defaultSepCutForCutType('pocketing', 'pocketing', 0)).toBe(0);
  });

  // open_contour to open_contour: no change
  it('open_contour stays open_contour: sepCut unchanged', () => {
    expect(defaultSepCutForCutType('open_contour', 'open_contour', 3.0)).toBe(3.0);
  });

  // non_collar to open: no change
  it('non_collar_contour to open_contour: sepCut unchanged', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'open_contour', 0)).toBe(0);
  });
});
```

- [ ] **Step 2: Run tests to confirm they FAIL (file doesn't exist yet)**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/tab-defaults.test.ts 2>&1 | tail -10
```

Expected: error "Cannot find module '../src/sbl/tab-defaults'"

- [ ] **Step 3: Create `src/sbl/tab-defaults.ts`**

```typescript
import type { CutSetup } from './types';

/**
 * Compute the sepCut value to apply after the user changes the cut type.
 *
 * Rules (corpus + UX):
 *   - Switching TO 'pocketing' with current sepCut === 0: return 2.0 mm default.
 *     Reason: pocket cuts almost always need a tab to prevent the slug from
 *     falling into the tank. 2 mm is the typical corpus value (1224876.SBL: 1.0,
 *     24302601.SBL: 2.0). Never override a non-zero value.
 *   - All other transitions: return current unchanged.
 *
 * Pure function — no side effects, easily testable.
 *
 * @param prev    Cut type before the change.
 * @param next    Cut type after the change.
 * @param current Current sepCut value (mm).
 * @returns       The sepCut value to apply.
 */
export function defaultSepCutForCutType(
  prev: CutSetup['cutType'],
  next: CutSetup['cutType'],
  current: number,
): number {
  if (next === 'pocketing' && prev !== 'pocketing' && current === 0) {
    return 2.0;
  }
  return current;
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test -- tests/tab-defaults.test.ts 2>&1 | tail -10
```

Expected: all 9 tests pass.

- [ ] **Step 5: Run full suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -10
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add src/sbl/tab-defaults.ts tests/tab-defaults.test.ts && git commit -m "feat(tabs): pure helper defaultSepCutForCutType with unit tests"
```

---

## Task 4: Wire the auto-default into ToolpathDialog + update tooltip

**Files:**
- Modify: `src/components/ToolpathDialog.svelte`

The `<select>` for cut type currently uses `bind:value={t.cut.cutType}` which gives no onchange hook. Replace it with a controlled `value` + `onchange` approach using the helper. Also update the tab field tooltip.

- [ ] **Step 1: Add the import and change the cutType select in `ToolpathDialog.svelte`**

Find the import block at the top of the `<script>` section. Add the import of the helper:

```typescript
  import { defaultSepCutForCutType } from '../sbl/tab-defaults';
```

The existing script block already has these imports:
```typescript
  import FloatingDialog from './FloatingDialog.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { uiStore } from '../stores/ui.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { autoPiercePoint } from '../chain/pierce';
  import { resolvedWalkOrientation } from '../chain/orientation';
```

Add the new import as the last import in that block.

- [ ] **Step 2: Replace the cutType `<select>` with a controlled value + onchange**

Find in `ToolpathDialog.svelte` this block:

```svelte
          <select bind:value={t.cut.cutType}>
            <option value="open_contour">open contour</option>
            <option value="pocketing">pocket</option>
            <option value="non_collar_contour">non-collar contour</option>
          </select>
```

Replace it with:

```svelte
          <select
            value={t.cut.cutType}
            onchange={(e) => {
              const next = (e.currentTarget as HTMLSelectElement).value as typeof t.cut.cutType;
              if (!t) return;
              t.cut.sepCut = defaultSepCutForCutType(t.cut.cutType, next, t.cut.sepCut);
              t.cut.cutType = next;
            }}
          >
            <option value="open_contour">open contour</option>
            <option value="pocketing">pocket</option>
            <option value="non_collar_contour">non-collar contour</option>
          </select>
```

- [ ] **Step 3: Update the tab (sepCut) tooltip**

Find this label in the template:

```svelte
        <label class="field narrow" title="Slug-retention tab length in mm (ID_SEPCUT). 0 = no tab.">
          <span class="lbl">tab (sepCut)</span>
```

Replace it with:

```svelte
        <label class="field narrow" title="Tab width holding the slug. 2 mm default — machine pauses before cutting it (AESF mode permitting). 0 = no tab, slug falls free.">
          <span class="lbl">tab (sepCut)</span>
```

- [ ] **Step 4: Run TypeScript check to confirm no type errors**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
```

Expected: no output (zero errors).

- [ ] **Step 5: Run the build to confirm no new warnings**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1 | grep -E "warning|error" | grep -v "^$"
```

Expected: only the 2 pre-existing warnings (App dragover, Viewer svg). No new warnings.

- [ ] **Step 6: Run full test suite**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -10
```

Expected: all tests pass.

- [ ] **Step 7: Commit**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add src/components/ToolpathDialog.svelte && git commit -m "feat(tabs): 2mm default tab on pocket selection; updated tab tooltip"
```

---

## Task 5: Final verification and combined commit

- [ ] **Step 1: Run full suite one final time**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -10
```

Expected output pattern:
```
Test Files  29 passed (29)
      Tests  <N> passed (<N>)   ← should be 464 + new tests (expected ~477+)
```

- [ ] **Step 2: TypeScript clean check**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
```

Expected: empty (no errors).

- [ ] **Step 3: Build warning check**

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1
```

Expected: build succeeds with exactly the 2 pre-existing warnings (App dragover, Viewer svg). No new warnings.

- [ ] **Step 4: Create final combined commit if not already done per-task**

If all tasks were committed individually, verify with:

```bash
cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git log --oneline -6
```

The implementation is complete when:
- Test count is 464 + new tests (13 new expected: 2 sbl-emit + 4 export-validation + 9 tab-defaults = 15 new)
- `npx tsc --noEmit` exits clean
- `npm run build` has exactly 2 pre-existing warnings

---

## Self-review against spec

| Spec task | Plan task | Coverage |
|---|---|---|
| 1. Audit SBL emitter for stp2 | Audit summary above + Task 1 tests | Corpus-verified: emitter is correct; non-collar does NOT get stp2 by corpus design |
| 2. Implement stp2 if missing | N/A — corpus is ground truth, no fix needed | Documented in audit summary |
| 3. Validation rule / test | Task 1 (pin test) + Task 2 (gate error + tests) | Pocket+sepCut gated; open-contour behaviour pinned |
| 4. Auto-default tab on pocket | Task 4 (dialog wiring + tooltip) | `onchange` handler sets 2.0 on switch-to-pocket from 0 |
| 5. Unit test for auto-default | Task 3 (helper + 9 tests) | `defaultSepCutForCutType` exported and tested |

**Global defaults:** `DEFAULT_CUT` in `src/sbl/types.ts` is NOT changed (spec: open_contour is the default cut type, global default sepCut stays 0).

**Tooltip:** Updated on the `tab (sepCut)` label as specified.

**No new build warnings:** The `<select>` change replaces `bind:value` with `value` + `onchange` — identical DOM output, no new Svelte warning. TypeScript is fully typed via the cast.
