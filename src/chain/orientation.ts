/**
 * Arc-aware signed area for resolved closed walks.
 *
 * Standard shoelace on nodePoints ignores arc bulge — for arc-dominated
 * contours (lone CIRCLE, two-arc chain, reflex arcs) it gives the wrong sign.
 *
 * This module computes the TRUE signed area of the actual swept path by
 * accumulating both the chord-shoelace contribution and the circular-segment
 * area for every arc-type segment in the walk.
 *
 * Sign convention (DXF / math coords, Y up):
 *   positive area → CCW traversal
 *   negative area → CW traversal
 */

import type { ResolvedClosed } from './resolve';
import type { Entity } from '../dxf/types';
import { bulgeToArc, normalizeSweep, pointOnCircle } from './geometry';

const TAU = 2 * Math.PI;

/**
 * Minimum enclosed area (mm²) below which a contour is considered degenerate.
 *
 * FP noise budget: ~100 segments at 300 mm scale contributes roughly 4e-9 mm²
 * of accumulated floating-point error, giving >250× headroom below this
 * threshold.  A real contour with any enclosed area will always be well above
 * 1e-6 mm²; only true fold-back or zero-area degenerate chains fall below it.
 */
export const AREA_EPS = 1e-6;

/**
 * Circular-segment area contribution for an arc traversed with included
 * (swept) angle theta and radius R.
 *
 * The formula for the area of a circular segment:
 *   A_seg = (R² / 2) · (θ − sin θ)
 *
 * This is the area BEYOND the chord from arc-start to arc-end.  It is
 * positive when the arc bows to the LEFT of the chord (CCW arc),
 * negative when bowing right (CW arc).
 *
 * @param R     Arc radius
 * @param theta Signed included angle: positive = CCW arc, negative = CW arc
 */
function circularSegmentArea(R: number, theta: number): number {
  const absTheta = Math.abs(theta);
  const segArea = (R * R / 2) * (absTheta - Math.sin(absTheta));
  // Sign: CCW arc (theta > 0) bows left of Pa→Pb → adds positive area in
  // the path's shoelace sum.  CW arc → subtracts.
  return theta >= 0 ? segArea : -segArea;
}

/**
 * Compute the signed area contribution of one walk step.
 *
 * Returns: { chordArea: number, arcExtra: number }
 *   chordArea = shoelace contribution of the chord from step start to step end
 *   arcExtra  = circular-segment extra area beyond the chord (0 for lines)
 *
 * The total signed area = (1/2) * Σ(chordArea) + Σ(arcExtra).
 * Wait — the standard formula is area = (1/2) Σ (x_i·y_{i+1} − x_{i+1}·y_i),
 * so we need to accumulate RAW shoelace cross-products (not halved) and halve once.
 * circularSegmentArea already gives the geometric segment area, so we accumulate
 * it directly (it's already the full area of the segment, not the cross-product).
 */
type StepContrib = {
  /** Raw shoelace cross-product x_a*y_b - x_b*y_a for the chord from step-start to step-end */
  shoelaceCross: number;
  /** Circular-segment area beyond the chord (signed) */
  arcSegArea: number;
};

/** Signed theta (CCW positive) for an ARC entity traversed in a given direction. */
function arcSignedTheta(
  startAngle: number,
  endAngle: number,
  reversed: boolean,
): number {
  if (!reversed) {
    // DXF ARC goes CCW from startAngle to endAngle.
    const sweep = normalizeSweep(endAngle - startAngle);
    return sweep; // positive = CCW
  } else {
    // Reversed: traversed CW from endAngle back to startAngle.
    // The magnitude of the sweep is the same as the forward direction; only
    // the sign flips (CW instead of CCW).
    const sweep = normalizeSweep(endAngle - startAngle);
    return -sweep; // negative = CW
  }
}

