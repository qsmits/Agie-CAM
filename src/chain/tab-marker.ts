/**
 * Tab-marker helper: compute a polyline approximating the last `sepCut` mm
 * of a closed chain walking from the start point in traversal direction.
 *
 * Machine semantics: the controller runs the closed contour from the chain
 * start, but stops `sepCut` mm BEFORE closing back to the start.  The
 * uncut section — from arc-length (L − sepCut) to L — is the tab.  Showing
 * it in the viewer helps users judge where to position the start point so
 * the tab lands in a safe location.
 *
 * @param resolved  A `ResolvedClosed` walk (kind === 'closed').
 * @param sepCut    Slug-retention tab length in mm (ID_SEPCUT).
 * @returns         Polyline as Point[] (at least 2 points) ending at
 *                  `resolved.startPoint`, or null when the marker would be
 *                  degenerate, misleading, or irrelevant.
 */

import type { Point } from '../dxf/types';
import type { ResolvedClosed } from './resolve';
import { pointOnCircle, normalizeSweep } from './geometry';

/** Clamp cap: refuse to show a tab that spans more than this fraction of the
 *  total perimeter, because at that point it gives more confusion than signal.
 *  The spec says 20%. */
const TAB_MAX_FRACTION = 0.2;

/** Approximate arc/line sampling density — a few points per mm. */
const SAMPLE_PER_MM = 3;

// ─── Geometry helpers ────────────────────────────────────────────────────────

/** Length of one entity step (line or arc) in a ResolvedStep. */
function stepLength(step: { entity: import('../dxf/types').Entity; reversed: boolean }): number {
  const e = step.entity;
  if (e.type === 'LINE') {
    const dx = e.end.x - e.start.x;
    const dy = e.end.y - e.start.y;
    return Math.hypot(dx, dy);
  }
  if (e.type === 'ARC') {
    // Sweep is always CCW in DXF; actual traversal direction doesn't matter
    // for length — just normalise end − start.
    const sweep = normalizeSweep(e.endAngle - e.startAngle);
    return sweep * e.radius;
  }
  if (e.type === 'CIRCLE') {
    return 2 * Math.PI * e.radius;
  }
  // POLYLINE / LWPOLYLINE
  if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
    const vs = e.vertices;
    let total = 0;
    const n = vs.length;
    const segCount = e.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const a = vs[i];
      const b = vs[(i + 1) % n];
      const bulge = a.bulge ?? 0;
      if (bulge === 0) {
        total += Math.hypot(b.x - a.x, b.y - a.y);
      } else {
        // Use bulgeToArc-equivalent inline to avoid importing a heavier module.
        const chord = Math.hypot(b.x - a.x, b.y - a.y);
        const halfChord = chord / 2;
        const s = halfChord * Math.abs(bulge);
        const r = (halfChord * halfChord + s * s) / (2 * s);
        // Included angle = 4 * atan(|bulge|)
        const theta = 4 * Math.atan(Math.abs(bulge));
        total += theta * r;
      }
    }
    return total;
  }
  return 0;
}

/**
 * Sample `count` evenly-spaced points along a step (from startFrac to endFrac
 * within the step's arc-length), inclusive on both ends.
 *
 * @param step        Resolved walk step (entity + reversed flag).
 * @param startFrac   Fraction into this step to start sampling (0–1).
 * @param endFrac     Fraction into this step to end sampling (0–1).
 * @param count       Number of sample points (>= 2).
 */
function sampleStep(
  step: { entity: import('../dxf/types').Entity; reversed: boolean },
  startFrac: number,
  endFrac: number,
  count: number,
): Point[] {
  const e = step.entity;
  const rev = step.reversed;
  const pts: Point[] = [];

  for (let i = 0; i < count; i++) {
    const t = count === 1 ? startFrac : startFrac + (endFrac - startFrac) * (i / (count - 1));
    pts.push(sampleAtFrac(e, rev, t));
  }
  return pts;
}

/** Sample one point at fraction `t` (0–1) along entity `e` in traversal direction. */
function sampleAtFrac(
  e: import('../dxf/types').Entity,
  reversed: boolean,
  t: number,
): Point {
  if (e.type === 'LINE') {
    const sx = reversed ? e.end.x : e.start.x;
    const sy = reversed ? e.end.y : e.start.y;
    const ex = reversed ? e.start.x : e.end.x;
    const ey = reversed ? e.start.y : e.end.y;
    return { x: sx + t * (ex - sx), y: sy + t * (ey - sy) };
  }

  if (e.type === 'ARC') {
    // DXF arcs are CCW; when reversed we traverse CW.
    const sweep = normalizeSweep(e.endAngle - e.startAngle);
    let angle: number;
    if (!reversed) {
      angle = e.startAngle + t * sweep;
    } else {
      // Traverse from endAngle back to startAngle (CW = decreasing angle).
      angle = e.endAngle - t * sweep;
    }
    return pointOnCircle(e.center, e.radius, angle);
  }

  if (e.type === 'CIRCLE') {
    // Lone circle: CCW by convention. reversed inverts direction.
    const startAngle = 0; // orderChain default; resolved may override via circleStartAngle
    const totalSweep = 2 * Math.PI;
    const angle = reversed
      ? startAngle - t * totalSweep
      : startAngle + t * totalSweep;
    return pointOnCircle(e.center, e.radius, angle);
  }

  if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
    return samplePolylineAtFrac(e, reversed, t);
  }

  return { x: 0, y: 0 };
}

