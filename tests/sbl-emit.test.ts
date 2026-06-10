import { describe, it, expect } from 'vitest';
import { emitSbl, resolveCompSide } from '../src/sbl/emit';
import {
  paramsToString,
  stringToParams,
  QUALITY_PRESETS,
  type PieceSetup,
  type SblJob,
} from '../src/sbl/types';

const piece: PieceSetup = {
  partName: 'TEST',
  height: 20,
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
  safeZ: 3.0,
  retractZ: 30.0,
  profile: 'agie-classic',
};

const job1: SblJob = {
  workName: 'TEST1',
  cut: {
    cutType: 'open_contour',
    comp: 'punch',
    pierceDiameter: 2.3,
    quality: { name: 'QN1', params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } },
    sepCut: 0,
  passes: 1,
  entry: { mode: 'perpendicular' as const, leadLength: 3.0 },
  exit: { mode: 'perpendicular' as const, leadLength: 0 },
  },
  startPoint: { x: -3, y: -6.485 },
  ccw: true,
};

// ── T1: CRLF line endings ────────────────────────────────────────────────────
describe('CRLF line endings (T1)', () => {
  it('uses CRLF line endings throughout', () => {
    const s = emitSbl(piece, [job1]);
    expect(s.endsWith('\r\n')).toBe(true);
    // No bare \n that isn't part of \r\n
    expect(s.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('blank lines are a single space followed by CRLF — corpus pattern (RND16H7.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    // The two blank lines after the include, and blank lines within subs
    // must be " \r\n" not "\r\n".
    const lines = s.split('\r\n');
    // The only truly empty string should be the one at the very end from
    // the trailing \r\n terminator (same as real corpus RND16H7.SBL line 79).
    const empty = lines.filter(l => l === '');
    expect(empty.length).toBe(1);  // exactly the terminal artifact
    // Interior blank lines must be a single space
    const interiorBlanks = lines.slice(0, -1).filter(l => l === '');
    expect(interiorBlanks.length).toBe(0);
    // Confirm we do have space-only lines (not empty interior blanks)
    const spaceBlanks = lines.filter(l => l === ' ');
    expect(spaceBlanks.length).toBeGreaterThan(0);
  });
});

// ── T2: comp 'none' throws ────────────────────────────────────────────────────
describe('comp none throws (T2)', () => {
  it('resolveCompSide throws for comp="none" — JESCRIPT.SBH c_open=="T" is byte-identical to c_left/c_die', () => {
    expect(() => resolveCompSide('none' as any, true)).toThrow();
    expect(() => resolveCompSide('none' as any, false)).toThrow();
    expect(() => resolveCompSide('none' as any, undefined)).toThrow();
  });
});

// ── T3: unknown winding throws ───────────────────────────────────────────────
describe('unknown winding throws (T3)', () => {
  it('resolveCompSide throws for punch/die when ccw is undefined', () => {
    expect(() => resolveCompSide('punch', undefined)).toThrow(/ccw/i);
    expect(() => resolveCompSide('die', undefined)).toThrow(/ccw/i);
  });

  it('resolveCompSide still works fine when ccw is explicitly set', () => {
    expect(resolveCompSide('punch', true)).toBe('c_right');   // CCW + punch
    expect(resolveCompSide('die',   true)).toBe('c_left');    // CCW + die
    expect(resolveCompSide('punch', false)).toBe('c_left');   // CW + punch
    expect(resolveCompSide('die',   false)).toBe('c_right');  // CW + die
  });
});

// ── T4: start-point attribute scheme per cycle type ──────────────────────────
describe('start-point scheme per cycle type (T4)', () => {
  // NON-COLLAR: single ID_STP + ID_STPMODE (corpus: RND16H7.SBL, 24302601.SBL, STEUN.SBL)
  it('NON-COLLAR emits single ID_STP/"stp1" + ID_STPMODE,c_work — no stp2 (RND16H7.SBL, 24302601.SBL)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_STP,"stp1"');
    expect(s).toContain('ID_STPMODE,c_work,');
    expect(s).not.toContain('ID_STPENTRY');
    expect(s).not.toContain('ID_STPEXIT');
    expect(s).not.toContain('stp2');
  });

  // pocket-FINISH (c_pocketing2) also uses single ID_STP + ID_STPMODE (corpus: 237239.SBL Sub2, 206292.SBL Sub2)
  it('pocket-FINISH (c_pocketing2) emits single ID_STP + ID_STPMODE — no stp2 (237239.SBL Sub2, 206292.SBL Sub2)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    expect(s).toContain('ID_STP,');
    expect(s).toContain('ID_STPMODE,c_work,');
    expect(s).not.toContain('ID_STPENTRY');
    expect(s).not.toContain('ID_STPEXIT');
  });

  // OPEN CONTOUR: uses ENTRY/EXIT pair (corpus: 226805.SBL Sub1&2)
  it('OPEN CONTOUR emits ENTRY/EXIT pair (ID_STPENTRY + ID_STPOPEN + ID_STPEXIT + ID_STPOPEX) (226805.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_STPENTRY,"stp1"');
    expect(s).toContain('ID_STPOPEN,c_work,');
    expect(s).toContain('ID_STPEXIT,"stp2"');
    expect(s).toContain('ID_STPOPEX,c_work,');
  });

  // pocket-ROUGH (c_pocketing1) also uses ENTRY/EXIT pair (corpus: 237239.SBL Sub1, 206292.SBL Sub1)
  it('pocket-ROUGH (c_pocketing1) emits ENTRY/EXIT pair (237239.SBL Sub1, 206292.SBL Sub1)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 2,
    }]);
    expect(s).toContain('ID_STPENTRY,"stp1"');
    expect(s).toContain('ID_STPOPEN,c_work,');
    expect(s).toContain('ID_STPEXIT,"stp2"');
    expect(s).toContain('ID_STPOPEX,c_work,');
  });

  // single-pass pocket uses ENTRY/EXIT pair (corpus: same as rough)
  it('single-pass pocket (c_pocketing) emits ENTRY/EXIT pair', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 1,
    }]);
    expect(s).toContain('ID_STPENTRY,"stp1"');
    expect(s).toContain('ID_STPOPEN,c_work,');
    expect(s).toContain('ID_STPEXIT,"stp2"');
    expect(s).toContain('ID_STPOPEX,c_work,');
  });
});

