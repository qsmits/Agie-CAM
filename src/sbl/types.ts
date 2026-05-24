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
  punch: 'open' | 'left' | 'right';        // ID_PUNCH — cutter compensation side
  pierceDiameter: number;                  // ID_DIAMETER on entry start point (mm)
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
  punch: 'open',
  pierceDiameter: 1.0,
};

/** One toolpath's worth of input to the SBL emitter. */
export type SblJob = {
  workName: string;       // used in WORK creation; also the geometry filename stem
  cut: CutSetup;
  startPoint: Point;      // entry pierce point (= chain start in v1)
};
