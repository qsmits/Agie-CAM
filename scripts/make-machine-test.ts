// scripts/make-machine-test.ts
// Run with: npx vite-node scripts/make-machine-test.ts
//
// Generates three staged test bundles for the first AGIECUT CLASSIC 2 S
// machine dry-run.  Output lands in machine-test/TEST{1,2,3}/ (gitignored).
// All geometry is synthetic — no DXF file needed.
// Deterministic: no Date or random calls.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFiles } from '../src/io/export.js';
import type { BuildFilesContext } from '../src/io/export.js';
import type { Toolpath } from '../src/stores/toolpaths.svelte.js';
import { DEFAULT_PIECE, DEFAULT_CUT, QUALITY_PRESETS } from '../src/sbl/types.js';
import type { ResolvedOpen, ResolvedClosed } from '../src/chain/resolve.js';
import type { LineEntity, ArcEntity, DxfDocument } from '../src/dxf/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_ROOT = path.join(REPO_ROOT, 'machine-test');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDoc(filename: string): DxfDocument {
  return {
    filename,
    entities: [],
    bounds: { min: { x: 0, y: 0 }, max: { x: 100, y: 100 } },
    skipped: [],
    annotations: [],
    points: [],
  };
}

// Quality preset for all three tests: Fine Ra0.30 (4-pass, h=20 supported).
// Source: QUALITY_PRESETS['Fine Ra0.30'] — estbca25 record, heights 15–80 mm.
const FINE_QUALITY = QUALITY_PRESETS['Fine Ra0.30'];

// Piece setup shared by all tests.
const PIECE = {
  ...DEFAULT_PIECE,
  material: '0001',        // ID_MATERIAL: cold-die steel
  thread: 'Berco Cut 0.25',
  height: 20,              // mm workpiece height
  safeZ: 3.0,              // ID_VALSECP: upper guide clearance above workpiece
  retractZ: 30.0,          // ID_VALRETP: retract Z for traversal
  posX: 0,
  posY: 0,
  profile: 'agie-classic',
};

// ---------------------------------------------------------------------------
// TEST 1 — minimal open contour: single LINE 20 mm, comp left, perp lead 3 mm
// ---------------------------------------------------------------------------

function buildTest1() {
  const workname = 'T1OPEN';

  // Single horizontal 20 mm line along the X axis.
  const seg: LineEntity = {
    id: 'L1',
    type: 'LINE',
    layer: '0',
    start: { x: 0, y: 0 },
    end:   { x: 20, y: 0 },
  };

  const resolved: ResolvedOpen = {
    kind: 'open',
    walk: [{ entity: seg, reversed: false }],
    startPoint: { x: 0, y: 0 },
    endPoint:   { x: 20, y: 0 },
    nodePoints: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
  };

  const tp: Toolpath = {
    id: 'test1',
    name: workname,
    color: '#e6194B',
    entityIds: ['L1'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'open_contour',
      comp: 'left',
      pierceDiameter: 3.0,
      quality: { name: 'Fine Ra0.30', params: FINE_QUALITY },
      sepCut: 0,
      passes: 1,
      entry: { mode: 'perpendicular', leadLength: 3.0 },
      exit:  { mode: 'perpendicular', leadLength: 0.0 },
    },
    piercePoint: null,
  };

  const ctx: BuildFilesContext = {
    doc: makeDoc(workname + '.dxf'),
    piece: { ...PIECE, partName: workname },
    resolveToolpathFn: () => resolved,
  };

  return { workname, tp, ctx };
}

