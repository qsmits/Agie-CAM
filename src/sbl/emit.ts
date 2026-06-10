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
 *
 * Line-ending rules (verified against all 47 corpus SBLs):
 *   - Every line is CRLF terminated.
 *   - "Blank" separator lines are " \r\n" (a single space), matching the
 *     exact byte pattern observed in every corpus SBL including RND16H7.SBL.
 */

/** CRLF line separator — every real corpus SBL uses Windows line endings. */
const CRLF = '\r\n';

/**
 * A blank separator line content — corpus files use a single space (not empty
 * string).  Each entry in the lines[] array is joined with CRLF, so we push
 * just ' ' (one space) and the join adds the CRLF terminator.
 */
const BLANK = ' ';

/**
 * Guard that a numeric value is finite before rendering it into SBL.
 * Prevents NaN / Infinity / undefined from being silently emitted.
 */
function assertFinite(n: number, label: string): number {
  if (!Number.isFinite(n)) {
    throw new Error(`SBL emitter: non-finite value for ${label}: ${n}`);
  }
  return n;
}

/**
 * Format a number for ID_HEIGHT — always 3 decimal places, no exponential
 * notation.  Throws on non-finite input.
 *
 * This format is HEIGHT-ONLY.  Do NOT use it for POSX/POSY start-point coords —
 * those use fmtMinDecimal (corpus: "0", "7.0", "8.12", "-14.0", "0.5").
 *
 * Corpus height evidence: RND16H7.SBL "40.000", 24302601.SBL ID_HEIGHT "13.113".
 * (The value "13.113" that appears in 24302601.SBL is the piece HEIGHT, not a
 * start-point coordinate — the stp1 coords on lines 58-59 of that file are "0","0".)
 */
function fmtFixed3(n: number, label: string): string {
  assertFinite(n, label);
  return n.toFixed(3);
}

/**
 * Format a number for ID_DIAMETER / ID_SEPCUT — minimal decimal style:
 * always at least one decimal, trailing zeros trimmed, no exponential.
 *
 * Corpus: "8.0" (RND16H7.SBL), "1.0" / "2.0" (STEUN.SBL), "0.5", "40.0"
 * (226805.SBL, 226810.SBL), "5.0" (24302601.SBL), "50.0" / "25.0" (STEUN.SBL).
 *
 * Rules:
 *   - 0     → "0"      (corpus ID_SEPCUT,"0" in 226805.SBL, 237239.SBL)
 *   - 8     → "8.0"
 *   - 2.35  → "2.35"
 *   - 0.125 → "0.125"
 *   - never exponential notation
 */
function fmtMinDecimal(n: number, label: string): string {
  assertFinite(n, label);
  // Special case: 0 emits as "0" (corpus ID_SEPCUT,"0" in 226805.SBL, 237239.SBL)
  if (n === 0) return '0';
  // toFixed(3) then strip trailing zeros, but keep at least one decimal place.
  const s = n.toFixed(3).replace(/(\.\d*?)0+$/, '$1');
  // If the regex left a trailing dot (e.g. "8."), add a zero → "8.0"
  if (s.endsWith('.')) return s + '0';
  return s;
}

/**
 * Format safeZ / retractZ with one decimal place, matching corpus style.
 * Corpus: every SBL has ID_VALSECP "2.0", ID_VALRETP "30.0" (RND16H7.SBL etc.)
 */
function fmtOneDecimal(n: number, label: string): string {
  assertFinite(n, label);
  // toFixed(1) gives exactly one decimal, no exponential notation.
  return n.toFixed(1);
}

/**
 * Format a lead-in/out length for ID_COMMPOINTENTRY / ID_COMMPOINTEXIT.
 * Corpus patterns: "3.0", "0", "0.0" (226805.SBL, RND16H7.SBL, 237239.SBL).
 *
 * Rule: non-zero values always show one decimal; zero emits as "0".
 *   RND16H7.SBL: ID_COMMPOINTENTRY "3.0", ID_COMMPOINTEXIT "0"
 *   226805.SBL:  ID_COMMPOINTENTRY "3.0", ID_COMMPOINTEXIT "0"
 *   237239.SBL:  ID_COMMPOINTENTRY "0.0", ID_COMMPOINTEXIT "0.0"
 * We use: zero → "0", non-zero → toFixed(1) if no sub-decimal part, else natural.
 */
