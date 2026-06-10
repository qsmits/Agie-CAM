// src/chain/pierce.ts
/**
 * Auto-pierce placement for wire EDM lead-in.
 *
 * Rules:
 *   - pierce point = start + wasteSideNormal * entryLength   (perpendicular / library)
 *   - pierce point = start + n*R - t*R = center - t*R        (tangent, quarter-arc)
 *   - degenerate chain (zero-length tangent) → chain start, no NaN
 *
 * Containment-aware retry (CLOSED chains only):
 *   For die/pocket: waste side = inside → pierce must be INSIDE the contour.
 *   For punch:      waste side = outside → pierce must be OUTSIDE the contour.
 *   If the uncorrected candidate lands on the wrong side, R is halved up to 4
 *   times. If tangent mode still fails after all halvings, perpendicular mode is
 *   tried with the same halving ladder. A point that still fails → chain start
 *   fallback (export validation will flag it).
 *   Open chains: no containment check (no inside/outside).
 */
import type { Point } from '../dxf/types';
import type { Entity } from '../dxf/types';
import type { ResolvedToolpath } from './resolve';
import type { CutSetup } from '../sbl/types';
import { resolveCompSide } from '../sbl/emit';
import { isInsideClosedChain } from './contain';
import type { ResolvedClosed } from './resolve';

// ── Geometry helpers ────────────────────────────────────────────────────────

export function normalize(p: Point): Point {
  const len = Math.hypot(p.x, p.y);
  return len < 1e-9 ? { x: 1, y: 0 } : { x: p.x / len, y: p.y / len };
}

/**
 * Unit tangent of the cut direction at the very start of a walk step.
 * Handles LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE.
 *
 * Returns `{ x:0, y:0 }` as a **sentinel** when the first entity is
 * zero-length or degenerate (e.g. LINE start === end, ARC/CIRCLE radius < 1e-9,
 * polyline with fewer than 2 vertices). Callers must check for this sentinel
 * before using the result as a direction vector.
 *
 * For all other cases returns a proper unit vector.
 */
export function tangentAtChainStart(
  step: { entity: Entity; reversed: boolean },
  circleStartAngle?: number,
): Point {
  const e = step.entity;
  if (e.type === 'LINE') {
    const [a, b] = step.reversed ? [e.end, e.start] : [e.start, e.end];
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 1e-9) return { x: 0, y: 0 }; // degenerate sentinel
    return normalize({ x: dx, y: dy });
  }
  if (e.type === 'ARC') {
    if ((e.radius ?? 0) < 1e-9) return { x: 0, y: 0 }; // degenerate sentinel
    const ang = step.reversed ? e.endAngle : e.startAngle;
    return step.reversed
      ? { x: Math.sin(ang), y: -Math.cos(ang) }
      : { x: -Math.sin(ang), y: Math.cos(ang) };
  }
  if (e.type === 'CIRCLE') {
    if ((e.radius ?? 0) < 1e-9) return { x: 0, y: 0 }; // degenerate sentinel
    const ang = circleStartAngle ?? 0;
    return step.reversed
      ? { x: Math.sin(ang), y: -Math.cos(ang) }
      : { x: -Math.sin(ang), y: Math.cos(ang) };
  }
  if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
    const vs = step.reversed ? [...e.vertices].reverse() : e.vertices;
    if (vs.length < 2) return { x: 0, y: 0 }; // degenerate sentinel
    const dx = vs[1].x - vs[0].x, dy = vs[1].y - vs[0].y;
    if (Math.hypot(dx, dy) < 1e-9) return { x: 0, y: 0 }; // degenerate sentinel
    return normalize({ x: dx, y: dy });
  }
  return { x: 1, y: 0 };
}

/**
 * The unit normal pointing toward the waste side, given the cut tangent `t`,
 * comp choice, and CCW sense.
 *
 * Waste side resolution:
 *   - Uses resolveCompSide(comp, ccw) to get c_left / c_right.
 *   - c_left  (die/CCW, punch/CW): waste = left of travel  → n = (-t.y,  t.x)
 *   - c_right (punch/CCW, die/CW): waste = right of travel → n = ( t.y, -t.x)
 *
 * For explicit 'left'/'right' comp, ccw is ignored:
 *   - 'left'  → n = (-t.y,  t.x)
 *   - 'right' → n = ( t.y, -t.x)
 *
 * @constraint `comp='none'` is silently mapped to `'die'` so this function
 * remains total (never throws). In practice `comp='none'` is rejected by the
 * export-gate validation before pierce placement is ever reached, so this
 * mapping is a safety net only and its exact output should not be relied upon.
 */
export function wasteSideNormal(
  t: Point,
  comp: CutSetup['comp'],
  ccw: boolean,
): Point {
  let side: 'left' | 'right';
  if (comp === 'left') {
    side = 'left';
  } else if (comp === 'right') {
    side = 'right';
  } else {
    // punch / die — derive from ccw via SBL emitter logic (c_left / c_right)
    const sblSide = resolveCompSide(comp === 'none' ? 'die' : comp, ccw);
    side = sblSide === 'c_left' ? 'left' : 'right';
  }
  return side === 'left'
    ? { x: -t.y, y:  t.x }   // 90° CCW from t
    : { x:  t.y, y: -t.x };  // 90° CW  from t
}

// ── Containment helpers ─────────────────────────────────────────────────────

