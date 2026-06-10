import type { Point } from '../dxf/types';

/** Piece-level setup that's shared across every toolpath in a job. */
export type PieceSetup = {
  partName: string;       // ID_NOMEOBJ — short name; also used as the SBL filename
  height: number;         // ID_HEIGHT mm — workpiece thickness
  material: string;       // ID_MATERIAL code (e.g. "0001" = cold-die steel)
  thread: string;         // ID_THREAD wire description (e.g. "Berco Cut 0.25")
  posX: number;           // ID_POSX table position
  posY: number;           // ID_POSY table position
  /** ID_VALSECP — upper-guide clearance ABOVE the workpiece during a cut. */
  safeZ: number;
  /** ID_VALRETP — upper-guide retract Z for traversal moves between cuts.
   *  Must clear the tallest fixture obstacle (vise jaw, clamp, etc.). */
  retractZ: number;
  /** Post-processor profile ID controlling the .iso emitter formatting.
   *  See src/gcode/profile.ts.  Unknown values fall back to the default. */
  profile: string;
};

/** Per-toolpath cut setup. */
export type CutSetup = {
  /**
   * Selects the SBL "cycle" template:
   *   - 'open_contour'        — open chain, configurable compensation
   *   - 'closed_contour'      — closed chain, STANDARD cycle with selectable
   *                             punch/die/left/right compensation and tab
   *                             (sepCut) support.  Corpus-verified:
   *                             24302601.SBL (c_die, sepcut 2.0) and
   *                             1224876.SBL (c_punch, sepcut 1.0).  Use for
   *                             cutting a closed shape and keeping the inner
   *                             piece tabbed until safe to remove.
   *   - 'pocketing'           — closed chain forming a pocket / hole; wire
   *                             cuts the boundary of a discarded interior
   *   - 'non_collar_contour'  — closed chain enclosing the kept part; wire
   *                             sits outside the contour (c_punch).  Used
   *                             when cutting a piece OUT of the stock.
   */
  cutType: 'open_contour' | 'closed_contour' | 'pocketing' | 'non_collar_contour';
  /**
   * Wire-diameter compensation choice.  Five values, in two flavours:
   *
   *   Intent-based (derived from chain direction — ccw must be known):
   *   - 'punch': keep the inside of the contour (cutting OUT a part).
   *     Wire sits OUTSIDE the contour.
   *   - 'die':   keep the outside of the contour (cutting a hole).
   *     Wire sits INSIDE the contour.
   *
   *   Explicit side (emitted verbatim, no direction logic):
   *   - 'left':  ID_PUNCH = c_left  (wire offset to the left of travel)
   *   - 'right': ID_PUNCH = c_right (wire offset to the right of travel)
   *
   *   UNSAFE / not supported:
   *   - 'none': NOT supported by the SBL emitter.  JESCRIPT.SBH defines
   *     c_open="T", which is byte-identical to c_left="T" and c_die="T" —
   *     so emitting c_open would silently apply left/die-side compensation
   *     rather than disabling it.  The emitter throws on 'none'.
   *     The UI must validate and reject 'none' before reaching the emitter.
   *
   * For 'open_contour' and 'pocketing' the emitter resolves punch/die against
   * traversal direction (ccw); left/right pass through unchanged.  For
   * 'non_collar_contour' the emitter forces ID_PUNCH to c_punch regardless
   * (the cycle type implies the side; comp is ignored).
   *
   * For intent-based punch/die, ccw must be explicitly true or false — the
   * emitter throws if ccw is undefined, because silently picking the wrong
   * side on a closed contour is a machine-safety issue.
   */
  comp: 'punch' | 'die' | 'left' | 'right' | 'none';
  pierceDiameter: number;                  // ID_DIAMETER on entry start point (mm)
  /** Surface-quality preset name + structured parameter fields. */
  quality: { name: string; params: QualityParams };
  /**
   * Slug-retention tab length in mm.  Emitted as ID_SEPCUT in the SBL —
   * the controller stops short of completing the contour by this many mm,
   * leaving the slug attached by an uncut tab the operator finishes manually.
   * 0 disables the tab (standard for through-cuts that drop the slug).
   */
  sepCut: number;
  /**
   * @deprecated Model B (corpus-verified) — pass count is NOT emitted from
   * this field.  The SBL emits ONE WORK per physical contour for standard
   * cycles; pocketing always emits exactly TWO WORKs (rough c_pocketing1 +
   * finish c_pocketing2).  The actual number of trims/passes is written into
   * the JOB queue by JE_GenerateCuts ASAGIE from the tech record matched by
   * the quality string (Ra/tolerance) — see JOBRWIN4.JOB + 215517.SBL pair.
   *
   * Evidence chain (Model B, high confidence):
   *   - 215517.SBL: ONE non-collar WORK, QN1 Ra 0.04, REVCUT T, sepcut 0.5
   *   - JOBRWIN4.JOB paired with above: TWO S-records (Main tech 245 + Trim1
   *     tech 155) — passes come from the tech record, not the WORK count.
   *   - Census of 47 corpus SBLs: ZERO standard-cycle (non-pocket) jobs with
   *     duplicate WORKs over the same geometry.  Every multi-WORK non-pocket
   *     file contains multiple physically distinct contours.
   *   - ID_ASWITHOUT=74 'numero passate senza inversine' is a tech-DB field,
   *     not a CAM parameter the SBL sets.
   *
   * Kept in the type so old project files load without error.  Stored value
   * is NOT used during emission; use quality preset hint for display.
   */
  passes: number;
  /**
   * Lead-in configuration.  The mode chooses what shape the controller
   * draws between the pierce point and the contour:
   *   - 'perpendicular' (Rechthoekig): right-angle approach to the contour
   *     (ID_ENTRYMODE = c_entper).  Default — the controller computes the
   *     geometry, no lead-in moves needed in the ISO.
   *   - 'tangent' (Tangentiaal): tangent arc into the contour (c_enttan).
   *   - 'library' (Vrij): operator-defined entry; the geometry must be
   *     baked into the ISO (c_entlib).
   * leadLength is ID_COMMPOINTENTRY — overshoot / extension length in mm
   * past the contour entry point.  Typical 0.0–3.0 mm.
   */
  entry: { mode: 'perpendicular' | 'tangent' | 'library'; leadLength: number };
  /** Lead-out, same shape.  ID_EXITMODE / ID_COMMPOINTEXIT. */
  exit:  { mode: 'perpendicular' | 'tangent' | 'library'; leadLength: number };
};

