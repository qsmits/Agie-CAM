import { describe, it, expect } from 'vitest';
import { passRowLabels } from '../src/lib/pass-rows';

describe('passRowLabels', () => {
  it('pocket 1 pass → [1 · cut]', () => {
    expect(passRowLabels('pocketing', 1)).toEqual(['1 · cut']);
  });
  it('pocket 2 passes → [1 · rough, 2 · finish]', () => {
    expect(passRowLabels('pocketing', 2)).toEqual(['1 · rough', '2 · finish']);
  });
  it('pocket 3 passes → [1 · rough, 2 · finish, 3 · finish]', () => {
    expect(passRowLabels('pocketing', 3)).toEqual(['1 · rough', '2 · finish', '3 · finish']);
  });
  it('open_contour 2 passes → [1 · cut, 2 · cut]', () => {
    expect(passRowLabels('open_contour', 2)).toEqual(['1 · cut', '2 · cut']);
  });
  it('non_collar_contour 1 pass → [1 · cut]', () => {
    expect(passRowLabels('non_collar_contour', 1)).toEqual(['1 · cut']);
  });
  it('pocket 0 passes → [] (degenerate)', () => {
    expect(passRowLabels('pocketing', 0)).toEqual([]);
  });
});
