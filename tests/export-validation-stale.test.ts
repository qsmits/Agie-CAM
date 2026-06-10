import { describe, it, expect } from 'vitest';
import { validateToolpathStartOverride } from '../src/io/export-validation';
import type { ResolvedClosed } from '../src/chain/resolve';

function makeClosed(startPoint: { x: number; y: number }): ResolvedClosed {
  return {
    kind: 'closed',
    walk: [{ entity: { type: 'LINE', id: 'L', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, reversed: false }],
    startPoint,
    nodePoints: [startPoint],
  };
}

describe('validateToolpathStartOverride', () => {
  it('no override → no warning', () => {
    const w = validateToolpathStartOverride(null, makeClosed({ x: 0, y: 0 }));
    expect(w).toBeNull();
  });

  it('override within 2mm of resolved start → no warning', () => {
    const w = validateToolpathStartOverride({ x: 1.5, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).toBeNull();
  });

  it('override exactly 2mm away → no warning (threshold is strictly >)', () => {
    const w = validateToolpathStartOverride({ x: 2, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).toBeNull();
  });

  it('override 2.1mm away → warning with distance', () => {
    const w = validateToolpathStartOverride({ x: 2.1, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).not.toBeNull();
    expect(w!).toMatch(/re-place/i);
    expect(w!).toMatch(/2\.1/);
  });

  it('override 10mm away → warning', () => {
    const w = validateToolpathStartOverride({ x: 10, y: 0 }, makeClosed({ x: 0, y: 0 }));
    expect(w).not.toBeNull();
  });
});
