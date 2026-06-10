# Agie CAM

A browser- and desktop-based CAM tool for older Agie wire EDM machines —
specifically the **AgieVision Cut Classic S** generation that ran on OS/2 and
expects `.MPF` / `.NCL` / `.SBR` / `.SBL` / `.ISO` bundles via the load-
workpiece dialog.

Load a DXF, group entities into toolpaths, set material and wire and quality
once, export — get a complete five-file machine bundle ready to load.

> **Status:** early, corpus-verified, machine-load-unverified end-to-end. The
> SBL and ISO emitters have been validated against 450 real files extracted
> from the machine's own disk (256 `.ISO`, 47 `.SBL`, 147 `.MET`) plus the
> controller's `NCNC2.FMT` format specification. Known structural divergences
> from corpus patterns are documented in the machine-test checklist below.
> End-to-end "load on the controller and cut a part" has not yet been tested.
> Use on real hardware at your own risk, and ideally only with the controller
> in dry-run / simulation mode until you've independently verified that what
> comes out matches what your machine expects.

Licensed under the [MIT License](LICENSE).

## What it does

- Parses DXF input (LINE / ARC / CIRCLE / LWPOLYLINE / POLYLINE / SPLINE /
  ELLIPSE / INSERT / DIMENSION / POINT) and renders it in an adaptive
  zoomable viewer with a metric grid.
- Groups entities into toolpaths interactively — click to add, shift-click
  to extend, with auto chain detection (open contour, pocket, non-collar).
- Per-toolpath cut configuration: material, wire, quality preset,
  punch/die/left/right compensation, pierce-hole position and diameter,
  lead-in mode (perpendicular / tangent / library) with overshoot length,
  slug-retention tab length (`ID_SEPCUT`), 1–4 passes per toolpath.
- Generates a machine bundle: corpus-verified `SBL` + per-toolpath/per-pass
  `ISO` files, plus `MPF` / `NCL` / `SBR` (see note below), plus an operator
  drilling sheet listing every pierce hole's coordinates and diameter.
- Saves work as a single-file `.agp` project (DXF bundled inside) so you can
  hand the project file to someone else with no path-resolution drama.

## Usage

### Layout

The UI is split into a narrow **sidebar** on the left and a full-height
**canvas** on the right.

- **Sidebar — execution order list.** Shows a compact `PieceCard` (name ·
  material · wire · height) at the top, then a layer toggle list, then the
  toolpath execution-order list. Each toolpath row shows a color chip, name,
  cut type, an ✎ edit button, and reorder / delete controls. Multi-pass
  toolpaths show indented child rows (`1 · rough`, `2 · finish`, …) beneath
  the parent row.
- **Settings in floating dialogs.** Double-click a toolpath row (or the ✎
  button) to open a floating **ToolpathDialog** over the canvas. Click the
  `PieceCard` to open the floating **PieceDialog**. Only one dialog is open
  at a time — opening a second one closes the first. Dialogs can be dragged
  anywhere over the canvas.
- **Canvas** — pan (middle-mouse or scroll), zoom (wheel). Entity click
  activates the toolpath it belongs to; double-click opens the ToolpathDialog
  for it. Alt+click snaps endpoints together.

### Pierce hole placement

Pierce holes are **auto-placed** on the waste side of the contour from the
lead-in settings. The auto position is shown as a dashed circle; no manual
action is required for typical use.

To **override**: drag the pierce circle to any position. The circle becomes
solid and the ToolpathDialog Start hole section shows the manual coordinates.

To **reset to auto**: drag near the auto ghost (the ghost reappears while
dragging) and release — the pierce snaps back to auto and the circle reverts
to dashed. Alternatively, use the "reset to auto" link in the ToolpathDialog.

### Help

Press **`?`** (or click the `?` button in the top-right of the toolbar) to
open the help dialog. It covers keyboard shortcuts, workflow overview, and
format notes. **Esc** closes the help dialog first if it is open; otherwise it
closes the topmost floating dialog; otherwise it cancels a pending snap.

## A note on MPF / NCL / SBR

The corpus-verified deliverable is the **SBL + ISO pair** — these are the
files the controller historically loaded from floppy, and both formats are
fully backed by the 450-file reference corpus and the `NCNC2.FMT` spec. The
additional `MPF`, `NCL`, and `SBR` files in the bundle are **experimental and
unverified**: no files of those types exist anywhere on the machine's disk, so
their format is a best guess from documentation and reverse-engineering alone.
The first machine test should not rely on them.

## Machine-test checklist

The recommended first machine test is a **single open-contour SBL + ISO pair
only**. That configuration is 100% backed by the corpus: CRLF line endings,
uppercase 8.3 filenames, no G90 prologue, M02 ending.

Verify in this order:

1. **SBL loads in the job editor without script errors.** If it fails, the
   two structural divergences below are the first suspects.
