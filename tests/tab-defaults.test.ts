import { describe, it, expect } from 'vitest';
import { defaultSepCutForCutType } from '../src/sbl/tab-defaults';

describe('defaultSepCutForCutType', () => {
  // Switching TO non-collar with sepCut=0: apply the 2.0 mm default.
  // (The inside piece is the finished part — tab by default.)
  it('switching TO non_collar with sepCut=0 returns 2.0', () => {
    expect(defaultSepCutForCutType('open_contour', 'non_collar_contour', 0)).toBe(2.0);
  });

  it('switching TO non_collar with sepCut=0 (from pocketing) returns 2.0', () => {
    expect(defaultSepCutForCutType('pocketing', 'non_collar_contour', 0)).toBe(2.0);
  });

  // Never override an existing non-zero value.
  it('switching TO non_collar with existing sepCut=1.5 keeps 1.5', () => {
    expect(defaultSepCutForCutType('open_contour', 'non_collar_contour', 1.5)).toBe(1.5);
  });

  it('switching TO non_collar with existing sepCut=0.5 keeps 0.5', () => {
    expect(defaultSepCutForCutType('pocketing', 'non_collar_contour', 0.5)).toBe(0.5);
  });

  // Pocketing gets NO auto tab — validation A10 blocks pocket + sepCut > 0,
  // so auto-setting it would create an export-blocked configuration.
  it('switching TO pocket with sepCut=0 stays 0', () => {
    expect(defaultSepCutForCutType('open_contour', 'pocketing', 0)).toBe(0);
  });

  it('switching TO pocket from non_collar with sepCut=0 stays 0', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'pocketing', 0)).toBe(0);
  });

  // Switching AWAY: leave sepCut untouched regardless of value.
  it('switching FROM non_collar to open_contour leaves sepCut=2.0 untouched', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'open_contour', 2.0)).toBe(2.0);
  });

  // No transition (same type): no change.
  it('non_collar to non_collar (no-op transition) leaves sepCut=0 untouched', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'non_collar_contour', 0)).toBe(0);
  });

  it('open_contour stays open_contour: sepCut unchanged', () => {
    expect(defaultSepCutForCutType('open_contour', 'open_contour', 3.0)).toBe(3.0);
  });
});