// ---------------------------------------------------------------------------
// TEST 2 — open contour with arc: LINE(15)+ARC(r=8,90°)+LINE(15), comp right
// ---------------------------------------------------------------------------
//
// Geometry derivation:
//   - First LINE: (0,0)→(15,0) — horizontal
//   - ARC CCW 90°: center=(15,8), r=8
//       startAngle = 3π/2 → pointOnCircle = (15+8·cos(270°), 8+8·sin(270°))
//                                           = (15, 0)  ✓ connects to line end
//       endAngle   = 0    → pointOnCircle = (15+8·cos(0°),   8+8·sin(0°))
//                                           = (23, 8)
//   - Second LINE: (23,8)→(38,8) — horizontal
//
// The arc is tangent to both lines at the junction points:
//   at (15,0): arc tangent is eastward → aligns with first line direction ✓
//   at (23,8): arc tangent is northward — wait, this is not tangent to horizontal.
//
// Actually for true tangency the second line must be vertical or the arc must
// turn differently.  Reconsider:
//
//   For CCW arc from (15,0) to a point tangent to a second horizontal line:
//   The tangent at the arc end is perpendicular to the radius at that point.
//   If we want the arc to end tangent to a horizontal (eastward) line we need
//   the radius at the arc end to be vertical (north or south).
//   With center=(15,8) and end at (23,8): radius vector is eastward — tangent
//   would be northward, not horizontal.
//
//   To get a tangent exit into a horizontal rightward line, end-radius must
//   point DOWN (south) = endAngle = 3π/2 = pointing from center to end below
//   center.  But (15,8) + 8*(cos(3π/2), sin(3π/2)) = (15,0) = same as start.
//   That's a full circle — not what we want.
//
//   Correct approach for quarter-arc tangent to TWO horizontal lines:
//   The arc must start going east (tangent to first line) and end going east
//   (tangent to second line), which requires a 360° arc — also wrong.
//
//   The classic tangent quarter arc: first line goes east, arc turns north,
//   second line goes north.  OR: first line goes east, arc turns south (CW),
//   second line goes east — but then second line stays at y=0.
//
//   Standard form used in CAM: line east + arc curving UP then line continuing
//   east after the rise is NOT possible in a single quarter arc.
//
//   Practical choice: make a quarter-arc from east-going to north-going:
//   - First LINE:  (0,0)→(15,0)  — east
//   - ARC CCW 90°: center=(15,8), start=(15,0) [south of center], end=(7,8) [west of center]
//     startAngle=3π/2, endAngle=π → end point: (15+8·cos(π),8+8·sin(π))=(7,8)
//     But that goes CW visually (from south to west via east and north → CCW is the long way).
//
//   Simplest correct tangent quarter-arc for testing purposes:
//   - Line east to (15,0)
//   - CW arc (reversed=false, DXF arc CCW reversed means the emitter flips):
//     Actually just keep the arc CCW but note that the tangency is between
//     the first line (going right) and the arc at start, and arc at end with
//     the second segment.
//
//   For testing purposes (not a production cut path, just exercising G02/G03):
//   We'll use a simpler geometry that IS tangent:
//   - Line 1: (0,0)→(15,0)  [east]
//   - ARC: center=(15,8), start=(15,0), end=(23,8)
//     Tangent at start: arc tangent at (15,0) with center (15,8) and CCW direction
//     = perpendicular to radius (15,0)→(15,8), rotated 90° CCW = east ✓
//     Tangent at end: arc tangent at (23,8) with center (15,8) and CCW direction
//     = perpendicular to radius (23,8)→(15,8) = westward, rotated 90° CCW = north.
//     So second segment must go north (upward).
//   - Line 2: (23,8)→(23,23)  [north, 15mm]
//
//   This gives a path that goes east 15mm, curves up 90°, then goes north 15mm.
//   Valid, tangent at both junctions, exercises G03.

function buildTest2() {
  const workname = 'T2ARC';

  const line1: LineEntity = {
    id: 'L1', type: 'LINE', layer: '0',
    start: { x: 0,  y: 0 },
    end:   { x: 15, y: 0 },
  };

  // CCW arc: center=(15,8), r=8
  // startAngle = 3π/2  → point = (15, 0)   ← connects to line1 end
  // endAngle   = 0     → point = (23, 8)
  // Tangent at start: perpendicular to radius (pointing down), rotated CCW = east ✓
  // Tangent at end: perpendicular to radius (pointing right), rotated CCW = north
  const arc: ArcEntity = {
    id: 'A1', type: 'ARC', layer: '0',
    center: { x: 15, y: 8 },
    radius: 8,
    startAngle: (3 * Math.PI) / 2,  // 270° → start point (15, 0)
    endAngle:   0,                    // 0°   → end point   (23, 8)
  };

  // Second LINE goes north from (23,8), tangent to the arc exit (northward).
  const line2: LineEntity = {
    id: 'L2', type: 'LINE', layer: '0',
    start: { x: 23, y: 8  },
    end:   { x: 23, y: 23 },  // 15 mm northward
  };

  const resolved: ResolvedOpen = {
    kind: 'open',
    walk: [
      { entity: line1, reversed: false },
      { entity: arc,   reversed: false },
      { entity: line2, reversed: false },
    ],
    startPoint: { x: 0,  y: 0 },
    endPoint:   { x: 23, y: 23 },
    nodePoints: [
      { x: 0,  y: 0  },
      { x: 15, y: 0  },
      { x: 23, y: 8  },
      { x: 23, y: 23 },
    ],
  };

  const tp: Toolpath = {
    id: 'test2',
    name: workname,
    color: '#3cb44b',
    entityIds: ['L1', 'A1', 'L2'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'open_contour',
      comp: 'right',
      pierceDiameter: 3.0,
      quality: { name: 'Fine Ra0.30', params: FINE_QUALITY },
      sepCut: 0,
      passes: 1,
      entry: { mode: 'tangent', leadLength: 3.0 },
      exit:  { mode: 'perpendicular', leadLength: 0.0 },
    },
    piercePoint: null,
  };

  const ctx: BuildFilesContext = {
    doc: makeDoc(workname + '.dxf'),
    piece: { ...PIECE, partName: workname },
    resolveToolpathFn: () => resolved,
  };

  return { workname, tp, ctx };
}

