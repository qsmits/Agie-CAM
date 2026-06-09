/**
 * Integration tests for src/io/export.ts buildFiles.
 *
 * These tests call buildFiles directly with injected dependencies (no live
 * Svelte stores) to verify end-to-end validation behaviour in isolation.
 *
 * (I1) Degenerate fold-back toolpath — same LINE walked out and back —
 *      must produce {kind:'invalid'} with an error naming the toolpath and
 *      matching the degenerate-area operator message.
 * (I2) 8.3 filename enforcement — all emitted .ISO keys uppercase, ≤8-char stem.
 * (I3) Pierce sheet labels — shows toolpath display name, not pass-suffixed workname.
 */
import { describe, it, expect } from 'vitest';
import { buildFiles } from '../src/io/export';
import type { BuildFilesContext } from '../src/io/export';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import { DEFAULT_PIECE, DEFAULT_CUT } from '../src/sbl/types';
import type { DxfDocument } from '../src/dxf/types';
import type { ResolvedClosed, ResolvedOpen } from '../src/chain/resolve';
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

// ─── helpers for valid open-contour toolpaths ─────────────────────────────────

function makeOpenResolved(startX = 0, startY = 0): ResolvedOpen {
  const seg: LineEntity = {
    id: 'seg',
    type: 'LINE',
    layer: '0',
    start: { x: startX, y: startY },
    end: { x: startX + 10, y: startY },
  };
  return {
    kind: 'open',
    walk: [{ entity: seg, reversed: false }],
    startPoint: { x: startX, y: startY },
    endPoint: { x: startX + 10, y: startY },
    nodePoints: [{ x: startX, y: startY }, { x: startX + 10, y: startY }],
  };
}

function makeOpenToolpath(overrides: Partial<Toolpath> = {}): Toolpath {
  return {
    id: 'tp-open',
    name: 'outer',
    color: '#000',
    entityIds: ['seg'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'open_contour',
      comp: 'left',
      pierceDiameter: 1.0,
    },
    piercePoint: null,
    ...overrides,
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

// ─── (I2) 8.3 filename enforcement ───────────────────────────────────────────

describe('buildFiles — 8.3 filename enforcement (I2)', () => {
  it('all emitted .ISO filenames are uppercase', () => {
    const tp = makeOpenToolpath({ id: 'tp1', name: 'outer' });
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles([tp], ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const isoKeys = Array.from(result.keys()).filter((k) => k.endsWith('.ISO') || k.endsWith('.iso'));
    // All ISO keys should be uppercase .ISO
    for (const k of isoKeys) {
      expect(k).toMatch(/\.ISO$/);
    }
  });

  it('ISO stems are ≤8 chars and match [A-Z0-9_]+', () => {
    const toolpaths = [
      makeOpenToolpath({ id: 'tp1', name: 'outer', entityIds: ['seg1'] }),
      makeOpenToolpath({ id: 'tp2', name: 'pocket', entityIds: ['seg2'], cut: { ...DEFAULT_CUT, cutType: 'open_contour', comp: 'left', pierceDiameter: 1.0, passes: 2 } }),
    ];
    const ctx: BuildFilesContext = {
      doc: makeDoc('my-part.dxf'),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles(toolpaths, ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const isoKeys = Array.from(result.keys()).filter((k) => k.endsWith('.ISO'));
    expect(isoKeys.length).toBeGreaterThan(0);
    for (const k of isoKeys) {
      const stem = k.replace(/\.ISO$/, '');
      expect(stem).toMatch(/^[A-Z0-9_]{1,8}$/);
    }
  });

  it('rejects partName with lowercase (validation error)', () => {
    const tp = makeOpenToolpath({ id: 'tp1', name: 'outer' });
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE, partName: 'mypart' },  // lowercase!
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles([tp], ctx);
    expect('kind' in result).toBe(true);
    if (!('kind' in result)) throw new Error('expected invalid');
    expect(result.kind).toBe('invalid');
    expect(result.errors.some((e) => e.toolpath === '(piece)')).toBe(true);
  });

  it('rejects partName longer than 8 chars (validation error)', () => {
    const tp = makeOpenToolpath({ id: 'tp1', name: 'outer' });
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE, partName: 'TOOLONGNAME' },
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles([tp], ctx);
    expect('kind' in result).toBe(true);
    if (!('kind' in result)) throw new Error('expected invalid');
    expect(result.kind).toBe('invalid');
    expect(result.errors.some((e) => e.reason.includes('≤ 8 characters'))).toBe(true);
  });

  it('SBR uses uppercase worknames matching the ISO keys', () => {
    const tp = makeOpenToolpath({ id: 'tp1', name: 'outer' });
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles([tp], ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const sbr = result.get(`${DEFAULT_PIECE.partName}.SBR`) ?? '';
    // SBR should reference .ISO (uppercase) files
    expect(sbr).toMatch(/\.ISO/);
  });
});

// ─── (I3) Pierce sheet display name ──────────────────────────────────────────

describe('buildFiles — pierce sheet shows base toolpath name (I3)', () => {
  it('single-pass: pierce sheet shows toolpath name, not workname', () => {
    const tp = makeOpenToolpath({ id: 'tp1', name: 'mycut' });
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles([tp], ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const pierceSheet = result.get(`${DEFAULT_PIECE.partName}-pierce-holes.txt`) ?? '';
    // 'mycut' is the toolpath name; the workname would be 'MYCUT'
    expect(pierceSheet).toContain('mycut');
  });

  it('multi-pass: pierce sheet shows base name (not FOO1, FOO2), one hole entry', () => {
    const tp = makeOpenToolpath({
      id: 'tp1',
      name: 'foo',
      cut: { ...DEFAULT_CUT, cutType: 'open_contour', comp: 'left', pierceDiameter: 1.0, passes: 2 },
    });
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeOpenResolved(),
    };
    const result = buildFiles([tp], ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const pierceSheet = result.get(`${DEFAULT_PIECE.partName}-pierce-holes.txt`) ?? '';
    // Pierce sheet should have exactly ONE entry (same hole for both passes)
    expect(pierceSheet).toContain('Total holes: 1');
    // The display name 'foo' should appear, not the pass-suffixed 'FOO1'
    expect(pierceSheet).toContain('foo');
  });
});