function samplePolylineAtFrac(
  e: { type: 'LWPOLYLINE' | 'POLYLINE'; vertices: { x: number; y: number; bulge?: number }[]; closed: boolean },
  reversed: boolean,
  t: number,
): Point {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const n = vs.length;
  const segCount = e.closed ? n : n - 1;

  // Build cumulative arc-length per segment.
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    const bulge = (reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0));
    let len: number;
    if (bulge === 0) {
      len = Math.hypot(b.x - a.x, b.y - a.y);
    } else {
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      const halfChord = chord / 2;
      const s = halfChord * Math.abs(bulge);
      const r = (halfChord * halfChord + s * s) / (2 * s);
      len = 4 * Math.atan(Math.abs(bulge)) * r;
    }
    segLens.push(len);
    total += len;
  }

  const targetLen = t * total;
  let cum = 0;
  for (let i = 0; i < segCount; i++) {
    const next = cum + segLens[i];
    if (next >= targetLen || i === segCount - 1) {
      const frac = segLens[i] > 0 ? (targetLen - cum) / segLens[i] : 0;
      const a = vs[i];
      const b = vs[(i + 1) % n];
      const bulge = (reversed ? -(a.bulge ?? 0) : (a.bulge ?? 0));
      if (bulge === 0) {
        return { x: a.x + frac * (b.x - a.x), y: a.y + frac * (b.y - a.y) };
      }
      // For bulge segments, interpolate along the arc.
      return sampleBulgeArcAtFrac(a, b, bulge, frac);
    }
    cum = next;
  }
  return { x: vs[vs.length - 1].x, y: vs[vs.length - 1].y };
}

function sampleBulgeArcAtFrac(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bulge: number,
  frac: number,
): Point {
  const ccw = bulge > 0;
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  const halfChord = chord / 2;
  const s = halfChord * Math.abs(bulge);
  const r = (halfChord * halfChord + s * s) / (2 * s);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const d = r - s;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = chord || 1;
  const perpX = -dy / len;
  const perpY = dx / len;
  const sign = ccw ? 1 : -1;
  const center = { x: mid.x + sign * d * perpX, y: mid.y + sign * d * perpY };
  const startAngle = Math.atan2(a.y - center.y, a.x - center.x);
  const endAngle = Math.atan2(b.y - center.y, b.x - center.x);
  const sweep = ccw
    ? normalizeSweep(endAngle - startAngle)
    : normalizeSweep(startAngle - endAngle);
  const angle = ccw
    ? startAngle + frac * sweep
    : startAngle - frac * sweep;
  return pointOnCircle(center, r, angle);
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Returns a polyline of sample points approximating the last `sepCut` mm
 * of the closed chain (the tab), ending at `resolved.startPoint`.
 *
 * Returns null when:
 *  - sepCut <= 0
 *  - chain is degenerate (no steps, zero total length)
 *  - sepCut >= total length
 *  - sepCut > TAB_MAX_FRACTION * total length (misleading; clamp to null)
 */
export function tabMarkerPolyline(resolved: ResolvedClosed, sepCut: number): Point[] | null {
  if (sepCut <= 0) return null;

  const walk = resolved.walk;
  if (walk.length === 0) return null;

  // Compute total arc-length and per-step lengths.
  const stepLens: number[] = walk.map(stepLength);
  const totalLength = stepLens.reduce((a, b) => a + b, 0);
  if (totalLength <= 0) return null;
  if (sepCut >= totalLength) return null;

  // Cap: if sepCut would span more than 20% of the perimeter, skip the marker.
  if (sepCut > TAB_MAX_FRACTION * totalLength) return null;

  // The tab spans arc-lengths [L − sepCut, L] measured from the chain start.
  // Find which step that range starts in.
  const tabStartArcLen = totalLength - sepCut;

  // Walk forward through steps to find the step containing tabStartArcLen.
  let cumLen = 0;
  const points: Point[] = [];

  for (let i = 0; i < walk.length; i++) {
    const stepLen = stepLens[i];
    const stepStartArcLen = cumLen;
    const stepEndArcLen = cumLen + stepLen;

    // Does any part of the tab fall within this step?
    const overlapStart = Math.max(tabStartArcLen, stepStartArcLen);
    const overlapEnd = stepEndArcLen; // always take to the end of each covered step

    if (overlapEnd <= tabStartArcLen) {
      // This step ends before the tab starts — skip entirely.
      cumLen = stepEndArcLen;
      continue;
    }

    // How many sample points to use for this step's overlap?
    const overlapLen = overlapEnd - overlapStart;
    const nSamples = Math.max(2, Math.ceil(overlapLen * SAMPLE_PER_MM));

    // Fractions within this step for the overlap.
    const fracStart = stepLen > 0 ? (overlapStart - stepStartArcLen) / stepLen : 0;
    const fracEnd = stepLen > 0 ? 1.0 : 0;

    const stepPoints = sampleStep(walk[i], fracStart, fracEnd, nSamples);

    if (points.length === 0) {
      points.push(...stepPoints);
    } else {
      // Avoid duplicating the junction point between steps.
      points.push(...stepPoints.slice(1));
    }

    cumLen = stepEndArcLen;
  }

  if (points.length < 2) return null;
  return points;
}
