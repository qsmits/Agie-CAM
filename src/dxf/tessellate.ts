import type { Point } from './types';

/**
 * Evaluate a NURBS curve at parameter `t` using De Boor's algorithm.
 * `degree` is the polynomial degree (3 for cubic), `knots` is the knot
 * vector of length `controlPoints.length + degree + 1`.
 */
export function evaluateSpline(
  t: number, controlPoints: Point[], knots: number[], degree: number,
): Point {
  const n = controlPoints.length - 1;
  // Find the knot span k such that knots[k] <= t < knots[k+1].
  let k = degree;
  while (k < n && t >= knots[k + 1]) k++;

  // Initialize working array of degree+1 control points around the span.
  const d: Point[] = [];
  for (let j = 0; j <= degree; j++) {
    const cp = controlPoints[k - degree + j];
    d.push({ x: cp.x, y: cp.y });
  }

  // De Boor recursion.
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = k - degree + j;
      const denom = knots[i + degree - r + 1] - knots[i];
      const alpha = denom === 0 ? 0 : (t - knots[i]) / denom;
      d[j] = {
        x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
        y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
      };
    }
  }
  return d[degree];
}

/**
 * Synthesize a clamped uniform knot vector for `n` control points at
 * `degree`.  Resulting vector has length n + degree + 1.
 * Internal knots are evenly spaced in [0..1]; endpoints are clamped
 * (repeated degree+1 times).
 */
export function clampedUniformKnots(n: number, degree: number): number[] {
  const m = n + degree + 1; // total knot count
  const knots: number[] = new Array(m).fill(0);
  const interior = m - 2 * (degree + 1); // number of interior knots
  for (let i = 0; i <= degree; i++) knots[i] = 0;
  for (let i = 0; i <= degree; i++) knots[m - 1 - i] = 1;
  for (let i = 0; i < interior; i++) {
    knots[degree + 1 + i] = (i + 1) / (interior + 1);
  }
  return knots;
}

/**
 * Sample a NURBS spline into a polyline.  Uniformly samples `segments`+1
 * points across the curve's parameter range.
 *
 * If knots are missing or mismatched: synthesize a clamped uniform knot
 * vector (recoverable case).  Truly malformed (controlPoints < degree+1)
 * → returns null and the caller should record a skippedMap entry.
 */
export function tessellateSpline(
  controlPoints: Point[], knots: number[], degree: number, segments = 64,
): Point[] | null {
  if (controlPoints.length < degree + 1) {
    // Malformed — not enough control points to evaluate the curve.
    return null;
  }

  const expectedKnotCount = controlPoints.length + degree + 1;
  let useKnots = knots;

  if (knots.length !== expectedKnotCount) {
    // Synthesize clamped uniform knot vector.
    useKnots = clampedUniformKnots(controlPoints.length, degree);
  }

  const tStart = useKnots[degree];
  const tEnd = useKnots[useKnots.length - degree - 1];
  const points: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = tStart + ((tEnd - tStart) * i) / segments;
    points.push(evaluateSpline(t, controlPoints, useKnots, degree));
  }
  return points;
}

/**
 * Sample a periodic (closed) B-spline into a polyline without a duplicate
 * end point.  Uses an unclamped uniform knot vector so the curve genuinely
 * closes — the point at the start of the parameter range equals the point at
 * the end of the range (C^(degree-1) continuity through the wrap).
 *
 * Caller must already have wrapped `degree` control points:
 *   wrapped = originalCps.concat(originalCps.slice(0, degree))
 *
 * The unclamped knot vector is knots[i] = i for i in 0..n+degree (where
 * n = wrapped.length).  The valid evaluation range is [degree, n], which
 * traverses exactly one full period and returns to the start point.
 *
 * The returned array does NOT include a duplicate of the first point — the
 * caller emits closed:true and lets downstream close the loop.
 *
 * Returns null if the wrapped control-point count is less than degree+1
 * (malformed).
 */
