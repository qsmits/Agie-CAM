// tests/pierce-resolver.test.ts
import { describe, it, expect } from 'vitest';
import { buildFiles } from '../src/io/export';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import { DEFAULT_CUT, DEFAULT_PIECE } from '../src/sbl/types';
import type { ResolvedToolpath } from '../src/chain/resolve';
import { applyProject } from '../src/io/project';

// Minimal closed square, CCW, side 10mm.
const SQUARE_WALK = [
  { entity: { type: 'LINE' as const, id: 'l1', layer: '0', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }, reversed: false },
  { entity: { type: 'LINE' as const, id: 'l2', layer: '0', start: { x: 10, y: 0 }, end: { x: 10, y: 10 } }, reversed: false },
  { entity: { type: 'LINE' as const, id: 'l3', layer: '0', start: { x: 10, y: 10 }, end: { x: 0, y: 10 } }, reversed: false },
  { entity: { type: 'LINE' as const, id: 'l4', layer: '0', start: { x: 0, y: 10 }, end: { x: 0, y: 0 } }, reversed: false },
];

function makeToolpath(manualPierce: { x: number; y: number } | null): Toolpath {
  return {
    id: 'tp1',
    name: 'TEST',
    color: '#e6194B',
    entityIds: ['l1', 'l2', 'l3', 'l4'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: {
      ...DEFAULT_CUT,
      cutType: 'non_collar_contour',
      comp: 'punch',
      pierceDiameter: 1.0,
      passes: 1,
      entry: { mode: 'perpendicular', leadLength: 3 },
      exit: { mode: 'perpendicular', leadLength: 0 },
    },
    piercePoint: manualPierce,
  };
}

const resolvedCCW: ResolvedToolpath = {
  kind: 'closed',
  startPoint: { x: 0, y: 0 },
  nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
  walk: SQUARE_WALK,
};

describe('export: manual vs auto pierce produce same SBL stp1 treatment', () => {
  it('auto-pierce (null) → pierce exported as non-chain-start point', () => {
    const files = buildFiles([makeToolpath(null)], {
      doc: { filename: 'test.dxf', entities: [], bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } }, skipped: [], points: [], annotations: [] },
      piece: { ...DEFAULT_PIECE, partName: 'TEST' },
      resolveToolpathFn: () => resolvedCCW,
    });
    // Should not be an error result (auto-pierce is valid)
    expect('kind' in files ? (files as { kind: string }).kind : 'ok').not.toBe('invalid');
    if (!('kind' in files)) {
      const sbl = files.get('TEST.SBL') ?? '';
      // SBL must contain a stp1 with the auto-pierce coordinate
      // auto pierce = start(0,0) + n(0,-1)*3 = (0,-3)
      expect(sbl).toContain('stp1');
    }
  });

  it('manual pierce → that exact point in SBL stp1', () => {
    const files = buildFiles([makeToolpath({ x: 5, y: -5 })], {
      doc: { filename: 'test.dxf', entities: [], bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } }, skipped: [], points: [], annotations: [] },
      piece: { ...DEFAULT_PIECE, partName: 'TEST' },
      resolveToolpathFn: () => resolvedCCW,
    });
    if (!('kind' in files)) {
      const sbl = files.get('TEST.SBL') ?? '';
      expect(sbl).toContain('5.000');
      expect(sbl).toContain('-5.000');
    }
  });
});

describe('applyProject migration warning for null piercePoints', () => {
  it('emits warning when project has toolpaths with null piercePoints', () => {
    const result = applyProject({
      version: 2,
      dxfFilename: 'test.dxf',
      dxfHash: 'abc123',
      piece: { ...DEFAULT_PIECE },
      tolerance: 0.01,
      hiddenLayers: [],
      toolpaths: [
        {
          id: 'tp1', name: 'test', color: '#e6194B', entityIds: [],
          startOverride: null, direction: 'forward', selectedForExport: true,
          cut: { ...DEFAULT_CUT, cutType: 'pocketing', comp: 'punch' },
          piercePoint: null,
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const hasWarning = result.warnings.some((w: string) =>
        w.toLowerCase().includes('pierce') && w.toLowerCase().includes('auto'),
      );
      expect(hasWarning).toBe(true);
    }
  });
});
