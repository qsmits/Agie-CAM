import type { CutSetup } from './types';

/**
 * Compute the sepCut value to apply after the user changes the cut type.
 *
 * Rules (corpus + UX):
 *   - Switching TO 'pocketing' with current sepCut === 0: return 2.0 mm default.
 *     Reason: pocket cuts almost always need a tab to prevent the slug from
 *     falling into the tank. 2 mm is the typical corpus value (1224876.SBL: 1.0,
 *     24302601.SBL: 2.0). Never override a non-zero value.
 *   - All other transitions: return current unchanged.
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
  if (next === 'pocketing' && prev !== 'pocketing' && current === 0) {
    return 2.0;
  }
  return current;
}
