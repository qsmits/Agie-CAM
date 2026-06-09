import { describe, expect, it } from 'vitest';
import { validatePieceSetup, validateToolpathExport } from '../src/io/export-validation';
import type { ResolvedClosed } from '../src/chain/resolve';
import type { LineEntity, Point } from '../src/dxf/types';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import type { PieceSetup } from '../src/sbl/types';

const baseCut = {
  cutType: 'pocketing' as const,
  comp: 'die' as const,
  pierceDiameter: 1.0,
  quality: {
    name: 'QN1',
    params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false },
  },
  sepCut: 0,
  passes: 1,
  entry: { mode: 'perpendicular' as const, leadLength: 3.0 },
  exit: { mode: 'perpendicular' as const, leadLength: 0 },
};

function toolpath(overrides: Partial<Toolpath> = {}): Toolpath {
  return {
    id: 'tp1',
    name: 'pocket',
    color: '#000',
    entityIds: ['a', 'b', 'c', 'd'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: { ...baseCut },
    piercePoint: { x: 5, y: 5 },
    ...overrides,
  };
}

function line(id: string, start: Point, end: Point): LineEntity {
  return { id, layer: '0', type: 'LINE', start, end };
}

function squareResolved(): ResolvedClosed {
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 10, y: 0 };
  const p2 = { x: 10, y: 10 };
  const p3 = { x: 0, y: 10 };
  const entities = [
    line('a', p0, p1),
    line('b', p1, p2),
    line('c', p2, p3),
    line('d', p3, p0),
  ];
  return {
    kind: 'closed',
    walk: entities.map((entity) => ({ entity, reversed: false })),
    startPoint: p0,
    nodePoints: [p0, p1, p2, p3],
  };
}

describe('validateToolpathExport', () => {
  it('requires explicit pierce points for pocket cuts', () => {
    const t = toolpath({ piercePoint: null });
    const errors = validateToolpathExport(t, squareResolved(), { x: 0, y: 0 });
    expect(errors).toContain('pocket cuts require an explicit start-hole point inside the slug');
  });

  it('accepts a pocket pierce point inside the closed contour', () => {
    const t = toolpath({ piercePoint: { x: 5, y: 5 } });
    expect(validateToolpathExport(t, squareResolved(), t.piercePoint!)).toEqual([]);
  });

  it('rejects pocket pierce points outside the closed contour', () => {
    const t = toolpath({ piercePoint: { x: 15, y: 5 } });
    expect(validateToolpathExport(t, squareResolved(), t.piercePoint!)).toContain(
      'pocket start hole must be inside the closed contour',
    );
  });

  it('rejects pocket pierce points too close to the contour', () => {
    const t = toolpath({ piercePoint: { x: 0.01, y: 5 } });
    expect(validateToolpathExport(t, squareResolved(), t.piercePoint!)).toContain(
      'pocket start hole is too close to the contour (< 0.05 mm)',
    );
  });

  it('enforces decoded controller limits for start-hole diameter and coordinates', () => {
    const t = toolpath({
      piercePoint: { x: 10000, y: 0 },
      cut: { ...baseCut, pierceDiameter: 101 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors).toContain('pierce diameter must not exceed controller limit 100 mm');
    expect(errors).toContain('pierce point must be within controller coordinate range -9999.9999..9999.9999 mm');
  });
});

describe('validatePieceSetup', () => {
  const piece: PieceSetup = {
    partName: 'PART',
    height: 10,
    material: '0001',
    thread: 'Berco Cut 0.25',
    posX: 0,
    posY: 0,
    safeZ: 3,
    retractZ: 30,
    profile: 'agie-classic',
  };

  it('accepts a valid 8.3 part name (uppercase, ≤8 chars, [A-Z0-9_])', () => {
    expect(validatePieceSetup({ ...piece, partName: 'PART' })).toEqual([]);
    expect(validatePieceSetup({ ...piece, partName: 'STEUN' })).toEqual([]);
    expect(validatePieceSetup({ ...piece, partName: 'RND16H7' })).toEqual([]);
    expect(validatePieceSetup({ ...piece, partName: '02248881' })).toEqual([]);
  });

  it('rejects lowercase letters in part name (lists offending chars)', () => {
    const errors = validatePieceSetup({ ...piece, partName: 'part' });
    expect(errors).toHaveLength(1);
    expect(errors[0].toolpath).toBe('(piece)');
    // Should mention the bad chars
    expect(errors[0].reason).toMatch(/invalid characters/);
    expect(errors[0].reason).toContain('"p"');
  });

  it('rejects slashes in part name (lists offending chars)', () => {
    const errors = validatePieceSetup({ ...piece, partName: 'BAD/NAME' });
    expect(errors).toHaveLength(1);
    expect(errors[0].reason).toMatch(/invalid characters/);
    expect(errors[0].reason).toContain('"/"');
  });

  it('rejects hyphens in part name', () => {
    const errors = validatePieceSetup({ ...piece, partName: 'BAD-NAME' });
    expect(errors).toHaveLength(1);
    expect(errors[0].reason).toContain('"-"');
  });

  it('rejects part name longer than 8 chars', () => {
    const errors = validatePieceSetup({ ...piece, partName: 'TOOLONGNAME' });
    expect(errors).toHaveLength(1);
    expect(errors[0].reason).toMatch(/≤ 8 characters/);
    expect(errors[0].reason).toContain('TOOLONGNAME');
  });

  it('rejects empty part name', () => {
    const errors = validatePieceSetup({ ...piece, partName: '' });
    expect(errors).toHaveLength(1);
    expect(errors[0].reason).toBe('part name is required');
  });

  it('does NOT silently transform — rejects rather than fixing', () => {
    // Lowercase 'part' must produce an error, not silently become 'PART'.
    const errors = validatePieceSetup({ ...piece, partName: 'part' });
    expect(errors.length).toBeGreaterThan(0);
  });
});