function fmtLeadLength(n: number, label: string): string {
  assertFinite(n, label);
  if (n === 0) return '0';
  // Format with enough decimals to show the value but use toFixed(1) minimum
  const s = String(n);
  if (!s.includes('.')) return n.toFixed(1);
  const m = s.match(/\.(\d+)$/);
  if (m && m[1].length < 2) return n.toFixed(1);
  return s;
}

export function emitSbl(piece: PieceSetup, jobs: SblJob[]): string {
  // Validate piece numerics up front
  assertFinite(piece.height, 'piece.height');
  assertFinite(piece.safeZ, 'piece.safeZ');
  assertFinite(piece.retractZ, 'piece.retractZ');

  const lines: string[] = [];
  lines.push(`'$Include "jescript.sbh"`);
  lines.push(BLANK);  // corpus: " \r\n" blank line (two blank lines after include)
  lines.push(BLANK);
  lines.push('sub SetOrigin');
  lines.push(BLANK);
  pieceAttr(lines, 'ID_HEIGHT', fmtFixed3(piece.height, 'piece.height'));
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
  pieceAttr(lines, 'ID_VALSECP', fmtOneDecimal(piece.safeZ, 'piece.safeZ'));
  pieceAttr(lines, 'ID_VALRETP', fmtOneDecimal(piece.retractZ, 'piece.retractZ'));
  lines.push(BLANK);
  lines.push('   ok=JE_GenerateAttrib(c_tecauto,c_tecauto_t)');
  lines.push('   ok=JE_GenerateAttrib(c_tecassign,c_tecass_fi)');
  lines.push('   ok=JE_GenerateAttrib(c_tecalert,c_tecalert_sea)');
  lines.push(BLANK);
  lines.push('end sub');
  lines.push(BLANK);

  // Quality counter: auto-number QN1, QN2, QN3 … globally across all Subs.
  // Corpus: every Sub gets a unique QN name — QN1 in Sub1, QN2 in Sub2, etc.
  // (226805.SBL, 237239.SBL, STEUN.SBL, 236654.SBL, 3232321.SBL)
  // Named qualities (Ra07, Daniel etc.) are emitted verbatim without renaming.
  let qnCounter = 0;

  // Start-point counter: globally incrementing across all Subs.
  // Corpus: 226805.SBL stp1/stp2 in Sub1, stp4/stp5 in Sub2 (skips ok);
  //         237239.SBL stp1/stp2 Sub1, stp3 Sub2;
  //         STEUN.SBL  stp1 Sub1, stp2 Sub2, stp3 Sub3, stp4 Sub4.
  // Monotonically increasing unique names — skips are fine per corpus.
  let stpCounter = 0;

  jobs.forEach((job, i) => {
    const qName = resolveQualityName(job.cut.quality.name, ++qnCounter);
    emitJobSub(lines, piece, job, i + 1, qName, stpCounter);
    // Advance stpCounter by the number of stps this sub creates.
    const { sortOf } = cycleConfig(
      job.cut.cutType, job.cut.comp, job.ccw, job.passIndex ?? 1, job.passOf ?? 1,
    );
    stpCounter += stpScheme(job.cut.cutType, sortOf) === 'entry_exit' ? 2 : 1;
  });

  emitMainSub(lines, jobs.length);

  return lines.join(CRLF) + CRLF;
}

/**
 * Resolve the quality name to emit.
 * If the user-supplied name is a QN-style name (QN<N>), replace with the
 * globally-sequenced counter name (QN1, QN2 … matching the corpus pattern).
 * Non-QN names (Ra07, Daniel, etc.) pass through unchanged.
 */
function resolveQualityName(name: string, counter: number): string {
  if (/^QN\d*$/i.test(name)) return `QN${counter}`;
  return name;
}

