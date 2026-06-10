import { describe, it, expect } from 'vitest';
import { passRowLabels } from '../src/lib/pass-rows';

/**
 * Model B (corpus-verified 2026-06-10):
 *   Standard cycles emit ONE WORK → one row '1 · cut (trims from tech record)'.
 *   Pocketing always emits exactly TWO WORKs → two rows (rough + finish).
 *   The stored passes field on CutSetup is deprecated and not consulted.
 *
 * Corpus evidence: 47-file census, zero standard-cycle duplicate-geometry WORKs,
 * zero pockets with other than the rough+finish pair.
 */
describe('passRowLabels — Model B (cutType-driven, passes field ignored)', () => {
  it('pocketing → always two rows: rough + finish', () => {
    expect(passRowLabels('pocketing')).toEqual([
      '1 · rough',
      '2 · finish (+ trims from tech record)',
    ]);
  });

  it('open_contour → one row: 1 · cut (trims from tech record)', () => {
    expect(passRowLabels('open_contour')).toEqual(['1 · cut (trims from tech record)']);
  });

  it('closed_contour → one row: 1 · cut (trims from tech record)', () => {
    expect(passRowLabels('closed_contour')).toEqual(['1 · cut (trims from tech record)']);
  });

  it('non_collar_contour → one row: 1 · cut (trims from tech record)', () => {
    expect(passRowLabels('non_collar_contour')).toEqual(['1 · cut (trims from tech record)']);
  });
});

/**
 * Regression pin (Model B): standard cycles with any stored passes value always
 * emit exactly ONE row.  The old behavior of emitting N rows for passes=N was
 * corpus-divergent and dangerous — the controller's JE_GenerateCuts ASAGIE reads
 * the tech record to determine how many trims to schedule; multiple WORKs for the
 * same geometry would cause the controller to run the full multi-pass sequence N
 * times (corpus evidence: 215517.SBL + JOBRWIN4.JOB pair).
 */
describe('passRowLabels — regression: stored passes value has no effect', () => {
  it('open_contour still emits one row regardless of any conceptual passes value', () => {
    // Model B: passRowLabels takes only cutType; there is no passes argument.
    expect(passRowLabels('open_contour')).toHaveLength(1);
  });

  it('closed_contour always emits exactly one row', () => {
    expect(passRowLabels('closed_contour')).toHaveLength(1);
  });

  it('non_collar_contour always emits exactly one row', () => {
    expect(passRowLabels('non_collar_contour')).toHaveLength(1);
  });

  it('pocketing always emits exactly two rows — corpus: rough+finish pair only, never 1 or 3', () => {
    // Corpus census: zero single-WORK pockets, zero pockets with more than two WORKs.
    expect(passRowLabels('pocketing')).toHaveLength(2);
  });
});
