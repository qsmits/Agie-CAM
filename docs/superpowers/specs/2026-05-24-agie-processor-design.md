# Agie Processor — v1 Design

A small CAM tool for older Agie wire EDM machines. v1 turns a DXF into one or more `.iso` G-code files, with the user manually grouping connected entities into "toolpaths" and exporting each toolpath as its own file.

The output format is dictated by the dxf2gcode `.cfg` and reference G-code in the project root. v1 reproduces that format byte-exactly.

## Scope

### In scope (v1)
- Load a DXF (entities: LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE).
- 2D viewer with pan/zoom and click-selection.
- Manually group selected entities into toolpaths.
- Per-toolpath explicit, draggable start point and direction handles.
- Validate that a toolpath's entities form a single connected chain (open or closed).
- Export the toolpaths the user has checked as separate `.iso` files.
- Web app (browser-only, no backend).

### Out of scope (v2+, but the design must not foreclose them)
- Auto-suggest grouping (run chain-detection across all entities).
- Per-toolpath machining parameters (height, material, erosion start, cutter compensation).
- Sidecar `.agie.json` persistence next to the DXF.
- Preset library extracted from real machine programs (the OS/2 dump).
- Electron packaging for distribution to other Agie operators.
- Undo/redo.
- Multiple DXFs in one session.
- SPLINE / ELLIPSE / TEXT entities.

## Stack

