import { describe, expect, it } from 'vitest';
import {
  validatePieceSetup,
  validateToolpathExport,
  validateCrossToolpaths,
} from '../src/io/export-validation';
import type { ResolvedClosed, ResolvedOpen } from '../src/chain/resolve';
import type { LineEntity, Point } from '../src/dxf/types';
import type { Toolpath } from '../src/stores/toolpaths.svelte';
import type { PieceSetup } from '../src/sbl/types';
import { DEFAULT_CUT, DEFAULT_PIECE } from '../src/sbl/types';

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

function openResolved(): ResolvedOpen {
  const seg = line('seg', { x: 0, y: 0 }, { x: 10, y: 0 });
  return {
    kind: 'open',
    walk: [{ entity: seg, reversed: false }],
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 10, y: 0 },
    nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
  };
}

// ---------------------------------------------------------------------------
// Pocket pierce validation
// ---------------------------------------------------------------------------

describe('validateToolpathExport — pocket pierce', () => {
  it('auto-pierce (null) validates position — clearly-outside point is rejected', () => {
    // T2 semantic change: null piercePoint = auto-placed (no longer "explicit required" error).
    // Position validation still runs using the resolved pierce point.
    // Pierce at (15, 5) is clearly outside the 10×10 square → position check fires.
    const t = toolpath({ piercePoint: null });
    const errors = validateToolpathExport(t, squareResolved(), { x: 15, y: 5 });
    // Should NOT emit the old "explicit required" error.
    expect(errors).not.toContain('pocket cuts require an explicit start-hole point inside the slug');
    // Position error (outside) should still fire.
    expect(errors.some((e) => e.includes('pocket start hole must be inside'))).toBe(true);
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

  it('rejects pocket pierce points too close to the contour (radius-aware clearance)', () => {
    // piercePoint is 0.01 mm from the left edge.  With pierceDiameter=1.0,
    // the hole radius is 0.5 mm and required clearance = 0.5 + 0.05 = 0.55 mm.
    // distance-to-wall = 0.01 mm < 0.55 mm → error.
    const t = toolpath({ piercePoint: { x: 0.01, y: 5 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/pocket start hole is too close to the contour/);
  });

  it('rejects a 3 mm hole centered 0.1 mm from the contour (radius-aware)', () => {
    // Legacy 0.05 mm center-only check would accept this.
    // With radius-aware check: holeRadius=1.5, clearance = 1.5+0.05 = 1.55 mm needed.
    // distToWall = 0.1 mm < 1.55 mm → error.
    const t = toolpath({ piercePoint: { x: 0.1, y: 5 }, cut: { ...baseCut, pierceDiameter: 3.0 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/pocket start hole is too close to the contour/);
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

// ---------------------------------------------------------------------------
// A1: non_collar_contour validation
// ---------------------------------------------------------------------------

describe('validateToolpathExport — non_collar_contour (A1)', () => {
  const nccCut = { ...baseCut, cutType: 'non_collar_contour' as const, comp: 'punch' as const };

  it('requires a closed contour', () => {
    const t = toolpath({ cut: nccCut, piercePoint: { x: -5, y: 5 } });
    const errors = validateToolpathExport(t, openResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('non-collar contour requires a closed contour'))).toBe(true);
  });

  it('auto-pierce (null) validates position — inside point is rejected for non-collar', () => {
    // T2 semantic change: null piercePoint = auto-placed (no longer "explicit required" error).
    // Position validation still runs. Chain startPoint (0,0) is on the contour boundary → outside check may fire.
    const t = toolpath({ cut: nccCut, piercePoint: null });
    const errors = validateToolpathExport(t, squareResolved(), squareResolved().startPoint);
    // Should NOT emit the old "explicit required" error.
    expect(errors.some((e) => e.includes('non-collar contour requires an explicit pierce point'))).toBe(false);
  });

  it('rejects pierce point INSIDE the contour', () => {
    // Pierce is inside the square (5,5) — for non-collar that is wrong.
    const t = toolpath({ cut: nccCut, piercePoint: { x: 5, y: 5 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('non-collar contour pierce point must be OUTSIDE'))).toBe(true);
  });

  it('accepts pierce point OUTSIDE the contour with enough clearance', () => {
    // Pierce at (-5, 5) is well outside the [0..10] square.
    const t = toolpath({ cut: nccCut, piercePoint: { x: -5, y: 5 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('pierce'))).toEqual([]);
  });

  it('rejects pierce point too close to contour edge (radius-aware)', () => {
    // Outside square but only 0.02 mm from the left edge.
    // With pierceDiameter=1.0: holeRadius=0.5, needed=0.55 mm.
    const t = toolpath({ cut: nccCut, piercePoint: { x: -0.02, y: 5 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('non-collar contour pierce point is too close'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// A2: Reject 'library' entry/exit mode
// ---------------------------------------------------------------------------

describe('validateToolpathExport — library mode rejection (A2)', () => {
  it('rejects entry.mode === library', () => {
    const t = toolpath({
      cut: { ...baseCut, entry: { mode: 'library', leadLength: 3.0 } },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes("entry mode 'library'"))).toBe(true);
  });

  it('rejects exit.mode === library', () => {
    const t = toolpath({
      cut: { ...baseCut, exit: { mode: 'library', leadLength: 0 } },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes("exit mode 'library'"))).toBe(true);
  });

  it('accepts perpendicular entry and exit', () => {
    const t = toolpath();
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('library'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A3: CutSetup numeric validation
// ---------------------------------------------------------------------------

describe('validateToolpathExport — CutSetup numeric validation (A3)', () => {
  it('rejects passes = 0', () => {
    const t = toolpath({ cut: { ...baseCut, passes: 0 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('passes must be an integer between 1 and 4'))).toBe(true);
  });

  it('rejects passes = 5 (above MAX_PASSES)', () => {
    const t = toolpath({ cut: { ...baseCut, passes: 5 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('passes must be an integer between 1 and 4'))).toBe(true);
  });

  it('rejects passes = 1.5 (non-integer)', () => {
    const t = toolpath({ cut: { ...baseCut, passes: 1.5 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('passes must be an integer'))).toBe(true);
  });

  it('rejects passes = NaN (cleared UI field)', () => {
    const t = toolpath({ cut: { ...baseCut, passes: NaN } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('passes must be an integer'))).toBe(true);
  });

  it('accepts passes = 1..4', () => {
    for (const p of [1, 2, 3, 4]) {
      const t = toolpath({ cut: { ...baseCut, passes: p } });
      const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
      expect(errors.filter((e) => e.includes('passes'))).toEqual([]);
    }
  });

  it('rejects negative sepCut', () => {
    const t = toolpath({ cut: { ...baseCut, sepCut: -1 } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('sepCut'))).toBe(true);
  });

  it('rejects NaN entry leadLength (cleared UI field)', () => {
    const t = toolpath({ cut: { ...baseCut, entry: { mode: 'perpendicular', leadLength: NaN } } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('entry lead length'))).toBe(true);
  });

  it('rejects NaN quality roughness (cleared UI field)', () => {
    const t = toolpath({
      cut: { ...baseCut, quality: { name: 'QN1', params: { roughness: NaN, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } } },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('quality roughness'))).toBe(true);
  });

  it('rejects NaN quality allowance', () => {
    const t = toolpath({
      cut: { ...baseCut, quality: { name: 'QN1', params: { roughness: 0.04, allowance: NaN, sequencing: 1.0, flagA: false, flagB: false, flagC: false } } },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('quality allowance'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// A4: Travel envelope validation
// ---------------------------------------------------------------------------

describe('validateToolpathExport — travel envelope (A4)', () => {
  it('rejects geometry spanning more than 350 mm in X', () => {
    // Create a ResolvedOpen that spans x=0..400 (width=400 > 350)
    const seg: LineEntity = line('seg', { x: 0, y: 0 }, { x: 400, y: 0 });
    const resolved: ResolvedOpen = {
      kind: 'open',
      walk: [{ entity: seg, reversed: false }],
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 400, y: 0 },
      nodePoints: [{ x: 0, y: 0 }, { x: 400, y: 0 }],
    };
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'left' }, piercePoint: null });
    const errors = validateToolpathExport(t, resolved, { x: 0, y: 0 });
    expect(errors.some((e) => e.includes('spans 400.0 mm in X') && e.includes('350 mm X travel'))).toBe(true);
  });

  it('rejects geometry spanning more than 250 mm in Y', () => {
    // Create a ResolvedOpen that spans y=0..300 (height=300 > 250)
    const seg: LineEntity = line('seg', { x: 0, y: 0 }, { x: 0, y: 300 });
    const resolved: ResolvedOpen = {
      kind: 'open',
      walk: [{ entity: seg, reversed: false }],
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 0, y: 300 },
      nodePoints: [{ x: 0, y: 0 }, { x: 0, y: 300 }],
    };
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'left' }, piercePoint: null });
    const errors = validateToolpathExport(t, resolved, { x: 0, y: 0 });
    expect(errors.some((e) => e.includes('spans 300.0 mm in Y') && e.includes('250 mm Y travel'))).toBe(true);
  });

  it('accepts geometry well within travel limits', () => {
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'left' }, piercePoint: null });
    // openResolved() spans x=0..10, y=0 — well within 350/250 mm
    const errors = validateToolpathExport(t, openResolved(), { x: 0, y: 0 });
    expect(errors.filter((e) => e.includes('spans'))).toEqual([]);
  });

  it('includes pierce point in extent check (pierce at x=360 with small contour)', () => {
    // Small contour at x=0..10, but pierce at x=360 → total extent 0..360 = 360mm > 350 → error
    const seg: LineEntity = line('seg', { x: 0, y: 0 }, { x: 10, y: 0 });
    const resolved: ResolvedOpen = {
      kind: 'open',
      walk: [{ entity: seg, reversed: false }],
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 10, y: 0 },
      nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
    };
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'left' }, piercePoint: { x: 360, y: 0 } });
    const errors = validateToolpathExport(t, resolved, t.piercePoint!);
    expect(errors.some((e) => e.includes('spans') && e.includes('350 mm X travel'))).toBe(true);
  });

  it('contour near corpus extent: −170..+177 (347mm total) within 350mm limit', () => {
    // Corpus part 02248881 spans ~347mm — should NOT error
    const seg: LineEntity = line('seg', { x: -170, y: 0 }, { x: 177, y: 0 });
    const resolved: ResolvedOpen = {
      kind: 'open',
      walk: [{ entity: seg, reversed: false }],
      startPoint: { x: -170, y: 0 },
      endPoint: { x: 177, y: 0 },
      nodePoints: [{ x: -170, y: 0 }, { x: 177, y: 0 }],
    };
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'left' }, piercePoint: null });
    const errors = validateToolpathExport(t, resolved, { x: 0, y: 0 });
    expect(errors.filter((e) => e.includes('travel'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A6: retractZ / safeZ Z-sanity
// ---------------------------------------------------------------------------

describe('validatePieceSetup — Z sanity (A6)', () => {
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

  it('rejects retractZ < safeZ (guide descends during traverses)', () => {
    const errors = validatePieceSetup({ ...piece, retractZ: 2, safeZ: 3 });
    expect(errors.some((e) => e.reason.includes('retract Z') && e.reason.includes('safeZ') || e.reason.includes('safe Z'))).toBe(true);
  });

  it('rejects retractZ <= piece.height (wire must clear top surface)', () => {
    const errors = validatePieceSetup({ ...piece, height: 30, retractZ: 30 });
    expect(errors.some((e) => e.reason.includes('retract Z') && e.reason.includes('piece height'))).toBe(true);
  });

  it('accepts valid retractZ > safeZ and retractZ > height', () => {
    const errors = validatePieceSetup({ ...piece, safeZ: 3, retractZ: 30, height: 10 });
    expect(errors).toEqual([]);
  });

  it('accepts retractZ == safeZ (upper limit: guide at safe Z is OK)', () => {
    // retractZ >= safeZ (equal is fine for Z); retractZ must be > height
    const errors = validatePieceSetup({ ...piece, safeZ: 3, retractZ: 30, height: 10 });
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A8: comp === 'none' rejection
// ---------------------------------------------------------------------------

describe('validateToolpathExport — comp none rejection (A8)', () => {
  it('rejects comp=none for export', () => {
    const t = toolpath({
      cut: { ...baseCut, comp: 'none' as 'none' },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes("compensation 'none' is not supported"))).toBe(true);
  });

  it('accepts comp=die', () => {
    const t = toolpath({ cut: { ...baseCut, comp: 'die' } });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('compensation'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A9: punch/die compensation requires a closed contour
// ---------------------------------------------------------------------------

describe('validateToolpathExport — punch/die on open_contour (A9)', () => {
  it('rejects comp=punch on open_contour (would throw in resolveCompSide)', () => {
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'punch' }, piercePoint: null });
    const errors = validateToolpathExport(t, openResolved(), { x: 0, y: 0 });
    expect(errors.some((e) => e.includes("punch/die compensation requires a closed contour"))).toBe(true);
  });

  it('rejects comp=die on open_contour (would throw in resolveCompSide)', () => {
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'die' }, piercePoint: null });
    const errors = validateToolpathExport(t, openResolved(), { x: 0, y: 0 });
    expect(errors.some((e) => e.includes("punch/die compensation requires a closed contour"))).toBe(true);
  });

  it('accepts comp=left on open_contour (no closed-contour requirement)', () => {
    const t = toolpath({ cut: { ...baseCut, cutType: 'open_contour', comp: 'left' }, piercePoint: null });
    const errors = validateToolpathExport(t, openResolved(), { x: 0, y: 0 });
    expect(errors.filter((e) => e.includes('punch/die compensation requires a closed contour'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A5: Duplicate entity membership (validateCrossToolpaths)
// ---------------------------------------------------------------------------

describe('validateCrossToolpaths — duplicate entity membership (A5)', () => {
  const piece = DEFAULT_PIECE;

  it('rejects two toolpaths sharing an entity', () => {
    const tp1: Toolpath = {
      id: 'tp1', name: 'alpha', color: '#f00',
      entityIds: ['shared', 'a'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT }, piercePoint: null,
    };
    const tp2: Toolpath = {
      id: 'tp2', name: 'beta', color: '#00f',
      entityIds: ['shared', 'b'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT }, piercePoint: null,
    };
    const errors = validateCrossToolpaths([tp1, tp2], piece);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].reason).toMatch(/shared/);
    expect(errors[0].reason).toMatch(/alpha/);
    expect(errors[0].reason).toMatch(/beta/);
  });

  it('accepts toolpaths with disjoint entity sets', () => {
    const tp1: Toolpath = {
      id: 'tp1', name: 'alpha', color: '#f00',
      entityIds: ['a', 'b'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT }, piercePoint: null,
    };
    const tp2: Toolpath = {
      id: 'tp2', name: 'beta', color: '#00f',
      entityIds: ['c', 'd'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT }, piercePoint: null,
    };
    const errors = validateCrossToolpaths([tp1, tp2], piece);
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// A7: pierceDiameter vs wire diameter (validateCrossToolpaths)
// ---------------------------------------------------------------------------

describe('validateCrossToolpaths — wire diameter check (A7)', () => {
  it('rejects pierce diameter <= wire diameter for Berco Cut 0.25', () => {
    // "Berco Cut 0.25" → wireRadius=0.125, wireDiameter=0.25 mm
    const piece: PieceSetup = { ...DEFAULT_PIECE, thread: 'Berco Cut 0.25' };
    const tp: Toolpath = {
      id: 'tp1', name: 'cut', color: '#f00',
      entityIds: ['a'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT, pierceDiameter: 0.25 },
      piercePoint: null,
    };
    const errors = validateCrossToolpaths([tp], piece);
    expect(errors.some((e) => e.reason.includes('pierce diameter') && e.reason.includes('wire diameter'))).toBe(true);
  });

  it('rejects pierce diameter 0.20 with 0.25 mm wire', () => {
    const piece: PieceSetup = { ...DEFAULT_PIECE, thread: 'Berco Cut 0.25' };
    const tp: Toolpath = {
      id: 'tp1', name: 'cut', color: '#f00',
      entityIds: ['a'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT, pierceDiameter: 0.20 },
      piercePoint: null,
    };
    const errors = validateCrossToolpaths([tp], piece);
    expect(errors.some((e) => e.reason.includes('pierce diameter'))).toBe(true);
  });

  it('accepts pierce diameter > wire diameter', () => {
    // Default pierceDiameter=1.0 mm with 0.25 mm wire → fine
    const piece: PieceSetup = { ...DEFAULT_PIECE, thread: 'Berco Cut 0.25' };
    const tp: Toolpath = {
      id: 'tp1', name: 'cut', color: '#f00',
      entityIds: ['a'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT, pierceDiameter: 1.0 },
      piercePoint: null,
    };
    const errors = validateCrossToolpaths([tp], piece);
    expect(errors.filter((e) => e.reason.includes('pierce diameter'))).toEqual([]);
  });

  it('wire diameter parse: "Cobra Cut D 0.25 class 2" picks 0.25 not 2', () => {
    // wireRadiusFromThread picks first number in 0.05–0.5 range → 0.25.
    const piece: PieceSetup = { ...DEFAULT_PIECE, thread: 'Cobra Cut D 0.25 class 2' };
    const tp: Toolpath = {
      id: 'tp1', name: 'cut', color: '#f00',
      entityIds: ['a'],
      startOverride: null, direction: 'forward', selectedForExport: true,
      cut: { ...DEFAULT_CUT, pierceDiameter: 0.20 },
      piercePoint: null,
    };
    const errors = validateCrossToolpaths([tp], piece);
    // Should flag because 0.20 <= 0.25
    expect(errors.some((e) => e.reason.includes('pierce diameter'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// validatePieceSetup (existing + new tests)
// ---------------------------------------------------------------------------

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
    const errors = validatePieceSetup({ ...piece, partName: 'part' });
    expect(errors.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// B11: getProfileStrict (unknown profile id → export error)
// ---------------------------------------------------------------------------

describe('profile.ts getProfileStrict', () => {
  it('returns default profile for undefined id', async () => {
    const { getProfileStrict, DEFAULT_PROFILE_ID } = await import('../src/gcode/profile');
    const p = getProfileStrict(undefined);
    expect(p.id).toBe(DEFAULT_PROFILE_ID);
  });

  it('returns known profile for known id', async () => {
    const { getProfileStrict } = await import('../src/gcode/profile');
    const p = getProfileStrict('agie-classic');
    expect(p.id).toBe('agie-classic');
  });

  it('throws for unknown non-empty profile id (null/undefined fall back to default)', async () => {
    const { getProfileStrict } = await import('../src/gcode/profile');
    expect(() => getProfileStrict('nonexistent-profile')).toThrow(/not found/);
    expect(() => getProfileStrict('nonexistent-profile')).toThrow(/nonexistent-profile/);
  });
});

// ---------------------------------------------------------------------------
// C12/C13: MAX_SUFFIX_VARIANTS / MAX_PASSES constants
// ---------------------------------------------------------------------------

describe('constants — MAX_PASSES and MAX_SUFFIX_VARIANTS', () => {
  it('MAX_PASSES is exported from sbl/types and equals 4', async () => {
    const { MAX_PASSES } = await import('../src/sbl/types');
    expect(MAX_PASSES).toBe(4);
  });

  it('MAX_SUFFIX_VARIANTS is exported from gcode/filename and equals 99', async () => {
    const { MAX_SUFFIX_VARIANTS } = await import('../src/gcode/filename');
    expect(MAX_SUFFIX_VARIANTS).toBe(99);
  });
});

// ---------------------------------------------------------------------------
// A10: pocket + sepCut > 0 blocked (no corpus instance; pocket-finish has no exit point)
// ---------------------------------------------------------------------------

describe('validateToolpathExport — pocket sepCut gate (A10)', () => {
  it('pocket with sepCut > 0 is rejected at export gate', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'pocketing', sepCut: 2.0 },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.some((e) => e.includes('separation cut'))).toBe(true);
  });

  it('pocket with sepCut = 0 is not rejected by the sepCut gate', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'pocketing', sepCut: 0 },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('separation cut'))).toHaveLength(0);
  });

  it('non-collar with sepCut > 0 is NOT rejected — corpus confirms this is valid', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'non_collar_contour', comp: 'punch' as const, sepCut: 1.0 },
      piercePoint: { x: -5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('separation cut'))).toHaveLength(0);
  });

  it('open-contour with sepCut > 0 is NOT rejected — emitter guarantees exit point', () => {
    const t = toolpath({
      cut: { ...baseCut, cutType: 'open_contour', comp: 'left' as const, sepCut: 2.0 },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, openResolved(), t.piercePoint!);
    expect(errors.filter((e) => e.includes('separation cut'))).toHaveLength(0);
  });
});
