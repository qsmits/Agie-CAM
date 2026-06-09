# Audit fixes — 2026-06-09

Source: five-agent audit (chain math, DXF input, G-code/SBL emission, export/validation, machine compatibility vs `reference/NCNC2.FMT` + `reference/iso_corpus/` + TECHDB). Branch: `audit-fixes`.

Execution: subagent-driven, TDD per task. Wave 1 (parallel, disjoint files): T1, T2, T3. Wave 2 (sequential): T5, T6. Wave 3 (sequential): T7, T8. T4 is read-only research, runs anytime.

Ground truth available locally: `reference/NCNC2.FMT` (controller format spec), `reference/iso_corpus/` (256 real .ISO, 47 .SBL, 147 .MET from the machine), `reference/dump-extracts/` (JESCRIPT.SBH constants, TECHDB INIs).

---

## T1 — DXF input correctness

**Files:** `src/dxf/parse.ts`, `src/dxf/tessellate.ts`, `src/dxf/types.ts`, `src/io/load-dxf.ts` (only if needed for warnings), `src/components/DxfInfoDialog.svelte` (units display only), tests: `tests/parse.test.ts`, `tests/ellipse.test.ts`, `tests/insert.test.ts`, `tests/spline.test.ts`.

1. **ELLIPSE partial arcs (CRITICAL):** `parse.ts:326` reads `re.startParameter`/`re.endParameter`; dxf-parser emits `entity.startAngle`/`endAngle` (group 41/42, raw radians — NOT degree-converted like ARC). Fix field names. Partial ellipses must tessellate the actual parameter range; closed only when |sweep − 2π| < eps after normalization (not `(ep−sp) % 2π < eps`, which also matches zero sweep). When closed, drop the duplicated wrap-around vertex.
2. **Units (CRITICAL):** read `raw.header['$INSUNITS']`; scale all coordinates/radii to mm at parse time (1=in ×25.4, 2=ft ×304.8, 4=mm, 5=cm ×10, 6=m ×1000). Unknown/0/missing → assume mm AND surface a warning through the parse-result warning/skipped channel so the load-info dialog shows it. Show detected units in DxfInfoDialog.
3. **Mirrored INSERT (CRITICAL):** when `sx*sy < 0`: radius must be `|r·s|` (never negative); for ARC/CIRCLE transform start/end/center points and recompute angles from transformed points, swapping start/end (handedness flips); LWPOLYLINE/POLYLINE bulges ×= sign(sx*sy).
4. **OCS extrusion (CRITICAL):** detect `extrusionDirection(Z)` ≈ −1 (dxf-parser exposes `extrusionDirectionX/Y/Z` or `extrusionDirection` per entity — declare in RawEntity) → apply OCS mirror (negate X, mirror/recompute angles, negate bulges) for LINE/ARC/CIRCLE/LWPOLYLINE/POLYLINE/ELLIPSE/INSERT. Any other non-±Z normal → skip entity with warning in skippedMap.
5. **2-vertex closed bulged polyline (CRITICAL):** `parse.ts:301` forces `closed=false` when `verts.length < 3`. Only force-open when BOTH segments are straight; a 2-vertex closed polyline with any bulge is legitimate (circle as two semicircles).
6. **Closed/periodic SPLINE:** read `re.closed`/`re.periodic` (flag 70); for periodic splines wrap `degree` control points and emit `closed: true`.
7. **Knotless SPLINE:** synthesize a clamped uniform knot vector instead of silently returning the control polygon; truly malformed → skippedMap entry.
8. **Silent drops → skippedMap:** fit-points-only splines, ARC/CIRCLE missing center, LINE <2 vertices, ARC missing angles (do NOT default to 0-sweep) — every `continue` records a skipped entry.
9. **Rational splines:** detect `entity.rational`; warn via skipped/warning channel (still tessellate, flagged as approximate).
10. **Adaptive tessellation:** replace fixed 64/`max(32, cps*8)` segment counts with chord-error-driven counts (target sagitta ≤ 0.002 mm, cap ~4096 segments). Current worst case: 100 mm ellipse → 0.12 mm faceting.
11. **MINSERT:** expand `columnCount`/`rowCount` × `columnSpacing`/`rowSpacing` grid (offsets in block local frame, then apply insert transform). Currently 7 of 8 instances silently vanish.
12. Minor: `transformEntity` default case passes DIMENSION/POINT through untransformed inside blocks — transform their position fields.