export type EntryMode = CutSetup['entry']['mode'];

/**
 * Six fields that compose into the comma-separated string the Agie SBL
 * expects (e.g. "0.04,1.50,1.00,F,F,F"):
 *   roughness (μm), allowance (μm), sequencing, flagA, flagB, flagC.
 * Meaning of fields 3-6 is not fully documented; see HelpDialog.
 */
export type QualityParams = {
  roughness: number;     // μm — pos 1, surface roughness target Ra
  allowance: number;     // μm — pos 2, machining allowance driving multi-pass
  sequencing: number;    // pos 3 — cut-sequencing parameter (purpose unclear)
  flagA: boolean;        // pos 4 — T/F flag (purpose unknown)
  flagB: boolean;        // pos 5 — T/F flag (purpose unknown)
  flagC: boolean;        // pos 6 — T/F flag (purpose unknown)
};

export const DEFAULT_QUALITY_PARAMS: QualityParams = {
  roughness: 0.04,
  allowance: 1.5,
  sequencing: 1.0,
  flagA: false,
  flagB: false,
  flagC: false,
};

/** Format a number with minimum precision that round-trips cleanly. */
function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const s = String(n);
  // String(0.04) → "0.04" already.  String(1.5) → "1.5" — but the samples
  // use "1.50".  Preserve at least 2 decimals if it looks like a quality
  // value; trailing-zero pad to 2 decimals if there's any decimal part.
  if (Number.isInteger(n)) return n.toFixed(2);
  // Count decimals; pad to 2 if fewer.
  const m = s.match(/\.(\d+)$/);
  if (m && m[1].length < 2) return n.toFixed(2);
  return s;
}