// ── T5: ID_ENTRY for non-collar ───────────────────────────────────────────────
describe('ID_ENTRY for non-collar (T5)', () => {
  it('NON-COLLAR emits ID_ENTRY,"2" (corpus: RND16H7.SBL, 24302601.SBL, STEUN.SBL — 17/17)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_ENTRY,"2"');
  });

  it('OPEN CONTOUR does not emit ID_ENTRY (226805.SBL has no ID_ENTRY)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).not.toContain('ID_ENTRY,"2"');
  });

  it('POCKET does not emit ID_ENTRY (237239.SBL, 206292.SBL have no ID_ENTRY)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 2,
    }]);
    expect(s).not.toContain('ID_ENTRY,"2"');
  });
});

// ── T5b: ID_WORKCOND per cycle type ────────────────────────────────────────────
describe('ID_WORKCOND per cycle type (T5b)', () => {
  it('NON-COLLAR emits ID_WORKCOND,"2" (corpus: RND16H7.SBL, STEUN.SBL line 35)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_WORKCOND,"2"');
  });

  it('OPEN CONTOUR emits ID_WORKCOND,"1" (corpus: 226805.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_WORKCOND,"1"');
  });

  it('POCKET does not emit ID_WORKCOND (237239.SBL, 206292.SBL have no ID_WORKCOND)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 1,
    }]);
    expect(s).not.toContain('ID_WORKCOND');
  });
});

// ── T6: GROUP-level ID_SORTOF for pockets ────────────────────────────────────
describe('GROUP-level ID_SORTOF for pockets (T6)', () => {
  it('multi-pass pocket emits ID_SORTOF,c_pocketing on GROUP right after JE_Create(GROUP) (237239.SBL, 206292.SBL)', () => {
    const rough: SblJob = {
      workName: 'TEST1',
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      startPoint: { x: 0, y: 0 }, ccw: true,
      passIndex: 1, passOf: 2,
    };
    const finish: SblJob = { ...rough, workName: 'TEST2', passIndex: 2 };
    const s = emitSbl(piece, [rough, finish]);
    // GROUP SORTOF must appear after JE_Create(GROUP
    const groupCreateIdx = s.indexOf('JE_Create(GROUP,');
    const groupSortofIdx = s.indexOf('GROUP,SETATTR,je_piece', groupCreateIdx);
    expect(groupSortofIdx).toBeGreaterThan(groupCreateIdx);
    expect(s).toContain('GROUP,SETATTR,je_piece');
    expect(s).toContain('ID_SORTOF,c_pocketing,');
  });

  it('single-pass pocket also emits GROUP-level ID_SORTOF (same pattern as multi-pass rough)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 1,
    }]);
    expect(s).toContain('GROUP,SETATTR,je_piece');
    expect(s).toContain('ID_SORTOF,c_pocketing,');
  });

  it('NON-COLLAR does not emit GROUP-level ID_SORTOF (RND16H7.SBL, STEUN.SBL)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).not.toContain('GROUP,SETATTR,je_piece');
  });

  it('OPEN CONTOUR does not emit GROUP-level ID_SORTOF (226805.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).not.toContain('GROUP,SETATTR,je_piece');
  });
});

// ── T7: Quality name auto-numbering ──────────────────────────────────────────
describe('quality name auto-numbering (T7)', () => {
  it('two subs produce QN1 and QN2 — not QN1 twice (226805.SBL, 237239.SBL)', () => {
    const job2: SblJob = { ...job1, workName: 'TEST2' };
    const s = emitSbl(piece, [job1, job2]);
    const qMatches = [...s.matchAll(/JE_CreateQuality\(je_piece,"([^"]+)"/g)].map(m => m[1]);
    expect(qMatches).toHaveLength(2);
    expect(qMatches[0]).toBe('QN1');
    expect(qMatches[1]).toBe('QN2');
  });

  it('four subs produce QN1–QN4 (236654.SBL, 3232321.SBL)', () => {
    const jobs = [1,2,3,4].map(i => ({ ...job1, workName: `TEST${i}` }));
    const s = emitSbl(piece, jobs);
    const qMatches = [...s.matchAll(/JE_CreateQuality\(je_piece,"([^"]+)"/g)].map(m => m[1]);
    expect(qMatches).toEqual(['QN1','QN2','QN3','QN4']);
  });

  it('named non-QN qualities (e.g. Ra07, Daniel) are not re-numbered — only QN-style auto-numbering applies', () => {
    const namedJob: SblJob = {
      ...job1,
      cut: { ...job1.cut, quality: { name: 'Ra07', params: { roughness: 0.70, allowance: 12.5, sequencing: 5.0, flagA: false, flagB: false, flagC: false } } },
    };
    const s = emitSbl(piece, [namedJob]);
    expect(s).toContain('JE_CreateQuality(je_piece,"Ra07"');
  });
});

// ── T8: ID_REVCUT suppressed for pockets ─────────────────────────────────────
describe('ID_REVCUT suppressed for pockets (T8)', () => {
  it('POCKET does not emit ID_REVCUT (237239.SBL, 206292.SBL have no ID_REVCUT)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 1,
    }]);
    expect(s).not.toContain('ID_REVCUT');
  });

  it('NON-COLLAR emits ID_REVCUT,"T" (RND16H7.SBL, 24302601.SBL, STEUN.SBL)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_REVCUT,"T"');
  });

  it('OPEN CONTOUR emits ID_REVCUT,"T" (226805.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_REVCUT,"T"');
  });
});

// ── T9: Numeric formats ───────────────────────────────────────────────────────
describe('numeric formats (T9)', () => {
  it('ID_HEIGHT emits toFixed(3) — "20.000" not "20" (RND16H7.SBL, 24302601.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_HEIGHT,"20.000"');
  });

  it('ID_VALSECP / ID_VALRETP emit one decimal — "3.0" and "30.0" (RND16H7.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_VALSECP,"3.0"');
    expect(s).toContain('ID_VALRETP,"30.0"');
  });

  it('ID_COMMPOINTENTRY/EXIT match corpus style — "3.0" and "0" (RND16H7.SBL, 226805.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_COMMPOINTENTRY,"3.0"');
    expect(s).toContain('ID_COMMPOINTEXIT,"0"');
  });

  it('ID_DIAMETER uses minimal-decimal format — "2.3" not "2.300" (corpus: 226805.SBL "40.0", RND16H7.SBL "8.0")', () => {
    const s = emitSbl(piece, [job1]);
    // New format: trailing zeros stripped, always at least one decimal (8→"8.0", 2.3→"2.3")
    expect(s).toContain('ID_DIAMETER,"2.3"');
    expect(s).not.toContain('ID_DIAMETER,"2.300"');
    expect(s).not.toMatch(/ID_DIAMETER,"[^"]*e[^"]*"/i);
  });

  it('tiny diameter (1e-7) emits as fixed decimal not exponential notation', () => {
    const s = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, pierceDiameter: 1e-7 } }]);
    expect(s).not.toContain('1e-7');
    expect(s).not.toContain('1e-');
  });

  it('ID_SEPCUT emits fixed decimal — "0.000" not "undefined"', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).not.toContain('"undefined"');
    expect(s).not.toContain('"NaN"');
    expect(s).toContain('ID_SEPCUT,');
  });

  it('ID_SEPCUT with 1.5 emits "1.5" (minimal-decimal, corpus style)', () => {
    const s = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, sepCut: 1.5 } }]);
    expect(s).toContain('ID_SEPCUT,"1.5"');
    expect(s).not.toContain('ID_SEPCUT,"1.500"');
  });

  it('emitter throws on non-finite height', () => {
    expect(() => emitSbl({ ...piece, height: NaN }, [job1])).toThrow();
  });

  it('emitter throws on non-finite pierceDiameter', () => {
    expect(() => emitSbl(piece, [{ ...job1, cut: { ...job1.cut, pierceDiameter: Infinity } }])).toThrow();
  });
});

