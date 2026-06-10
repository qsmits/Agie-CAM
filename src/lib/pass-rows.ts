// src/lib/pass-rows.ts
import type { CutSetup } from '../sbl/types';

/**
 * Derive display labels for pass child rows.
 *
 * Rules:
 *   - pocket, passes >= 2: '1 · rough', '2 · finish', '3 · finish', ...
 *   - pocket, 1 pass (or any other type, any passes): '1 · cut', '2 · cut', ...
 */
export function passRowLabels(
  cutType: CutSetup['cutType'],
  passes: number,
): string[] {
  const n = Math.max(0, Math.floor(passes));
  if (n === 0) return [];
  if (cutType === 'pocketing' && n >= 2) {
    return Array.from({ length: n }, (_, i) =>
      i === 0 ? `${i + 1} · rough` : `${i + 1} · finish`,
    );
  }
  return Array.from({ length: n }, (_, i) => `${i + 1} · cut`);
}