/** Compose a QualityParams into the SBL comma-separated wire format. */
export function paramsToString(p: QualityParams): string {
  return [
    fmtNum(p.roughness),
    fmtNum(p.allowance),
    fmtNum(p.sequencing),
    p.flagA ? 'T' : 'F',
    p.flagB ? 'T' : 'F',
    p.flagC ? 'T' : 'F',
  ].join(',');
}

/**
 * Parse a comma-separated quality string into structured form.
 *   - Tolerant of extra whitespace.
 *   - Accepts 3 fields (flags default to F) or 6 fields.
 *   - On any parse failure returns DEFAULT_QUALITY_PARAMS.
 */
export function stringToParams(s: string): QualityParams {
  if (typeof s !== 'string') return { ...DEFAULT_QUALITY_PARAMS };
  const parts = s.split(',').map((x) => x.trim());
  if (parts.length < 3) return { ...DEFAULT_QUALITY_PARAMS };
  const roughness = Number(parts[0]);
  const allowance = Number(parts[1]);
  const sequencing = Number(parts[2]);
  if (!Number.isFinite(roughness) || !Number.isFinite(allowance) || !Number.isFinite(sequencing)) {
    return { ...DEFAULT_QUALITY_PARAMS };
  }
  const parseFlag = (v: string | undefined): boolean => {
    if (v === undefined) return false;
    const u = v.toUpperCase();
    return u === 'T' || u === 'TRUE' || u === '1';
  };
  return {
    roughness,
    allowance,
    sequencing,
    flagA: parseFlag(parts[3]),
    flagB: parseFlag(parts[4]),
    flagC: parseFlag(parts[5]),
  };
}

/**
 * @deprecated Model B — pass count is derived from the machine's technology
 * record at run-time, not from this CAM constant.  Kept only so existing
 * tests and validation code that reference it still compile.  Do not use for
 * new business logic.
 *
 * Historical note: was used as the upper bound for per-toolpath passes input
 * (1–4).  Now that passes are tech-record-driven, the field is advisory only.
 */
export const MAX_PASSES = 4;

export const DEFAULT_PIECE: PieceSetup = {
  partName: 'PART',
  height: 10.0,
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
  safeZ: 3.0,
  retractZ: 30.0,
  profile: 'agie-classic',
};

export const DEFAULT_CUT: CutSetup = {
  cutType: 'open_contour',
  comp: 'none',
  pierceDiameter: 1.0,
  quality: { name: 'Finish Ra0.50', params: { roughness: 0.50, allowance: 1.50, sequencing: 1.00, flagA: false, flagB: false, flagC: false } },
  sepCut: 0,
  passes: 1,
  entry: { mode: 'perpendicular', leadLength: 3.0 },
  exit:  { mode: 'perpendicular', leadLength: 0.0 },
};

/** SBL constant for each entry/exit mode (matches JESCRIPT.SBH definitions). */
export const ENTRY_MODE_SBL: Record<EntryMode, string> = {
  library:       'c_entlib',
  perpendicular: 'c_entper',
  tangent:       'c_enttan',
};

/**
 * A single entry in QUALITY_PRESETS: the structured parameters plus an
 * optional operator-facing tooltip hint.
 */
export type QualityPreset = QualityParams & {
  /** One-line tooltip shown as the <option title> in ToolpathDialog. */
  hint?: string;
};

