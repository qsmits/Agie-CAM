/**
 * Integration tests for src/io/export.ts buildFiles.
 *
 * These tests call buildFiles directly with injected dependencies (no live
 * Svelte stores) to verify end-to-end validation behaviour in isolation.
 *
 * (I1) Degenerate fold-back toolpath — same LINE walked out and back —
 *      must produce {kind:'invalid'} with an error naming the toolpath and
 *      matching the degenerate-area operator message.
 */
import { describe, it, expect } from 'vitest';
import { buildFiles } from '../src/io/export';
import type { BuildFilesContext } from '../src/io/export';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import { DEFAULT_PIECE, DEFAULT_CUT } from '../src/sbl/types';
import type { DxfDocument } from '../src/dxf/types';
import type { ResolvedClosed } from '../src/chain/resolve';
import type { LineEntity } from '../src/dxf/types';

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Minimal valid DxfDocument for filename allocation. */
function makeDoc(filename = 'test.dxf'): DxfDocument {
  return {
    filename,
    entities: [],
    bounds: { min: { x: 0, y: 0 }, max: { x: 100, y: 100 } },
    skipped: [],
    annotations: [],
    points: [],
  };
}

/** Minimal valid Toolpath (non-collar, single line, no pierce override). */
function makeToolpath(overrides: Partial<Toolpath> = {}): Toolpath {
  return {
    id: 'tp-fold',
    name: 'fold-back',
    color: '#000',
    entityIds: ['seg'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'non_collar_contour',
      comp: 'punch',
      pierceDiameter: 1.0,
    },
    piercePoint: null,
    ...overrides,
  };
}

/** A LINE entity that can be used as the degenerate fold-back segment. */
function makeFoldLine(): LineEntity {
  return {
    id: 'seg',
    type: 'LINE',
    layer: '0',
    start: { x: 0, y: 0 },
    end: { x: 10, y: 0 },
  };
}

/**
 * A ResolvedClosed that walks A→B then B→A (fold-back), giving zero area.
 * resolvedWalkOrientation will return null for this walk.
 */
function makeFoldBackResolved(): ResolvedClosed {
  const seg = makeFoldLine();
  return {
    kind: 'closed',
    walk: [
      { entity: seg, reversed: false }, // (0,0)→(10,0)
      { entity: seg, reversed: true  }, // (10,0)→(0,0)
    ],
    startPoint: { x: 0, y: 0 },
    nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
  };
}

// ─── (I1) Degenerate fold-back toolpath ──────────────────────────────────────

describe('buildFiles — degenerate fold-back toolpath (I1)', () => {
  const tp = makeToolpath();
  const foldResolved = makeFoldBackResolved();

  const ctx: BuildFilesContext = {
    doc: makeDoc(),
    piece: { ...DEFAULT_PIECE },
    resolveToolpathFn: () => foldResolved,
  };

  it('returns {kind:"invalid"} for a zero-area fold-back closed chain', () => {
    const result = buildFiles([tp], ctx);
    expect('kind' in result).toBe(true);
    if (!('kind' in result)) throw new Error('expected invalid');
    expect(result.kind).toBe('invalid');
  });

  it('error names the toolpath ("fold-back")', () => {
    const result = buildFiles([tp], ctx);
    if (!('kind' in result)) throw new Error('expected invalid');
    expect(result.kind).toBe('invalid');
    const names = result.errors.map((e) => e.toolpath);
    expect(names).toContain('fold-back');
  });

  it('error message mentions degenerate area in operator language', () => {
    const result = buildFiles([tp], ctx);
    if (!('kind' in result)) throw new Error('expected invalid');
    expect(result.kind).toBe('invalid');
    const foldError = result.errors.find((e) => e.toolpath === 'fold-back');
    expect(foldError).toBeDefined();
    expect(foldError!.reason).toMatch(/zero or near-zero enclosed area/);
    expect(foldError!.reason).toMatch(/overlapping or folded-back segments/);
  });
});