// ── T5c: ID_PRIORITY always "10" ──────────────────────────────────────────────
describe('ID_PRIORITY always "10" (T5c)', () => {
  it('two-sub export has ID_PRIORITY,"10" in BOTH subs (never "20") (corpus: 226805, 237239, 206292, STEUN, RND16H7)', () => {
    const job2: SblJob = { ...job1, workName: 'TEST2' };
    const s = emitSbl(piece, [job1, job2]);
    const matches = [...s.matchAll(/ID_PRIORITY,"(\d+)"/g)].map(m => m[1]);
    expect(matches).toHaveLength(2);
    expect(matches[0]).toBe('10');
    expect(matches[1]).toBe('10');
    expect(s).not.toContain('ID_PRIORITY,"20"');
  });
});

// ── Legacy tests (unchanged behavior) ────────────────────────────────────────
describe('emitSbl', () => {
  it('starts with the jescript include line', () => {
    const s = emitSbl(piece, [job1]);
    expect(s.split('\r\n')[0]).toBe(`'$Include "jescript.sbh"`);
  });

  it('emits a SetOrigin sub with piece-level attributes', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('sub SetOrigin');
    expect(s).toContain('ID_HEIGHT,"20.000"');
    expect(s).toContain('ID_NOMEOBJ,"TEST"');
    expect(s).toContain('ID_MATERIAL,"0001"');
    expect(s).toContain('ID_THREAD,"Berco Cut 0.25"');
    expect(s).toContain('ID_POSX,"0"');
    expect(s).toContain('end sub');
  });

  it('emits the controller-style main wrapper', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('sub main');
    expect(s).toContain('ok=JE_Initiate');
    expect(s).toContain('   SetOrigin');
    expect(s).toContain('   Sub1');
    expect(s).toContain('ID_STATEGY,"EW"');
    expect(s).toContain('ok=JE_ClosePiece(je_piece)');
  });

  it('emits a Sub per toolpath with WORK + start point', () => {
    const job2: SblJob = {
      workName: 'TEST2',
      cut: {
        cutType: 'pocketing',
        comp: 'die',
        pierceDiameter: 1.0,
        quality: { name: 'QN1', params: { roughness: 0.04, allowance: 1.5, sequencing: 1.0, flagA: false, flagB: false, flagC: false } },
        sepCut: 0,
  passes: 1,
  entry: { mode: 'perpendicular' as const, leadLength: 3.0 },
  exit: { mode: 'perpendicular' as const, leadLength: 0 },
      },
      startPoint: { x: 5, y: 10 },
      ccw: true,
    };
    const s = emitSbl(piece, [job1, job2]);
    expect(s).toContain('sub Sub1');
    expect(s).toContain('sub Sub2');
    expect(s).toContain(`JE_Create(WORK,je_piece,"TEST","TEST1")`);
    expect(s).toContain(`JE_Create(WORK,je_piece,"TEST","TEST2")`);
    expect(s).toContain(`ID_GEOMETRY,"AGIE.USING_TEST1.ISO"`);
    expect(s).toContain(`ID_GEOMETRY,"AGIE.USING_TEST2.ISO"`);
  });

  it('resolveCompSide maps intent + direction → SBL constant', () => {
    expect(resolveCompSide('punch', true)).toBe('c_right');   // CCW + punch
    expect(resolveCompSide('die',   true)).toBe('c_left');    // CCW + die
    expect(resolveCompSide('punch', false)).toBe('c_left');   // CW + punch
    expect(resolveCompSide('die',   false)).toBe('c_right');  // CW + die
  });

  it('uses the cut.quality preset name + params', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, quality: { name: 'Ra07', params: { roughness: 0.70, allowance: 12.5, sequencing: 5.0, flagA: false, flagB: false, flagC: false } } },
    }]);
    expect(s).toContain(`JE_CreateQuality(je_piece,"Ra07","0.70,12.50,5.00,F,F,F",je_q1)`);
  });

  it('emits start point with chain start coordinates and pierce diameter', () => {
    const s = emitSbl(piece, [job1]);
    // Corpus minimal-decimal format: -3 → "-3.0", -6.485 → "-6.485".
    // (Corpus: 226805.SBL stp1 POSX "0.5", STRIP.SBL stp1 POSX "0"; never toFixed(3) for coords.)
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_POSX,"-3.0"`);
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_POSY,"-6.485"`);
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_STP_PL,"4"`);
    // Diameter uses minimal-decimal format: 2.3 → "2.3" not "2.300" (corpus style)
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_DIAMETER,"2.3"`);
    expect(s).toContain(`ID_STPENTRY,"stp1"`);
  });

  it('creates GROUP only once even with multiple toolpaths', () => {
    const job2: SblJob = { ...job1, workName: 'TEST2' };
    const s = emitSbl(piece, [job1, job2]);
    const groupMatches = s.match(/JE_Create\(GROUP,/g) ?? [];
    expect(groupMatches.length).toBe(1);
  });

  it('uses pocket-style template when cutType is pocketing', () => {
    const s = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' } }]);
    expect(s).toContain('POCKET');
    expect(s).not.toContain('OPEN CONTOUR');
  });

  it('uses open-contour template by default', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('OPEN CONTOUR');
    expect(s).not.toContain('POCKET');
  });

  it('emits SORTOF c_pocketing for single-pass pockets, none for open contours', () => {
    const single = emitSbl(piece, [{
      ...job1, cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 1,
    }]);
    expect(single).toContain('ID_SORTOF,c_pocketing,');
    expect(single).not.toContain('c_pocketing1');

    const open = emitSbl(piece, [job1]);  // open_contour
    expect(open).not.toContain('ID_SORTOF');
  });

  it('multi-pass pockets emit c_pocketing1 (rough) and c_pocketing2 (finish)', () => {
    const rough: SblJob = {
      workName: 'TEST1', cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      startPoint: { x: 0, y: 0 }, ccw: true,
      passIndex: 1, passOf: 2,
    };
    const finish: SblJob = { ...rough, workName: 'TEST2', passIndex: 2 };
    const s = emitSbl(piece, [rough, finish]);
    expect(s).toContain('ID_SORTOF,c_pocketing1,');
    expect(s).toContain('ID_SORTOF,c_pocketing2,');
    expect(s).toContain('POCKET Rough cycle');
    expect(s).toContain('POCKET Finish cycle');
  });

  it('non-collar contour emits c_punch regardless of comp', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_PUNCH,c_punch,');
    expect(s).toContain('NON-COLLAR CONTOUR cycle');
    expect(s).not.toContain('c_die');
  });

  it('emits ID_ENTRYMODE / ID_EXITMODE from cut.entry/exit.mode', () => {
    const tan = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, entry: { mode: 'tangent', leadLength: 2 }, exit: { mode: 'library', leadLength: 0 } },
    }]);
    expect(tan).toContain('ID_ENTRYMODE,c_enttan,');
    expect(tan).toContain('ID_EXITMODE,c_entlib,');
  });

  it('emits ID_COMMPOINTENTRY / ID_COMMPOINTEXIT from leadLength (corpus-style)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, entry: { mode: 'perpendicular', leadLength: 2.5 }, exit: { mode: 'perpendicular', leadLength: 1.0 } },
    }]);
    expect(s).toContain('ID_COMMPOINTENTRY,"2.5"');
    expect(s).toContain('ID_COMMPOINTEXIT,"1.0"');
  });

  it('comp left / right pass through to c_left / c_right verbatim', () => {
    const left  = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, comp: 'left' } }]);
    const right = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, comp: 'right' }, ccw: false }]);
    expect(left).toContain('ID_PUNCH,c_left,');
    expect(right).toContain('ID_PUNCH,c_right,');
  });

  it('comp left/right ignores traversal direction (unlike punch/die)', () => {
    expect(resolveCompSide('left', true)).toBe('c_left');
    expect(resolveCompSide('left', false)).toBe('c_left');
    expect(resolveCompSide('right', true)).toBe('c_right');
    expect(resolveCompSide('right', false)).toBe('c_right');
  });

  it('escapes quotes inside SBL strings', () => {
    const s = emitSbl({ ...piece, partName: 'TE"ST' }, [job1]);
    expect(s).toContain('ID_NOMEOBJ,"TE""ST"');
    expect(s).toContain('JE_Create(GROUP,je_piece,"TE""ST",NULL)');
  });

  // corpus skeleton conformance test — compares structural pattern against RND16H7.SBL
  it('NON-COLLAR structural skeleton matches RND16H7.SBL pattern', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    const lines = s.split('\r\n').map(l => l.trim()).filter(Boolean);
    // Verify key ordering: punch -> workcond -> quality -> entry -> height -> ... -> entry2 -> revcut -> stp -> entry_attr
    const punch = lines.findIndex(l => l.includes('ID_PUNCH,'));
    const quality = lines.findIndex(l => l.includes('ID_QUALITY,'));
    const entry2 = lines.findIndex(l => l.includes('ID_ENTRY,"2"'));
    const stp = lines.findIndex(l => l.includes('JE_CreateStartPoint'));
    const stpAttr = lines.findIndex(l => l.includes('ID_STP,"stp1"'));
    // Order: punch < quality < entry2 < stp < stpAttr
    expect(punch).toBeGreaterThanOrEqual(0);
    expect(quality).toBeGreaterThan(punch);
    expect(entry2).toBeGreaterThan(quality);
    expect(stp).toBeGreaterThan(entry2);
    expect(stpAttr).toBeGreaterThan(stp);
  });
});