/**
 * Machine-true quality presets derived from AGIEDB est+bca25/est+ccd25 coverage.
 * Every roughness value is present in the tech catalog for at least one of the
 * owner's wires (Berco Cut 0.25 "bca25", Cobra Cut D 0.25 "ccd25").
 * Values outside this set cause a controller tech-alert or rounding.
 *
 * Source: docs/reverse-engineering/quality-params.md
 * Wire coverage: est+bca25 and est+ccd25 columns of the AGIEDB (2,972 records).
 */
export const QUALITY_PRESETS: Record<string, QualityPreset> = {
  // Ra0.30 — DB attested: estbca25nnn*c030* (heights 15–80mm), estccd25nnn*c030* (40–80mm)
  'Fine Ra0.30': {
    roughness: 0.30, allowance: 1.50, sequencing: 1.00,
    flagA: false, flagB: false, flagC: false,
    hint: '4 passes · heights 15–80mm (Berco) / 40–80mm (CCD)',
  },
  // Ra0.35 — DB attested: estbca25nnn*c035* (20–80mm); no ccd25 record at Ra0.35
  'Fine+ Ra0.35': {
    roughness: 0.35, allowance: 1.50, sequencing: 1.00,
    flagA: false, flagB: false, flagC: false,
    hint: '5 passes · 20–80mm · Berco Cut only',
  },
  // Ra0.50 — DB attested: estbca25nnn*c050* (30–80mm), estccd25nnn*c050* (80mm only)
  'Finish Ra0.50': {
    roughness: 0.50, allowance: 1.50, sequencing: 1.00,
    flagA: false, flagB: false, flagC: false,
    hint: '3–4 passes · 30–80mm (Berco) / 80mm (CCD)',
  },
  // Ra0.70 — DB attested: estbca25nnn080c070030 and ccd25 equivalent; corpus Ra07 values
  'Semi Ra0.70': {
    roughness: 0.70, allowance: 12.50, sequencing: 5.00,
    flagA: false, flagB: false, flagC: false,
    hint: '3 passes · 80mm · corpus-attested Ra07 values',
  },
  // Ra1.80 — DB attested: estbca25nnn*c180* (100–200mm), estccd25nnn*c180* (120mm)
  'Rough Ra1.80': {
    roughness: 1.80, allowance: 1.50, sequencing: 1.00,
    flagA: false, flagB: false, flagC: false,
    hint: '1–2 passes · 100–200mm (Berco) / 120mm (CCD)',
  },
  // Ra2.30 — DB attested: estbca25nnn*c230* (300–400mm); no ccd25 record at Ra2.30
  'Rough 1-pass Ra2.30': {
    roughness: 2.30, allowance: 1.50, sequencing: 1.00,
    flagA: false, flagB: false, flagC: false,
    hint: 'single pass · 300–400mm · Berco Cut only',
  },
  // Ra2.50 — DB attested: estccd25nnn*c250* (300–400mm); no bca25 record at Ra2.50
  'Rough 1-pass Ra2.50': {
    roughness: 2.50, allowance: 1.50, sequencing: 1.00,
    flagA: false, flagB: false, flagC: false,
    hint: 'single pass · 300–400mm · Cobra Cut D only',
  },
};

/** One toolpath's worth of input to the SBL emitter. */
export type SblJob = {
  workName: string;       // used in WORK creation; also the geometry filename stem
  cut: CutSetup;
  startPoint: Point;      // entry pierce point (= chain start in v1)
  /**
   * Direction sense of the resolved chain.  Used to map punch/die intent to
   * c_left/c_right.  undefined for open chains (no signed area).
   */
  ccw?: boolean;
  /**
   * 1-based pass index when this job is one pass of a multi-pass cut.
   * Combined with passOf, drives the ID_SORTOF value for pockets
   * (c_pocketing1 for pass 1 of >=2, c_pocketing2 for later passes).
   * Defaults to 1.
   */
  passIndex?: number;
  /** Total number of passes in the parent toolpath. Defaults to 1. */
  passOf?: number;
};
