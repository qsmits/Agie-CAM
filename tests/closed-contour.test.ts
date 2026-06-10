/**
 * Tests for 'closed_contour' cut type.
 *
 * Corpus references:
 *   24302601.SBL — c_die, sepcut 2.0, single stp1, ID_STPMODE c_work, ID_STP_PL "4"
 *   1224876.SBL  — c_punch, sepcut 1.0, single stp1, ID_STPMODE c_work, ID_STP_PL "4"
 */
import { describe, it, expect } from 'vitest';
import { emitSbl } from '../src/sbl/emit';
import type { PieceSetup, SblJob } from '../src/sbl/types';
import { defaultSepCutForCutType } from '../src/sbl/tab-defaults';
import { passRowLabels } from '../src/lib/pass-rows';
import {
  validateToolpathExport,
} from '../src/io/export-validation';
import type { ResolvedClosed, ResolvedOpen } from '../src/chain/resolve';
import type { LineEntity, Point } from '../src/dxf/types';
import type { Toolpath } from '../src/stores/toolpaths.svelte';

// ─────────────────────────────────────────────────────────────────────────────
// Shared fixtures
// ─────────────────────────────────────────────────────────────────────────────

const piece: PieceSetup = {
  partName: 'TEST',
  height: 13.113,         // matches 24302601.SBL ID_HEIGHT
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
  safeZ: 2.0,
  retractZ: 30.0,
  profile: 'agie-classic',
};

/** Base closed_contour job — die comp, sepcut 2.0 (mirrors 24302601.SBL) */
const dieCCJob: SblJob = {
  workName: '4KANT1',
  cut: {
    cutType: 'closed_contour',
    comp: 'die',
    pierceDiameter: 5.0,
    quality: { name: 'QN1', params: { roughness: 2.30, allowance: 1.50, sequencing: 1.00, flagA: false, flagB: false, flagC: false } },
    sepCut: 2.0,
    passes: 1,
    entry: { mode: 'library', leadLength: 3.0 },
    exit:  { mode: 'perpendicular', leadLength: 0 },
  },
  startPoint: { x: 0, y: 0 },
  ccw: true,  // CCW + die → c_left
};

/** Punch comp variant (mirrors 1224876.SBL) */
const punchCCJob: SblJob = {
  workName: '12248761',
  cut: {
    cutType: 'closed_contour',
    comp: 'punch',
    pierceDiameter: 12.0,
    quality: { name: 'QN1', params: { roughness: 2.30, allowance: 1.50, sequencing: 1.00, flagA: false, flagB: false, flagC: false } },
    sepCut: 1.0,
    passes: 1,
    entry: { mode: 'library', leadLength: 3.0 },
    exit:  { mode: 'perpendicular', leadLength: 0 },
  },
  startPoint: { x: 0, y: 0 },
  ccw: true,  // CCW + punch → c_right
};

// ─────────────────────────────────────────────────────────────────────────────
// Emission tests — attribute block verification against corpus
// ─────────────────────────────────────────────────────────────────────────────

