import { paramsToString, ENTRY_MODE_SBL, type PieceSetup, type SblJob } from './types';
import {
  AGIE_DEFAULT_PIECE_STRATEGY,
  AGIE_DEFAULT_STARTPOINT_PLANE,
} from './machine-defaults';

/**
 * Emit a JEScript .SBL file for an Agie Easycut / AgieVision job.
 *
 * Structure:
 *   '$Include "jescript.sbh"
 *   sub SetOrigin   ... piece-level attributes ...   end sub
 *   sub Sub1        ... WORK creation + start point per toolpath ...   end sub
 *   sub Sub2        ...   end sub
 *   sub main        ... JE_Initiate, call subs, JE_ClosePiece ... end sub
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
  pieceAttr(lines, 'ID_HEIGHT', piece.height);
  pieceAttr(lines, 'ID_NOMEOBJ', piece.partName);
  pieceAttr(lines, 'ID_MATERIAL', piece.material);
  pieceAttr(lines, 'ID_THREAD', piece.thread);
  pieceAttr(lines, 'ID_POSX', piece.posX);
  pieceAttr(lines, 'ID_POSY', piece.posY);
  pieceAttr(lines, 'ID_POSZ', '0');
  pieceAttr(lines, 'ID_ROTATION', '0');
  pieceAttr(lines, 'ID_DIML', '0');
  pieceAttr(lines, 'ID_DIMB', '0');
  pieceAttr(lines, 'ID_POSPOSX', '0');
  pieceAttr(lines, 'ID_POSPOSY', '0');
  pieceAttr(lines, 'ID_POSPOSZ', '0');
  pieceAttr(lines, 'ID_VALSECP', piece.safeZ);
  pieceAttr(lines, 'ID_VALRETP', piece.retractZ);
  lines.push('');
  lines.push('   ok=JE_GenerateAttrib(c_tecauto,c_tecauto_t)');
  lines.push('   ok=JE_GenerateAttrib(c_tecassign,c_tecass_fi)');
  lines.push('   ok=JE_GenerateAttrib(c_tecalert,c_tecalert_sea)');
  lines.push('');
  lines.push('end sub');
  lines.push('');

  jobs.forEach((job, i) => {
    emitJobSub(lines, piece, job, i + 1);
  });

  emitMainSub(lines, jobs.length);

  return lines.join('\n');
}

function q(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function pieceAttr(lines: string[], key: string, value: string | number): void {
  lines.push(`   ok=JE_AttribObject(PIECE,SETATTR,je_piece,NULL,NULL,NULL,${key},${q(value)},je_dim)`);
}

/** Map comp value (+ traversal direction for intent-based values) to the SBL
 *  constant.  Explicit 'left' / 'right' pass through verbatim. */
export function resolveCompSide(
  comp: 'punch' | 'die' | 'left' | 'right' | 'none',
  ccw?: boolean,
): 'c_left' | 'c_right' | 'c_open' {
  if (comp === 'none') return 'c_open';
  if (comp === 'left') return 'c_left';
  if (comp === 'right') return 'c_right';
  // Intent-based: derive side from traversal direction.
  // CCW (interior on left of travel):  punch -> wire outside -> c_right; die -> c_left.
  // CW  (interior on right of travel): punch -> wire outside -> c_left;  die -> c_right.
  // Open chains (ccw undefined): default to the CCW interpretation; operator
  // can flip in CAD by reversing chain direction (R key) if it's wrong.
  const isCCW = ccw !== false;
  if (comp === 'punch') return isCCW ? 'c_right' : 'c_left';
  return isCCW ? 'c_left' : 'c_right';   // die
}

/** SBL cycle label + ID_PUNCH value + optional ID_SORTOF for a given cut type
 *  and pass position.  For 'non_collar_contour' the wire side is fixed by
 *  convention (c_punch), not derived from traversal direction.  For pockets,
 *  SORTOF distinguishes single-pass (c_pocketing), rough first pass of
 *  multi-pass (c_pocketing1), and finish/skim later passes (c_pocketing2). */
function cycleConfig(
  cutType: 'open_contour' | 'pocketing' | 'non_collar_contour',
  comp: 'punch' | 'die' | 'left' | 'right' | 'none',
  ccw?: boolean,
  passIndex: number = 1,
  passOf: number = 1,
): { label: string; punch: string; sortOf?: string } {
  if (cutType === 'pocketing') {
    const punch = resolveCompSide(comp, ccw);
    if (passOf <= 1) return { label: 'POCKET', punch, sortOf: 'c_pocketing' };
    if (passIndex <= 1) return { label: 'POCKET Rough', punch, sortOf: 'c_pocketing1' };
    return { label: 'POCKET Finish', punch, sortOf: 'c_pocketing2' };
  }
  if (cutType === 'non_collar_contour') {
    return { label: 'NON-COLLAR CONTOUR', punch: 'c_punch' };
  }
  return { label: 'OPEN CONTOUR', punch: resolveCompSide(comp, ccw) };
}

