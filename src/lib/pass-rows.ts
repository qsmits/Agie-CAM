// src/lib/pass-rows.ts
import type { CutSetup } from '../sbl/types';

/**
 * Derive display labels for pass child rows in the toolpath list.
 *
 * Model B (corpus-verified 2026-06-10):
 *   Standard cycles (open_contour, closed_contour, non_collar_contour) always
 *   emit ONE WORK per physical contour — trims come from the controller's tech
 *   record selected by the quality string (Ra/tolerance).
 *
 *   Pocketing always emits exactly TWO WORKs: rough (c_pocketing1) + finish
 *   (c_pocketing2).  This is the only pattern the 47-file corpus shows; the
 *   corpus has zero single-WORK pockets and zero pockets with more than two.
 *
 * The `passes` field on CutSetup is deprecated and NOT consulted here.
 *
 * @param cutType - The cut cycle type.
 * @returns Array of display strings, one per emitted WORK.
 */
export function passRowLabels(
  cutType: CutSetup['cutType'],
): string[] {
  if (cutType === 'pocketing') {
    // Corpus: always rough + finish pair, trims on finish from tech record.
    return ['1 · rough', '2 · finish (+ trims from tech record)'];
  }
  // Standard cycles: one WORK, trims from tech record.
  return ['1 · cut (trims from tech record)'];
}
