import { describe, it, expect } from 'vitest';
import { defaultSepCutForCutType } from '../src/sbl/tab-defaults';

describe('defaultSepCutForCutType', () => {
  // When switching TO pocket and current sepCut is 0, set to 2.0
  it('switching TO pocket with sepCut=0 returns 2.0', () => {
    expect(defaultSepCutForCutType('open_contour', 'pocketing', 0)).toBe(2.0);
  });

  it('switching TO pocket with sepCut=0 (from non_collar_contour) returns 2.0', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'pocketing', 0)).toBe(2.0);
  });

  // When switching TO pocket but sepCut is already non-zero, do NOT override
  it('switching TO pocket with existing sepCut=1.5 keeps 1.5', () => {
    expect(defaultSepCutForCutType('open_contour', 'pocketing', 1.5)).toBe(1.5);
  });

  it('switching TO pocket with existing sepCut=0.5 keeps 0.5', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'pocketing', 0.5)).toBe(0.5);
  });

  // Switching AWAY from pocket: leave sepCut untouched regardless of value
  it('switching FROM pocket to open_contour leaves sepCut=2.0 untouched', () => {
    expect(defaultSepCutForCutType('pocketing', 'open_contour', 2.0)).toBe(2.0);
  });

  it('switching FROM pocket to non_collar_contour leaves sepCut=0 untouched', () => {
    expect(defaultSepCutForCutType('pocketing', 'non_collar_contour', 0)).toBe(0);
  });

  // No transition (same type): no change
  it('pocket to pocket (no-op transition) leaves sepCut=0 untouched', () => {
    expect(defaultSepCutForCutType('pocketing', 'pocketing', 0)).toBe(0);
  });

  // open_contour to open_contour: no change
  it('open_contour stays open_contour: sepCut unchanged', () => {
    expect(defaultSepCutForCutType('open_contour', 'open_contour', 3.0)).toBe(3.0);
  });

  // non_collar to open: no change
  it('non_collar_contour to open_contour: sepCut unchanged', () => {
    expect(defaultSepCutForCutType('non_collar_contour', 'open_contour', 0)).toBe(0);
  });
});