2. **Geometry preview matches expectations, including compensation side.**
   Verify the wire offset is on the side you intended (punch/die vs
   left/right).
3. **One accepted structural divergence from corpus SBLs to watch:**
   - This tool always creates a `GROUP` object even for non-pocket cycles.
     Corpus SBLs attach the `WORK` directly without an enclosing `GROUP`.
   If the load fails or attributes are rejected, check this first.
4. **Observe what `ID_WORKCOND` value the controller's job editor shows/expects
   for each cycle type.** Corpus jobs vary between "1" and "2" with no
   derivable rule from cycle type or compensation side — the value appears to
   be a per-job operator or technology setting. The emitter uses "2" for
   non-collar and "1" for all other non-pocket cycles as deterministic
   stand-ins.
5. **Multi-pass: verify per-pass controller behavior.** Multi-pass exports
   currently write byte-identical ISO geometry for every pass (same lead-in,
   same contour). Real corpus passes have different geometry (rough vs finish
   lead-ins). Confirm that the controller generates sane per-pass behavior
   from identical geometry before relying on multi-pass output.
6. **Travel limits are validated for extent only** (350 × 250 mm strokes).
   Table placement is the operator's responsibility.

## Requirements

- Node.js 20+ (tested on 22).
- For the Electron-packaged build: macOS or Windows host.

## Build & run

Install dependencies:

```bash
npm install
```

### Browser (development)

```bash
npm run dev
```

Opens [http://localhost:5173](http://localhost:5173). Hot-reload works for
component and stylesheet changes.

### Desktop (development)

```bash
npm run electron:dev
```

Starts Vite + Electron together. The Electron window points at the Vite dev
server, so hot-reload still works.

### Tests

```bash
npm test
```

Or in watch mode:

```bash
npm run test:watch
```

### Type check

```bash
npm run check
```

Runs `svelte-check` — catches type errors and a11y issues in Svelte files that
plain `tsc` misses.

### Full gate (tests + types + svelte-check + build)

```bash
npm run verify
```

Runs the complete CI-equivalent gate in one command: `vitest run`, `tsc --noEmit`,
`svelte-check`, and `vite build`. Use this before merging.

## Packaged builds

Static web bundle (anywhere a static site can be hosted):

```bash
npm run build
```

Output lands in `dist/`.

Native desktop app via electron-builder:

```bash
npm run electron:dist:mac    # macOS .dmg + .app
npm run electron:dist:win    # Windows installer + portable
npm run electron:dist:all    # both
```

Output lands in `release/`. The `.agp` extension is registered as a file
association so double-clicking a project file opens it in the app.

If you only want to verify packaging without producing distributable
installers:

```bash
npm run electron:pack
```

## Project layout

```
src/
  dxf/           DXF parser + entity types
  chain/         Toolpath resolver (ordering, splitting, offset)
  gcode/         ISO emitter (profile-based formatting)
  sbl/           SBL emitter, machine bundle generators, types
  components/    Svelte 5 UI (viewer, toolpath list, dialogs)
  stores/        Reactive state (document, toolpaths, layers, piece)
  io/            Project save/load, export, pierce sheet
electron/        Electron main + preload
tests/           Vitest suites (440+ tests covering geometry,
                 emission, parsing, project round-trip)
```

## Contributing

Contributions are welcome, especially from anyone with hands-on time on an
Agie controller (any generation). The biggest open questions involve
controller-specific behaviour that's hard to learn without a machine to
poke — exact lead-in geometry, technology-database compatibility, file
loading paths, etc. If you can run a test bundle on a real controller and
report back, that's worth a lot.

## Reverse-engineered references

The `docs/reverse-engineering/` directory contains structured notes derived
from the machine's OS/2 disk dump and software internals:

- `controller-validation-rules.md` — validation rules and limits inferred
  from the controller's format spec (`NCNC2.FMT`) and JESCRIPT interpreter.
- `agiedb-format.md` — the AGIEDB technology database format (INI-style per
  material/wire/quality; drives Phase 2 preset dropdowns).
- `job-format.md` — the JOB queue file structure as used by the controller's
  job manager.
- `wire-catalog.md` — wire type and diameter catalog extracted from the
  machine's tech database.

`reference/` is gitignored. The raw corpus (ISO / SBL / MET files),
`NCNC2.FMT`, and extracted catalog data live only in local checkouts.

## Why this exists

Old Agie wire EDM machines are still in active use in small shops because
they're built like tanks and cost a fraction of new equipment. The original
CAM software ecosystem around them — Esprit, the AGIE/Charmilles in-house
tools — is either expensive, hard to license, or no longer easy to obtain.

This tool aims to be the simplest practical bridge from modern CAD output
(a DXF) to something the machine can load directly, with sensible defaults
for the common case (single contour cut from a single material with one
wire) and explicit knobs for everything beyond it.