// ── T10: Open-contour stp1 attribute order (Issue 1) ─────────────────────────
// Corpus (226805.SBL Sub1 lines 55-61, 226810.SBL Sub1 lines 55-61):
//   CreateStp1 → POSX(stp) → POSY(stp) → STPENTRY(WORK) → STPOPEN(WORK)
//   → STP_PL(stp) → DIAMETER(stp)
// Pocket-ROUGH keeps old order (237239.SBL Sub1, 206292.SBL Sub1):
//   CreateStp1 → STPENTRY(WORK) → STPOPEN(WORK) → POSX(stp) → POSY(stp)
describe('Open-contour stp1 attribute order (T10, Issue 1)', () => {
  it('open contour: POSX/POSY appear BEFORE STPENTRY/STPOPEN — corpus order (226805.SBL Sub1)', () => {
    const s = emitSbl(piece, [job1]);
    const lines = s.split('\r\n');
    const posx = lines.findIndex(l => l.includes('"stp1",ID_POSX'));
    const stpentry = lines.findIndex(l => l.includes('ID_STPENTRY'));
    expect(posx).toBeGreaterThanOrEqual(0);
    expect(stpentry).toBeGreaterThan(posx); // POSX comes before STPENTRY
  });

  it('open contour: STPOPEN appears AFTER POSY — corpus order (226805.SBL Sub1)', () => {
    const s = emitSbl(piece, [job1]);
    const lines = s.split('\r\n');
    const posy = lines.findIndex(l => l.includes('"stp1",ID_POSY'));
    const stpopen = lines.findIndex(l => l.includes('ID_STPOPEN'));
    expect(posy).toBeGreaterThanOrEqual(0);
    expect(stpopen).toBeGreaterThan(posy); // POSY comes before STPOPEN
  });

  it('open contour: STP_PL and DIAMETER appear AFTER STPOPEN — corpus order (226805.SBL Sub1)', () => {
    const s = emitSbl(piece, [job1]);
    const lines = s.split('\r\n');
    const stpopen = lines.findIndex(l => l.includes('ID_STPOPEN'));
    const stppl = lines.findIndex(l => l.includes('ID_STP_PL'));
    const diameter = lines.findIndex(l => l.includes('"stp1",ID_DIAMETER'));
    expect(stpopen).toBeGreaterThanOrEqual(0);
    expect(stppl).toBeGreaterThan(stpopen);
    expect(diameter).toBeGreaterThan(stpopen);
  });

  it('pocket-ROUGH: STPENTRY/STPOPEN appear BEFORE POSX/POSY — corpus order (237239.SBL Sub1, 206292.SBL Sub1)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 2,
    }]);
    const lines = s.split('\r\n');
    const stpentry = lines.findIndex(l => l.includes('ID_STPENTRY'));
    const posx = lines.findIndex(l => l.includes('"stp1",ID_POSX'));
    expect(stpentry).toBeGreaterThanOrEqual(0);
    expect(posx).toBeGreaterThan(stpentry); // STPENTRY comes before POSX
  });
});

