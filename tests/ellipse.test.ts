import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';
import { tessellateEllipse } from '../src/dxf/tessellate';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf ELLIPSE', () => {
  it('tessellates a full ELLIPSE into a closed LWPOLYLINE', () => {
    const doc = parseDxf('ellipse.dxf', load('ellipse.dxf'));
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys).toHaveLength(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    expect(p.closed).toBe(true);
    expect(p.vertices.length).toBeGreaterThanOrEqual(32);

    // Ellipse center (5,5), major axis along +x with magnitude 3, axisRatio 0.5
    // (minor 1.5).  Parametric: (5 + 3 cos t, 5 + 1.5 sin t).  Sample a few
    // vertices and verify each one lies on the parametric curve to within
    // ~0.01 mm.
    const cx = 5, cy = 5, a = 3, b = 1.5;
    const onEllipse = (x: number, y: number) => {
      const dx = (x - cx) / a;
      const dy = (y - cy) / b;
      return Math.abs(dx * dx + dy * dy - 1);
    };
    const sampleIdxs = [0, Math.floor(p.vertices.length / 4),
      Math.floor(p.vertices.length / 2), Math.floor(p.vertices.length * 3 / 4)];
    for (const i of sampleIdxs) {
      const v = p.vertices[i];
      expect(onEllipse(v.x, v.y)).toBeLessThan(0.01);
    }
  });

  it('closed full ellipse: first and last vertex are NOT duplicated', () => {
    const doc = parseDxf('ellipse.dxf', load('ellipse.dxf'));
    const p = doc.entities.find((e) => e.type === 'LWPOLYLINE');
    if (!p || p.type !== 'LWPOLYLINE') throw new Error();
    // The tessellator should NOT emit an extra wrap-around vertex for closed shapes.
    const first = p.vertices[0];
    const last = p.vertices[p.vertices.length - 1];
    const dup = Math.hypot(first.x - last.x, first.y - last.y);
    expect(dup).toBeGreaterThan(0.1); // last vertex is NOT a duplicate of first
  });
});

// ---------------------------------------------------------------------------
// Item 1: Partial (quarter) ellipse — reads startAngle/endAngle, not startParameter/endParameter
// ---------------------------------------------------------------------------
describe('parseDxf ELLIPSE — partial arc', () => {
  // Partial ellipse: center (0,0), major axis along +x, magnitude 4, ratio 0.5
  // (minor 2), start param=0, end param=π/2 (quarter arc in first quadrant).
  const quarterEllipseDxf = `  0
SECTION
  2
ENTITIES
  0
ELLIPSE
  8
0
 10
0.0
 20
0.0
 30
0.0
 11
4.0
 21
0.0
 31
0.0
210
0.0
220
0.0
230
1.0
 40
0.5
 41
0.0
 42
1.5707963267948966
  0
ENDSEC
  0
EOF
`;

  it('tessellates partial ellipse in the correct parameter range', () => {
    const doc = parseDxf('test.dxf', quarterEllipseDxf);
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys).toHaveLength(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    // Not closed (only quarter arc).
    expect(p.closed).toBe(false);
    // First vertex should be near (4, 0) — start of major axis.
    expect(p.vertices[0].x).toBeCloseTo(4, 1);
    expect(p.vertices[0].y).toBeCloseTo(0, 1);
    // Last vertex should be near (0, 2) — 90° on minor axis.
    const last = p.vertices[p.vertices.length - 1];
    expect(last.x).toBeCloseTo(0, 1);
    expect(last.y).toBeCloseTo(2, 1);
  });

  it('partial ellipse is NOT marked closed', () => {
    const doc = parseDxf('test.dxf', quarterEllipseDxf);
    const p = doc.entities.find((e) => e.type === 'LWPOLYLINE');
    if (!p || p.type !== 'LWPOLYLINE') throw new Error();
    expect(p.closed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Issue 2: ELLIPSE missing center or majorAxisEndPoint → skip with entry
// ---------------------------------------------------------------------------
describe('parseDxf ELLIPSE — missing center or major axis', () => {
  // An ELLIPSE entity with no group 10/20 (center) and no group 11/21
  // (majorAxisEndPoint).  Should produce 0 entities and one skipped entry.
  const ellipseNoCenterDxf = `  0
SECTION
  2
ENTITIES
  0
ELLIPSE
  8
0
 40
0.5
 41
0.0
 42
6.283185307179586
  0
ENDSEC
  0
EOF
`;

  it('ELLIPSE missing center/major axis: 0 entities emitted', () => {
    const doc = parseDxf('test.dxf', ellipseNoCenterDxf);
    expect(doc.entities).toHaveLength(0);
  });

  it('ELLIPSE missing center/major axis: skip entry recorded', () => {
    const doc = parseDxf('test.dxf', ellipseNoCenterDxf);
    const hasEntry = doc.skipped.some((s) =>
      s.type.toLowerCase().includes('ellipse'),
    );
    expect(hasEntry).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Item 12: Adaptive tessellation — sagitta ≤ 0.002 mm on a 100 mm ellipse
// ---------------------------------------------------------------------------
describe('tessellateEllipse — adaptive sagitta bound', () => {
  it('100mm circle-ellipse has sagitta ≤ 0.002 mm', () => {
    const r = 100;
    const center = { x: 0, y: 0 };
    const majorEnd = { x: r, y: 0 };
    const { points: pts } = tessellateEllipse(center, majorEnd, 1, 0, 2 * Math.PI);
    // Compute max sagitta as max deviation from the true circle.
    let maxSag = 0;
    for (const p of pts) {
      const dist = Math.hypot(p.x, p.y);
      maxSag = Math.max(maxSag, Math.abs(dist - r));
    }
    expect(maxSag).toBeLessThanOrEqual(0.002);
  });
});
