import { describe, it, expect } from 'vitest';
import { generatePierceSheet } from '../src/io/pierce-sheet';
import type { PieceSetup, SblJob } from '../src/sbl/types';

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

describe('generatePierceSheet', () => {
  it('includes part metadata', () => {
    const s = generatePierceSheet(piece, []);
    expect(s).toContain('PART42');
    expect(s).toContain('0001');
    expect(s).toContain('Berco Cut 0.25');
    expect(s).toContain('20');
  });

  it('lists every pierce point with coordinates and diameter', () => {
    const jobs: SblJob[] = [
      {
        workName: 'outer',
        cut: { cutType: 'open_contour', comp: 'punch', pierceDiameter: 2.5, quality: { name: 'QN1', params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } }, sepCut: 0, passes: 1, entry: { mode: 'perpendicular', leadLength: 3.0 }, exit: { mode: 'perpendicular', leadLength: 0 } },
        startPoint: { x: -3.000, y: -6.485 },
      },
      {
        workName: 'pocket1',
        cut: { cutType: 'pocketing', comp: 'die', pierceDiameter: 1.0, quality: { name: 'QN1', params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } }, sepCut: 0, passes: 1, entry: { mode: 'perpendicular', leadLength: 3.0 }, exit: { mode: 'perpendicular', leadLength: 0 } },
        startPoint: { x: 10.5, y: 5.2 },
      },
    ];
    const s = generatePierceSheet(piece, jobs);
    expect(s).toContain('outer');
    expect(s).toContain('pocket1');
    expect(s).toContain('-3.000');
    expect(s).toContain('-6.485');
    expect(s).toContain('2.50');     // pierce diameter, 2 decimals
    expect(s).toContain('1.00');
    expect(s).toContain('Total holes: 2');
  });

  it('handles zero toolpaths gracefully', () => {
    const s = generatePierceSheet(piece, []);
    expect(s).toContain('no toolpaths');
  });
});
