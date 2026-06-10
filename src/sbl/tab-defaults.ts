import type { CutSetup } from './types';

/**
 * Compute the sepCut value to apply after the user changes the cut type.
 *
 * Rules (corpus + UX):
 *   - Switching TO 'non_collar_contour' with current sepCut === 0: return the
 *     2.0 mm default. On a non-collar cut the piece inside the contour is the
 *     finished PART — letting it drop risks the part and the lower head, so a
 *     tab is the safe default. Corpus-verified pattern: closed single-stp jobs
 *     carry sepcut with no exit point (1224876.SBL: c_punch, sepcut 1.0;
 *     24302601.SBL: c_die standard cycle, sepcut 2.0).
 *   - 'pocketing' gets NO auto tab: the corpus has no pocketing-cycle job with
 *     sepcut, and export validation A10 blocks pocket + sepCut > 0 (the
 *     pocket-finish cycle cannot provide the exit point the controller would
 *     demand). A die cut WITH a tab is corpus-expressed as a standard-cycle
 *     closed cut (24302601.SBL) — a cut type this tool does not emit yet.
 *   - All other transitions: return current unchanged. Never override a
 *     non-zero value.
 *
 * Pure function — no side effects, easily testable.
 *
 * @param prev    Cut type before the change.
 * @param next    Cut type after the change.
 * @param current Current sepCut value (mm).
 * @returns       The sepCut value to apply.
 */
export function defaultSepCutForCutType(
  prev: CutSetup['cutType'],
  next: CutSetup['cutType'],
  current: number,
): number {
  if (next === 'non_collar_contour' && prev !== 'non_collar_contour' && current === 0) {
    return 2.0;
  }
  return current;
}