function stepContribution(entity: Entity, reversed: boolean): StepContrib {
  switch (entity.type) {
    case 'LINE': {
      // No arc component.
      const pa = reversed ? entity.end : entity.start;
      const pb = reversed ? entity.start : entity.end;
      return {
        shoelaceCross: pa.x * pb.y - pb.x * pa.y,
        arcSegArea: 0,
      };
    }

    case 'ARC': {
      const pa = pointOnCircle(entity.center, entity.radius,
        reversed ? entity.endAngle : entity.startAngle);
      const pb = pointOnCircle(entity.center, entity.radius,
        reversed ? entity.startAngle : entity.endAngle);
      const theta = arcSignedTheta(entity.startAngle, entity.endAngle, reversed);
      return {
        shoelaceCross: pa.x * pb.y - pb.x * pa.y,
        arcSegArea: circularSegmentArea(entity.radius, theta),
      };
    }

    case 'CIRCLE': {
      // A lone CIRCLE sweeps the full 2π.
      // When not reversed: CCW → area = +πR² (positive).
      // When reversed: CW → area = −πR².
      // There is no meaningful "chord" for a full circle; the shoelace cross
      // product for a full-circle chord (same start/end point) is 0.  The
      // entire area comes from the full circular segment (which is the disk).
      //
      // circularSegmentArea with theta = ±2π:
      //   abs_theta = 2π, sin(2π) = 0
      //   segArea = (R²/2)(2π) = πR²  ✓
      const theta = reversed ? -TAU : TAU;
      return {
        shoelaceCross: 0, // same start/end → cross product = 0
        arcSegArea: circularSegmentArea(entity.radius, theta),
      };
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      // Sum contributions of every segment in the polyline.
      const vs = reversed ? [...entity.vertices].reverse() : entity.vertices;
      let shoelaceCross = 0;
      let arcSegArea = 0;

      const processSegment = (aIdx: number, bIdx: number) => {
        const a = vs[aIdx];
        const b = vs[bIdx];
        // Bulge: for reversed traversal the bulge sign flips.
        // In reversed mode, vs[] is already reversed. The bulge on a vertex
        // applies to the segment LEAVING that vertex in the ORIGINAL direction.
        // When reversed, the segment leaving vs[i] (reversed array) corresponds
        // to the INCOMING segment in the original, so we take the bulge from
        // the ORIGINAL next vertex — which is vs[i+1] in reversed order.
        const rawBulge = reversed
          ? -(vs[aIdx + 1]?.bulge ?? 0) // original "outgoing" vertex for this chord
          : (a.bulge ?? 0);
        const pa = { x: a.x, y: a.y };
        const pb = { x: b.x, y: b.y };
        shoelaceCross += pa.x * pb.y - pb.x * pa.y;
        if (rawBulge !== 0) {
          const arc = bulgeToArc(pa, pb, rawBulge);
          // arc.ccw tells us if the arc goes CCW (bulge > 0).
          // The signed theta from bulge: |theta| = 4 * atan(|bulge|),
          // positive if CCW, negative if CW.
          const absTheta = 4 * Math.atan(Math.abs(rawBulge));
          const theta = arc.ccw ? absTheta : -absTheta;
          arcSegArea += circularSegmentArea(arc.radius, theta);
        }
      };

      for (let i = 0; i < vs.length - 1; i++) {
        processSegment(i, i + 1);
      }
      if (entity.closed && vs.length > 0) {
        // Closing segment: last vertex back to first.
        // In reversed mode, vs is already flipped so the closing segment
        // goes from original-vertex-0 back to original-vertex-last.
        // The bulge to use:
        //   Forward: bulge of vs[last] (outgoing from last toward first)
        //   Reversed: bulge of original first vertex (= vs[0] in reversed order),
        //             sign flipped.
        const lastIdx = vs.length - 1;
        const closingBulge = reversed
          ? -(vs[0].bulge ?? 0) // original vertex[0]'s outgoing bulge, flipped
          : (vs[lastIdx].bulge ?? 0);
        const pa = { x: vs[lastIdx].x, y: vs[lastIdx].y };
        const pb = { x: vs[0].x, y: vs[0].y };
        shoelaceCross += pa.x * pb.y - pb.x * pa.y;
        if (closingBulge !== 0) {
          const arc = bulgeToArc(pa, pb, closingBulge);
          const absTheta = 4 * Math.atan(Math.abs(closingBulge));
          const theta = arc.ccw ? absTheta : -absTheta;
          arcSegArea += circularSegmentArea(arc.radius, theta);
        }
      }
      return { shoelaceCross, arcSegArea };
    }
  }
}

export type OrientationResult = {
  /** True if the walk traverses the contour counter-clockwise (DXF Y-up coords). */
  ccw: boolean;
  /** Signed area in mm².  Positive = CCW, negative = CW.
   *  Absolute value = geometric area enclosed by the contour. */
  area: number;
};

/**
 * Compute the true signed area of a resolved closed walk using arc-aware
 * geometry (chord shoelace + circular-segment contributions for every arc).
 *
 * Returns null for degenerate shapes where |area| < AREA_EPS — callers
 * should treat these as unresolvable and surface a validation error rather
 * than guessing the orientation.
 */
export function resolvedWalkOrientation(resolved: ResolvedClosed): OrientationResult | null {
  let totalShoelaceCross = 0;
  let totalArcSegArea = 0;

  for (const step of resolved.walk) {
    const c = stepContribution(step.entity, step.reversed);
    totalShoelaceCross += c.shoelaceCross;
    totalArcSegArea += c.arcSegArea;
  }

  // True area = (1/2) * Σ shoelace_cross + Σ circular_segment_areas
  const area = totalShoelaceCross / 2 + totalArcSegArea;

  if (Math.abs(area) < AREA_EPS) return null;

  return { ccw: area > 0, area };
}