// ---------------------------------------------------------------------------
// TEST 3 — closed contour punch with tab: 30×20 mm rectangle, sepCut=2.0 mm
// ---------------------------------------------------------------------------
//
// 4 LINE segments forming a CCW rectangle (which the walk resolver will
// confirm via resolvedWalkOrientation).  Comp=punch with a closed_contour:
// the wire runs OUTSIDE the contour (wire removes exterior stock around the
// kept punch).  Pierce hole must be OUTSIDE the rectangle (in the waste stock).
// Pierce point at (-5,10): 5 mm west of the left edge, well clear of the wall.

function buildTest3() {
  const workname = 'T3TAB';

  const p0 = { x: 0,  y: 0  };
  const p1 = { x: 30, y: 0  };
  const p2 = { x: 30, y: 20 };
  const p3 = { x: 0,  y: 20 };

  const L = (id: string, s: { x: number; y: number }, e: { x: number; y: number }): LineEntity =>
    ({ id, type: 'LINE', layer: '0', start: s, end: e });

  const resolved: ResolvedClosed = {
    kind: 'closed',
    walk: [
      { entity: L('A', p0, p1), reversed: false },
      { entity: L('B', p1, p2), reversed: false },
      { entity: L('C', p2, p3), reversed: false },
      { entity: L('D', p3, p0), reversed: false },
    ],
    startPoint: p0,
    nodePoints: [p0, p1, p2, p3],
  };

  const tp: Toolpath = {
    id: 'test3',
    name: workname,
    color: '#4363d8',
    entityIds: ['A', 'B', 'C', 'D'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'closed_contour',
      comp: 'punch',
      pierceDiameter: 3.0,
      quality: { name: 'Fine Ra0.30', params: FINE_QUALITY },
      sepCut: 2.0,   // 2mm tab — controller stops 2mm before contour closes
      passes: 1,
      entry: { mode: 'perpendicular', leadLength: 3.0 },
      exit:  { mode: 'perpendicular', leadLength: 0.0 },
    },
    piercePoint: { x: -5, y: 10 },  // OUTSIDE the rectangle: 5mm west of left wall (punch = waste is exterior)
  };

  const ctx: BuildFilesContext = {
    doc: makeDoc(workname + '.dxf'),
    piece: { ...PIECE, partName: workname },
    resolveToolpathFn: () => resolved,
  };

  return { workname, tp, ctx };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

interface TestCase {
  testDir: string;
  workname: string;
  tp: Toolpath;
  ctx: BuildFilesContext;
}

function runAll(): void {
  const tests: TestCase[] = [
    { testDir: 'TEST1', ...buildTest1() },
    { testDir: 'TEST2', ...buildTest2() },
    { testDir: 'TEST3', ...buildTest3() },
  ];

  console.log('\n=== Agie Machine-Test Bundle Generator ===\n');

  const rows: Array<{ test: string; files: string[]; sizes: number[] }> = [];

  for (const { testDir, workname, tp, ctx } of tests) {
    const outDir = path.join(OUT_ROOT, testDir);
    fs.mkdirSync(outDir, { recursive: true });

    const result = buildFiles([tp], ctx);

    if (result.kind === 'invalid') {
      console.error(`[${testDir}] FAILED validation:`);
      for (const e of result.errors) {
        console.error(`  - ${e.toolpath}: ${e.reason}`);
      }
      process.exit(1);
    }

    const fileNames: string[] = [];
    const fileSizes: number[] = [];

    for (const [name, content] of result.files) {
      const outPath = path.join(outDir, name);
      fs.writeFileSync(outPath, content, 'utf8');
      fileNames.push(name);
      fileSizes.push(Buffer.byteLength(content, 'utf8'));
    }

    rows.push({ test: testDir, files: fileNames, sizes: fileSizes });
    console.log(`[${testDir}] ${workname} → ${fileNames.length} files written to machine-test/${testDir}/`);

    if (result.warnings && result.warnings.length > 0) {
      for (const w of result.warnings) {
        console.warn(`  WARN: ${w.toolpath}: ${w.reason}`);
      }
    }
  }

  // Summary table
  console.log('\n--- Summary ---');
  console.log('Test    | Files                       | Size (bytes)');
  console.log('--------|-----------------------------|--------------');
  for (const row of rows) {
    for (let i = 0; i < row.files.length; i++) {
      const testLabel = i === 0 ? row.test.padEnd(7) : '       ';
      const fileName = row.files[i].padEnd(27);
      console.log(`${testLabel} | ${fileName} | ${row.sizes[i]}`);
    }
  }

  // Print first 10 lines of each SBL and ISO file
  console.log('\n--- File Excerpts (first 10 lines) ---');
  for (const row of rows) {
    const dir = path.join(OUT_ROOT, row.test);
    for (const fname of row.files.filter(f => f.endsWith('.SBL') || f.endsWith('.ISO'))) {
      const content = fs.readFileSync(path.join(dir, fname), 'utf8');
      const lines = content.split(/\r?\n/).slice(0, 10);
      console.log(`\n[${row.test}/${fname}]`);
      lines.forEach((l, i) => console.log(`  ${String(i + 1).padStart(2)}: ${l}`));
    }
  }

  console.log('\n=== Done ===\n');
}

runAll();
