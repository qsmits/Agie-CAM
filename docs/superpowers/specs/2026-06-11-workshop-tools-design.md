# Workshop Tools (cut lines + measure) — Design Spec

Date: 2026-06-11
Status: **approved — PARKED** (machine test takes priority; build when picked up)

## Decisions (brainstormed with user)

- Line tool snapping: entity **endpoints + midpoints** + free placement; Shift = ortho from anchor.
- Measure tool: **two-point distance** only (distance + ΔX/ΔY); entity dims already on hover.

## Design

### Cut lines
- User-drawn lines become REAL entities appended to the loaded document
  (`type: LINE`, ids `user-1…`, layer `USER-CUTS` added to doc.layers).
- A registry persisted in the project file (additive v2 field `userLines:
  [{id, start, end}]`); on project load the DXF is re-parsed as today and the
  registry re-appends the lines.
- Rationale: downstream (assignment, chains, validation, export, right-click
  delete) works unchanged — a user line is indistinguishable from an imported
  one. Deleting a user line also removes it from the registry.

### Tool modes
- `tool: 'select' | 'line' | 'measure'` on the ui store. HUD toggle buttons
  next to ⊕ origin; keys **L** / **M**; **Esc** → select. Pan/zoom always work;
  normal click behaviors suspended while a tool is active.

### Line tool interaction
- Click 1 = anchor (snapped), live rubber-band, click 2 = commit; STAYS in
  line mode for chained dicing cuts. Snap radius 8 screen px with a visible
  marker on the active snap target. Shift constrains H/V from the anchor.

### Measure tool
- Click A, click B (same snapping) → segment drawn + distance/ΔX/ΔY in HUD;
  cleared by Esc, a new measurement, or mode exit. Viewer-local state only.

### Shared
- New pure module `src/chain/snap.ts`: `snapPoints(entities)` → endpoints +
  midpoints (line/arc/polyline-segment; arc midpoint = angular middle);
  `nearestSnap(p, candidates, thresholdWorld)`. Unit-tested.
- Help dialog: rows for L, M, Esc-exits-tool.
- Gate: `npm run verify` per task (vitest + tsc + svelte-check + build).