TDD: regression test per item (partial ellipse, inch units, mirrored insert with arc+bulge, OCS −Z arc, 2-vertex bulged circle, periodic spline, knotless spline, MINSERT grid).

## T2 — SBL emitter corpus conformance

**Files:** `src/sbl/emit.ts`, `src/sbl/types.ts`, `src/sbl/machine-defaults.ts`, `src/sbl/bundle.ts`, tests: `tests/sbl-emit.test.ts`, `tests/bundle.test.ts`. Ground truth: `reference/iso_corpus/*.SBL` (47 real files — grep them), `reference/dump-extracts/JESCRIPT.SBH`.

1. **CRLF (BLOCKER):** `emitSbl` joins with `'\n'` — must be `'\r\n'`. Corpus "blank" lines are `" \r\n"` (single space) — match that. Verify bundle.ts stays CRLF.
2. **comp `'none'` (BLOCKER):** maps to `c_open`, which JESCRIPT.SBH defines as `"T"` — byte-identical to `c_left`/`c_die`. There is NO no-compensation ID_PUNCH value on this controller. Remove `'none'` from the mapping; `resolveCompSide` must throw a clear Error if it ever receives `'none'` (UI removal + validation happen in T8).
3. **resolveCompSide on unknown winding:** for `punch`/`die` with `ccw === undefined`, throw (today it silently assumes CCW → wrong-side cut). T5 will make `ccw` always defined for closed chains; until then fail-loud is correct.
4. **Start-point scheme per cycle type:** we emit `ID_STPENTRY`/`ID_STPOPEN` + `ID_STPEXIT`/`ID_STPOPEX` for every cycle. Corpus: NON-COLLAR cycles and pocket-finish works use single `ID_STP,"stp1"` + `ID_STPMODE,c_work`, no stp2. Derive the exact per-cycle-type scheme by grepping the 47 corpus SBLs (cite which files you used) and match it.
5. **`ID_ENTRY,"2"`** for non-collar cycles (corpus: 1:1 with the 17 NON-COLLAR cycles; we never emit it).
6. **GROUP-level `ID_SORTOF,c_pocketing`** right after `JE_Create(GROUP,...)` when the group is a multi-pass pocket (corpus: 17 of 17 pocket SBLs have it).
7. **Quality names unique per work:** corpus increments QN1, QN2, … per WORK; we re-create "QN1" in every Sub. Auto-number per Sub.
8. **`ID_REVCUT,"T"`** only for open/non-collar cycles; corpus pockets never carry it.
9. **Numeric value formats:** ID_HEIGHT → `toFixed(3)` ("20.000"); VALSECP/VALRETP one decimal ("2.0"); ID_COMMPOINTENTRY/EXIT corpus-style ("3.0"/"0"); ID_DIAMETER fixed 3 decimals (never `String(n)` — `1e-7` currently leaks literally); ID_SEPCUT fixed decimals. Throw on non-finite input anywhere in the emitter (defense in depth; user-facing validation is T8).
10. **bundle.ts comments:** remove the unsupported claims that MPF/NCL/SBR match "previous-owner working bundles" — no such artifacts exist on the machine disk; label these formats experimental/unverified.

TDD; compare emitted SBL structurally against a real corpus SBL in at least one test.

## T3 — ISO emitter conformance

**Files:** `src/gcode/emit.ts`, `src/gcode/format.ts`, `src/gcode/profile.ts`, tests: `tests/emit.test.ts`, `tests/format.test.ts`, `tests/profile.test.ts`. Ground truth: `reference/iso_corpus/*.ISO`, `reference/NCNC2.FMT`.

