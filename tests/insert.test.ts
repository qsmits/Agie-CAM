import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDxf } from '../src/dxf/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const load = (name: string) =>
  readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

/** Returns true iff the entity is a LINE whose endpoints (in either order)
 * approximately match the given pair. */
function lineMatches(
  e: { type: string; start?: { x: number; y: number }; end?: { x: number; y: number } },
  a: { x: number; y: number }, b: { x: number; y: number },
  tol = 1e-3,
): boolean {
  if (e.type !== 'LINE' || !e.start || !e.end) return false;
  const close = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.hypot(p.x - q.x, p.y - q.y) < tol;
  return (close(e.start, a) && close(e.end, b)) ||
    (close(e.start, b) && close(e.end, a));
}

describe('parseDxf INSERT / BLOCK', () => {
  it('expands two INSERTs of a 2x2 square block into 8 transformed LINEs', () => {
    const doc = parseDxf('insert-square.dxf', load('insert-square.dxf'));
    const lines = doc.entities.filter((e) => e.type === 'LINE');
    expect(lines).toHaveLength(8);

    // First INSERT at (10,10), rotation 0, scale 1 — bottom edge is
    // (10,10) → (12,10).
    expect(
      lines.some((l) => lineMatches(l as never, { x: 10, y: 10 }, { x: 12, y: 10 })),
    ).toBe(true);
    // Top edge (12,12) → (10,12).
    expect(
      lines.some((l) => lineMatches(l as never, { x: 12, y: 12 }, { x: 10, y: 12 })),
    ).toBe(true);

    // Second INSERT at (20,5), rotation 90, scale 2.  For a block-local point
    // (px,py): world = (20 - 2*py, 5 + 2*px).  The block's bottom edge runs
    // from (0,0) → (2,0); transformed: (20,5) → (20,9).
    expect(
      lines.some((l) => lineMatches(l as never, { x: 20, y: 5 }, { x: 20, y: 9 })),
    ).toBe(true);
    // Block's right edge (2,0) → (2,2); transformed: (20,9) → (16,9).
    expect(
      lines.some((l) => lineMatches(l as never, { x: 20, y: 9 }, { x: 16, y: 9 })),
    ).toBe(true);

    // No INSERTs should remain in skipped (block was resolved).
    const skippedTypes = doc.skipped.map((s) => s.type);
    expect(skippedTypes).not.toContain('INSERT');
    expect(skippedTypes).not.toContain('INSERT (unknown block)');
  });
});
