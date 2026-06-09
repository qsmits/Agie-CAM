import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf', () => {
  it('parses a single LINE', () => {
    const doc = parseDxf('single-line.dxf', load('single-line.dxf'));
    expect(doc.entities).toHaveLength(1);
    expect(doc.entities[0].type).toBe('LINE');
    if (doc.entities[0].type !== 'LINE') throw new Error();
    expect(doc.entities[0].start).toEqual({ x: 0, y: 0 });
    expect(doc.entities[0].end).toEqual({ x: 10, y: 0 });
  });

  it('parses 4 LINEs and computes bounds', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    expect(doc.entities).toHaveLength(4);
    expect(doc.bounds).toEqual({ min: { x: 0, y: 0 }, max: { x: 10, y: 10 } });
  });

  it('assigns unique ids', () => {
    const doc = parseDxf('square.dxf', load('square.dxf'));
    const ids = doc.entities.map((e) => e.id);
    expect(new Set(ids).size).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Item 2: Units — $INSUNITS scaling
// ---------------------------------------------------------------------------
describe('parseDxf — $INSUNITS unit scaling', () => {
  // Inline DXF with $INSUNITS=1 (inches) — a 10-inch line; should parse as 254mm.
  const inchDxf = `  0
SECTION
  2
HEADER
  9
$INSUNITS
 70
1
  0
ENDSEC
  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
0.0
 11
10.0
 21
0.0
  0
ENDSEC
  0
EOF
`;

  it('scales inch file to mm (×25.4)', () => {
    const doc = parseDxf('test.dxf', inchDxf);
    const line = doc.entities[0];
    if (line.type !== 'LINE') throw new Error();
    expect(line.end.x).toBeCloseTo(254, 3);
  });

  it('surfaces units info in doc.units', () => {
    const doc = parseDxf('test.dxf', inchDxf);
    expect((doc as unknown as Record<string, unknown>).units).toBe('inch');
  });

  // $INSUNITS=4 (mm) — a 10mm line should stay 10mm.
  const mmDxf = `  0
SECTION
  2
HEADER
  9
$INSUNITS
 70
4
  0
ENDSEC
  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
0.0
 11
10.0
 21
0.0
  0
ENDSEC
  0
EOF
`;

  it('does not scale mm file (factor 1)', () => {
    const doc = parseDxf('test.dxf', mmDxf);
    const line = doc.entities[0];
    if (line.type !== 'LINE') throw new Error();
    expect(line.end.x).toBeCloseTo(10, 6);
  });

  // Missing $INSUNITS — should assume mm (no scale) and warn.
  const noUnitsDxf = `  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
0.0
 11
10.0
 21
0.0
  0
ENDSEC
  0
EOF
`;

  it('assumes mm when $INSUNITS missing and records a warning in skipped', () => {
    const doc = parseDxf('test.dxf', noUnitsDxf);
    const line = doc.entities[0];
    if (line.type !== 'LINE') throw new Error();
    // Coordinates unchanged (1:1 mm assumed).
    expect(line.end.x).toBeCloseTo(10, 6);
    // A warning entry should appear.
    const hasWarning = doc.skipped.some((s) => s.type.includes('units') || s.type.includes('INSUNITS'));
    expect(hasWarning).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Item 5: 2-vertex closed bulged polyline (circle as two semicircles)
// ---------------------------------------------------------------------------
describe('parseDxf — 2-vertex closed bulged polyline', () => {
  // A circle drawn as a closed 2-vertex LWPOLYLINE, each vertex has bulge=1
  // (two semicircles).  Should stay closed — current code force-opens it.
  const twoVertBulgedDxf = `  0
SECTION
  2
ENTITIES
  0
LWPOLYLINE
  8
0
 90
2
 70
1
 10
0.0
 20
0.0
 42
1.0
 10
10.0
 20
0.0
 42
1.0
  0
ENDSEC
  0
EOF
`;

  it('keeps 2-vertex closed polyline closed when both vertices have bulge', () => {
    const doc = parseDxf('test.dxf', twoVertBulgedDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE' || e.type === 'POLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE' && p.type !== 'POLYLINE') throw new Error();
    expect(p.closed).toBe(true);
  });

  // A 2-vertex STRAIGHT closed polyline (no bulge) — should be force-opened.
  const twoVertStraightDxf = `  0
SECTION
  2
ENTITIES
  0
LWPOLYLINE
  8
0
 90
2
 70
1
 10
0.0
 20
0.0
 10
10.0
 20
0.0
  0
ENDSEC
  0
EOF
`;

  it('force-opens 2-vertex closed straight polyline (both no-bulge)', () => {
    const doc = parseDxf('test.dxf', twoVertStraightDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE' || e.type === 'POLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE' && p.type !== 'POLYLINE') throw new Error();
    expect(p.closed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Item 8: Silent drops → skippedMap
// ---------------------------------------------------------------------------
describe('parseDxf — silent drops go to skippedMap', () => {
  // ARC missing center — must not silently disappear.
  const arcNoCenterDxf = `  0
SECTION
  2
ENTITIES
  0
ARC
  8
0
 40
5.0
 50
0.0
 51
90.0
  0
ENDSEC
  0
EOF
`;

  it('records ARC-missing-center in skipped, does not silently drop', () => {
    const doc = parseDxf('test.dxf', arcNoCenterDxf);
    expect(doc.entities).toHaveLength(0);
    const hasEntry = doc.skipped.some((s) => s.type.toLowerCase().includes('arc'));
    expect(hasEntry).toBe(true);
  });

  // LINE with only 1 vertex.
  const lineOneVertDxf = `  0
SECTION
  2
ENTITIES
  0
LINE
  8
0
 10
0.0
 20
0.0
  0
ENDSEC
  0
EOF
`;

  it('records LINE-too-few-vertices in skipped', () => {
    const doc = parseDxf('test.dxf', lineOneVertDxf);
    expect(doc.entities).toHaveLength(0);
    const hasEntry = doc.skipped.some((s) => s.type.toLowerCase().includes('line'));
    expect(hasEntry).toBe(true);
  });

  // Fit-points-only SPLINE (no control points, only fit points).
  const fitOnlySplineDxf = `  0
SECTION
  2
ENTITIES
  0
SPLINE
  8
0
 70
0
 71
3
 72
0
 73
0
 74
3
 11
0.0
 21
0.0
 11
5.0
 21
5.0
 11
10.0
 21
10.0
  0
ENDSEC
  0
EOF
`;

  it('records fit-points-only SPLINE (controlPoints<2) in skipped', () => {
    const doc = parseDxf('test.dxf', fitOnlySplineDxf);
    expect(doc.entities).toHaveLength(0);
    const hasEntry = doc.skipped.some((s) => s.type.toLowerCase().includes('spline'));
    expect(hasEntry).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Item 11: MINSERT — grid expansion
// ---------------------------------------------------------------------------
describe('parseDxf — MINSERT grid', () => {
  // A 2×2 MINSERT of a 1-LINE block at origin; columnSpacing=10, rowSpacing=10.
  // Should yield 4 lines (one per grid cell).
  const minsertDxf = `  0
SECTION
  2
BLOCKS
  0
BLOCK
  8
0
  2
DOT
 70
0
 10
0.0
 20
0.0
 30
0.0
  3
DOT
  1

  0
LINE
  8
0
 10
0.0
 20
0.0
 11
1.0
 21
0.0
  0
ENDBLK
  8
0
  0
ENDSEC
  0
SECTION
  2
ENTITIES
  0
INSERT
  8
0
  2
DOT
 10
0.0
 20
0.0
 30
0.0
 41
1.0
 42
1.0
 43
1.0
 50
0.0
 70
2
 71
2
 44
10.0
 45
10.0
  0
ENDSEC
  0
EOF
`;

  it('expands a 2×2 MINSERT into 4 instances', () => {
    const doc = parseDxf('test.dxf', minsertDxf);
    const lines = doc.entities.filter((e) => e.type === 'LINE');
    expect(lines).toHaveLength(4);
    // Origins: (0,0), (10,0), (0,10), (10,10)
    const starts = lines.map((l) => {
      if (l.type !== 'LINE') throw new Error();
      return `${Math.round(l.start.x)},${Math.round(l.start.y)}`;
    }).sort();
    expect(starts).toEqual(['0,0', '0,10', '10,0', '10,10']);
  });

  // A 2×2 MINSERT with 90° rotation, spacings (10,5), block with a single LINE from (0,0) to (1,0).
  // For 90° rotation, grid offset (c·10, r·5) maps to WCS (-r·5, c·10).
  // Expected line start positions (insert at origin, 90° rot):
  //   (c=0, r=0): (-0, 0) = (0, 0)
  //   (c=1, r=0): (0, 10) = (0, 10)
  //   (c=0, r=1): (-5, 0) = (-5, 0)
  //   (c=1, r=1): (-5, 10) = (-5, 10)
  const minsert90Dxf = `  0
SECTION
  2
BLOCKS
  0
BLOCK
  8
0
  2
BLK90
 70
0
 10
0.0
 20
0.0
 30
0.0
  3
BLK90
  1

  0
LINE
  8
0
 10
0.0
 20
0.0
 11
1.0
 21
0.0
  0
ENDBLK
  8
0
  0
ENDSEC
  0
SECTION
  2
ENTITIES
  0
INSERT
  8
0
  2
BLK90
 10
0.0
 20
0.0
 30
0.0
 41
1.0
 42
1.0
 43
1.0
 50
90.0
 70
2
 71
2
 44
10.0
 45
5.0
  0
ENDSEC
  0
EOF
`;

  it('rotated 2×2 MINSERT applies rotation to grid offsets', () => {
    const doc = parseDxf('test.dxf', minsert90Dxf);
    const lines = doc.entities.filter((e) => e.type === 'LINE');
    expect(lines).toHaveLength(4);
    // Expected start positions after 90° rotation + grid offset:
    const starts = lines.map((l) => {
      if (l.type !== 'LINE') throw new Error();
      return `${Math.round(l.start.x)},${Math.round(l.start.y)}`;
    }).sort();
    expect(starts).toEqual(['-5,0', '-5,10', '0,0', '0,10']);
  });
});

// ---------------------------------------------------------------------------
// Item 3: Mirrored INSERT (sx*sy < 0)
// ---------------------------------------------------------------------------
describe('parseDxf — mirrored INSERT', () => {
  // Block contains a circle at (0,0) r=2 and a bulged LWPOLYLINE.
  // INSERT has xScale=-1 (mirrored in X), yScale=1.
  // After transform: circle center at (0,0) (still), radius=+2 (not -2).
  // Bulge should be negated.
  const mirrorDxf = `  0
SECTION
  2
BLOCKS
  0
BLOCK
  8
0
  2
MBLK
 70
0
 10
0.0
 20
0.0
 30
0.0
  3
MBLK
  1

  0
CIRCLE
  8
0
 10
2.0
 20
0.0
 40
2.0
  0
LWPOLYLINE
  8
0
 90
2
 70
0
 10
0.0
 20
0.0
 42
0.5
 10
4.0
 20
0.0
  0
ENDBLK
  8
0
  0
ENDSEC
  0
SECTION
  2
ENTITIES
  0
INSERT
  8
0
  2
MBLK
 10
0.0
 20
0.0
 30
0.0
 41
-1.0
 42
1.0
 43
1.0
 50
0.0
  0
ENDSEC
  0
EOF
`;

  it('mirrored INSERT gives positive radius on CIRCLE', () => {
    const doc = parseDxf('test.dxf', mirrorDxf);
    const circles = doc.entities.filter((e) => e.type === 'CIRCLE');
    expect(circles.length).toBeGreaterThanOrEqual(1);
    const c = circles[0];
    if (c.type !== 'CIRCLE') throw new Error();
    expect(c.radius).toBeGreaterThan(0);
  });

  it('mirrored INSERT negates bulge on LWPOLYLINE', () => {
    const doc = parseDxf('test.dxf', mirrorDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    const bulgedVert = p.vertices.find((v) => v.bulge !== undefined && v.bulge !== 0);
    expect(bulgedVert).toBeDefined();
    expect(bulgedVert!.bulge).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------
// Item 4: OCS extrusion (Z ≈ -1)
// ---------------------------------------------------------------------------
describe('parseDxf — OCS extrusion', () => {
  // ARC with extrusionDirectionZ=-1: should mirror geometry.
  // A quarter-arc at center (2,0), r=2, from 0 to 90° (in WCS angles) but with
  // OCS flip it becomes the reflected arc.
  const ocsArcDxf = `  0
SECTION
  2
ENTITIES
  0
ARC
  8
0
 10
2.0
 20
0.0
 40
2.0
 50
0.0
 51
90.0
210
0.0
220
0.0
230
-1.0
  0
ENDSEC
  0
EOF
`;

  it('OCS Z=-1 arc: angles are mirrored (negated)', () => {
    const doc = parseDxf('test.dxf', ocsArcDxf);
    const arcs = doc.entities.filter((e) => e.type === 'ARC');
    // The arc should exist and its center X should be negated.
    expect(arcs.length).toBeGreaterThanOrEqual(1);
    const a = arcs[0];
    if (a.type !== 'ARC') throw new Error();
    // With OCS Z=-1, X coords are negated, so center goes from (2,0) to (-2,0).
    expect(a.center.x).toBeCloseTo(-2, 3);
    // Original arc: startAngle=0, endAngle=π/2. After OCS Z=-1 mirror:
    // angles are negated and swapped: mirrorAngle(π/2) = 3π/2, mirrorAngle(0) = 0
    expect(a.startAngle).toBeCloseTo(3 * Math.PI / 2, 5);
    expect(a.endAngle).toBeCloseTo(0, 5);
  });

  // LWPOLYLINE with extrusionDirectionZ=-1 and a bulge.
  const ocsPolyDxf = `  0
SECTION
  2
ENTITIES
  0
LWPOLYLINE
  8
0
 90
2
 70
0
 10
1.0
 20
0.0
 42
0.5
 10
3.0
 20
0.0
210
0.0
220
0.0
230
-1.0
  0
ENDSEC
  0
EOF
`;

  it('OCS Z=-1 LWPOLYLINE: X coords negated, bulge negated', () => {
    const doc = parseDxf('test.dxf', ocsPolyDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    expect(p.vertices[0].x).toBeCloseTo(-1, 3);
    const bv = p.vertices.find((v) => v.bulge !== undefined && v.bulge !== 0);
    expect(bv?.bulge).toBeLessThan(0);
  });

  // Non-±Z normal: should be skipped.
  const ocsSkipDxf = `  0
SECTION
  2
ENTITIES
  0
ARC
  8
0
 10
2.0
 20
0.0
 40
2.0
 50
0.0
 51
90.0
210
0.707
220
0.0
230
0.707
  0
ENDSEC
  0
EOF
`;

  it('OCS non-±Z normal: entity skipped with warning', () => {
    const doc = parseDxf('test.dxf', ocsSkipDxf);
    expect(doc.entities).toHaveLength(0);
    const hasEntry = doc.skipped.some((s) => s.type.toLowerCase().includes('ocs') || s.type.toLowerCase().includes('arc'));
    expect(hasEntry).toBe(true);
  });
});