export function tessellatePeriodicSpline(
  wrappedCps: Point[], degree: number, segments: number,
): Point[] | null {
  const n = wrappedCps.length; // wrapped count
  if (n < degree + 1) return null;

  // Uniform unclamped knot vector: knots[i] = i, length = n + degree + 1.
  const knotCount = n + degree + 1;
  const knots: number[] = [];
  for (let i = 0; i < knotCount; i++) knots.push(i);

  // Valid evaluation range: [degree, n].
  const tStart = degree;
  const tEnd = n;

  // Sample `segments` intervals → `segments` points (NOT segments+1, because
  // the point at t=tEnd is geometrically identical to t=tStart and should not
  // be emitted for a closed polyline).
  const points: Point[] = [];
  for (let i = 0; i < segments; i++) {
    const t = tStart + ((tEnd - tStart) * i) / segments;
    points.push(evaluateSpline(t, wrappedCps, knots, degree));
  }
  return points;
}

/**
 * Compute the number of uniform-parameter segments needed to keep the
 * chord-error (sagitta) below `maxSag` mm for an ellipse arc of given
 * semi-axes and sweep angle.  Capped at 4096.
 */
function ellipseSegmentCount(
  major: number, minor: number, sweep: number, maxSag = 0.002,
): number {
  // Bound by the larger semi-axis: true worst-case curvature is at the ends of the MAJOR axis (R_c = b²/a);
  // using max(a,b) as the radius bound is conservative for parametric-uniform sampling.
  // Sagitta for one chord of angle θ on a circle of radius R is R(1 - cos(θ/2)) ≈ Rθ²/8.
  // Solving: θ ≤ sqrt(8·s/R), segments = ceil(sweep / θ).
  const R = Math.max(major, minor);
  if (R <= 0 || maxSag <= 0) return 64;
  const theta = Math.sqrt(8 * maxSag / R);
  const n = Math.ceil(sweep / theta);
  return Math.min(Math.max(n, 4), 4096);
}

/**
 * Sample an ellipse into a polyline.  DXF ELLIPSE stores center,
 * `majorAxisEnd` (vector from center to end of major axis), `axisRatio`
 * (minor/major in [0..1]), and start/end parameters in radians on the
 * unrotated parametric ellipse.
 *
 * The returned array has N+1 vertices for open arcs and N vertices for
 * full (closed) ellipses (the wrap-around duplicate is omitted).
 *
 * `isClosed` is set to true when the caller should mark the resulting
 * polyline as closed.
 */
export function tessellateEllipse(
  center: Point, majorAxisEnd: Point, axisRatio: number,
  startParam: number, endParam: number,
): { points: Point[]; isClosed: boolean } {
  const major = Math.hypot(majorAxisEnd.x, majorAxisEnd.y);
  const minor = major * axisRatio;
  const rot = Math.atan2(majorAxisEnd.y, majorAxisEnd.x);
  const cosR = Math.cos(rot), sinR = Math.sin(rot);

  // Allow CCW sweep including wrap-around.
  let sweep = endParam - startParam;
  while (sweep <= 0) sweep += 2 * Math.PI;

  // Classify as closed when sweep is effectively 2π.
  const eps = 1e-6;
  const isClosed = Math.abs(sweep - 2 * Math.PI) < eps;

  const segments = ellipseSegmentCount(major, minor, sweep);
  // For closed ellipses emit exactly `segments` vertices (no duplicate wrap).
  const emitCount = isClosed ? segments : segments + 1;
  const points: Point[] = [];
  for (let i = 0; i < emitCount; i++) {
    const t = startParam + (sweep * i) / segments;
    const x = major * Math.cos(t);
    const y = minor * Math.sin(t);
    points.push({
      x: center.x + x * cosR - y * sinR,
      y: center.y + x * sinR + y * cosR,
    });
  }
  return { points, isClosed };
}