1. **CRLF (BLOCKER):** profile terminator `' ;\n'` → `' ;\r\n'` (every corpus ISO is CRLF).
2. **Drop the `G90` block:** 248/256 corpus files start directly with `N0001 G00 …`; NCNC2.FMT has no start block (`tapestart1$ == 'nop'`). Remove `bodies.push('G90')` and renumber.
3. **5 decimals max:** `TRIMMED_HIGH_PRECISION` 6 → 5, round before trimming (FMT field is `m6p655`; 6-decimal values only appear in known-outlier corpus files).
4. **formatValue throws on non-finite** (currently renders literal `"NaN"` into machine files).
5. **Zero-length segments:** `emitPolyline` must skip sub-tolerance segments (< 1e-6 mm), especially the duplicated-closing-vertex case where a bulge produces `bulgeToArc` NaN (0/0 radius). Guard degenerate radii in arc/circle emission too.
6. **Header comment:** sanitize `(`/`)` out of the workname (currently `part (1)` injects a premature comment terminator); adopt corpus spacing `(  NAME.ISO  )`.
7. Do NOT change the `start` parameter semantics — the G00-to-pierce-point change happens in export.ts (T5).

TDD; verified-correct behavior to preserve: arc I/J incremental from start, G02/G03 mapping, half-arc full circles, ` ;` terminator, `N0001` pad-4 step-1, `M02` ending, no G40/G41/G42.

## T4 — dump research (read-only)

Survey the mounted machine disk for further reverse-engineerable material useful to this tool (tech catalog → Phase 2 dropdowns, ID tables, machine travel limits, c_entlib lead-in library geometry, error messages, docs). Deliverable: structured report + copies of small high-value files into `reference/dump-extracts/`.

## T5 — true orientation + comp side + G00→pierce (CRITICAL core)

**Files:** `src/chain/resolve.ts`, `src/chain/ordering.ts`, `src/chain/measure.ts`, `src/chain/offset.ts`, `src/io/export.ts`, `src/App.svelte` (pointsCCW usage), tests.

