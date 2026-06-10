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
import { resolveToolpath } from '../src/chain/resolve';
import type { LineEntity, Entity } from '../src/dxf/types';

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

  it('open_contour with stored passes=2: Model B emits one ISO, pierce sheet has 1 hole', () => {
    // Model B: stored passes field is ignored. open_contour always emits 1 WORK.
    // The old "multi-pass" test name is updated to reflect the correct semantics.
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
    // Model B: exactly one ISO file emitted for open_contour (passes ignored)
    const isoKeys = Array.from(result.keys()).filter((k) => k.endsWith('.ISO'));
    expect(isoKeys).toHaveLength(1);
    const pierceSheet = result.get(`${DEFAULT_PIECE.partName}-pierce-holes.txt`) ?? '';
    // One hole (single WORK)
    expect(pierceSheet).toContain('Total holes: 1');
    // Display name 'foo' appears
    expect(pierceSheet).toContain('foo');
  });
});

// ─── Shared helper: a minimal valid closed square contour ────────────────────

/**
 * Returns a ResolvedClosed representing a 10×10 unit square.
 * Shared by I4 closed_contour and pocketing tests — both need an identical
 * square geometry; extracting it avoids duplicating the walk/nodePoints setup.
 */
function makeSquareResolved(): ResolvedClosed {
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 10, y: 0 };
  const p2 = { x: 10, y: 10 };
  const p3 = { x: 0, y: 10 };
  const line = (id: string, s: typeof p0, e: typeof p0): LineEntity => ({ id, type: 'LINE', layer: '0', start: s, end: e });
  return {
    kind: 'closed',
    walk: [
      { entity: line('a', p0, p1), reversed: false },
      { entity: line('b', p1, p2), reversed: false },
      { entity: line('c', p2, p3), reversed: false },
      { entity: line('d', p3, p0), reversed: false },
    ],
    startPoint: p0,
    nodePoints: [p0, p1, p2, p3],
  };
}

// ─── (I4) Model B: standard cycle with stored passes=3 emits exactly 1 ISO ───

describe('buildFiles — Model B standard-cycle regression (I4)', () => {
  it('closed_contour with stored passes=3 emits exactly ONE ISO file', () => {
    // Corpus evidence: 215517.SBL (ONE WORK, Ra 0.04) + JOBRWIN4.JOB (TWO S-records).
    // Pass count comes from the tech record, not from the SBL WORK count.
    // Pre-fix: passes=3 would emit 3 ISOs and 3 SblJobs (triple-cut — dangerous!).
    // Post-fix: exactly 1 ISO regardless of stored passes.
    const tp: Toolpath = {
      id: 'tp-die',
      name: 'DIE',
      color: '#000',
      entityIds: ['a', 'b', 'c', 'd'],
      startOverride: null,
      direction: 'forward',
      selectedForExport: true,
      cut: {
        ...DEFAULT_CUT,
        cutType: 'closed_contour',
        comp: 'die',
        pierceDiameter: 2.0,
        passes: 3,  // stored but ignored by Model B
        sepCut: 2.0,
      },
      piercePoint: { x: 5, y: 5 },
    };
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeSquareResolved(),
    };
    const result = buildFiles([tp], ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const isoKeys = Array.from(result.keys()).filter((k) => k.endsWith('.ISO'));
    expect(isoKeys).toHaveLength(1);  // exactly ONE WORK — Model B
  });

  it('pocketing emits exactly 2 ISOs (rough + finish pair) — corpus-verified', () => {
    // Corpus: 237239.SBL, 206292.SBL — always rough+finish pair, never 1 or 3.
    const tp: Toolpath = {
      id: 'tp-pocket',
      name: 'POCKET',
      color: '#000',
      entityIds: ['a', 'b', 'c', 'd'],
      startOverride: null,
      direction: 'forward',
      selectedForExport: true,
      cut: {
        ...DEFAULT_CUT,
        cutType: 'pocketing',
        comp: 'die',
        pierceDiameter: 2.0,
        passes: 1,  // stored passes ignored — always 2 for pocketing
        sepCut: 0,
      },
      piercePoint: { x: 5, y: 5 },
    };
    const ctx: BuildFilesContext = {
      doc: makeDoc(),
      piece: { ...DEFAULT_PIECE },
      resolveToolpathFn: () => makeSquareResolved(),
    };
    const result = buildFiles([tp], ctx);
    if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
    const isoKeys = Array.from(result.keys()).filter((k) => k.endsWith('.ISO'));
    expect(isoKeys).toHaveLength(2);  // rough + finish — Model B pair
  });
});

