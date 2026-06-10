# Machine-True Quality Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the corpus-copied QUALITY_PRESETS (QN1/Contour/Ra07) with seven DB-backed presets validated against the AGIEDB tech catalog (est+bca25/est+ccd25), add tooltip hints, and make the preset dropdown handle unknown legacy names gracefully.

**Architecture:** All preset data lives in `src/sbl/types.ts` in a new shape that adds an optional `hint` field alongside the existing `QualityParams`. The `ToolpathDialog.svelte` preset dropdown already handles unknown names with a `(custom: <name>)` disabled option (mirroring PieceDialog's wire-type pattern) — the hint just needs to be wired to the `title` attribute on each option. The default cut setup switches from `QN1` (removed) to `Finish Ra0.50`. Tests in `sbl-emit.test.ts` that pin old preset names are replaced or adapted; the SBL emitter tests themselves are untouched because they inline their own quality params.

**Tech Stack:** Svelte 5, TypeScript, Vitest

---

## File Map

| File | Change |
|---|---|
| `src/sbl/types.ts` | Replace `QUALITY_PRESETS`, add `QualityPreset` type with `hint?`, update `DEFAULT_CUT` |
| `src/components/ToolpathDialog.svelte` | Wire `hint` to `title` on preset `<option>` elements |
| `tests/sbl-emit.test.ts` | Update tests that pin old preset names/values; add DB-coverage test |

`tests/export-validation.test.ts` and `tests/pierce-sheet.test.ts` use `quality: { name: 'QN1', params: { roughness: 0.04, ... } }` as _fixture data_ — they do not import QUALITY_PRESETS and do not test preset values. They pass correctly as-is; no changes needed.

---

### Task 1: Update `src/sbl/types.ts` — new preset shape and table

**Files:**
- Modify: `src/sbl/types.ts`

- [ ] **Step 1: Read the current file to confirm line numbers**

  Already read. Key targets:
  - Lines 222–226: `QUALITY_PRESETS` const (old 3-entry table)
  - Line 207: `DEFAULT_CUT` quality field — `{ name: 'QN1', params: ... }`

- [ ] **Step 2: Add `QualityPreset` type above `QUALITY_PRESETS` and replace the const**

  Replace lines 221–226 in `src/sbl/types.ts`:

  ```typescript
  /**
   * A single entry in QUALITY_PRESETS: the structured parameters plus an
   * optional operator-facing tooltip hint.
   */
  export type QualityPreset = QualityParams & {
    /** One-line tooltip shown as the <option title> in ToolpathDialog. */
    hint?: string;
  };

  /**
   * Machine-true quality presets derived from AGIEDB est+bca25/est+ccd25 coverage.
   * Every roughness value is present in the tech catalog for at least one of the
   * owner's wires (Berco Cut 0.25 "bca25", Cobra Cut D 0.25 "ccd25").
   * Values outside this set cause a controller tech-alert or rounding.
   *
   * Source: docs/reverse-engineering/quality-params.md
   * Wire coverage: est+bca25 and est+ccd25 columns of the AGIEDB (2,972 records).
   */
  export const QUALITY_PRESETS: Record<string, QualityPreset> = {
    // Ra0.30 — DB attested: estbca25nnn*c030* (heights 15–80mm), estccd25nnn*c030* (40–80mm)
    'Fine Ra0.30': {
      roughness: 0.30, allowance: 1.50, sequencing: 1.00,
      flagA: false, flagB: false, flagC: false,
      hint: '4 passes · heights 15–80mm (Berco) / 40–80mm (CCD)',
    },
    // Ra0.35 — DB attested: estbca25nnn*c035* (20–80mm); no ccd25 record at Ra0.35
    'Fine+ Ra0.35': {
      roughness: 0.35, allowance: 1.50, sequencing: 1.00,
      flagA: false, flagB: false, flagC: false,
      hint: '5 passes · 20–80mm · Berco Cut only',
    },
    // Ra0.50 — DB attested: estbca25nnn*c050* (30–80mm), estccd25nnn*c050* (80mm only)
    'Finish Ra0.50': {
      roughness: 0.50, allowance: 1.50, sequencing: 1.00,
      flagA: false, flagB: false, flagC: false,
      hint: '3–4 passes · 30–80mm (Berco) / 80mm (CCD)',
    },
    // Ra0.70 — DB attested: estbca25nnn080c070030 and ccd25 equivalent; corpus Ra07 values
    'Semi Ra0.70': {
      roughness: 0.70, allowance: 12.50, sequencing: 5.00,
      flagA: false, flagB: false, flagC: false,
      hint: '3 passes · 80mm · corpus-attested Ra07 values',
    },
    // Ra1.80 — DB attested: estbca25nnn*c180* (100–200mm), estccd25nnn*c180* (120mm)
    'Rough Ra1.80': {
      roughness: 1.80, allowance: 1.50, sequencing: 1.00,
      flagA: false, flagB: false, flagC: false,
      hint: '1–2 passes · 100–200mm (Berco) / 120mm (CCD)',
    },
    // Ra2.30 — DB attested: estbca25nnn*c230* (300–400mm); no ccd25 record at Ra2.30
    'Rough 1-pass Ra2.30': {
      roughness: 2.30, allowance: 1.50, sequencing: 1.00,
      flagA: false, flagB: false, flagC: false,
      hint: 'single pass · 300–400mm · Berco Cut only',
    },
    // Ra2.50 — DB attested: estccd25nnn*c250* (300–400mm); no bca25 record at Ra2.50
    'Rough 1-pass Ra2.50': {
      roughness: 2.50, allowance: 1.50, sequencing: 1.00,
      flagA: false, flagB: false, flagC: false,
      hint: 'single pass · 300–400mm · Cobra Cut D only',
    },
  };
  ```

- [ ] **Step 3: Update `DEFAULT_CUT` to use new preset name**

  Change line 207 in `src/sbl/types.ts` from:
  ```typescript
  quality: { name: 'QN1', params: { ...DEFAULT_QUALITY_PARAMS } },
  ```
  to:
  ```typescript
  quality: { name: 'Finish Ra0.50', params: { roughness: 0.50, allowance: 1.50, sequencing: 1.00, flagA: false, flagB: false, flagC: false } },
  ```

  Note: `DEFAULT_QUALITY_PARAMS` still has `roughness: 0.04` — we cannot use the spread. Inline the `Finish Ra0.50` values explicitly.

- [ ] **Step 4: Verify TypeScript compiles**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
  ```
  Expected: no errors (only the 2 pre-existing warnings about App dragover and Viewer svg, which are not type errors).

---

### Task 2: Update `src/components/ToolpathDialog.svelte` — wire hint to title

**Files:**
- Modify: `src/components/ToolpathDialog.svelte`

The dialog already has the graceful-unknown pattern:
```svelte
{#if !PRESET_NAMES.includes(t.cut.quality.name)}
  <option value="" disabled>(custom: {t.cut.quality.name})</option>
{/if}
{#each PRESET_NAMES as n (n)}
  <option value={n}>{n}</option>
{/each}
```

We need to:
1. Import `QualityPreset` type (already imported as `QUALITY_PRESETS`; type is co-located)
2. Add `title` attribute to each `<option>` using `QUALITY_PRESETS[n].hint`

- [ ] **Step 1: Update the preset `<option>` loop to include title tooltips**

  In `src/components/ToolpathDialog.svelte`, find the `{#each PRESET_NAMES as n (n)}` block (lines 219–221) and replace it:

  ```svelte
  {#each PRESET_NAMES as n (n)}
    <option value={n} title={QUALITY_PRESETS[n].hint ?? ''}>{n}</option>
  {/each}
  ```

- [ ] **Step 2: Verify TypeScript compiles**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
  ```
  Expected: no new errors.

- [ ] **Step 3: Verify build produces no new warnings**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1
  ```
  Expected: exactly 2 pre-existing warnings (App.svelte dragover, Viewer.svelte svg). No new warnings.

---

### Task 3: Update `tests/sbl-emit.test.ts` — fix preset-table tests

**Files:**
- Modify: `tests/sbl-emit.test.ts`

The tests to update are in `describe('paramsToString')` (lines 904–910) and `describe('stringToParams')` (lines 912–918). The SBL emitter tests (T7 quality auto-numbering, etc.) use inline `quality: { name: 'QN1', params: {...} }` — these do NOT import from QUALITY_PRESETS for their quality data, so they remain valid (the emitter accepts any name string). Only the two `describe` blocks that reference `QUALITY_PRESETS.QN1`, `QUALITY_PRESETS.Contour`, `QUALITY_PRESETS.Ra07` by key need updating.

Also note: `describe('quality name auto-numbering (T7)')` at line 265 uses `name: 'Ra07'` as a plain string fixture — this is fine and does NOT need changing (it tests the emitter's non-QN name passthrough logic, not a preset lookup).

- [ ] **Step 1: Replace the `paramsToString` describe block**

  Old block (lines 904–910):
  ```typescript
  describe('paramsToString', () => {
    it('emits the known preset wire formats exactly', () => {
      expect(paramsToString(QUALITY_PRESETS.QN1)).toBe('0.04,1.50,1.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS.Contour)).toBe('0.04,1.50,1.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS.Ra07)).toBe('0.70,12.50,5.00,F,F,F');
    });
  });
  ```

  New block:
  ```typescript
  describe('paramsToString', () => {
    it('emits the known preset wire formats exactly', () => {
      expect(paramsToString(QUALITY_PRESETS['Fine Ra0.30'])).toBe('0.30,1.50,1.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS['Finish Ra0.50'])).toBe('0.50,1.50,1.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS['Semi Ra0.70'])).toBe('0.70,12.50,5.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS['Rough Ra1.80'])).toBe('1.80,1.50,1.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS['Rough 1-pass Ra2.30'])).toBe('2.30,1.50,1.00,F,F,F');
      expect(paramsToString(QUALITY_PRESETS['Rough 1-pass Ra2.50'])).toBe('2.50,1.50,1.00,F,F,F');
    });
  });
  ```

- [ ] **Step 2: Replace the `stringToParams` describe block**

  Old block (lines 912–918):
  ```typescript
  describe('stringToParams', () => {
    it('round-trips each known preset', () => {
      for (const name of ['QN1', 'Contour', 'Ra07'] as const) {
        const p = QUALITY_PRESETS[name];
        expect(stringToParams(paramsToString(p))).toEqual(p);
      }
    });
  ```

  New block (replace only the `'round-trips each known preset'` `it` — keep the rest of the describe if there is more):
  ```typescript
  describe('stringToParams', () => {
    it('round-trips each known preset', () => {
      for (const name of Object.keys(QUALITY_PRESETS)) {
        const p = QUALITY_PRESETS[name];
        // hint is not a QualityParams field; strip it before comparing
        const { hint: _hint, ...params } = p as { hint?: string } & typeof p;
        expect(stringToParams(paramsToString(params))).toEqual(params);
      }
    });
  ```

  Note: `stringToParams` returns a `QualityParams` (no `hint`), so we strip the hint before the equality check. The loop iterates all 7 new presets.

- [ ] **Step 3: Add new DB-coverage test**

  After the `stringToParams` describe block (after line 930), add:

  ```typescript
  describe('QUALITY_PRESETS DB coverage (machine-true)', () => {
    const DB_SUPPORTED_ROUGHNESS = new Set([0.30, 0.35, 0.50, 0.70, 1.80, 2.30, 2.50]);

    it('every preset has roughness in the AGIEDB-supported set for est+bca25/est+ccd25', () => {
      for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
        expect(
          DB_SUPPORTED_ROUGHNESS.has(preset.roughness),
          `preset "${name}" roughness ${preset.roughness} is not in DB-supported set`
        ).toBe(true);
      }
    });

    it('every preset uses F flags (corpus-safe values)', () => {
      for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
        expect(preset.flagA, `preset "${name}" flagA should be false`).toBe(false);
        expect(preset.flagB, `preset "${name}" flagB should be false`).toBe(false);
        expect(preset.flagC, `preset "${name}" flagC should be false`).toBe(false);
      }
    });
  });
  ```

- [ ] **Step 4: Run the full test suite**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -20
  ```
  Expected: `Test Files  29 passed (29)` and `Tests  464 passed (464)` (462 existing + 2 new DB-coverage tests).

---

### Task 4: Final verification and commit

**Files:** no new files

- [ ] **Step 1: Run full type check**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npx tsc --noEmit 2>&1
  ```
  Expected: no errors.

- [ ] **Step 2: Run build and confirm pre-existing warning count**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm run build 2>&1
  ```
  Expected: build succeeds; exactly 2 warnings (App.svelte dragover, Viewer.svelte svg); no new warnings.

- [ ] **Step 3: Run full test suite one more time**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && npm test 2>&1 | tail -10
  ```
  Expected: all tests pass (462 original + 2 new = 464 total).

- [ ] **Step 4: Commit**

  ```bash
  cd "/Users/qsmits/Projects/Jule Labs/agie-processor" && git add src/sbl/types.ts src/components/ToolpathDialog.svelte tests/sbl-emit.test.ts && git commit -m "$(cat <<'EOF'
  feat(quality): machine-true presets from AGIEDB coverage; graceful legacy names

  Replace QN1/Contour/Ra07 presets with 7 DB-backed entries covering Ra0.30–2.50
  for est+bca25 and est+ccd25 wires.  Adds optional hint field (tooltip on preset
  option).  Default cut preset switches to Finish Ra0.50.  Existing unknown preset
  names continue to display as (custom: <name>) without mutating stored params.

  Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
  EOF
  )"
  ```

---

## Self-Review

**Spec coverage:**
- [x] Task 1: New preset table with all 7 entries, exact param values, hint field, DB evidence comments, cite quality-params.md
- [x] Task 1: `DEFAULT_CUT` switched to `Finish Ra0.50`
- [x] Task 2: Dropdown tooltip from `hint` via `title` attribute on `<option>`
- [x] Task 2: Graceful unknown — already present in current ToolpathDialog (pattern mirrors PieceDialog wire-type); no new code needed beyond `title` wire-up
- [x] Task 3: Old preset-table tests updated (no more QN1/Contour/Ra07 key lookups)
- [x] Task 3: SBL emitter corpus tests untouched (they inline quality params directly)
- [x] Task 3: New DB-coverage test added: roughness in supported set + F flags
- [x] Task 4: tsc, build, test all verified before commit

**Placeholder scan:** No TBD, TODO, or vague "handle edge cases" in any step. All code blocks complete.

**Type consistency:**
- `QualityPreset = QualityParams & { hint?: string }` — spread `{ hint: _hint, ...params }` in round-trip test correctly strips `hint` before comparing to `QualityParams` return value. Consistent throughout.
- `QUALITY_PRESETS[n].hint ?? ''` in Svelte template — safe because `hint` is optional.
- `DEFAULT_CUT` quality params inlined explicitly (not `{ ...DEFAULT_QUALITY_PARAMS }` spread which would give wrong roughness 0.04).