function emitJobSub(lines: string[], piece: PieceSetup, job: SblJob, subNum: number): void {
  const group = piece.partName;
  const work = job.workName;
  const { label, punch, sortOf } = cycleConfig(
    job.cut.cutType, job.cut.comp, job.ccw, job.passIndex ?? 1, job.passOf ?? 1,
  );
  const quality = job.cut.quality;

  lines.push(`sub Sub${subNum}`);
  lines.push('');
  lines.push(`'---- ${label} cycle ----`);
  lines.push('');

  if (subNum === 1) {
    lines.push(`   ok=JE_Create(GROUP,je_piece,${q(group)},NULL)`);
    lines.push('');
  }
  lines.push(`   ok=JE_Create(WORK,je_piece,${q(group)},${q(work)})`);
  workAttr(lines, group, work, 'ID_GEOMETRY', `AGIE.USING_${work}.ISO`);
  if (sortOf) workAttr(lines, group, work, 'ID_SORTOF', sortOf, true);
  workAttr(lines, group, work, 'ID_PUNCH', punch, /* literalValue */ true);
  workAttr(lines, group, work, 'ID_WORKCOND', '1');
  lines.push('');
  lines.push(`   ok=JE_CreateQuality(je_piece,${q(quality.name)},${q(paramsToString(quality.params))},je_q1)`);
  workAttr(lines, group, work, 'ID_QUALITY', 'je_q1', true);
  workAttr(lines, group, work, 'ID_THREAD', piece.thread);
  workAttr(lines, group, work, 'ID_ENTRYMODE', ENTRY_MODE_SBL[job.cut.entry.mode], true);
  workAttr(lines, group, work, 'ID_EXITMODE', ENTRY_MODE_SBL[job.cut.exit.mode], true);
  workAttr(lines, group, work, 'ID_HEIGHT', piece.height);
  workAttr(lines, group, work, 'ID_POSX', '0');
  workAttr(lines, group, work, 'ID_POSY', '0');
  workAttr(lines, group, work, 'ID_SEPCUT', String(job.cut.sepCut));
  workAttr(lines, group, work, 'ID_REVCUT', 'T');
  workAttr(lines, group, work, 'ID_COMMPOINTENTRY', job.cut.entry.leadLength);
  workAttr(lines, group, work, 'ID_COMMPOINTEXIT', job.cut.exit.leadLength);
  workAttr(lines, group, work, 'ID_PRIORITY', String(subNum * 10));
  // Corpus-universal attributes: present in nearly every sample SBL the
  // previous owner ran successfully on this controller.  Hidden defaults
  // for now (not exposed in the UI) — the values below match the dominant
  // settings in reference/iso_corpus/*.SBL.
  workAttr(lines, group, work, 'ID_RADIUSMINLA', 'T');
  workAttr(lines, group, work, 'ID_I_TYPE', 'c_radius_rm', true);
  workAttr(lines, group, work, 'ID_E_TYPE', 'c_radius_rm', true);
  lines.push('');

  // Entry start point.
  lines.push(`   ok=JE_CreateStartPoint(WORK,${q('stp1')},je_piece,${q(group)},${q(work)})`);
  startAttr(lines, group, work, 'stp1', 'ID_POSX', job.startPoint.x.toFixed(3));
  startAttr(lines, group, work, 'stp1', 'ID_POSY', job.startPoint.y.toFixed(3));
  workAttr(lines, group, work, 'ID_STPENTRY', 'stp1');
  workAttr(lines, group, work, 'ID_STPOPEN', 'c_work', true);
  startAttr(lines, group, work, 'stp1', 'ID_STP_PL', AGIE_DEFAULT_STARTPOINT_PLANE);
  startAttr(lines, group, work, 'stp1', 'ID_DIAMETER', String(job.cut.pierceDiameter));

  // Exit start point (same coordinates by default in v1: one drilled hole).
  lines.push(`   ok=JE_CreateStartPoint(WORK,${q('stp2')},je_piece,${q(group)},${q(work)})`);
  workAttr(lines, group, work, 'ID_STPEXIT', 'stp2');
  workAttr(lines, group, work, 'ID_STPOPEX', 'c_work', true);
  startAttr(lines, group, work, 'stp2', 'ID_POSX', job.startPoint.x.toFixed(3));
  startAttr(lines, group, work, 'stp2', 'ID_POSY', job.startPoint.y.toFixed(3));

  lines.push('');
  lines.push(`   ok=JE_GenerateCuts(WORK,je_piece,${q(group)},${q(work)},ASDELETE,NULL)`);
  lines.push(`   ok=JE_GenerateCuts(WORK,je_piece,${q(group)},${q(work)},ASAGIE,NULL)`);
  lines.push('end sub');
  lines.push('');
}

function workAttr(
  lines: string[], group: string, work: string, key: string,
  value: string | number, literalValue = false,
): void {
  // value is either a literal (constant like c_open, je_q1) or a string/number.
  const v = literalValue ? value : q(value);
  lines.push(`   ok=JE_AttribObject(WORK,SETATTR,je_piece,${q(group)},${q(work)},NULL,${key},${v},je_dim)`);
}

function startAttr(
  lines: string[], group: string, work: string, stp: string, key: string, value: string | number,
): void {
  lines.push(`   ok=JE_AttribObject(STARTPOINT,SETATTR,je_piece,${q(group)},${q(work)},${q(stp)},${key},${q(value)},je_dim)`);
}

function emitMainSub(lines: string[], jobCount: number): void {
  lines.push('sub main');
  lines.push(' ok=JE_Initiate');
  lines.push(' if (ok=0) then');
  lines.push('');
  lines.push('   SetOrigin');
  for (let i = 1; i <= jobCount; i++) {
    lines.push(`   Sub${i}`);
  }
  lines.push('');
  lines.push(`   ok=JE_AttribObject(PIECE,SETATTR,je_piece,je_grp,NULL,NULL,ID_STATEGY,${q(AGIE_DEFAULT_PIECE_STRATEGY)},je_dim)`);
  lines.push('   ok=JE_ClosePiece(je_piece)');
  lines.push(' else');
  lines.push('   stop');
  lines.push(' end if');
  lines.push('end sub');
}