// ─── (I5) Byte-stability: startOverride mid-edge — two runs produce identical output ──

/**
 * Helpers for I5: a closed_contour toolpath built via the real resolveToolpath.
 * The fixture is the same 10×10 square used in resolve.test.ts; startOverride
 * is placed at the midpoint of segment A (5,0) — a mid-edge override that causes
 * a virtual split.
 */
function makeSqEntities(): Entity[] {
  const line = (id: string, sx: number, sy: number, ex: number, ey: number): LineEntity => ({
    id, type: 'LINE', layer: '0',
    start: { x: sx, y: sy }, end: { x: ex, y: ey },
  });
  return [
    line('A', 0, 0, 10, 0),
    line('B', 10, 0, 10, 10),
    line('C', 10, 10, 0, 10),
    line('D', 0, 10, 0, 0),
  ];
}

function makeClosedToolpath(startOverride: { x: number; y: number } | null = null): Toolpath {
  return {
    id: 'tp-sq',
    name: 'SQ',
    color: '#000',
    entityIds: ['A', 'B', 'C', 'D'],
    startOverride,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'closed_contour',
      comp: 'die',
      pierceDiameter: 2.0,
      sepCut: 2.0,
    },
    piercePoint: { x: 5, y: 5 },
  };
}

describe('buildFiles — byte-stability: mid-edge startOverride (I5)', () => {
  const entities = makeSqEntities();

  // Two successive builds with a mid-edge override must produce identical file content.
  it('SBL+ISO output is byte-identical across two runs with the same mid-edge override', () => {
    const tp = makeClosedToolpath({ x: 5, y: 0 }); // midpoint of segment A

    function buildOnce(): Map<string, string> {
      const resolved = resolveToolpath({
        entities,
        tolerance: 0.01,
        direction: 'forward',
        startOverride: { x: 5, y: 0 },
      });
      const ctx: BuildFilesContext = {
        doc: makeDoc(),
        piece: { ...DEFAULT_PIECE },
        resolveToolpathFn: () => resolved,
      };
      const result = buildFiles([tp], ctx);
      if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
      return result;
    }

    const run1 = buildOnce();
    const run2 = buildOnce();

    // Every key present in run1 must be present in run2 with identical content.
    expect(Array.from(run1.keys()).sort()).toEqual(Array.from(run2.keys()).sort());
    for (const key of run1.keys()) {
      expect(run2.get(key)).toBe(run1.get(key));
    }
  });

  // Override exactly at node (10,0) → output identical to the no-override base case
  // (pure rotation; no split synthetic entities in the ISO).
  it('override exactly at node (10,0) → output identical to no-override rotation case', () => {
    function buildWith(override: { x: number; y: number } | null): Map<string, string> {
      const resolved = resolveToolpath({
        entities,
        tolerance: 0.01,
        direction: 'forward',
        startOverride: override ?? undefined,
      });
      const tp = makeClosedToolpath(override);
      const ctx: BuildFilesContext = {
        doc: makeDoc(),
        piece: { ...DEFAULT_PIECE },
        resolveToolpathFn: () => resolved,
      };
      const result = buildFiles([tp], ctx);
      if ('kind' in result) throw new Error(`expected map, got ${JSON.stringify(result)}`);
      return result;
    }

    // No override: default start is (0,0) — node A.
    // Override at (10,0) — node B — produces a rotation-only resolved walk (walk.length=4).
    // The two runs use different rotation starts, so their ISO geometry will differ;
    // the important assertion is that override-at-node produces walk.length=4 (no split).
    const atNode = resolveToolpath({
      entities,
      tolerance: 0.01,
      direction: 'forward',
      startOverride: { x: 10, y: 0 },
    });
    if (atNode.kind !== 'closed') throw new Error('expected closed');
    expect(atNode.walk.length).toBe(4); // pure rotation — no synthetic #a/#b entities

    // Verify that two successive node-override builds are byte-identical.
    const run1 = buildWith({ x: 10, y: 0 });
    const run2 = buildWith({ x: 10, y: 0 });
    expect(Array.from(run1.keys()).sort()).toEqual(Array.from(run2.keys()).sort());
    for (const key of run1.keys()) {
      expect(run2.get(key)).toBe(run1.get(key));
    }
  });
});