/**
 * Determine whether the pierce point should be INSIDE the closed contour.
 *
 * Die / pocket: the wire waste is always inside the contour, so the pierce
 * hole must be drilled inside — regardless of walk direction (CCW or CW).
 *   die/CCW → c_left  (kerf left  of travel → waste inside) → pierce inside ✓
 *   die/CW  → c_right (kerf right of travel → waste inside) → pierce inside ✓
 *
 * Punch: the wire waste is always outside the contour.
 *   punch/CCW → c_right → waste outside → pierce outside ✓
 *   punch/CW  → c_left  → waste outside → pierce outside ✓
 *
 * Explicit 'left'/'right': intent is unknown without knowing the orientation.
 * We derive it from ccw:
 *   For a CCW contour, left-of-travel points inward → 'left' ⟹ inside = true.
 *   For a CW  contour, left-of-travel points outward → 'left' ⟹ inside = false.
 *   'right' is the complement: inside = !ccw.
 *
 * `comp='none'` is silently mapped to 'die' (same safety-net as wasteSideNormal).
 */
export function pierceInsideExpected(comp: CutSetup['comp'], ccw: boolean): boolean {
  if (comp === 'die' || comp === 'none') return true;
  if (comp === 'punch') return false;
  // comp === 'left' | 'right'
  // CCW contour: left-of-travel is inward; CW contour: left-of-travel is outward.
  if (comp === 'left') return ccw;
  return !ccw; // 'right'
}

/**
 * Compute a candidate pierce point for perpendicular mode with the given R.
 */
function candidatePerp(start: Point, n: Point, R: number): Point {
  return { x: start.x + n.x * R, y: start.y + n.y * R };
}

/**
 * Compute a candidate pierce point for tangent (quarter-arc) mode with the given R.
 * pierce = start + n*R - t*R
 */
function candidateTangent(start: Point, n: Point, t: Point, R: number): Point {
  const cx = start.x + n.x * R;
  const cy = start.y + n.y * R;
  return { x: cx - t.x * R, y: cy - t.y * R };
}

/**
 * Try a halving ladder for the given compute function.
 * Returns the first candidate that satisfies the containment expectation, or
 * null if none do after maxHalvings attempts.
 *
 * @param computeFn   Function from R → candidate point.
 * @param R           Initial lead radius.
 * @param maxHalvings Number of halvings to attempt (each halves R).
 * @param wantInside  Whether the point should be inside (true) or outside (false).
 * @param resolved    The closed contour to test against.
 */
function tryHalvingLadder(
  computeFn: (r: number) => Point,
  R: number,
  maxHalvings: number,
  wantInside: boolean,
  resolved: ResolvedClosed,
): Point | null {
  for (let i = 0; i <= maxHalvings; i++) {
    const r = R / Math.pow(2, i);
    const candidate = computeFn(r);
    const inside = isInsideClosedChain(candidate, resolved);
    if (inside === null) return candidate; // can't sample → accept
    if (inside === wantInside) return candidate;
  }
  return null;
}

/**
 * Compute the auto-placed pierce point from lead-in settings.
 *
 * @param resolved   The resolved toolpath (open or closed).
 * @param cut        CutSetup for this toolpath.
 * @param ccw        True if the chain walks CCW. For open chains, ignored (left/right are explicit).
 */
export function autoPiercePoint(
  resolved: Extract<ResolvedToolpath, { kind: 'open' | 'closed' }>,
  cut: CutSetup,
  ccw: boolean,
): Point {
  const start = resolved.startPoint;
  if (resolved.walk.length === 0) return { ...start };

  const circleStartAngle = resolved.kind === 'closed' ? resolved.circleStartAngle : undefined;
  const t = tangentAtChainStart(resolved.walk[0], circleStartAngle);

  // If tangent degenerated (zero-length first entity), fall back to chain start.
  if (Math.abs(t.x) < 1e-9 && Math.abs(t.y) < 1e-9) return { ...start };

  const R = cut.entry.leadLength;

  // library mode: place at same position as perpendicular (the controller
  // generates its own geometry; we just need a valid drill location).
  const mode = cut.entry.mode === 'library' ? 'perpendicular' : cut.entry.mode;

  const n = wasteSideNormal(t, cut.comp, ccw);

  // ── Open chains: no containment check ──────────────────────────────────────
  if (resolved.kind !== 'closed') {
    if (mode === 'perpendicular') {
      return candidatePerp(start, n, R);
    }
    return candidateTangent(start, n, t, R);
  }

  // ── Closed chains: containment-aware retry ──────────────────────────────────
  const wantInside = pierceInsideExpected(cut.comp, ccw);

  const MAX_HALVINGS = 4;
  const closedResolved = resolved; // TypeScript narrowing

  if (mode === 'perpendicular') {
    const result = tryHalvingLadder(
      (r) => candidatePerp(start, n, r),
      R,
      MAX_HALVINGS,
      wantInside,
      closedResolved,
    );
    return result ?? { ...start };
  }

  // tangent mode: try tangent halving ladder, then fall back to perp halving.
  const tangentResult = tryHalvingLadder(
    (r) => candidateTangent(start, n, t, r),
    R,
    MAX_HALVINGS,
    wantInside,
    closedResolved,
  );
  if (tangentResult !== null) return tangentResult;

  // Tangent mode exhausted — fall back to perpendicular halving.
  const perpResult = tryHalvingLadder(
    (r) => candidatePerp(start, n, r),
    R,
    MAX_HALVINGS,
    wantInside,
    closedResolved,
  );
  return perpResult ?? { ...start };
}

/**
 * Resolve the effective pierce point for a toolpath:
 *   - if `manualPoint` is set → return it (manual override)
 *   - else → compute auto
 */
export function resolvePiercePoint(
  resolved: Extract<ResolvedToolpath, { kind: 'open' | 'closed' }>,
  cut: CutSetup,
  ccw: boolean,
  manualPoint: Point | null,
): Point {
  if (manualPoint !== null) return manualPoint;
  return autoPiercePoint(resolved, cut, ccw);
}
