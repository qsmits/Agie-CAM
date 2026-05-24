import { describe, it, expect } from 'vitest';
import { emitSbl } from '../src/sbl/emit';
import type { PieceSetup, SblJob } from '../src/sbl/types';

const piece: PieceSetup = {
  partName: 'TEST',
  height: 20,
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
};

const job1: SblJob = {
  workName: 'TEST1',
  cut: { cutType: 'open_contour', punch: 'left', pierceDiameter: 2.3 },
  startPoint: { x: -3, y: -6.485 },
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

  it('emits a Sub per toolpath with WORK + start point', () => {
    const job2: SblJob = {
      workName: 'TEST2',
      cut: { cutType: 'pocketing', punch: 'right', pierceDiameter: 1.0 },
      startPoint: { x: 5, y: 10 },
    };
    const s = emitSbl(piece, [job1, job2]);
    expect(s).toContain('sub Sub1');
    expect(s).toContain('sub Sub2');
    expect(s).toContain(`JE_Create(WORK,je_piece,"TEST","TEST1")`);
    expect(s).toContain(`JE_Create(WORK,je_piece,"TEST","TEST2")`);
    expect(s).toContain(`ID_GEOMETRY,"AGIE.USING_TEST1.ISO"`);
    expect(s).toContain(`ID_GEOMETRY,"AGIE.USING_TEST2.ISO"`);
  });

  it('maps punch correctly: open → c_open, left → c_left, right → c_right', () => {
    const sOpen = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, punch: 'open' } }]);
    expect(sOpen).toContain('ID_PUNCH,c_open');
    const sLeft = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, punch: 'left' } }]);
    expect(sLeft).toContain('ID_PUNCH,c_left');
    const sRight = emitSbl(piece, [{ ...job1, cut: { ...job1.cut, punch: 'right' } }]);
    expect(sRight).toContain('ID_PUNCH,c_right');
  });

  it('emits start point with chain start coordinates and pierce diameter', () => {
    const s = emitSbl(piece, [job1]);
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_POSX,"-3.000"`);
    expect(s).toContain(`STARTPOINT,SETATTR,je_piece,"TEST","TEST1","stp1",ID_POSY,"-6.485"`);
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
});
