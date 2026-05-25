import { paramsToString, type PieceSetup, type SblJob } from './types';

/**
 * Emit a JEScript .SBL file for an Agie Easycut / AgieVision job.
 *
 * Structure:
 *   '$Include "jescript.sbh"
 *   sub SetOrigin   ... piece-level attributes ...   end sub
 *   sub Sub1        ... WORK creation + start point per toolpath ...   end sub
 *   sub Sub2        ...   end sub
 *
 * The geometry file referenced from each WORK uses the convention
 * "AGIE.USING_<workName>.ISO" (matches the samples from the OS/2 dump).
 */
export function emitSbl(piece: PieceSetup, jobs: SblJob[]): string {
  const lines: string[] = [];
  lines.push(`'$Include "jescript.sbh"`);
  lines.push('');
  lines.push('');
  lines.push('sub SetOrigin');
  lines.push('');
  pieceAttr(lines, 'ID_HEIGHT', String(piece.height));
  pieceAttr(lines, 'ID_NOMEOBJ', piece.partName);
  pieceAttr(lines, 'ID_MATERIAL', piece.material);
  pieceAttr(lines, 'ID_THREAD', piece.thread);
  pieceAttr(lines, 'ID_POSX', String(piece.posX));
  pieceAttr(lines, 'ID_POSY', String(piece.posY));
  pieceAttr(lines, 'ID_POSZ', '0');
  pieceAttr(lines, 'ID_ROTATION', '0');
  pieceAttr(lines, 'ID_DIML', '0');
  pieceAttr(lines, 'ID_DIMB', '0');
  pieceAttr(lines, 'ID_POSPOSX', '0');
  pieceAttr(lines, 'ID_POSPOSY', '0');
  pieceAttr(lines, 'ID_POSPOSZ', '0');
  pieceAttr(lines, 'ID_VALSECP', String(piece.safeZ));
  pieceAttr(lines, 'ID_VALRETP', String(piece.retractZ));
  lines.push('');
  lines.push('end sub');
  lines.push('');

  jobs.forEach((job, i) => {
    emitJobSub(lines, piece, job, i + 1);
  });

  return lines.join('\n');
}

function pieceAttr(lines: string[], key: string, value: string): void {
  lines.push(`   ok=JE_AttribObject(PIECE,SETATTR,je_piece,NULL,NULL,NULL,${key},"${value}",je_dim)`);
}

/** Map operator intent (punch/die/none) + traversal direction → SBL constant. */
export function resolveCompSide(comp: 'punch' | 'die' | 'none', ccw?: boolean): 'c_left' | 'c_right' | 'c_open' {
  if (comp === 'none') return 'c_open';
  // CCW (interior on left of travel):  punch → wire outside → c_right; die → c_left.
  // CW  (interior on right of travel): punch → wire outside → c_left;  die → c_right.
  // Open chains (ccw undefined): default to the CCW interpretation; operator
  // can flip in CAD by reversing chain direction (R key) if it's wrong.
  const isCCW = ccw !== false;
  if (comp === 'punch') return isCCW ? 'c_right' : 'c_left';
  return isCCW ? 'c_left' : 'c_right';   // die
}

function emitJobSub(lines: string[], piece: PieceSetup, job: SblJob, subNum: number): void {
  const group = piece.partName;
  const work = job.workName;
  const label = job.cut.cutType === 'pocketing' ? 'POCKET' : 'OPEN CONTOUR';
  const punch = resolveCompSide(job.cut.comp, job.ccw);
  const quality = job.cut.quality;

  lines.push(`sub Sub${subNum}`);
  lines.push('');
  lines.push(`'---- ${label} cycle ----`);
  lines.push('');

  if (subNum === 1) {
    lines.push(`   ok=JE_Create(GROUP,je_piece,"${group}",NULL)`);
    lines.push('');
  }
  lines.push(`   ok=JE_Create(WORK,je_piece,"${group}","${work}")`);
  workAttr(lines, group, work, 'ID_GEOMETRY', `"AGIE.USING_${work}.ISO"`);
  workAttr(lines, group, work, 'ID_PUNCH', punch, /* literalValue */ true);
  workAttr(lines, group, work, 'ID_WORKCOND', `"1"`);
  lines.push('');
  lines.push(`   ok=JE_CreateQuality(je_piece,"${quality.name}","${paramsToString(quality.params)}",je_q1)`);
  workAttr(lines, group, work, 'ID_QUALITY', 'je_q1', true);
  workAttr(lines, group, work, 'ID_THREAD', `"${piece.thread}"`);
  workAttr(lines, group, work, 'ID_ENTRYMODE', 'c_entlib', true);
  workAttr(lines, group, work, 'ID_EXITMODE', 'c_entlib', true);
  workAttr(lines, group, work, 'ID_HEIGHT', `"${piece.height}"`);
  workAttr(lines, group, work, 'ID_POSX', `"0"`);
  workAttr(lines, group, work, 'ID_POSY', `"0"`);
  workAttr(lines, group, work, 'ID_SEPCUT', `"0"`);
  workAttr(lines, group, work, 'ID_REVCUT', `"T"`);
  workAttr(lines, group, work, 'ID_COMMPOINTENTRY', `"0"`);
  workAttr(lines, group, work, 'ID_COMMPOINTEXIT', `"0"`);
  workAttr(lines, group, work, 'ID_PRIORITY', `"${subNum * 10}"`);
  lines.push('');

  // Entry start point
  lines.push(`   ok=JE_CreateStartPoint(WORK,"stp1",je_piece,"${group}","${work}")`);
  startAttr(lines, group, work, 'stp1', 'ID_POSX', job.startPoint.x.toFixed(3));
  startAttr(lines, group, work, 'stp1', 'ID_POSY', job.startPoint.y.toFixed(3));
  workAttr(lines, group, work, 'ID_STPENTRY', `"stp1"`);
  workAttr(lines, group, work, 'ID_STPOPEN', 'c_work', true);
  startAttr(lines, group, work, 'stp1', 'ID_DIAMETER', String(job.cut.pierceDiameter));

  // Exit start point (same coordinates by default in v1 — single pierce hole)
  lines.push(`   ok=JE_CreateStartPoint(WORK,"stp2",je_piece,"${group}","${work}")`);
  workAttr(lines, group, work, 'ID_STPEXIT', `"stp2"`);
  workAttr(lines, group, work, 'ID_STPOPEX', 'c_work', true);
  startAttr(lines, group, work, 'stp2', 'ID_POSX', job.startPoint.x.toFixed(3));
  startAttr(lines, group, work, 'stp2', 'ID_POSY', job.startPoint.y.toFixed(3));

  lines.push('');
  lines.push(`   ok=JE_GenerateCuts(WORK,je_piece,"${group}","${work}",ASDELETE,NULL)`);
  lines.push(`   ok=JE_GenerateCuts(WORK,je_piece,"${group}","${work}",ASAGIE,NULL)`);
  lines.push('end sub');
  lines.push('');
}

function workAttr(
  lines: string[], group: string, work: string, key: string,
  value: string, literalValue = false,
): void {
  // value is either a literal (constant like c_open, je_q1) or a pre-quoted string ("text")
  const v = literalValue ? value : value;
  lines.push(`   ok=JE_AttribObject(WORK,SETATTR,je_piece,"${group}","${work}",NULL,${key},${v},je_dim)`);
}

function startAttr(
  lines: string[], group: string, work: string, stp: string, key: string, value: string,
): void {
  lines.push(`   ok=JE_AttribObject(STARTPOINT,SETATTR,je_piece,"${group}","${work}","${stp}",${key},"${value}",je_dim)`);
}
