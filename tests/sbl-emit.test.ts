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

describe('emitSbl', () => {
  it('starts with the jescript include line', () => {
    const s = emitSbl(piece, [job1]);
    expect(s.split('\n')[0]).toBe(`'$Include "jescript.sbh"`);
  });

  it('emits a SetOrigin sub with piece-level attributes', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain('sub SetOrigin');
    expect(s).toContain('ID_HEIGHT,"20"');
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
    expect(resolveCompSide('none', true)).toBe('c_open');
    expect(resolveCompSide('none', false)).toBe('c_open');
    expect(resolveCompSide('punch', true)).toBe('c_right');   // CCW + punch
    expect(resolveCompSide('die',   true)).toBe('c_left');    // CCW + die
    expect(resolveCompSide('punch', false)).toBe('c_left');   // CW + punch
    expect(resolveCompSide('die',   false)).toBe('c_right');  // CW + die
    expect(resolveCompSide('punch')).toBe('c_right');         // undefined → CCW default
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
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_POSX,"-3.000"`);
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_POSY,"-6.485"`);
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_STP_PL,"4"`);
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
    const s = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, cutType: 'pocketing' } }]);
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
      ...job1, cut: { ...job1.cut, cutType: 'pocketing' },
      passIndex: 1, passOf: 1,
    }]);
    expect(single).toContain('ID_SORTOF,c_pocketing,');
    expect(single).not.toContain('c_pocketing1');

    const open = emitSbl(piece, [job1]);  // open_contour
    expect(open).not.toContain('ID_SORTOF');
  });

  it('multi-pass pockets emit c_pocketing1 (rough) and c_pocketing2 (finish)', () => {
    const rough: SblJob = {
      workName: 'TEST1', cut: { ...job1.cut, cutType: 'pocketing' },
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

  it('emits ID_COMMPOINTENTRY / ID_COMMPOINTEXIT from leadLength', () => {
    const s = emitSbl(piece, [{
      ...job1,
      cut: { ...job1.cut, entry: { mode: 'perpendicular', leadLength: 2.5 }, exit: { mode: 'perpendicular', leadLength: 1.0 } },
    }]);
    expect(s).toContain('ID_COMMPOINTENTRY,"2.5"');
    expect(s).toContain('ID_COMMPOINTEXIT,"1"');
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

  it('emits ID_SEPCUT with the toolpath value', () => {
    const s = emitSbl(piece, [{
      ...job1, cut: { ...job1.cut, sepCut: 1.5 },
    }]);
    expect(s).toContain('ID_SEPCUT,"1.5"');
  });

  it('escapes quotes inside SBL strings', () => {
    const s = emitSbl({ ...piece, partName: 'TE"ST' }, [job1]);
    expect(s).toContain('ID_NOMEOBJ,"TE""ST"');
    expect(s).toContain('JE_Create(GROUP,je_piece,"TE""ST",NULL)');
  });
});

describe('paramsToString', () => {
  it('emits the known preset wire formats exactly', () => {
    expect(paramsToString(QUALITY_PRESETS.QN1)).toBe('0.04,1.50,1.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS.Contour)).toBe('0.04,1.50,1.00,F,F,F');
    expect(paramsToString(QUALITY_PRESETS.Ra07)).toBe('0.70,12.50,5.00,F,F,F');
  });
});

describe('stringToParams', () => {
  it('round-trips each known preset', () => {
    for (const name of ['QN1', 'Contour', 'Ra07'] as const) {
      const p = QUALITY_PRESETS[name];
      expect(stringToParams(paramsToString(p))).toEqual(p);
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