// ── T11: Pocket-finish must NOT emit ID_STP_PL (Issue 2) ─────────────────────
// Corpus (237239.SBL Sub2, 206292.SBL Sub2): no ID_STP_PL on pocket-finish stp.
// Non-collar (STEUN.SBL, 24302601.SBL) and open contour (226805.SBL) still carry it.
describe('Pocket-finish must NOT emit ID_STP_PL (T11, Issue 2)', () => {
  it('pocket-FINISH does not emit ID_STP_PL (237239.SBL Sub2, 206292.SBL Sub2)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    expect(s).not.toContain('ID_STP_PL');
  });

  it('NON-COLLAR still emits ID_STP_PL (STEUN.SBL, 24302601.SBL)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_STP_PL,"4"');
  });

  it('OPEN CONTOUR still emits ID_STP_PL (226805.SBL Sub1 line 60, 226810.SBL Sub1 line 60)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_STP_PL,"4"');
  });
});

// ── T12: ID_RADIUSMINLA for pockets (Issue 3) ────────────────────────────────
// Corpus: pockets (rough AND finish) emit "F" (237239.SBL Sub1 line 66, Sub2 line 106;
//         206292.SBL Sub1 line 66, Sub2 line 106).
// Non-pocket (open contour, non-collar) emit "T" (226805.SBL, RND16H7.SBL).
describe('ID_RADIUSMINLA for pockets (T12, Issue 3)', () => {
  it('pocket-ROUGH emits ID_RADIUSMINLA,"F" (237239.SBL Sub1 line 66, 206292.SBL Sub1 line 66)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 2,
    }]);
    expect(s).toContain('ID_RADIUSMINLA,"F"');
    expect(s).not.toContain('ID_RADIUSMINLA,"T"');
  });

  it('pocket-FINISH emits ID_RADIUSMINLA,"F" (237239.SBL Sub2 line 106, 206292.SBL Sub2 line 106)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    expect(s).toContain('ID_RADIUSMINLA,"F"');
    expect(s).not.toContain('ID_RADIUSMINLA,"T"');
  });

  it('single-pass pocket emits ID_RADIUSMINLA,"F"', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 1,
    }]);
    expect(s).toContain('ID_RADIUSMINLA,"F"');
  });

  it('OPEN CONTOUR emits ID_RADIUSMINLA,"T" (226805.SBL line 51)', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('ID_RADIUSMINLA,"T"');
    expect(s).not.toContain('ID_RADIUSMINLA,"F"');
  });

  it('NON-COLLAR emits ID_RADIUSMINLA,"T" (RND16H7.SBL line 50, STEUN.SBL line 50)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    expect(s).toContain('ID_RADIUSMINLA,"T"');
    expect(s).not.toContain('ID_RADIUSMINLA,"F"');
  });
});

