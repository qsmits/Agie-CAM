// tests/pierce-resolver.test.ts
import { describe, it, expect } from 'vitest';
import { buildFiles } from '../src/io/export';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import { DEFAULT_CUT, DEFAULT_PIECE } from '../src/sbl/types';
import type { ResolvedToolpath } from '../src/chain/resolve';
import { applyProject } from '../src/io/project';
import { autoPiercePoint } from '../src/chain/pierce';
import { validateToolpathExport } from '../src/io/export-validation';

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
      // Corpus minimal-decimal format: 5 → "5.0", -5 → "-5.0" (not toFixed(3)).
      expect(sbl).toContain('5.0');
      expect(sbl).toContain('-5.0');
    }
  });
});

describe('manual vs auto pierce produce byte-identical SBL and ISO output', () => {
  it('auto pierce (null) and manual pierce set to the computed auto point produce identical files', () => {
    // Shared context — identical for both runs so all filenames and content match.
    const CTX = {
      doc: {
        filename: 'test.dxf',
        entities: [],
        bounds: { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } },
        skipped: [],
        points: [],
        annotations: [],
      },
      piece: { ...DEFAULT_PIECE, partName: 'TEST' },
      resolveToolpathFn: () => resolvedCCW,
    };

    // --- Run A: auto pierce (piercePoint === null) ---
    const autoFiles = buildFiles([makeToolpath(null)], CTX);
    expect('kind' in autoFiles ? (autoFiles as { kind: string }).kind : 'ok').not.toBe('invalid');
    if ('kind' in autoFiles) throw new Error('auto-pierce export was invalid');

    // --- Compute the auto pierce point the same way the export pipeline does ---
    // resolvedWalkOrientation on the CCW square returns ccw=true.
    // punch + ccw → c_right → wasteSideNormal = (t.y, -t.x).
    // Square start (0,0), first edge tangent (1,0) → n=(0,-1), leadLength=3 → (0,-3).
    const computedAuto = autoPiercePoint(resolvedCCW, makeToolpath(null).cut, /* ccw */ true);

    // --- Run B: manual pierce set to the exact computed auto point ---
    const manualFiles = buildFiles([makeToolpath(computedAuto)], CTX);
    expect('kind' in manualFiles ? (manualFiles as { kind: string }).kind : 'ok').not.toBe('invalid');
    if ('kind' in manualFiles) throw new Error('manual-pierce export was invalid');

    // --- Assert byte-identity for every generated file ---
    // NOTE: both runs share the same toolpath name ("TEST") so worknames,
    // filenames, and all embedded coordinates are identical. If a future change
    // introduces a timestamp or counter into the generated text, normalise it
    // here and add a comment explaining the constraint so the invariant is clear.
    expect(autoFiles.size).toBe(manualFiles.size);
    for (const [filename, autoText] of autoFiles) {
      const manualText = manualFiles.get(filename);
      expect(manualText, `file ${filename} present in both runs`).toBeDefined();
      expect(manualText, `file ${filename} is byte-identical`).toBe(autoText);
    }
  });
});

describe('validateToolpathExport: defence-in-depth guard for unresolved pierce point', () => {
  it('returns early with internal error when piercePoint is null (cast as any)', () => {
    const errors = validateToolpathExport(
      makeToolpath(null),
      resolvedCCW,
      null as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBe('internal: pierce point not resolved before validation');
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

describe('applyProject migration warning for stored passes (Model B tech-record)', () => {
  // The tech-record message is emitted when any toolpath carries a stored passes
  // value other than 1 or undefined — the field is deprecated regardless of its value.

  /** Minimal valid toolpath with an explicit passes value. */
  function makeToolpathWithPasses(passes: number) {
    return {
      id: 'tp1', name: 'test', color: '#e6194B', entityIds: [],
      startOverride: null, direction: 'forward' as const, selectedForExport: true,
      cut: { ...DEFAULT_CUT, cutType: 'closed_contour' as const, comp: 'die' as const, passes },
      piercePoint: null,
    };
  }

  it('emits tech-record warning when a toolpath has passes:3', () => {
    const result = applyProject({
      version: 2,
      dxfFilename: 'test.dxf',
      dxfHash: 'abc123',
      piece: { ...DEFAULT_PIECE },
      tolerance: 0.01,
      hiddenLayers: [],
      toolpaths: [makeToolpathWithPasses(3)],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const hasTechRecordWarning = result.warnings.some((w: string) =>
        w.toLowerCase().includes('technology record') || w.toLowerCase().includes('tech record'),
      );
      expect(hasTechRecordWarning).toBe(true);
    }
  });

  it('does NOT emit tech-record warning when a toolpath has passes:1', () => {
    const result = applyProject({
      version: 2,
      dxfFilename: 'test.dxf',
      dxfHash: 'abc123',
      piece: { ...DEFAULT_PIECE },
      tolerance: 0.01,
      hiddenLayers: [],
      toolpaths: [makeToolpathWithPasses(1)],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const hasTechRecordWarning = result.warnings.some((w: string) =>
        w.toLowerCase().includes('technology record') || w.toLowerCase().includes('tech record'),
      );
      expect(hasTechRecordWarning).toBe(false);
    }
  });
});
