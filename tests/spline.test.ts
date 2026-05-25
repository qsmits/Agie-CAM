import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('parseDxf SPLINE', () => {
  it('tessellates a cubic SPLINE into an LWPOLYLINE', () => {
    const doc = parseDxf('spline.dxf', load('spline.dxf'));
    const polys = doc.entities.filter((e) => e.type === 'LWPOLYLINE');
    expect(polys.length).toBeGreaterThanOrEqual(1);
    const p = polys[0];
    if (p.type !== 'LWPOLYLINE') throw new Error();
    expect(p.vertices.length).toBeGreaterThanOrEqual(32);
    // First vertex should be ~ (0,0), last ~ (10,10) for a clamped knot vector.
    const first = p.vertices[0];
    const last = p.vertices[p.vertices.length - 1];
    expect(first.x).toBeCloseTo(0, 5);
    expect(first.y).toBeCloseTo(0, 5);
    expect(last.x).toBeCloseTo(10, 5);
    expect(last.y).toBeCloseTo(10, 5);
    // SPLINE should not appear in skipped.
    const skippedTypes = doc.skipped.map((s) => s.type);
    expect(skippedTypes).not.toContain('SPLINE');
  });
});