// ── T13: Global stp numbering (Issue 4) ──────────────────────────────────────
// Stp names must increment globally across Subs, not restart at stp1 each Sub.
// Corpus: 226805.SBL stp1/stp2 Sub1, stp4/stp5 Sub2;
//         237239.SBL stp1/stp2 Sub1, stp3 Sub2;
//         STEUN.SBL  stp1 Sub1, stp2 Sub2, stp3 Sub3, stp4 Sub4.
describe('Global stp numbering (T13, Issue 4)', () => {
  it('two open-contour Subs: Sub1 uses stp1/stp2, Sub2 uses stp3/stp4 (monotonic)', () => {
    const job2: SblJob = { ...job1, workName: 'TEST2' };
    const s = emitSbl(piece, [job1, job2]);
    const stpMatches = [...s.matchAll(/JE_CreateStartPoint\(WORK,"(stp\d+)"/g)].map(m => m[1]);
    expect(stpMatches).toHaveLength(4);
    expect(stpMatches[0]).toBe('stp1');
    expect(stpMatches[1]).toBe('stp2');
    expect(stpMatches[2]).toBe('stp3');
    expect(stpMatches[3]).toBe('stp4');
  });

  it('two non-collar Subs: Sub1 uses stp1, Sub2 uses stp2 (monotonic — STEUN.SBL pattern)', () => {
    const nc: SblJob = { ...job1, cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' } };
    const nc2: SblJob = { ...nc, workName: 'NC2' };
    const s = emitSbl(piece, [nc, nc2]);
    const stpMatches = [...s.matchAll(/JE_CreateStartPoint\(WORK,"(stp\d+)"/g)].map(m => m[1]);
    expect(stpMatches).toHaveLength(2);
    expect(stpMatches[0]).toBe('stp1');
    expect(stpMatches[1]).toBe('stp2');
  });

  it('pocket rough+finish: Sub1 uses stp1/stp2 (entry_exit), Sub2 uses stp3 (single) (237239.SBL pattern)', () => {
    const rough: SblJob = {
      workName: 'POCK1',
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      startPoint: { x: 0, y: 0 }, ccw: true,
      passIndex: 1, passOf: 2,
    };
    const finish: SblJob = { ...rough, workName: 'POCK2', passIndex: 2 };
    const s = emitSbl(piece, [rough, finish]);
    const stpMatches = [...s.matchAll(/JE_CreateStartPoint\(WORK,"(stp\d+)"/g)].map(m => m[1]);
    expect(stpMatches).toHaveLength(3);
    expect(stpMatches[0]).toBe('stp1');
    expect(stpMatches[1]).toBe('stp2');
    expect(stpMatches[2]).toBe('stp3');
  });

  it('four non-collar Subs produce stp1, stp2, stp3, stp4 (STEUN.SBL pattern)', () => {
    const nc = (n: number): SblJob => ({
      ...job1,
      workName: `NC${n}`,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    });
    const s = emitSbl(piece, [nc(1), nc(2), nc(3), nc(4)]);
    const stpMatches = [...s.matchAll(/JE_CreateStartPoint\(WORK,"(stp\d+)"/g)].map(m => m[1]);
    expect(stpMatches).toEqual(['stp1', 'stp2', 'stp3', 'stp4']);
  });
});

// ── T14: Pocket WORK-level position attrs (Issue 5) ──────────────────────────
// Both pocket corpus files have WORK-level ID_POSX,"0" + ID_POSY,"0" after
// ENTRYMODE/EXITMODE, before the blank line preceding JE_CreateQuality.
// Pocket-FINISH additionally has WORK ID_POSX/POSY/POSZ + I_TYPE + E_TYPE
// after the stp DIAMETER line and before ID_HEIGHT.
describe('Pocket WORK-level position attrs (T14, Issue 5)', () => {
  it('pocket-ROUGH has WORK ID_POSX,"0" + ID_POSY,"0" after EXITMODE (237239.SBL Sub1, 206292.SBL Sub1)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 2,
    }]);
    const lines = s.split('\r\n');
    const exitmode = lines.findIndex(l => l.includes('ID_EXITMODE'));
    const posx = lines.findIndex((l, i) => i > exitmode && l.includes('WORK') && l.includes('ID_POSX'));
    const posy = lines.findIndex((l, i) => i > exitmode && l.includes('WORK') && l.includes('ID_POSY'));
    const quality = lines.findIndex(l => l.includes('JE_CreateQuality'));
    expect(exitmode).toBeGreaterThanOrEqual(0);
    expect(posx).toBeGreaterThan(exitmode);
    expect(posy).toBeGreaterThan(exitmode);
    expect(quality).toBeGreaterThan(posx);
    expect(quality).toBeGreaterThan(posy);
  });

  it('pocket-FINISH has WORK ID_POSX,"0" + ID_POSY,"0" after ENTRYMODE (237239.SBL Sub2, 206292.SBL Sub2)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    const lines = s.split('\r\n');
    const entrymode = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    const posx = lines.findIndex((l, i) => i > entrymode && l.includes('WORK') && l.includes('ID_POSX'));
    const quality = lines.findIndex(l => l.includes('JE_CreateQuality'));
    expect(entrymode).toBeGreaterThanOrEqual(0);
    expect(posx).toBeGreaterThan(entrymode);
    expect(quality).toBeGreaterThan(posx);
  });

  it('pocket-FINISH has WORK ID_POSX/POSY/POSZ + I_TYPE + E_TYPE after stp DIAMETER (237239.SBL Sub2, 206292.SBL Sub2)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    const lines = s.split('\r\n');
    // Find the stp DIAMETER line
    const stpDiam = lines.findIndex(l => l.includes('ID_DIAMETER'));
    expect(stpDiam).toBeGreaterThanOrEqual(0);
    // After DIAMETER: WORK POSX, POSY, POSZ, I_TYPE, E_TYPE
    const workPosx = lines.findIndex((l, i) => i > stpDiam && l.includes('WORK') && l.includes('ID_POSX'));
    const workPosy = lines.findIndex((l, i) => i > stpDiam && l.includes('WORK') && l.includes('ID_POSY'));
    const workPosz = lines.findIndex((l, i) => i > stpDiam && l.includes('WORK') && l.includes('ID_POSZ'));
    const iType = lines.findIndex((l, i) => i > stpDiam && l.includes('ID_I_TYPE'));
    const eType = lines.findIndex((l, i) => i > stpDiam && l.includes('ID_E_TYPE'));
    const height = lines.findIndex((l, i) => i > stpDiam && l.includes('ID_HEIGHT'));
    expect(workPosx).toBeGreaterThan(stpDiam);
    expect(workPosy).toBeGreaterThan(stpDiam);
    expect(workPosz).toBeGreaterThan(stpDiam);
    expect(iType).toBeGreaterThan(stpDiam);
    expect(eType).toBeGreaterThan(stpDiam);
    // All of POSX/POSY/POSZ/I_TYPE/E_TYPE come before ID_HEIGHT
    expect(height).toBeGreaterThan(workPosx);
    expect(height).toBeGreaterThan(eType);
  });

  it('pocket-FINISH emits WORK ID_POSZ,"0" (237239.SBL Sub2 line 98; 206292 uses job-dependent value, default "0")', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    // After stp DIAMETER, the WORK ID_POSZ should appear
    expect(s).toContain('WORK,SETATTR');
    expect(s).toContain('ID_POSZ,"0"');
  });

  it('pocket-FINISH emits WORK ID_I_TYPE,c_radius_rm + ID_E_TYPE,c_radius_rm (237239.SBL Sub2 lines 99-100)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    expect(s).toContain('ID_I_TYPE,c_radius_rm,');
    expect(s).toContain('ID_E_TYPE,c_radius_rm,');
  });

  it('open contour does NOT have WORK ID_POSX before quality (226805.SBL has it after quality)', () => {
    // For open contour, POSX/POSY appear after quality — not before blank/quality
    const s = emitSbl(piece, [job1]);
    const lines = s.split('\r\n');
    const quality = lines.findIndex(l => l.includes('JE_CreateQuality'));
    // WORK-level POSX should appear after quality for open contour
    const workPosx = lines.findIndex((l, i) => i > quality && l.includes('WORK') && l.includes('ID_POSX'));
    expect(quality).toBeGreaterThanOrEqual(0);
    expect(workPosx).toBeGreaterThan(quality);
  });
});

// ── T15: ID_DIAMETER / ID_SEPCUT minimal-decimal format (Issue 6) ────────────
// Corpus uses minimal one-decimal style: "8.0", "1.0", "0.5" — not "8.000".
// Zero stays "0" (no trailing decimal per corpus: ID_SEPCUT,"0" in 237239.SBL).
describe('ID_DIAMETER / ID_SEPCUT minimal-decimal format (T15, Issue 6)', () => {
  it('whole number diameter emits one decimal: 8 → "8.0" (RND16H7.SBL line 60)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, pierceDiameter: 8 },
    }]);
    expect(s).toContain('ID_DIAMETER,"8.0"');
    expect(s).not.toContain('ID_DIAMETER,"8.000"');
  });

  it('decimal diameter strips trailing zeros: 2.30 → "2.3"', () => {
    const s = emitSbl(piece, [job1]); // job1 has pierceDiameter: 2.3
    expect(s).toContain('ID_DIAMETER,"2.3"');
    expect(s).not.toContain('ID_DIAMETER,"2.300"');
  });

  it('sub-decimal diameter keeps full precision: 0.125 → "0.125"', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, pierceDiameter: 0.125 },
    }]);
    expect(s).toContain('ID_DIAMETER,"0.125"');
  });

  it('zero sepCut emits "0" not "0.0" or "0.000" (corpus: 237239.SBL, 226805.SBL)', () => {
    const s = emitSbl(piece, [job1]); // job1 sepCut: 0
    expect(s).toContain('ID_SEPCUT,"0"');
    expect(s).not.toContain('ID_SEPCUT,"0.0"');
    expect(s).not.toContain('ID_SEPCUT,"0.000"');
  });

  it('whole number sepCut emits one decimal: 50 → "50.0" (STEUN.SBL line 45)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, sepCut: 50 },
    }]);
    expect(s).toContain('ID_SEPCUT,"50.0"');
    expect(s).not.toContain('ID_SEPCUT,"50.000"');
  });

  it('fractional sepCut strips trailing zeros: 1.5 → "1.5" (not "1.500")', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, sepCut: 1.5 },
    }]);
    expect(s).toContain('ID_SEPCUT,"1.5"');
    expect(s).not.toContain('ID_SEPCUT,"1.500"');
  });

  it('never emits exponential notation for very small numbers', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, pierceDiameter: 0.001 },
    }]);
    expect(s).not.toMatch(/ID_DIAMETER,"[^"]*e/i);
    expect(s).toContain('ID_DIAMETER,"0.001"');
  });
});

