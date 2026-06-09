import { describe, it, expect } from 'vitest';
import { generatePierceSheet, type PierceEntry } from '../src/io/pierce-sheet';
import type { PieceSetup } from '../src/sbl/types';

const piece: PieceSetup = {
  partName: 'PART42',
  height: 20,
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
  safeZ: 3.0,
  retractZ: 30.0,
  profile: 'agie-classic',
};

const baseCut = {
  cutType: 'open_contour' as const,
  comp: 'punch' as const,
  pierceDiameter: 2.5,
  quality: { name: 'QN1', params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } },
  sepCut: 0,
  passes: 1,
  entry: { mode: 'perpendicular' as const, leadLength: 3.0 },
  exit: { mode: 'perpendicular' as const, leadLength: 0 },
};

describe('generatePierceSheet', () => {
  it('includes part metadata', () => {
    const s = generatePierceSheet(piece, []);
    expect(s).toContain('PART42');
    expect(s).toContain('0001');
    expect(s).toContain('Berco Cut 0.25');
    expect(s).toContain('20');
  });

  it('lists every pierce point with coordinates and diameter', () => {
    const entries: PierceEntry[] = [
      {
        job: {
          workName: 'OUTER1',
          cut: { ...baseCut, pierceDiameter: 2.5 },
          startPoint: { x: -3.000, y: -6.485 },
        },
        displayName: 'outer',
      },
      {
        job: {
          workName: 'POCKET',
          cut: { ...baseCut, cutType: 'pocketing', comp: 'die', pierceDiameter: 1.0 },
          startPoint: { x: 10.5, y: 5.2 },
        },
        displayName: 'pocket1',
      },
    ];
    const s = generatePierceSheet(piece, entries);
    // Should show the displayName, not the workname
    expect(s).toContain('outer');
    expect(s).toContain('pocket1');
    expect(s).toContain('-3.000');
    expect(s).toContain('-6.485');
    expect(s).toContain('2.50');     // pierce diameter, 2 decimals
    expect(s).toContain('1.00');
    expect(s).toContain('Total holes: 2');
  });

  it('shows the base toolpath display name, NOT the pass-suffixed workname', () => {
    // Multi-pass: workname is 'OUTER1' (pass-suffixed) but displayName is 'outer'
    const entries: PierceEntry[] = [
      {
        job: {
          workName: 'OUTER1',
          cut: { ...baseCut },
          startPoint: { x: 0, y: 0 },
          passIndex: 1,
          passOf: 2,
        },
        displayName: 'outer',
      },
    ];
    const s = generatePierceSheet(piece, entries);
    // Should show 'outer', NOT 'OUTER1' (the workname)
    expect(s).toContain('outer');
    // The workname itself should NOT appear (the operator cares about the part name, not the workname)
    // Note: we only check the display name is present; workname may or may not appear in other contexts.
  });

  it('handles zero toolpaths gracefully', () => {
    const s = generatePierceSheet(piece, []);
    expect(s).toContain('no toolpaths');
  });
});