describe('closed_contour emission — die comp (24302601.SBL)', () => {
  // Corpus bytes (24302601.SBL — NON-COLLAR structure; closed_contour uses the same body):
  //   ID_PUNCH,c_die           (line 36)
  //   ID_WORKCOND,"1"          (line 37)
  //   [blank]
  //   JE_CreateQuality…        (line 39) ← quality block
  //   ID_QUALITY,je_q1         (line 40)
  //   ID_THREAD,"…"            (line 41)
  //   [blank]
  //   ID_ENTRYMODE,c_entlib    (line 43) ← AFTER quality+thread block
  //   ID_HEIGHT,"13.113"       (line 44)
  //   ID_POSX,"0"              (line 45)
  //   ID_POSY,"0"              (line 46)
  //   ID_SEPCUT,"2.0"          (line 47)
  //   ID_REVCUT,"T"            (line 48)
  //   ID_COMMPOINTENTRY,"3.0"  (line 49)
  //   ID_COMMPOINTEXIT,"0"     (line 50)
  //   ID_PRIORITY,"10"         (line 51)
  //   ID_RADIUSMINLA,"T"       (line 52)
  //   ID_I_TYPE,c_radius_rm    (line 53)
  //   ID_E_TYPE,c_radius_rm    (line 54)
  //   ID_ENTRY,"2"             (line 55)
  //   JE_CreateStartPoint…"stp1"  (line 57)
  //   STARTPOINT…ID_POSX,"0"  (line 58)
  //   STARTPOINT…ID_POSY,"0"  (line 59)
  //   WORK…ID_STP,"stp1"      (line 60)
  //   WORK…ID_STPMODE,c_work  (line 61)
  //   STARTPOINT…ID_STP_PL,"4" (line 62)
  //   STARTPOINT…ID_DIAMETER,"5.0" (line 63)

  it('emits ID_PUNCH,c_left for die+CCW (CCW die → c_left, corpus: ID_PUNCH,c_die = "T" = c_left)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_PUNCH,c_left,');
    expect(s).not.toContain('ID_PUNCH,c_punch,');
  });

  it('emits ID_WORKCOND,"1" for die comp (24302601.SBL line 37 — corpus variance documented)', () => {
    // WORKCOND corpus variance: 24302601.SBL → "1", 1224876.SBL → "2", 226805.SBL → "1",
    // STEUN.SBL → "2".  No derivable rule from cycle type or comp.  Our stand-in is "1"
    // for open/closed_contour and "2" for non-collar, pending machine observation.
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_WORKCOND,"1"');
  });

  it('emits ID_ENTRYMODE AFTER ID_THREAD (corpus: WORKCOND → blank → Quality → QUALITY → THREAD → blank → ENTRYMODE)', () => {
    // FIX 2: closed_contour ENTRYMODE ordering matches 24302601.SBL (and 1224876.SBL):
    //   WORKCOND(37) → CreateQuality(39) → ID_QUALITY(40) → ID_THREAD(41) → [blank] → ENTRYMODE(43)
    const s = emitSbl(piece, [dieCCJob]);
    const lines = s.split('\r\n');
    const threadLine = lines.findIndex(l => l.includes('WORK') && l.includes('ID_THREAD'));
    const entrymode  = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    expect(threadLine).toBeGreaterThanOrEqual(0);
    expect(entrymode).toBeGreaterThan(threadLine);
  });

  it('startpoint POSX/POSY use minimal-decimal format — "0" not "0.000" (24302601.SBL lines 58-59)', () => {
    // FIX 3: corpus startpoint coords are minimal-decimal: "0" (not "0.000"), "7.0", "8.12".
    const s = emitSbl(piece, [dieCCJob]);  // startPoint: { x: 0, y: 0 }
    expect(s).toContain('stp1",ID_POSX,"0"');
    expect(s).toContain('stp1",ID_POSY,"0"');
    expect(s).not.toContain('stp1",ID_POSX,"0.000"');
  });

  it('emits ID_SEPCUT,"2.0" (24302601.SBL line 47 — sepcut 2.0)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_SEPCUT,"2.0"');
  });

  it('emits ID_REVCUT,"T" (24302601.SBL line 48)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_REVCUT,"T"');
  });

  it('emits ID_RADIUSMINLA,"T" (24302601.SBL line 52 — not "F" as pockets use)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_RADIUSMINLA,"T"');
    expect(s).not.toContain('ID_RADIUSMINLA,"F"');
  });

  it('emits ID_I_TYPE,c_radius_rm and ID_E_TYPE,c_radius_rm (24302601.SBL lines 53-54)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_I_TYPE,c_radius_rm,');
    expect(s).toContain('ID_E_TYPE,c_radius_rm,');
  });

  it('emits ID_ENTRY,"2" (24302601.SBL line 55 — same as non-collar)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_ENTRY,"2"');
  });

  it('uses single-stp scheme: ID_STP + ID_STPMODE,c_work (24302601.SBL lines 60-61)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_STP,"stp1"');
    expect(s).toContain('ID_STPMODE,c_work,');
    // No exit start-point (corpus: closed contour, single stp, sepcut OK with no stp2)
    expect(s).not.toContain('ID_STPEXIT');
    expect(s).not.toContain('ID_STPENTRY');
    expect(s).not.toContain('stp2');
  });

  it('emits ID_STP_PL,"4" on the start point (24302601.SBL line 62)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_STP_PL,"4"');
  });

  it('emits ID_DIAMETER,"5.0" on the start point (24302601.SBL line 63)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_DIAMETER,"5.0"');
  });

  it('does NOT emit GROUP-level ID_SORTOF (closed contour is standard cycle — no pocket sort)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).not.toContain('GROUP,SETATTR');
    expect(s).not.toContain('ID_SORTOF');
  });

  it('emits the CLOSED CONTOUR cycle comment line', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('CLOSED CONTOUR cycle');
  });

  it('stp attribute ORDER matches 24302601.SBL: POSX/POSY → ID_STP → ID_STPMODE → STP_PL → DIAMETER', () => {
    const s = emitSbl(piece, [dieCCJob]);
    const lines = s.split('\r\n');
    const posx    = lines.findIndex(l => l.includes('"stp1",ID_POSX'));
    const idStp   = lines.findIndex(l => l.includes('ID_STP,"stp1"'));
    const stpMode = lines.findIndex(l => l.includes('ID_STPMODE,c_work,'));
    const stpPl   = lines.findIndex(l => l.includes('ID_STP_PL'));
    const diam    = lines.findIndex(l => l.includes('"stp1",ID_DIAMETER'));
    expect(posx).toBeGreaterThanOrEqual(0);
    expect(idStp).toBeGreaterThan(posx);
    expect(stpMode).toBeGreaterThan(idStp);
    expect(stpPl).toBeGreaterThan(stpMode);
    expect(diam).toBeGreaterThan(stpPl);
  });

  it('non-pocket attributes appear BEFORE stp block: HEIGHT→SEPCUT→REVCUT→ENTRY→I/E_TYPE (24302601 order)', () => {
    const s = emitSbl(piece, [dieCCJob]);
    const lines = s.split('\r\n');
    const height  = lines.findIndex(l => l.includes('WORK') && l.includes('ID_HEIGHT'));
    const sepcut  = lines.findIndex(l => l.includes('ID_SEPCUT'));
    const revcut  = lines.findIndex(l => l.includes('ID_REVCUT'));
    const entry2  = lines.findIndex(l => l.includes('ID_ENTRY,"2"'));
    const stpLine = lines.findIndex(l => l.includes('JE_CreateStartPoint'));
    expect(height).toBeGreaterThanOrEqual(0);
    expect(sepcut).toBeGreaterThan(height);
    expect(revcut).toBeGreaterThan(sepcut);
    expect(entry2).toBeGreaterThan(revcut);
    expect(stpLine).toBeGreaterThan(entry2);
  });

  it('ID_HEIGHT uses toFixed(3) — "13.113" matches 24302601.SBL line 44', () => {
    const s = emitSbl(piece, [dieCCJob]);
    expect(s).toContain('ID_HEIGHT,"13.113"');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Emission tests — punch comp (1224876.SBL)
// ─────────────────────────────────────────────────────────────────────────────

describe('closed_contour emission — punch comp (1224876.SBL)', () => {
  // Corpus: 1224876.SBL
  //   ID_PUNCH,c_punch      (line 34)
  //   ID_WORKCOND,"2"       (line 35) — corpus value; our deterministic stand-in is "1"
  //   ID_SEPCUT,"1.0"       (line 45)
  //
  // WORKCOND variance: corpus shows "1" for 24302601.SBL (die) and "2" for 1224876.SBL (punch).
  // The value is evidently a per-job operator/technology setting with no derivable rule from
  // cycle type.  Our emitter uses "1" as a deterministic stand-in for all closed_contour jobs
  // pending machine observation.  Do NOT assert "2" for punch here.

  it('emits ID_WORKCOND,"1" for punch comp (deterministic stand-in — corpus varies between "1" and "2" with no rule)', () => {
    const s = emitSbl(piece, [punchCCJob]);
    // Corpus variance: 24302601.SBL (die) → "1", 1224876.SBL (punch) → "2".
    // No rule derivable from cycle type or comp side.  We emit "1" as a stand-in for both.
    expect(s).toContain('ID_WORKCOND,"1"');
  });

  it('emits ID_ENTRYMODE AFTER ID_THREAD (corpus: 1224876.SBL WORKCOND → Quality → QUALITY → THREAD → ENTRYMODE)', () => {
    const s = emitSbl(piece, [punchCCJob]);
    const lines = s.split('\r\n');
    const threadLine = lines.findIndex(l => l.includes('WORK') && l.includes('ID_THREAD'));
    const entrymode = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    expect(threadLine).toBeGreaterThanOrEqual(0);
    expect(entrymode).toBeGreaterThan(threadLine);
  });

  it('emits ID_PUNCH,c_right for punch+CCW (CCW punch → c_right, corpus: c_punch)', () => {
    const s = emitSbl(piece, [punchCCJob]);
    expect(s).toContain('ID_PUNCH,c_right,');
  });

  it('emits ID_SEPCUT,"1.0" (1224876.SBL line 45)', () => {
    const s = emitSbl(piece, [punchCCJob]);
    expect(s).toContain('ID_SEPCUT,"1.0"');
  });

  it('uses single-stp scheme — no stp2 (1224876.SBL: single stp1, sepcut 1.0)', () => {
    const s = emitSbl(piece, [punchCCJob]);
    expect(s).toContain('ID_STP,"stp1"');
    expect(s).toContain('ID_STPMODE,c_work,');
    expect(s).not.toContain('ID_STPEXIT');
    expect(s).not.toContain('stp2');
  });

  it('emits ID_DIAMETER,"12.0" (1224876.SBL line 61)', () => {
    const s = emitSbl(piece, [punchCCJob]);
    expect(s).toContain('ID_DIAMETER,"12.0"');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Multi-pass (UNVERIFIED-BY-CORPUS — no multi-pass standard closed example exists)
// ─────────────────────────────────────────────────────────────────────────────

describe('closed_contour multi-pass (unverified by corpus — noted in emit.ts)', () => {
  it('two-pass closed_contour emits two Subs, both with single-stp scheme and no SORTOF', () => {
    const pass1: SblJob = { ...dieCCJob, workName: 'CC1', passIndex: 1, passOf: 2 };
    const pass2: SblJob = { ...dieCCJob, workName: 'CC2', passIndex: 2, passOf: 2 };
    const s = emitSbl(piece, [pass1, pass2]);
    expect(s).toContain('sub Sub1');
    expect(s).toContain('sub Sub2');
    expect(s).not.toContain('ID_SORTOF');
    // Both subs use single stp (monotonic: stp1, stp2)
    const stps = [...s.matchAll(/JE_CreateStartPoint\(WORK,"(stp\d+)"/g)].map(m => m[1]);
    expect(stps).toEqual(['stp1', 'stp2']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Global stp counter — closed_contour counts as 1 stp per sub
// ─────────────────────────────────────────────────────────────────────────────

describe('closed_contour stp counter integration', () => {
  it('non-collar + closed_contour: stps are stp1, stp2 (each uses 1)', () => {
    const nc: SblJob = {
      workName: 'NC1',
      cut: { ...dieCCJob.cut, cutType: 'non_collar_contour', comp: 'die' },
      startPoint: { x: 0, y: 0 },
      ccw: true,
    };
    const cc: SblJob = { ...dieCCJob, workName: 'CC1' };
    const s = emitSbl(piece, [nc, cc]);
    const stps = [...s.matchAll(/JE_CreateStartPoint\(WORK,"(stp\d+)"/g)].map(m => m[1]);
    expect(stps).toEqual(['stp1', 'stp2']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// left/right comp with closed_contour
// ─────────────────────────────────────────────────────────────────────────────

describe('closed_contour with explicit left/right comp', () => {
  it('comp=left emits c_left regardless of ccw', () => {
    const s = emitSbl(piece, [{ ...dieCCJob, cut: { ...dieCCJob.cut, comp: 'left' } }]);
    expect(s).toContain('ID_PUNCH,c_left,');
  });

  it('comp=right emits c_right regardless of ccw', () => {
    const s = emitSbl(piece, [{ ...dieCCJob, cut: { ...dieCCJob.cut, comp: 'right' } }]);
    expect(s).toContain('ID_PUNCH,c_right,');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Export validation tests
// ─────────────────────────────────────────────────────────────────────────────

function line(id: string, start: Point, end: Point): LineEntity {
  return { id, layer: '0', type: 'LINE', start, end };
}

/** 10×10 CCW square (standard closed resolved, pierce inside at 5,5) */
function squareClosed(): ResolvedClosed {
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 10, y: 0 };
  const p2 = { x: 10, y: 10 };
  const p3 = { x: 0, y: 10 };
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

function openPath(): ResolvedOpen {
  const seg = line('seg', { x: 0, y: 0 }, { x: 10, y: 0 });
  return {
    kind: 'open',
    walk: [{ entity: seg, reversed: false }],
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 10, y: 0 },
    nodePoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
  };
}

const ccBaseCut = {
  cutType: 'closed_contour' as const,
  comp: 'die' as const,
  pierceDiameter: 1.0,
  quality: { name: 'QN1', params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } },
  sepCut: 2.0,
  passes: 1,
  entry: { mode: 'perpendicular' as const, leadLength: 3.0 },
  exit:  { mode: 'perpendicular' as const, leadLength: 0 },
};

function ccToolpath(overrides: Partial<Toolpath> = {}): Toolpath {
  return {
    id: 'tp1',
    name: 'closed',
    color: '#000',
    entityIds: ['a', 'b', 'c', 'd'],
    startOverride: null,
    direction: 'forward',
    selectedForExport: true,
    cut: { ...ccBaseCut },
    piercePoint: { x: 5, y: 5 },  // inside the 10×10 square, suitable for die
    ...overrides,
  };
}

describe('validateToolpathExport — closed_contour validation (A1b)', () => {
  it('requires a closed contour — open chain is rejected', () => {
    const t = ccToolpath({ piercePoint: { x: 5, y: 5 } });
    const errors = validateToolpathExport(t, openPath(), { x: 5, y: 5 });
    expect(errors.some(e => e.includes('closed contour cut requires a closed contour'))).toBe(true);
  });

  it('accepts a valid closed_contour with die comp and inside pierce point', () => {
    const t = ccToolpath({ piercePoint: { x: 5, y: 5 } });
    const errors = validateToolpathExport(t, squareClosed(), { x: 5, y: 5 });
    expect(errors).toEqual([]);
  });

  it('die comp: rejects pierce point OUTSIDE the contour (die → waste inside → pierce must be inside)', () => {
    const t = ccToolpath({ piercePoint: { x: 15, y: 5 } });
    const errors = validateToolpathExport(t, squareClosed(), { x: 15, y: 5 });
    // Should trigger the inside check (same as pocket): pierce must be inside
    expect(errors.some(e => e.includes('pocket start hole must be inside'))).toBe(true);
  });

  it('punch comp: rejects pierce point INSIDE the contour (punch → waste outside → pierce must be outside)', () => {
    const t = ccToolpath({
      cut: { ...ccBaseCut, comp: 'punch' },
      piercePoint: { x: 5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareClosed(), { x: 5, y: 5 });
    // Should trigger the outside check (same as non-collar): pierce must be outside
    expect(errors.some(e => e.includes('non-collar contour pierce point must be OUTSIDE'))).toBe(true);
  });

  it('punch comp: accepts pierce point outside the contour', () => {
    const t = ccToolpath({
      cut: { ...ccBaseCut, comp: 'punch' },
      piercePoint: { x: -5, y: 5 },
    });
    const errors = validateToolpathExport(t, squareClosed(), { x: -5, y: 5 });
    expect(errors).toEqual([]);
  });

  it('sepCut > 0 is ALLOWED for closed_contour — not caught by A10 pocket block', () => {
    // This is the whole point: closed_contour with sepcut 2.0 is corpus-verified (24302601.SBL)
    const t = ccToolpath({ cut: { ...ccBaseCut, sepCut: 2.0 }, piercePoint: { x: 5, y: 5 } });
    const errors = validateToolpathExport(t, squareClosed(), { x: 5, y: 5 });
    // Must NOT contain the A10 pocket+sepCut error
    expect(errors.every(e => !e.includes('separation cut (tab'))).toBe(true);
    expect(errors).toEqual([]);
  });

  it('comp=none is rejected by A8 (global rule — applies to closed_contour too)', () => {
    const t = ccToolpath({ cut: { ...ccBaseCut, comp: 'none' }, piercePoint: { x: 5, y: 5 } });
    const errors = validateToolpathExport(t, squareClosed(), { x: 5, y: 5 });
    expect(errors.some(e => e.includes("compensation 'none' is not supported"))).toBe(true);
  });

  // FIX 4 — fail-closed ccw fallback.
  // The fail-closed path (ori===null + left/right comp + non-degenerate) is not constructible
  // in practice: the degenerate-contour guard that precedes A1b also uses resolvedWalkOrientation
  // and fires first when ori===null, setting isDegenerate=true and skipping A1b entirely.
  // Code is fail-closed by construction — left/right with null orientation is caught by the
  // degenerate-guard and never reaches the ?? true fallback.
  //
  // We test the reachable paths:
  //   die/punch with valid orientation → no winding error (winding-independent)
  //   left with valid CCW orientation → inside expected, valid inside pierce passes
  it('die comp: does not produce winding error for valid non-degenerate closed contour', () => {
    const t = ccToolpath({ cut: { ...ccBaseCut, comp: 'die' }, piercePoint: { x: 5, y: 5 } });
    const errors = validateToolpathExport(t, squareClosed(), { x: 5, y: 5 });
    expect(errors.every(e => !e.includes('winding'))).toBe(true);
    expect(errors).toEqual([]);
  });

  it('left comp: CCW contour + inside pierce → valid (left on CCW is inside-expected)', () => {
    const t = ccToolpath({ cut: { ...ccBaseCut, comp: 'left' }, piercePoint: { x: 5, y: 5 } });
    // squareClosed() is CCW → left comp → pierce inside is expected → { x:5,y:5 } inside ✓
    const errors = validateToolpathExport(t, squareClosed(), { x: 5, y: 5 });
    expect(errors).toEqual([]);
  });

  it('right comp: CCW contour + outside pierce → valid (right on CCW is outside-expected)', () => {
    const t = ccToolpath({ cut: { ...ccBaseCut, comp: 'right' }, piercePoint: { x: -5, y: 5 } });
    // squareClosed() is CCW → right comp → pierce outside is expected → { x:-5,y:5 } outside ✓
    const errors = validateToolpathExport(t, squareClosed(), { x: -5, y: 5 });
    expect(errors).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Tab defaults — switching TO closed_contour with sepCut=0 → 2.0 mm default
// ─────────────────────────────────────────────────────────────────────────────

describe('defaultSepCutForCutType — closed_contour', () => {
  it('switching TO closed_contour with sepCut=0 returns 2.0 (inner piece must not drop)', () => {
    expect(defaultSepCutForCutType('open_contour', 'closed_contour', 0)).toBe(2.0);
  });

  it('switching TO closed_contour with sepCut=0 from pocketing returns 2.0', () => {
    expect(defaultSepCutForCutType('pocketing', 'closed_contour', 0)).toBe(2.0);
  });

  it('switching TO closed_contour with sepCut=0 from non_collar returns 2.0', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'closed_contour', 0)).toBe(2.0);
  });

  it('switching TO closed_contour with existing non-zero sepCut keeps it (never override)', () => {
    expect(defaultSepCutForCutType('open_contour', 'closed_contour', 1.5)).toBe(1.5);
  });

  it('switching FROM closed_contour to open_contour leaves sepCut untouched', () => {
    expect(defaultSepCutForCutType('closed_contour', 'open_contour', 2.0)).toBe(2.0);
  });

  it('closed_contour to closed_contour (no-op) leaves sepCut=0 untouched', () => {
    expect(defaultSepCutForCutType('closed_contour', 'closed_contour', 0)).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Pass rows — closed_contour (Model B: always one WORK, trims from tech record)
// ─────────────────────────────────────────────────────────────────────────────

describe('passRowLabels — closed_contour (Model B)', () => {
  it('closed_contour always emits one row: "1 · cut (trims from tech record)"', () => {
    // Model B: passRowLabels takes cutType only. No passes argument.
    expect(passRowLabels('closed_contour')).toEqual(['1 · cut (trims from tech record)']);
  });

  it('closed_contour always emits exactly one row regardless of any stored passes value', () => {
    // Regression: old code produced N rows for passes=N; Model B always emits 1 WORK.
    expect(passRowLabels('closed_contour')).toHaveLength(1);
  });
});