describe('paramsToString', () => {
  it('emits the known preset wire formats exactly', () => {
    expect(paramsToString(QUALITY_PRESETS['Fine Ra0.30'])).toBe('0.30,1.50,1.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS['Finish Ra0.50'])).toBe('0.50,1.50,1.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS['Semi Ra0.70'])).toBe('0.70,12.50,5.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS['Rough Ra1.80'])).toBe('1.80,1.50,1.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS['Rough 1-pass Ra2.30'])).toBe('2.30,1.50,1.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS['Rough 1-pass Ra2.50'])).toBe('2.50,1.50,1.00,F,F,F');
  });
});

describe('stringToParams', () => {
  it('round-trips each known preset', () => {
    for (const name of Object.keys(QUALITY_PRESETS)) {
      const p = QUALITY_PRESETS[name];
      // hint is not a QualityParams field; strip it before comparing
      const { hint: _hint, ...params } = p as { hint?: string } & typeof p;
      expect(stringToParams(paramsToString(params))).toEqual(params);
    }
  });

  it('parses a 3-field string with all flags defaulting to false', () => {
    expect(stringToParams('0.04,1.50,1.00')).toEqual({
      roughness: 0.04,
      allowance: 1.5,
      sequencing: 1.0,
      flagA: false,
      flagB: false,
      flagC: false,
    });
  });
});

describe('QUALITY_PRESETS DB coverage (machine-true)', () => {
  const DB_SUPPORTED_ROUGHNESS = new Set([0.30, 0.35, 0.50, 0.70, 1.80, 2.30, 2.50]);

  it('every preset has roughness in the AGIEDB-supported set for est+bca25/est+ccd25', () => {
    for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
      expect(
        DB_SUPPORTED_ROUGHNESS.has(preset.roughness),
        `preset "${name}" roughness ${preset.roughness} is not in DB-supported set`
      ).toBe(true);
    }
  });

  it('every preset uses F flags (corpus-safe values)', () => {
    for (const [name, preset] of Object.entries(QUALITY_PRESETS)) {
      expect(preset.flagA, `preset "${name}" flagA should be false`).toBe(false);
      expect(preset.flagB, `preset "${name}" flagB should be false`).toBe(false);
      expect(preset.flagC, `preset "${name}" flagC should be false`).toBe(false);
    }
  });
});

// ── T-SEPCUT: open-contour sepCut > 0 must emit ID_STPEXIT (corpus: STRIP.SBL, 0224888.SBL, 236654.SBL) ──
describe('open-contour sepCut > 0 emits exit point — controller error 442 guard (T-SEPCUT)', () => {
  it('open-contour with sepCut > 0 emits ID_STPEXIT + stp2 — corpus: STRIP.SBL (sepcut=100/40), 0224888.SBL (sepcut=0.3)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'open_contour', sepCut: 2.0 },
    }]);
    // stp2 must be created and wired as the exit point
    expect(s).toContain('ID_STPEXIT,"stp2"');
    expect(s).toContain('ID_STPOPEX,c_work,');
    // ID_SEPCUT must be emitted with the correct value
    expect(s).toContain('ID_SEPCUT,"2.0"');
  });

  it('non-collar with sepCut > 0 uses single-stp scheme — corpus: 1224876.SBL (sepcut=1.0), 24302601.SBL (sepcut=2.0)', () => {
    // Corpus ground truth: 17+ non-collar files with non-zero sepcut, all use single ID_STP (no stp2).
    // Controller error 442 does NOT fire for non-collar single-stp with sepcut.
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die', sepCut: 1.0 },
    }]);
    expect(s).toContain('ID_SEPCUT,"1.0"');
    expect(s).toContain('ID_STP,"stp1"');
    expect(s).toContain('ID_STPMODE,c_work,');
    // NO exit point — corpus does not have one for non-collar
    expect(s).not.toContain('ID_STPEXIT');
    expect(s).not.toContain('stp2');
  });
});

// ── T-ENTRYMODE-ORDER: ENTRYMODE must come AFTER ID_THREAD for non-pocket cycles (FIX 2) ──
// Corpus verified: all three non-pocket types share the same block order:
//   ID_PUNCH → ID_WORKCOND → [blank] → JE_CreateQuality → ID_QUALITY → ID_THREAD → [blank]
//   → ID_ENTRYMODE → …
// Pocket is unchanged: ENTRYMODE is emitted BEFORE the quality block.
describe('ENTRYMODE ordering — cycle-dependent (FIX 2, corpus-verified)', () => {
  it('OPEN CONTOUR: ENTRYMODE appears AFTER ID_THREAD (corpus: 226805.SBL)', () => {
    const s = emitSbl(piece, [job1]);
    const lines = s.split('\r\n');
    const thread    = lines.findIndex(l => l.includes('WORK') && l.includes('ID_THREAD'));
    const entrymode = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    expect(thread).toBeGreaterThanOrEqual(0);
    expect(entrymode).toBeGreaterThan(thread);
  });

  it('NON-COLLAR: ENTRYMODE appears AFTER ID_THREAD (corpus: STEUN.SBL, 24302601.SBL)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    const lines = s.split('\r\n');
    const thread    = lines.findIndex(l => l.includes('WORK') && l.includes('ID_THREAD'));
    const entrymode = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    expect(thread).toBeGreaterThanOrEqual(0);
    expect(entrymode).toBeGreaterThan(thread);
  });

  it('POCKET ROUGH: ENTRYMODE appears BEFORE JE_CreateQuality (corpus: 237239.SBL Sub1)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 1, passOf: 2,
    }]);
    const lines = s.split('\r\n');
    const entrymode = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    const quality   = lines.findIndex(l => l.includes('JE_CreateQuality'));
    expect(entrymode).toBeGreaterThanOrEqual(0);
    expect(quality).toBeGreaterThan(entrymode);
  });

  it('POCKET FINISH: ENTRYMODE appears BEFORE JE_CreateQuality (corpus: 237239.SBL Sub2)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      passIndex: 2, passOf: 2,
    }]);
    const lines = s.split('\r\n');
    const entrymode = lines.findIndex(l => l.includes('ID_ENTRYMODE'));
    const quality   = lines.findIndex(l => l.includes('JE_CreateQuality'));
    expect(entrymode).toBeGreaterThanOrEqual(0);
    expect(quality).toBeGreaterThan(entrymode);
  });

  it('OPEN CONTOUR: EXITMODE also appears AFTER ID_THREAD (corpus: 226805.SBL has EXITMODE after ENTRYMODE)', () => {
    const s = emitSbl(piece, [job1]);
    const lines = s.split('\r\n');
    const thread    = lines.findIndex(l => l.includes('WORK') && l.includes('ID_THREAD'));
    const exitmode  = lines.findIndex(l => l.includes('ID_EXITMODE'));
    expect(thread).toBeGreaterThanOrEqual(0);
    expect(exitmode).toBeGreaterThan(thread);
  });

  it('NON-COLLAR: no EXITMODE emitted (single-stp, corpus: STEUN.SBL, 24302601.SBL)', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' },
    }]);
    // Non-collar has no exit mode — uses single stp scheme
    expect(s).not.toContain('ID_EXITMODE');
  });
});