function q(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function pieceAttr(lines: string[], key: string, value: string | number): void {
  lines.push(`   ok=JE_AttribObject(PIECE,SETATTR,je_piece,NULL,NULL,NULL,${key},${q(value)},je_dim)`);
}

/**
 * Resolve the SBL wire-compensation constant from a semantic comp value
 * and traversal direction.
 *
 * SAFETY: 'none' is not supported.  JESCRIPT.SBH defines:
 *   c_open="T"   c_left="T"   c_die="T"   (all byte-identical!)
 * so emitting c_open would silently apply left/die-side compensation.
 * Throw clearly rather than emit a silently wrong value.
 *
 * Similarly, for intent-based values ('punch'/'die') the traversal direction
 * (ccw) must be known.  If it is undefined the emitter throws — picking the
 * wrong side on a closed contour is a machine-safety issue.  A later pipeline
 * stage guarantees ccw is always computed for closed chains; for open chains
 * use explicit 'left'/'right' instead of 'punch'/'die'.
 *
 * Explicit 'left' / 'right' pass through verbatim without needing ccw.
 *
 * CCW (interior on left of travel):  punch → wire outside → c_right; die → c_left.
 * CW  (interior on right of travel): punch → wire outside → c_left;  die → c_right.
 */
export function resolveCompSide(
  comp: 'punch' | 'die' | 'left' | 'right' | 'none',
  ccw?: boolean,
): 'c_left' | 'c_right' {
  if (comp === 'none') {
    throw new Error(
      "comp='none' cannot be emitted: JESCRIPT.SBH c_open==\"T\" is byte-identical to " +
      'c_left/c_die and would silently apply compensation. Use explicit left/right instead.',
    );
  }
  if (comp === 'left') return 'c_left';
  if (comp === 'right') return 'c_right';
  // Intent-based: require ccw to be known.
  if (ccw === undefined) {
    throw new Error(
      `resolveCompSide: ccw is undefined for comp='${comp}'. ` +
      'Cannot safely determine which side the wire goes on a closed contour. ' +
      'Ensure ccw is computed before calling the SBL emitter.',
    );
  }
  if (comp === 'punch') return ccw ? 'c_right' : 'c_left';
  return ccw ? 'c_left' : 'c_right'; // die
}

/**
 * SBL cycle label + ID_PUNCH value + optional ID_SORTOF per cycle type.
 *
 * For 'non_collar_contour' the wire side is c_punch (fixed by cycle type,
 * not from comp/direction).
 *
 * For 'closed_contour' the wire side is resolved via resolveCompSide (same
 * as open contour), supporting punch/die/left/right.  No ID_SORTOF emitted —
 * this is a plain standard cycle exactly like non-collar, but with selectable
 * comp.  Corpus: 24302601.SBL (c_die) and 1224876.SBL (c_punch).
 * NOTE: multi-pass closed_contour is supported by emitting the same label for
 * every pass (no SORTOF variants); this is UNVERIFIED-BY-CORPUS (no multi-pass
 * standard-closed example exists in the 47-file corpus).
 *
 * For pockets, SORTOF distinguishes:
 *   - single-pass (passOf<=1):   c_pocketing
 *   - rough first pass (1 of N): c_pocketing1
 *   - finish later pass:         c_pocketing2
 *
 * Corpus evidence:
 *   - 237239.SBL Sub1/Sub2, 206292.SBL Sub1/Sub2 — multi-pass pocket schema
 *   - 226805.SBL — open contour schema
 *   - RND16H7.SBL, 24302601.SBL, STEUN.SBL — non-collar schema
 *   - 24302601.SBL (c_die, sepcut 2.0), 1224876.SBL (c_punch, sepcut 1.0) — closed contour
 */
function cycleConfig(
  cutType: 'open_contour' | 'closed_contour' | 'pocketing' | 'non_collar_contour',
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
  if (cutType === 'closed_contour') {
    // Corpus: 24302601.SBL comment "NON-COLLAR CONTOUR cycle" — same SBL structure,
    // but with selectable ID_PUNCH via resolveCompSide.  No SORTOF emitted.
    return { label: 'CLOSED CONTOUR', punch: resolveCompSide(comp, ccw) };
  }
  return { label: 'OPEN CONTOUR', punch: resolveCompSide(comp, ccw) };
}

/**
 * Start-point attribute scheme per cycle type.
 *
 * Corpus-derived rules (verified across all 47 SBLs):
 *
 *   OPEN CONTOUR + pocket-ROUGH (c_pocketing / c_pocketing1):
 *     Creates stp1 (entry) + stp2 (exit).
 *     Uses ID_STPENTRY, ID_STPOPEN, ID_STPEXIT, ID_STPOPEX.
 *     Corpus: 226805.SBL (open contour), 237239.SBL Sub1 (pocket rough),
 *             206292.SBL Sub1, SBL979XW.SBL prglp1.
 *
 *   NON-COLLAR CONTOUR + pocket-FINISH (c_pocketing2):
 *     Creates a single stp using ID_STP + ID_STPMODE,c_work.
 *     No stp2 created.
 *     Corpus: RND16H7.SBL, 24302601.SBL, STEUN.SBL (non-collar);
 *             237239.SBL Sub2, 206292.SBL Sub2 (pocket finish).
 */
type StpScheme = 'entry_exit' | 'single';

function stpScheme(
  cutType: 'open_contour' | 'closed_contour' | 'pocketing' | 'non_collar_contour',
  sortOf?: string,
): StpScheme {
  if (cutType === 'non_collar_contour') return 'single';
  // Closed contour uses single-stp scheme (corpus: 24302601.SBL, 1224876.SBL —
  // both use ID_STP + ID_STPMODE,c_work with a single stp, no exit point,
  // even when sepcut > 0).
  if (cutType === 'closed_contour') return 'single';
  if (cutType === 'pocketing' && sortOf === 'c_pocketing2') return 'single';
  return 'entry_exit';
}

function emitJobSub(
  lines: string[],
  piece: PieceSetup,
  job: SblJob,
  subNum: number,
  qualityName: string,
  stpBase: number,
): void {
  // Validate per-job numerics
  assertFinite(job.startPoint.x, 'startPoint.x');
  assertFinite(job.startPoint.y, 'startPoint.y');
  assertFinite(job.cut.pierceDiameter, 'pierceDiameter');
  assertFinite(job.cut.sepCut, 'sepCut');
  assertFinite(job.cut.entry.leadLength, 'entry.leadLength');
  assertFinite(job.cut.exit.leadLength, 'exit.leadLength');

  const group = piece.partName;
  const work = job.workName;
  const { label, punch, sortOf } = cycleConfig(
    job.cut.cutType, job.cut.comp, job.ccw, job.passIndex ?? 1, job.passOf ?? 1,
  );

  const isPocket = job.cut.cutType === 'pocketing';
  const isNonCollar = job.cut.cutType === 'non_collar_contour';
  const isClosedContour = job.cut.cutType === 'closed_contour';
  // Both non-collar and closed-contour use the single-stp structure with
  // ID_ENTRY,"2".  Grouped here for emit logic.
  const isNonCollarLike = isNonCollar || isClosedContour;
  const isPocketFinish = isPocket && sortOf === 'c_pocketing2';
  const scheme = stpScheme(job.cut.cutType, sortOf);

  // Named stp indices (1-based, globally unique across all subs).
  // Each entry_exit sub uses two stp names; single subs use one.
  const stp1Num = stpBase + 1;
  const stp2Num = stpBase + 2; // only used for entry_exit scheme
  const stp1Name = `stp${stp1Num}`;
  const stp2Name = `stp${stp2Num}`;

  lines.push(`sub Sub${subNum}`);
  lines.push(BLANK);
  lines.push(`'---- ${label} cycle ----`);
  lines.push(BLANK);

  if (subNum === 1) {
    lines.push(`   ok=JE_Create(GROUP,je_piece,${q(group)},NULL)`);
    lines.push(BLANK);

    // GROUP-level ID_SORTOF: only for pockets (first sub), right after GROUP creation.
    // Corpus: 237239.SBL, 206292.SBL, SBL979XW.SBL — JE_AttribObject(GROUP,…ID_SORTOF,c_pocketing,…)
    if (isPocket) {
      lines.push(`   ok=JE_AttribObject(GROUP,SETATTR,je_piece,${q(group)},NULL,NULL,ID_SORTOF,c_pocketing,je_dim)`);
    }
  }

  lines.push(`   ok=JE_Create(WORK,je_piece,${q(group)},${q(work)})`);

  // WORK-level ID_SORTOF (for pockets only — c_pocketing1 or c_pocketing2)
  if (sortOf) workAttr(lines, group, work, 'ID_SORTOF', sortOf, true);

  workAttr(lines, group, work, 'ID_GEOMETRY', `AGIE.USING_${work}.ISO`);
  workAttr(lines, group, work, 'ID_PUNCH', punch, /* literalValue */ true);

  if (!isPocket) {
    // WORKCOND: present on non-pocket cycles (open, non-collar, closed-contour).
    //
    // Corpus variance — NO derivable rule found (four examples, all four cycle variants):
    //   Open contour:  226805.SBL → "1",  STEUN/0224888 open portion → "2"   (both exist)
    //   Non-collar:    STEUN.SBL  → "2",  0224888.SBL → "2"                  (both "2")
    //   Closed standard: 24302601.SBL → "1" (die),  1224876.SBL → "2" (punch)
    //
    // WORKCOND varies across the corpus independently of cycle type; it appears to be a
    // per-job operator or technology setting, not a cycle-derived value.  Our values below
    // are deterministic stand-ins pending machine observation:
    //   non-collar → "2" (majority of corpus non-collar files)
    //   open and closed_contour → "1" (matches die-side corpus exemplars)
    //
    // TODO: expose WORKCOND as a user-settable field once machine behavior is observed.
    const workcond = isNonCollar ? '2' : '1';
    workAttr(lines, group, work, 'ID_WORKCOND', workcond);
  }

  if (isPocket) {
    // Pocket: ENTRYMODE/EXITMODE are emitted BEFORE the quality block, then POSX/POSY.
    //
    // Corpus order (237239.SBL Sub1 lines 38-42, 206292.SBL Sub1 lines 38-42 — pocket rough;
    //               237239.SBL Sub2 lines 79-83, 206292.SBL Sub2 lines 79-83 — pocket finish):
    //   ID_PUNCH → ID_ENTRYMODE → ID_EXITMODE → ID_POSX → ID_POSY → [blank] → JE_CreateQuality
    //
    // Pocket rough emits both ENTRYMODE and EXITMODE; pocket finish only ENTRYMODE.
    workAttr(lines, group, work, 'ID_ENTRYMODE', ENTRY_MODE_SBL[job.cut.entry.mode], true);
    if (scheme === 'entry_exit') {
      workAttr(lines, group, work, 'ID_EXITMODE', ENTRY_MODE_SBL[job.cut.exit.mode], true);
    }
    // WORK-level ID_POSX/POSY right after ENTRYMODE/EXITMODE, before the blank/quality.
    // Corpus: 237239.SBL Sub1 lines 41-42, 237239.SBL Sub2 lines 82-83.
    workAttr(lines, group, work, 'ID_POSX', '0');
    workAttr(lines, group, work, 'ID_POSY', '0');
  }

  lines.push(BLANK);
  lines.push(`   ok=JE_CreateQuality(je_piece,${q(qualityName)},${q(paramsToString(job.cut.quality.params))},je_q1)`);
  workAttr(lines, group, work, 'ID_QUALITY', 'je_q1', true);
  workAttr(lines, group, work, 'ID_THREAD', piece.thread);

  if (!isPocket) {
    // Non-pocket (open, non-collar, closed-contour):
    // ENTRYMODE/EXITMODE come AFTER the quality block (QUALITY + THREAD).
    //
    // Corpus order — identical across all three non-pocket cycle types:
    //   226805.SBL (open):         WORKCOND → [blank] → Quality → QUALITY → THREAD → [blank]
    //                               → ENTRYMODE → EXITMODE → HEIGHT → …
    //   STEUN.SBL / 24302601.SBL (non-collar):
    //                               WORKCOND → [blank] → Quality → QUALITY → THREAD → [blank]
    //                               → ENTRYMODE → HEIGHT → …
    //   1224876.SBL (closed-contour, same body as non-collar):
    //                               WORKCOND → [blank] → Quality → QUALITY → THREAD → [blank]
    //                               → ENTRYMODE → HEIGHT → …
    lines.push(BLANK);
    workAttr(lines, group, work, 'ID_ENTRYMODE', ENTRY_MODE_SBL[job.cut.entry.mode], true);
    if (!isNonCollarLike) {
      // Open contour only — non-collar and closed-contour have no EXITMODE (single-stp).
      // Corpus: 226805.SBL emits ID_EXITMODE after ID_ENTRYMODE; non-collar/closed do not.
      workAttr(lines, group, work, 'ID_EXITMODE', ENTRY_MODE_SBL[job.cut.exit.mode], true);
    }
    workAttr(lines, group, work, 'ID_HEIGHT', fmtFixed3(piece.height, 'piece.height'));
    workAttr(lines, group, work, 'ID_POSX', '0');
    workAttr(lines, group, work, 'ID_POSY', '0');
    workAttr(lines, group, work, 'ID_SEPCUT', fmtMinDecimal(job.cut.sepCut, 'sepCut'));
    // ID_REVCUT: present on open contour and non-collar, NEVER on pockets.
    // Corpus: 237239.SBL & 206292.SBL (pockets) have NO ID_REVCUT;
    //         226805.SBL (open) and RND16H7.SBL (non-collar) both have ID_REVCUT,"T".
    workAttr(lines, group, work, 'ID_REVCUT', 'T');
    workAttr(lines, group, work, 'ID_COMMPOINTENTRY', fmtLeadLength(job.cut.entry.leadLength, 'entry.leadLength'));
    workAttr(lines, group, work, 'ID_COMMPOINTEXIT', fmtLeadLength(job.cut.exit.leadLength, 'exit.leadLength'));
    // ID_PRIORITY: always "10" across all corpus files (226805, 237239, 206292, STEUN, RND16H7)
    workAttr(lines, group, work, 'ID_PRIORITY', '10');
    workAttr(lines, group, work, 'ID_RADIUSMINLA', 'T');
    workAttr(lines, group, work, 'ID_I_TYPE', 'c_radius_rm', true);
    workAttr(lines, group, work, 'ID_E_TYPE', 'c_radius_rm', true);

    // ID_ENTRY,"2": NON-COLLAR and CLOSED-CONTOUR — corpus-verified for both.
    // Non-collar: 17/17 corpus non-collar files carry it (RND16H7.SBL, STEUN.SBL, …).
    // Closed-contour: 24302601.SBL line 55, 1224876.SBL line 53 — both carry ID_ENTRY,"2".
    // Open contour does NOT carry ID_ENTRY (226805.SBL, 226810.SBL).
    if (isNonCollarLike) {
      workAttr(lines, group, work, 'ID_ENTRY', '2');
    }

    lines.push(BLANK);
  }

  if (scheme === 'single') {
    if (isNonCollarLike) {
      // Non-collar and closed-contour single stp: POSX/POSY first, then ID_STP/STPMODE, then STP_PL, DIAMETER.
      // Corpus order (STEUN.SBL Sub1 lines 55-61, 24302601.SBL lines 57-63, 1224876.SBL lines 55-61):
      //   CreateStp → POSX(stp) → POSY(stp) → ID_STP(WORK) → ID_STPMODE(WORK)
      //   → ID_STP_PL(stp) → ID_DIAMETER(stp)
      // 1224876 (c_punch, sepcut 1.0) and 24302601 (c_die, sepcut 2.0) both follow this exact order.
      lines.push(`   ok=JE_CreateStartPoint(WORK,${q(stp1Name)},je_piece,${q(group)},${q(work)})`);
      // STARTPOINT POSX/POSY: minimal-decimal format matching corpus.
      // Corpus: 24302601.SBL lines 58-59 → "0","0"; 1224876.SBL → "0","0";
      //         STEUN.SBL Sub1 → "0","0"; STEUN.SBL Sub3 → "165.0","-35.0".
      // fmtMinDecimal(0) → "0" ✓; fmtMinDecimal(7) → "7.0" ✓; fmtMinDecimal(8.12) → "8.12" ✓.
      startAttr(lines, group, work, stp1Name, 'ID_POSX', fmtMinDecimal(job.startPoint.x, 'startPoint.x'));
      startAttr(lines, group, work, stp1Name, 'ID_POSY', fmtMinDecimal(job.startPoint.y, 'startPoint.y'));
      workAttr(lines, group, work, 'ID_STP', stp1Name);
      workAttr(lines, group, work, 'ID_STPMODE', 'c_work', true);
      startAttr(lines, group, work, stp1Name, 'ID_STP_PL', AGIE_DEFAULT_STARTPOINT_PLANE);
      startAttr(lines, group, work, stp1Name, 'ID_DIAMETER', fmtMinDecimal(job.cut.pierceDiameter, 'pierceDiameter'));
    } else if (isPocketFinish) {
      // Pocket-finish single stp:
      //   - ID_STP/STPMODE come BEFORE POSX/POSY (opposite of non-collar).
      //   - NO ID_STP_PL (confirmed absent in 237239.SBL Sub2, 206292.SBL Sub2).
      //   - After DIAMETER, emit WORK-level POSX/POSY/POSZ + I_TYPE/E_TYPE.
      //
      // Corpus order (237239.SBL Sub2 lines 90-100, 206292.SBL Sub2 lines 90-100):
      //   CreateStp → ID_STP(WORK) → ID_STPMODE(WORK) → POSX(stp) → POSY(stp)
      //   → DIAMETER(stp) → ID_POSX(WORK) → ID_POSY(WORK) → ID_POSZ(WORK)
      //   → ID_I_TYPE(WORK) → ID_E_TYPE(WORK)
      //
      // Note: POSZ is job-dependent (237239: "0", 206292: "-20.000").
      // We emit "0" as the default — callers handling fixture-height offsets must
      // handle this at a higher level (the value isn't in the current SblJob type).
      lines.push(`   ok=JE_CreateStartPoint(WORK,${q(stp1Name)},je_piece,${q(group)},${q(work)})`);
      workAttr(lines, group, work, 'ID_STP', stp1Name);
      workAttr(lines, group, work, 'ID_STPMODE', 'c_work', true);
      // Pocket-finish POSX/POSY: corpus uses minimal-decimal (237239.SBL: "-2.0", "22.5").
      startAttr(lines, group, work, stp1Name, 'ID_POSX', fmtMinDecimal(job.startPoint.x, 'startPoint.x'));
      startAttr(lines, group, work, stp1Name, 'ID_POSY', fmtMinDecimal(job.startPoint.y, 'startPoint.y'));
      startAttr(lines, group, work, stp1Name, 'ID_DIAMETER', fmtMinDecimal(job.cut.pierceDiameter, 'pierceDiameter'));
      workAttr(lines, group, work, 'ID_POSX', '0');
      workAttr(lines, group, work, 'ID_POSY', '0');
      workAttr(lines, group, work, 'ID_POSZ', '0');
      workAttr(lines, group, work, 'ID_I_TYPE', 'c_radius_rm', true);
      workAttr(lines, group, work, 'ID_E_TYPE', 'c_radius_rm', true);
    }
  } else {
    // Entry+exit start-point scheme: ID_STPENTRY/STPOPEN + ID_STPEXIT/STPOPEX
    // Used for OPEN CONTOUR (226805.SBL) and pocket-ROUGH (237239.SBL Sub1, 206292.SBL Sub1).
    //
    // Attribute ORDER differs by cycle type:
    //
    //   OPEN CONTOUR (226805.SBL Sub1 lines 55-61, 226810.SBL Sub1 lines 55-61):
    //     CreateStp1 → POSX(stp) → POSY(stp) → STPENTRY(WORK) → STPOPEN(WORK)
    //     → STP_PL(stp) → DIAMETER(stp)
    //
    //   POCKET ROUGH (237239.SBL Sub1 lines 49-54, 206292.SBL Sub1 lines 49-54):
    //     CreateStp1 → STPENTRY(WORK) → STPOPEN(WORK) → POSX(stp) → POSY(stp)
    //     (no STP_PL or DIAMETER on stp1; DIAMETER placed on stp2 instead)

    // For pockets in entry_exit mode (pocket rough), emit blank line before first JE_CreateStartPoint
    // to match corpus pattern (237239.SBL, 206292.SBL Sub1 line 47).
    if (isPocket) {
      lines.push(BLANK);
    }
    lines.push(`   ok=JE_CreateStartPoint(WORK,${q(stp1Name)},je_piece,${q(group)},${q(work)})`);

    if (!isPocket) {
      // Open contour: POSX/POSY first (minimal-decimal), then STPENTRY/STPOPEN, then STP_PL and DIAMETER.
      // Corpus: 226805.SBL stp1 → "0.5","8.0"; STRIP.SBL stp1 → "0","-14.0" (fmtMinDecimal(0)="0" ✓).
      startAttr(lines, group, work, stp1Name, 'ID_POSX', fmtMinDecimal(job.startPoint.x, 'startPoint.x'));
      startAttr(lines, group, work, stp1Name, 'ID_POSY', fmtMinDecimal(job.startPoint.y, 'startPoint.y'));
      workAttr(lines, group, work, 'ID_STPENTRY', stp1Name);
      workAttr(lines, group, work, 'ID_STPOPEN', 'c_work', true);
      startAttr(lines, group, work, stp1Name, 'ID_STP_PL', AGIE_DEFAULT_STARTPOINT_PLANE);
      startAttr(lines, group, work, stp1Name, 'ID_DIAMETER', fmtMinDecimal(job.cut.pierceDiameter, 'pierceDiameter'));
    } else {
      // Pocket rough: STPENTRY/STPOPEN first, then POSX/POSY (minimal-decimal), no STP_PL, no DIAMETER on stp1.
      // Corpus: 237239.SBL stp1 → "-2.0","22.5".
      workAttr(lines, group, work, 'ID_STPENTRY', stp1Name);
      workAttr(lines, group, work, 'ID_STPOPEN', 'c_work', true);
      startAttr(lines, group, work, stp1Name, 'ID_POSX', fmtMinDecimal(job.startPoint.x, 'startPoint.x'));
      startAttr(lines, group, work, stp1Name, 'ID_POSY', fmtMinDecimal(job.startPoint.y, 'startPoint.y'));
    }

    // Exit start point (same coordinates by default in v1: one drilled hole).
    lines.push(`   ok=JE_CreateStartPoint(WORK,${q(stp2Name)},je_piece,${q(group)},${q(work)})`);
    workAttr(lines, group, work, 'ID_STPEXIT', stp2Name);
    workAttr(lines, group, work, 'ID_STPOPEX', 'c_work', true);
    startAttr(lines, group, work, stp2Name, 'ID_POSX', fmtMinDecimal(job.startPoint.x, 'startPoint.x'));
    startAttr(lines, group, work, stp2Name, 'ID_POSY', fmtMinDecimal(job.startPoint.y, 'startPoint.y'));

    if (isPocket) {
      // Pocket rough: DIAMETER on stp2 (corpus: 237239.SBL, 206292.SBL)
      startAttr(lines, group, work, stp2Name, 'ID_DIAMETER', fmtMinDecimal(job.cut.pierceDiameter, 'pierceDiameter'));
    }
  }

  if (isPocket) {
    // Pocket-specific trailing attributes (after start points)
    workAttr(lines, group, work, 'ID_HEIGHT', fmtFixed3(piece.height, 'piece.height'));
    workAttr(lines, group, work, 'ID_SEPCUT', fmtMinDecimal(job.cut.sepCut, 'sepCut'));
    workAttr(lines, group, work, 'ID_COMMPOINTENTRY', fmtLeadLength(job.cut.entry.leadLength, 'entry.leadLength'));
    workAttr(lines, group, work, 'ID_COMMPOINTEXIT', fmtLeadLength(job.cut.exit.leadLength, 'exit.leadLength'));
    // ID_PRIORITY: always "10" across all corpus files (226805, 237239, 206292, STEUN, RND16H7)
    workAttr(lines, group, work, 'ID_PRIORITY', '10');
    // ID_RADIUSMINLA: pockets use "F" (237239.SBL Sub1 line 66, Sub2 line 106;
    // 206292.SBL Sub1 line 66, Sub2 line 106); non-pocket uses "T" (226805.SBL, RND16H7.SBL).
    workAttr(lines, group, work, 'ID_RADIUSMINLA', 'F');
  }

  lines.push(BLANK);
  lines.push(`   ok=JE_GenerateCuts(WORK,je_piece,${q(group)},${q(work)},ASDELETE,NULL)`);
  lines.push(`   ok=JE_GenerateCuts(WORK,je_piece,${q(group)},${q(work)},ASAGIE,NULL)`);
  lines.push('end sub');
  lines.push(BLANK);
}

function workAttr(
  lines: string[], group: string, work: string, key: string,
  value: string | number, literalValue = false,
): void {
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
  lines.push(BLANK);
  lines.push('   SetOrigin');
  for (let i = 1; i <= jobCount; i++) {
    lines.push(`   Sub${i}`);
  }
  lines.push(BLANK);
  lines.push(`   ok=JE_AttribObject(PIECE,SETATTR,je_piece,je_grp,NULL,NULL,ID_STATEGY,${q(AGIE_DEFAULT_PIECE_STRATEGY)},je_dim)`);
  lines.push('   ok=JE_ClosePiece(je_piece)');
  lines.push(' else');
  lines.push('   stop');
  lines.push(' end if');
  lines.push('end sub');
}
