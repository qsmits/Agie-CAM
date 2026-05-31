# Agie CAM

A browser- and desktop-based CAM tool for older Agie wire EDM machines —
specifically the **AgieVision Cut Classic S** generation that ran on OS/2 and
expects `.MPF` / `.NCL` / `.SBR` / `.SBL` / `.ISO` bundles via the load-
workpiece dialog.

Load a DXF, group entities into toolpaths, set material and wire and quality
once, export — get a complete five-file machine bundle ready to load.

> **Status:** early, exploratory, machine-confirmation-pending. The output
> format matches the dominant pattern seen in production files captured from a
> live machine, but end-to-end "load on the controller and cut a part" is
> still being validated. Use on real hardware at your own risk, and ideally
> only with the controller in dry-run / simulation mode until you've
> independently verified that what comes out matches what your machine
> expects.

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
- Generates the full machine bundle (`MPF` + `NCL` + `SBR` + `SBL` + per-
  toolpath/per-pass `ISO`) plus an operator drilling sheet listing every
  pierce hole's coordinates and diameter.
- Saves work as a single-file `.agp` project (DXF bundled inside) so you can
  hand the project file to someone else with no path-resolution drama.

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
tests/           Vitest suites (159+ tests covering geometry,
                 emission, parsing, project round-trip)
```

## Contributing

Contributions are welcome, especially from anyone with hands-on time on an
Agie controller (any generation). The biggest open questions involve
controller-specific behaviour that's hard to learn without a machine to
poke — exact lead-in geometry, technology-database compatibility, file
loading paths, etc. If you can run a test bundle on a real controller and
report back, that's worth a lot.

## Why this exists

Old Agie wire EDM machines are still in active use in small shops because
they're built like tanks and cost a fraction of new equipment. The original
CAM software ecosystem around them — Esprit, the AGIE/Charmilles in-house
tools — is either expensive, hard to license, or no longer easy to obtain.

This tool aims to be the simplest practical bridge from modern CAD output
(a DXF) to something the machine can load directly, with sensible defaults
for the common case (single contour cut from a single material with one
wire) and explicit knobs for everything beyond it.
