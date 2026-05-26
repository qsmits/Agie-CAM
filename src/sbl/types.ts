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
  cutType: 'open_contour' | 'pocketing';   // selects the "cycle" template
  /**
   * Operator's intent for wire-diameter compensation:
   *   - 'punch': keep the inside of the contour (e.g. cutting out a part).
   *     Wire sits OUTSIDE the contour.
   *   - 'die': keep the outside of the contour (e.g. cutting a hole).
   *     Wire sits INSIDE the contour.
   *   - 'none': no compensation (c_open).
   *
   * The actual ID_PUNCH value emitted (c_left vs c_right) is derived
   * from this intent + the chain's traversal direction (CCW vs CW).
   */
  comp: 'punch' | 'die' | 'none';
  pierceDiameter: number;                  // ID_DIAMETER on entry start point (mm)
  /** Surface-quality preset name + structured parameter fields. */
  quality: { name: string; params: QualityParams };
};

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

export const DEFAULT_PIECE: PieceSetup = {
  partName: 'PART',
  height: 10.0,
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
  safeZ: 3.0,
  retractZ: 30.0,
  profile: 'dxf2gcode',
};

export const DEFAULT_CUT: CutSetup = {
  cutType: 'open_contour',
  comp: 'none',
  pierceDiameter: 1.0,
  quality: { name: 'QN1', params: { ...DEFAULT_QUALITY_PARAMS } },
};

/** Common quality presets seen in sample SBLs from the OS/2 dump. */
export const QUALITY_PRESETS: Record<string, QualityParams> = {
  QN1:     { roughness: 0.04, allowance: 1.5,  sequencing: 1.0, flagA: false, flagB: false, flagC: false },
  Contour: { roughness: 0.04, allowance: 1.5,  sequencing: 1.0, flagA: false, flagB: false, flagC: false },
  Ra07:    { roughness: 0.70, allowance: 12.5, sequencing: 5.0, flagA: false, flagB: false, flagC: false },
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
};
