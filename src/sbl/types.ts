import type { Point } from '../dxf/types';

/** Piece-level setup that's shared across every toolpath in a job. */
export type PieceSetup = {
  partName: string;       // ID_NOMEOBJ — short name; also used as the SBL filename
  height: number;         // ID_HEIGHT mm — workpiece thickness
  material: string;       // ID_MATERIAL code (e.g. "0001" = cold-die steel)
  thread: string;         // ID_THREAD wire description (e.g. "Berco Cut 0.25")
  posX: number;           // ID_POSX table position
  posY: number;           // ID_POSY table position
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
  /** Surface-quality preset name + comma-separated parameter string. */
  quality: { name: string; params: string };
};

export const DEFAULT_PIECE: PieceSetup = {
  partName: 'PART',
  height: 10.0,
  material: '0001',
  thread: 'Berco Cut 0.25',
  posX: 0,
  posY: 0,
};

export const DEFAULT_CUT: CutSetup = {
  cutType: 'open_contour',
  comp: 'none',
  pierceDiameter: 1.0,
  quality: { name: 'QN1', params: '0.04,1.50,1.00,F,F,F' },
};

/** Common quality presets seen in sample SBLs from the OS/2 dump. */
export const QUALITY_PRESETS: Record<string, string> = {
  QN1:     '0.04,1.50,1.00,F,F,F',
  Contour: '0.04,1.50,1.00,F,F,F',
  Ra07:    '0.70,12.50,5.00,F,F,F',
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
