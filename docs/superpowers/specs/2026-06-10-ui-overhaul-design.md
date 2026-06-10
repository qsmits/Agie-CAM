# UI Overhaul v0.2 — Design Spec

Date: 2026-06-10
Status: implemented on branch ui-overhaul (T1–T7)
Out of scope: simulate/playback mode (separate future brainstorm), per-pass settings, full UI-store rebuild.

## Goals

1. Selected toolpath is unmistakable on the canvas.
2. Toolpath settings move out of the always-on sidebar into a Fusion-style floating dialog over the canvas; the sidebar becomes a clean execution-order list.
3. Rough/finish passes are visible as child rows in the execution order.
4. Pierce points are auto-placed from lead-in settings, manually overridable by drag, with snap-back reset.
5. Crowded bottom hint bar replaced by a help dialog (microscope-project pattern) opened from a `?` button / global `?` key.

Approach: incremental component extraction (approved over full UI-layer rebuild). Stores and the export/SBL/ISO/validation layers stay untouched except where listed. Existing 380 tests are the regression gate.

## 1. Layout & components

### Top bar (`Toolbar.svelte` — minor)
- Keeps Open DXF / Export / Save / Load / Reset and existing `?` button; `?` moves to far right.
- Bottom hint bar in `App.svelte` is **deleted**. Exception: transient contextual one-liners over the canvas during modal interactions only (e.g. snap pending: "click second endpoint to snap · Esc to cancel").

### Sidebar (340–380px, width unchanged)
- **`PieceCard`** (slimmed from `PieceSetup.svelte`): one compact summary line — name · material · wire type ⌀ · height. Click → opens Piece floating dialog.
- **`LayerList`**: unchanged.
- **`ToolpathList`** (slimmed): execution-order list only.
  - Row: color chip, name + cut type, ✎ button, existing reorder/delete controls.
  - Indented display-only pass child rows derived from `cut.passes`:
    - pocket with passes ≥ 2: `1 · rough`, `2 · finish`, `3 · finish`, …
    - pocket with 1 pass, open, non-collar: `1 · cut`, `2 · cut`, …
    - single-pass toolpaths may show just the one `1 · cut` row (keeps the rough/finish story honest without cluttering the common case).
  - Single click row (or pass row) → activate toolpath. Double-click or ✎ → open its floating dialog.

### New primitive: `FloatingDialog.svelte`
- Draggable by header; close via ✕ or Esc; clamped to viewport; default position top-right over canvas.
- Position remembered per dialog kind for the session.
- **Only one floating dialog open at a time** (opening one closes the other).
- Canvas behind stays fully interactive.

### Dialog contents
- `ToolpathDialog.svelte`: the four settings sections extracted from today's `ToolpathList` (Cut, Start hole, Lead-in/out, Surface quality). Same controls. **Live-apply** — no OK/Cancel, Close only dismisses.
- `PieceDialog.svelte`: current `PieceSetup` fields.
- Canvas: double-click an entity belonging to a toolpath opens that toolpath's dialog.

### New store: `src/stores/ui.svelte.ts`
```ts
{ open: 'toolpath' | 'piece' | null, toolpathId: string | null,
  positions: Record<string, {x: number, y: number}> }
```
Nothing else moves into it.

## 2. Data model & pierce auto-placement

### Semantic change
`Toolpath.piercePoint: Point | null`
- old: null = pierce at chain start
- **new: null = auto-placed** (computed from lead-in settings); set = manual override.
- Migration: old projects with a saved point stay manual; with null they get auto. `applyProject` emits warning "pierce points recomputed as auto".
- Export/SBL/validation layers consume the *resolved* pierce point; only the resolver learns the new rule. SBL `stp1` and ISO `G00` stay the same variable (audit invariant preserved).

### `src/chain/pierce.ts` — pure module
`autoPiercePoint(resolvedChain, cutSetup) → Point`
- **Waste side**: punch → outside; die → inside; left/right → that side. Derived from chain `ccw` (`resolvedWalkOrientation`) + comp — same logic as the SBL emitter, so preview and machine agree. Open contours always have explicit left/right (enforced by validation check A9).
- **perpendicular**: start + (normal toward waste side) × entryLength.
- **tangent**: quarter-circle approach — circle radius = entryLength, tangent to contour at chain start, on waste side; pierce a quarter arc back. Zero angle discontinuity at landing.
- **library**: same placement as perpendicular (controller's library lead replaces ours; we only need a sane hole position).
- Degenerate chain (zero-length first entity / no tangent): fall back to chain start + validation warning; never NaN.

### Drag interaction (Viewer)
- Pierce circle of the active toolpath is a drag handle. Drag sets `piercePoint` (manual).
- While dragging within ~8 px (screen) of the auto position: snap; release while snapped → auto (null).
- When manual, the auto position renders as a faint ghost circle.
- Start-hole dialog section: "reset to auto" link + numeric X/Y fields (typing = manual). Cmd+click background unchanged (sets manual).

## 3. Canvas halo

For the **active toolpath only**, each entity gets one extra SVG element under its normal stroke: same geometry/color, `stroke-width` ≈ 10 (screen space), `opacity` ≈ 0.2, `stroke-linecap: round`. Normal stroke width unchanged (user choice: halo only, no thicker stroke). Hover-thicken CSS stays for unassigned entities.

## 4. Help dialog (microscope pattern)

Rework `HelpDialog.svelte`: left nav (section labels) + content pages.
- **Mouse & keyboard**: the 9 hints from the deleted bottom bar + `R`/`N`/`Del`/`Esc`/`?` as two-column tables with `<kbd>` pill styling.
- **Workflow**: open → assign → settings → export (absorb existing prose).
- **Settings reference**: current `<dl>`/SBL-constants content.
- **Machine notes**: README machine-test checklist essentials.
Global `?` opens it — exempt from the "ignore shortcuts while typing" guard. Esc/backdrop/✕ close as today.

## 5. Testing & error handling

- `src/chain/pierce.ts`: unit tests — each lead mode × punch/die/left/right × cw/ccw; tangent landing verified tangential (arc-end tangent · contour tangent ≈ 1); open contours; degenerate chains → chain-start fallback, no NaN.
- Dialog/list behavior: vitest where practical; drag/snap → manual test checklist in PR description.
- Export pipeline: zero changes; 380 existing tests stay green. One new test: manual vs auto pierce resolve identically into SBL `stp` and ISO `G00`.
- Migration: `applyProject` warning test for old projects.

## Decisions log (brainstorm)

| Decision | Choice |
|---|---|
| Scope | Items 1–5; simulate split off |
| Settings location | A — floating draggable dialog over canvas |
| Edit model | Live apply (no OK/Cancel) |
| Pass rows | Display-only, derived from `passes` |
| Pierce | Auto for all modes + free drag + snap-back reset |
| Highlight | Halo glow only, normal stroke width |
| Architecture | Incremental extraction; tiny `ui` store; rebuild later if needed |

## Revisions after first hands-on test (user feedback, 2026-06-10)

| Original decision | Revised to |
|---|---|
| Only one floating dialog open at a time | Multiple dialogs open simultaneously (piece + N toolpath dialogs) for side-by-side comparison; cascaded default positions; click brings to front; Esc closes topmost first |
| Opaque sidebar column (340–380px) | Fusion-style floating translucent blocks (PieceCard / Toolpaths / Layers) over a full-width canvas; Toolpaths and Layers collapsible, Layers collapsed by default |
| — (bug found in test) | ✕ close button was dead: header drag pointerdown swallowed the click; fixed by excluding the button from drag start |
