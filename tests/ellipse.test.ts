import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';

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
});