1. **Arc-aware orientation:** new helper (in `src/chain/`) computing true signed area of a resolved closed walk: chord shoelace over node points PLUS circular-segment contribution ±(R²/2)(θ − sin θ) per arc/bulge segment, sign per traversal direction. Must handle: lone CIRCLE (orientation from `reversed` — verify against `emitCircle`'s G02/G03 choice so SBL and ISO agree), lone closed polyline (vertex shoelace + bulge segments, flipped if walk reversed), 2-entity chains, reflex (>180°) arcs. Numeric regression tests: CW-wound closed polyline; reversed circle; "pac-man" 3-node chain whose chord polygon orientation is opposite the true orientation; 359.9° near-closed lone arc.
2. **export.ts:** `ccw` computed via the helper for EVERY closed chain — never `undefined` for closed. (T2 made resolveCompSide throw on undefined; after this lands, punch/die exports always have a definite side.)
3. **ordering.ts:201 self-loop edges:** `reversed = next.edge.secondNode === cur` is always true for self-loops — a lone 359.9° arc cuts CW regardless of user direction. Fix: `reversed = false` for self-loop edges (or decide geometrically).
4. **measure.ts:44 negative-bulge sweep:** CCW-normalized sweep is the 360° complement for CW bulges. Use `arc.ccw ? normalizeSweep(end−start) : normalizeSweep(start−end)`. Test: 90° fillet bulge −tan(π/8) → length 1.111, not 3.332.
5. **offset.ts wireRadiusFromThread:** picks the LAST number ("Cobra Cut 0.25 class 2" → 2 mm wire). Pick the first number in 0.05–0.5 range.
6. **export.ts G00 start = pierce point:** ISO first rapid must target the SBL `stp1` (corpus: G00 == stp1 in every sample, e.g. TE38001.ISO). Pass `piercePoint` (the same `t.piercePoint ?? resolved.startPoint` used for the SBL) as `start` to `emitFile`, rounded consistently with the SBL's toFixed(3).
7. **App.svelte:** replace chord-only `pointsCCW` consumers with the shared arc-aware helper where it decides comp-side display semantics.

## T6 — offset preview rendering (operator's visual safety net)

**Files:** `src/chain/offset.ts`, `src/components/Viewer.svelte`, `src/App.svelte`, `tests/offset.test.ts`.

1. Reversed (CW-traversed) arcs: `offsetArc` keeps unswapped angles + `ccw:false`; Viewer computes CCW sweep but sets sweepFlag from ccw → SVG draws the MIRROR arc (kerf preview bulges to the wrong side). Fix the contract: emit swapped angles for CW traversal (start=e.endAngle, end=e.startAngle, ccw:false) and make the renderer compute sweep in the direction of the ccw flag; keep `offsetSegStart`/`offsetSegEnd` (App.svelte) consistent so start dot/arrow/lead-in anchor at the true wire start.
2. Lone-circle kerf preview invisible (0→2π normalizes to 0 sweep): split full-circle offset segments into two half-arcs.
3. Tests assert offset segment endpoints and sweep direction for reversed arcs (current tests only check radii).

## T7 — 8.3 filenames + collision hardening (BLOCKER)

**Files:** `src/gcode/filename.ts`, `src/io/export.ts`, `src/io/export-validation.ts`, tests: `tests/filename.test.ts`, `tests/export-validation.test.ts`, `tests/integration-split.test.ts` if affected.

1. All emitted stems: uppercase, charset `[A-Z0-9_]`, stem ≤ 8 chars INCLUDING pass digit (base ≤ 7 when passes > 1). Corpus is 100% 8.3 uppercase; FAT16/OS/2 has no LFN.
2. Dedup AFTER pass-suffixing: allocate final per-pass worknames; any residual collision → export hard-fails (today `Map.set` silently overwrites another toolpath's geometry).
3. `partName` (→ .SBL/.MPF/.SBR/.NCL stems): same 8.3/uppercase/charset validation in `export-validation.ts` (length and spaces currently unchecked).
4. Uppercase `.ISO` extensions consistently (zip entries currently `.iso` while SBL/SBR say `.ISO`).
5. Pierce sheet: label rows with the base toolpath name, not the pass-suffixed workname.
6. Capture zip filename before the `await zip.generateAsync` (currently re-read after — rename race).

## T8 — validation & IO hardening

**Files:** `src/io/export-validation.ts`, `src/io/project.ts`, `src/stores/toolpaths.svelte.ts`, `src/App.svelte` (autosave effect), `src/components/ToolpathList.svelte`, `src/gcode/profile.ts`, `src/io/export.ts` (minor), tests.

1. **non_collar_contour validation (CRITICAL):** require closed chain, explicit pierce point, pierce OUTSIDE the contour with radius-aware clearance (`pierceDiameter/2 + margin`) — mirror of the pocket check. Pocket clearance becomes radius-aware too (today a 3 mm hole centered 0.1 mm from the contour passes).
2. **Reject `library` entry/exit mode at export** until ISO lead emission exists (project.ts migration comment already admits c_entlib without baked-in leads won't load).
3. **CutSetup numeric validation:** sepCut, entry/exit leadLength, pierceDiameter, passes (1–4, error not silent clamp), quality params — finite, in-range; cleared UI fields currently emit literal `"undefined"`, and quality roughness silently becomes 0.
4. **comp `'none'`:** remove from ToolpathList UI; loading an old project with 'none' keeps it but export validation errors with "choose punch/die/left/right" (T2 made the emitter throw).
5. **Z sanity:** `retractZ >= safeZ` (else the guide DESCENDS for traverses), `retractZ > piece.height`. Both errors.
6. **Coordinate envelope:** validate all toolpath bounds + pierce points finite and within the ±9999.9999 schema limits (today only the pierce point is checked).
7. **Duplicate entity membership** across exported toolpaths → error (double-cut / slug collision).
8. **project.ts:** re-seed the `nextId` counter past max loaded id on `applyProject` (duplicate `tp1` currently exports two toolpaths into one .ISO); validate blob shape BEFORE mutating any store (atomic apply — `tp.cut.sepCut` write currently throws halfway); route `tolerance` through the same validation as `loadTolerance`; report which safety-relevant fields (safeZ/retractZ/profile) were defaulted during migration and surface that to the user on load.
9. **Autosave effect (App.svelte):** serialize the snapshot synchronously inside the effect so ALL fields (safeZ, retractZ, profile, nested cut edits) are tracked — currently editing only retractZ never autosaves and a stale lower value can be restored.
10. **profile.ts:** unknown profile id → export validation error, not silent agie-classic fallback.
11. **pierceDiameter vs wire:** parse wire ⌀ from `piece.thread`; error when pierce hole ≤ wire diameter.

## T9 — finalization (controller/main context)

Delete stale `test-entper/` (it is old tool output masquerading as reference). README: machine-test checklist (first test = single open-contour SBL+ISO pair only — CRLF, 8.3, no G90 — the 100%-corpus-backed configuration); label MPF/NCL/SBR experimental; note multi-pass identical-ISO question as a machine-test item. Full test suite + build. Final whole-branch review.
