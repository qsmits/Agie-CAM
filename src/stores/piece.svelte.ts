import { DEFAULT_PIECE, type PieceSetup } from '../sbl/types';

class PieceStore {
  setup = $state<PieceSetup>({ ...DEFAULT_PIECE });

  reset() { this.setup = { ...DEFAULT_PIECE }; }
}

export const pieceStore = new PieceStore();