- **Language:** TypeScript.
- **UI framework:** Svelte (plain Svelte, no SvelteKit — SSR is not useful for an SPA headed to Electron).
- **Bundler:** Vite.
- **DXF parser:** [`dxf-parser`](https://www.npmjs.com/package/dxf-parser) (npm, pure JS).
- **2D viewer:** SVG (chosen over Canvas for native pointer events on each entity, cheap click-selection, easy draggable handles). Performance is fine for the entity counts an EDM job actually contains.
- **State:** Svelte stores (one document store, one toolpaths store). No Redux.
- **Test:** Vitest + Playwright.
- **Packaging:** static SPA in v1; `electron-vite` wrap in v2.

## Data Model

```ts
type Point = { x: number; y: number };

type Entity =
  | { id: string; type: 'LINE';       layer: string; start: Point; end: Point }
  | { id: string; type: 'ARC';        layer: string; center: Point; radius: number;
                                       startAngle: number; endAngle: number /* CCW, DXF convention */ }
  | { id: string; type: 'CIRCLE';     layer: string; center: Point; radius: number }
  | { id: string; type: 'LWPOLYLINE'; layer: string;
                                       vertices: { x: number; y: number; bulge?: number }[];
                                       closed: boolean }
  | { id: string; type: 'POLYLINE';   layer: string;
                                       vertices: { x: number; y: number; bulge?: number }[];
                                       closed: boolean };

type Document = {
  filename: string;          // e.g. "part42.dxf"
  entities: Entity[];
  bounds: { min: Point; max: Point };
};

type StartHandle =
  | { kind: 'endpoint'; entityId: string; which: 'first' | 'second' }  // chains (incl. those with split CIRCLE)
  | { kind: 'angle';    entityId: string; angle: number };             // lone CIRCLE / lone closed polyline only

type Toolpath = {
  id: string;
  name?: string;
  color: string;             // viewer highlight; assigned from a fixed palette in creation order
  entityIds: string[];       // unordered membership set
  start: StartHandle;
  direction: 'forward' | 'reverse';
};

type AppState = {
  document: Document | null;
  toolpaths: Toolpath[];
  activeToolpathId: string | null;
  selectedForExport: Set<string>;
  tolerance: number;         // default 0.01 mm, persisted to localStorage
};
```

**Decisions baked in:**
- Polylines stay intact (vertices + bulges). The emitter expands them at export. Keeps the user's mental model close to the DXF.
- CIRCLE alone has a free angle handle; CIRCLE chained with other entities is virtually split at touch points and behaves like a normal chain node.
- `entityIds` is unordered. Chain order is derived from connectivity, not click order.
- Phase-2 machining params will live as `Toolpath.machining?: {...}`. The v1 shape leaves room without committing.

## UI

```
┌─────────────────────────────────────────────────────────────────┐
│ [Open DXF] part42.dxf      tol: 0.01 mm   [Export selected (2)] │
├──────────────────────┬──────────────────────────────────────────┤
│ TOOLPATHS  [+ New]   │                                          │
│ ┌──────────────────┐ │                                          │
│ │ ● ◉ ☑ outer    8 │ │            DXF VIEWER (SVG)              │
│ │ ● ○ ☑ pocket_l 4 │ │     pan: space-drag    zoom: scroll      │
│ │ ● ○ ☐ (3) ⚠ open │ │                                          │
│ └──────────────────┘ │                                          │
└──────────────────────┴──────────────────────────────────────────┘
  ●  color chip   ◉ active   ☑ selected for export   ⚠ invalid
```

### Viewer
- All entities render grey by default.
- Entities in any toolpath render in that toolpath's color.
- Click an entity → toggle membership in the **active** toolpath.
- The active toolpath draws a green **start handle** (a dot at the chosen endpoint, or movable on a circle) and a small **direction arrow** along the path.
- Drag the start handle → snaps to nearest legal point (endpoint for chains, circumference for lone CIRCLE).
- Click the arrow (or press `R`) → flip direction.
- Pan = space-drag or middle-mouse drag. Zoom = scroll wheel, centered on cursor.
- Empty state = drop zone for DXF files.

### Sidebar
- `+ New` creates a toolpath and makes it active.
- Click a row to activate.
- Inline-editable name field.
- Checkbox controls export inclusion.
- Trash icon deletes.
- Invalid toolpaths show a `⚠` chip with tooltip explaining the reason; export checkbox is disabled.

### Keyboard
| Key       | Action                                          |
|-----------|-------------------------------------------------|
| `N`       | New toolpath                                    |
| `R`       | Reverse active toolpath's direction             |
| `Del`     | Remove last-clicked entity from active toolpath |
| `Esc`     | Deselect entity                                 |
| `Cmd+O`   | Open DXF                                        |
| `Cmd+E`   | Export selected                                 |

## Chain Ordering Algorithm

Runs every time a toolpath's `entityIds` set changes.

1. **Pre-checks.**
   - 0 entities → invalid (empty).
   - Lone CIRCLE → valid closed chain (trivial).
   - Lone closed POLYLINE → valid closed chain.
   - CIRCLE (or closed POLYLINE) combined with other entities → handled by virtual-split below.
2. **Virtual split.** For each closed entity (CIRCLE / closed POLYLINE) combined with other entities:
   - Find every point on its boundary that lies within tolerance of any other entity's endpoint.
   - 0 touches → invalid ("closed entity {id} is disconnected from selection").
   - 1 touch → invalid for v1 ("closed entity {id} touches selection at only one point").
   - 2+ touches → split into arcs (CIRCLE) or sub-polylines (closed POLYLINE) at those points. The original entity is replaced with N virtual entities for the rest of the algorithm; its original id is preserved on the parts for back-references.
3. **Collect endpoints.** Each open entity contributes two: `(entity, 'first')` and `(entity, 'second')`.
4. **Spatial bucket.** Grid-hash endpoints at cell size = `tolerance`. Two endpoints occupy the same node if their distance ≤ tolerance.
5. **Degree check.**
   - All nodes degree 2, single connected component → **closed chain** ✓
   - Exactly two degree-1 nodes, rest degree 2, single connected component → **open chain** ✓
   - Otherwise → **invalid**, with a specific reason:
     - Degree > 2 node: `"selected entities branch at ({x}, {y})"`
     - Multiple components: `"selected entities form N separate chains"`
     - Near-miss (closest unpaired endpoint pair within `5 × tolerance`): `"gap of {d} mm between {entityA} and {entityB} — raise tolerance or fix in CAD"`
6. **Walk.** From a start node, traverse edges. For each edge: record `{entityId, reversed}` where `reversed = true` if the traversal entered via the entity's `'second'` endpoint.

### Default start picker (used when a toolpath first becomes valid)
- Open chain: the lower-X of the two degree-1 endpoints.
- Closed chain: lower-X endpoint of any edge.
- Lone CIRCLE / closed POLYLINE: angle 0 (3 o'clock).

The user can drag the handle to any other legal point. `direction: 'reverse'` flips the walk wholesale.

## G-code Emission

The target format is defined exactly by `reference/dxf2gcode-agie.cfg` and `reference/testprogramma.iso`. This format has been **cross-validated against `reference/NCNC2.FMT`** (the AGIE Easycut format spec for the Agiecut Evolution controller, pulled from the machine's hard-disk dump):

- File extension `.iso` ✓ (`DGeo_ext$ = 'ISO'`)
- `G02` = CW arc, `G03` = CCW arc ✓ (`arcclwC = 2`, `arccclwC = 3`)
- `I, J` = center offset from arc start ✓ (`cenijV` builder)
- Sequence numbers `N{n}` ✓ — the controller accepts arbitrary start + step (`seqstart`, `seqincr`); our friend's cfg picks N5/step-2, which is what we emit.
- `M02` program end ✓ (`endcon1$` emits `M`+02 + terminator)
- Coordinate width: the controller's native format is up to `m6p655` (≥6 integer + . + 5 fractional). Our friend's cfg uses the narrower 3 integer + . + 6 fractional → 10-char value field. **Our output is a valid subset of what the controller accepts.**
- The controller also supports Z-axis (`fld19$/zF`), auxiliary G-codes (`auxGF`, for nested cutter-comp), and tool selection. v1 doesn't emit any of these — they are intentional v2 hooks once machining parameters are introduced.

### Per-file structure
```
                         ← single leading blank line
N5 G90;                  ← absolute mode (matches example's first line)
N7 G00 X<x0> Y<y0>;      ← rapid to pierce point
N9 G01 X<x1> Y<y1>;      ← first contour move
…
Nz M02;                  ← program end
```

- Line numbers: `N{n}`, starting at `n = 5`, step `+2` per emitted line.
- Line endings: LF only (`win_line_endings = False`).
- Trailing space after `;` is preserved (matches example).

### Value formatting
- Each value is formatted as 6 fractional digits, then right-justified to **width 10** with space padding. Equivalent to Python's `f"{v:>10.6f}"`.
- Negatives consume one slot inside the 10 with the `-` sign; positives get a leading space (`signed_values = False`, no `+` prefix).
- Each axis token is `{letter}{value}` concatenated — letter (1) + value field (10) = 11 chars total in the common case, producing the example's columnar alignment:
  - `X 25.000000` · `Y-10.000000` · `I  2.232979` · `J -3.318706`
- For values where `|v| ≥ 100` (negative) or `|v| ≥ 1000` (positive), the value field widens past 10 chars and columns shift. This is cosmetic only — the Agie controller parses on whitespace boundaries — but real wire-EDM work-table coordinates stay well within `±100 mm`, so it won't come up in practice.

### Move emission per entity (in walk order)

| Entity                                   | Output                                                                                                       |
|------------------------------------------|--------------------------------------------------------------------------------------------------------------|
| LINE                                     | `G01 X<end_x> Y<end_y>;`                                                                                     |
| ARC (traversal CCW)                      | `G03 X<end_x> Y<end_y> I<cx-sx> J<cy-sy>;`                                                                   |
| ARC (traversal CW)                       | `G02 X<end_x> Y<end_y> I<cx-sx> J<cy-sy>;`                                                                   |
| CIRCLE (lone, with user start angle)     | Two half-arcs: start → diametrically opposite → start. Both `G02` (or both `G03`, controlled by `direction`).|
| POLYLINE / LWPOLYLINE vertex pair        | LINE if `bulge = 0`; ARC otherwise (bulge → arc: `r = chord/2 · (1+b²)/(2b)`, sign of `b` gives direction).  |

The per-entity `reversed` flag from the chain walker decides which endpoint is start vs end and flips ARC direction (G02 ↔ G03) accordingly.

### Filename
- If `toolpath.name` is set → `{name}.iso`.
- Else → `{dxfBasename}_{NN}.iso` where `NN` is a 2-digit ordinal among unnamed toolpaths in this export batch.
- Collision within a batch → append `_a`, `_b`, … and surface a warning.

### Hard validation gates (block export)
- Toolpath is empty or invalid (chain unresolved).
- Any coordinate has `|value| ≥ 1000 mm` (well beyond a wire-EDM work envelope — almost certainly a unit mix-up in the DXF).

## File I/O

### Load
- Drag-drop onto viewer, or `Cmd+O` → native file picker.
- DXF parsed in-browser; no upload.
- Unsupported entities skipped silently but counted, with a banner: `"3 unsupported entities skipped (1 SPLINE, 2 TEXT)"`.
- Bounds computed from supported entities; fit-to-view on load.
- Malformed or empty DXF → inline error in viewer area.

### Export
- **Path 1 — File System Access API** (Chrome/Edge, future Electron):
  `showDirectoryPicker()` once; write each `.iso` directly into chosen folder. Overwrites handled by the browser prompt.
- **Path 2 — Fallback** (Safari/Firefox):
  Bundle into a `.zip` via `jszip`, trigger one download named `{dxfBasename}_export.zip`.
- The chosen folder is remembered for the session.

### Session persistence
- v1: toolpaths kept in memory only. Reload = blank slate. The DXF is the source of truth.
- v2: sidecar `{dxfBasename}.agie.json` next to the DXF.

### Settings
- Connectivity tolerance, default 0.01 mm, persisted to `localStorage`.

## Testing Strategy

### Unit (Vitest)
- **DXF parser adapter**: per-entity fixture DXFs → normalised `Entity[]`.
- **Chain ordering**: in-memory entity arrays. Cases: single LINE, two LINEs end-to-end, square of 4 LINEs, lone CIRCLE, flexure slot (two LINEs + CIRCLE), Y-branch (invalid), disconnected pair (invalid), near-miss (invalid + gap-size message).
- **G-code emitter**: per-entity emit functions in isolation; exact column-aligned strings.
- **Value formatter**: table-driven over `0`, `-0`, `0.000001`, `-99.999999`, `25`, `-10`, `999.999999`. Asserts width-10 right-padding, exact match for each case.
- **Filename allocator**: named/unnamed/collision cases.

### Integration (Vitest)
- **Golden test (critical):** hand-crafted DXF matching `testprogramma.txt`'s geometry → full pipeline → byte-identical output. Regression gate against any format drift.
- **Multi-toolpath export**: DXF with two disjoint chains → two valid toolpaths → two correct `.iso` files with correct filenames.

### Browser (Playwright, one happy-path scenario)
- Open app → drop fixture DXF → click two entities → toolpath becomes valid → drag start handle → press `R` → tick export checkbox → assert downloaded file contents.

### Explicitly not tested
- UI components in isolation (low value at this size).
- Viewer pan/zoom math.
- Hot-path performance.

### CI
- Vitest + tsc + eslint on every commit.
- Playwright on push to `main`.

## Repository Layout

```
agie-processor/
├── docs/superpowers/specs/
├── reference/                # dxf2gcode-agie.cfg and testprogramma.iso (format spec)
├── src/
│   ├── main.ts               # Svelte entry
│   ├── App.svelte
│   ├── components/
│   │   ├── Viewer.svelte
│   │   ├── ToolpathList.svelte
│   │   └── Toolbar.svelte
│   ├── stores/
│   │   ├── document.ts
│   │   └── toolpaths.ts
│   ├── dxf/
│   │   ├── parse.ts          # dxf-parser → Entity[]
│   │   └── types.ts
│   ├── chain/
│   │   ├── ordering.ts       # the algorithm
│   │   └── geometry.ts       # endpoint math, circle splitting
│   ├── gcode/
│   │   ├── emit.ts           # main emitter
│   │   ├── format.ts         # value formatter
│   │   └── filename.ts       # filename allocator
│   ├── io/
│   │   └── export.ts         # FS Access vs zip fallback
│   └── lib/
│       └── geom.ts           # shared 2D helpers
├── tests/
│   ├── fixtures/
│   └── *.test.ts
├── e2e/
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Phase-2 Hooks (intentional, not implemented)

- **`Toolpath.machining`** — per-toolpath height, material, erosion start, cutter-comp side, lead-in. Emitter checks for presence and wraps the contour accordingly. Authoritative source: `reference/NCNC2.FMT` defines the controller's full field set (Z-axis = `zF`, auxiliary G-codes = `auxGF` for nested cutter-comp, tool select). The technology catalog dropdowns (materials, wire types, heights, roughness, tolerance, taper) come from `/VMI_DATA/CUT/TECHDB/MACHINES.INI` on the OS/2 dump.
- **Sidecar persistence** — `{dxfBasename}.agie.json`.
- **Preset library** — parse `.iso` files extracted from the OS/2 dump for material × thickness presets.
- **Auto-grouping** — run chain ordering across all entities to suggest toolpaths.
- **Electron packaging** — `electron-vite`, swap FS Access for Electron `dialog`/`fs`.
- **OS/2 dump access** — the dump at `/Volumes/1TB SSD/agie691.315.dump` is a 40 GB raw disk image with a FAT16 active partition and an extended partition (not HPFS as initially assumed). Read on macOS via `hdiutil attach -nomount -readonly -imagekey diskimage-class=CRawDiskImage`, then `mount -t msdos -r /dev/diskNsM /path`. **Verified accessible**: NCNC2.FMT and two sample machine programs were extracted into `reference/`; the technology catalog at `/VMI_DATA/CUT/TECHDB/MACHINES.INI` and real `.iso` files at `/VMI_DATA/CUT/ISO_FILE/` are intact for v2 work. Current reverse-engineering notes live in `docs/formats/agie-formats.md`.