// ── T-STP-COORDS: startpoint POSX/POSY use minimal-decimal format (FIX 3) ─────
// Corpus: "0" (24302601:58-59), "0.5","8.0" (226805), "0","-14.0" (STRIP).
// Never toFixed(3) for startpoint coordinates.
describe('Startpoint POSX/POSY minimal-decimal format (FIX 3)', () => {
  it('open-contour: whole-number coord → minimal decimal ("−3" → "−3.0")', () => {
    const s = emitSbl(piece, [job1]); // startPoint: { x: -3, y: -6.485 }
    expect(s).toContain('stp1",ID_POSX,"-3.0"');
    expect(s).not.toContain('stp1",ID_POSX,"-3.000"');
  });

  it('open-contour: fractional coord keeps all significant decimals ("−6.485" → "−6.485")', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('stp1",ID_POSY,"-6.485"');
  });

  it('non-collar: zero coord → "0" not "0.000" or "0.0" (corpus: 24302601 stp1 POSX "0")', () => {
    const nc: SblJob = { ...job1, cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' }, startPoint: { x: 0, y: 0 } };
    const s = emitSbl(piece, [nc]);
    expect(s).toContain('stp1",ID_POSX,"0"');
    expect(s).not.toContain('stp1",ID_POSX,"0.000"');
    expect(s).not.toContain('stp1",ID_POSX,"0.0"');
  });

  it('non-collar: non-zero coord → minimal decimal (165 → "165.0")', () => {
    const nc: SblJob = { ...job1, cut: { ...job1.cut, cutType: 'non_collar_contour', comp: 'die' }, startPoint: { x: 165, y: -35 } };
    const s = emitSbl(piece, [nc]);
    expect(s).toContain('stp1",ID_POSX,"165.0"');
    expect(s).toContain('stp1",ID_POSY,"-35.0"');
  });

  it('open-contour exit stp2: also minimal-decimal format', () => {
    const s = emitSbl(piece, [job1]); // same start/exit point in v1
    expect(s).toContain('stp2",ID_POSX,"-3.0"');
    expect(s).not.toContain('stp2",ID_POSX,"-3.000"');
  });
});

// ── Model B regression pins ────────────────────────────────────────────────────
// Corpus evidence (2026-06-10): 215517.SBL (ONE WORK, Ra 0.04, REVCUT T, sepcut 0.5)
// + JOBRWIN4.JOB (TWO S-records: Main tech 245 + Trim1 tech 155).
// Pass count comes from the tech record written by JE_GenerateCuts ASAGIE, not
// from the number of WORKs in the SBL.  Census of 47 corpus SBLs: ZERO
// standard-cycle (non-pocket) jobs with duplicate WORKs over the same geometry.
//
// These tests verify that the emitter layer (emitSbl) correctly handles
// passIndex/passOf from the caller.  Model B is enforced at buildFiles level:
// standard cycles pass passIndex=1/passOf=1; pocketing passes passIndex=1..2/passOf=2.

describe('Model B regression: SblJob passIndex=1/passOf=1 for standard cycles', () => {
  it('closed_contour with stored passes=3: single SblJob (passIndex=1/passOf=1) emits exactly ONE Sub', () => {
    // buildFiles passes ONE SblJob for standard cycles regardless of t.cut.passes.
    // The emitter receives passIndex=1, passOf=1 — confirming a single WORK.
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'closed_contour', comp: 'die', passes: 3 },
      ccw: true,
      passIndex: 1,
      passOf: 1,
    }]);
    // Only one Sub emitted — no Sub2
    expect(s).toContain('sub Sub1');
    expect(s).not.toContain('sub Sub2');
    // No pocket SORTOF (standard cycle)
    expect(s).not.toContain('ID_SORTOF');
    // CLOSED CONTOUR cycle label
    expect(s).toContain('CLOSED CONTOUR cycle');
  });

  it('open_contour with stored passes=4: single SblJob emits ONE Sub with no SORTOF', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, cutType: 'open_contour', comp: 'left', passes: 4 },
      passIndex: 1,
      passOf: 1,
    }]);
    expect(s).toContain('sub Sub1');
    expect(s).not.toContain('sub Sub2');
    expect(s).not.toContain('ID_SORTOF');
  });

  it('pocketing always emits exactly TWO SblJobs (rough + finish pair) — corpus-verified', () => {
    // buildFiles always calls emitSbl with 2 jobs for pocketing:
    //   job1: passIndex=1, passOf=2 → c_pocketing1 (rough)
    //   job2: passIndex=2, passOf=2 → c_pocketing2 (finish)
    // This is the only pocket pattern in the 47-file corpus.
    const rough: SblJob = {
      workName: 'POCKET1',
      cut: { ...job1.cut, cutType: 'pocketing', comp: 'die' },
      startPoint: { x: 0, y: 0 }, ccw: true,
      passIndex: 1, passOf: 2,
    };
    const finish: SblJob = { ...rough, workName: 'POCKET2', passIndex: 2 };
    const s = emitSbl(piece, [rough, finish]);
    expect(s).toContain('sub Sub1');
    expect(s).toContain('sub Sub2');
    expect(s).not.toContain('sub Sub3');
    expect(s).toContain('ID_SORTOF,c_pocketing1,');
    expect(s).toContain('ID_SORTOF,c_pocketing2,');
  });
});
