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
 * Sample a NURBS spline into a polyline.  Uniformly samples `segments`+1
 * points across the curve's parameter range.
 */
export function tessellateSpline(
  controlPoints: Point[], knots: number[], degree: number, segments = 64,
): Point[] {
  if (controlPoints.length < degree + 1 || knots.length !== controlPoints.length + degree + 1) {
    // Malformed — fall back to control polygon.
    return controlPoints.map((p) => ({ x: p.x, y: p.y }));
  }
  const tStart = knots[degree];
  const tEnd = knots[knots.length - degree - 1];
  const points: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = tStart + ((tEnd - tStart) * i) / segments;
    points.push(evaluateSpline(t, controlPoints, knots, degree));
  }
  return points;
}

/**
 * Sample an ellipse into a polyline.  DXF ELLIPSE stores center,
 * `majorAxisEnd` (vector from center to end of major axis), `axisRatio`
 * (minor/major in [0..1]), and start/end parameters in radians on the
 * unrotated parametric ellipse.
 */
export function tessellateEllipse(
  center: Point, majorAxisEnd: Point, axisRatio: number,
  startParam: number, endParam: number, segments = 64,
): Point[] {
  const major = Math.hypot(majorAxisEnd.x, majorAxisEnd.y);
  const minor = major * axisRatio;
  const rot = Math.atan2(majorAxisEnd.y, majorAxisEnd.x);
  const cosR = Math.cos(rot), sinR = Math.sin(rot);

  // Allow CCW sweep including wrap-around.
  let sweep = endParam - startParam;
  while (sweep <= 0) sweep += 2 * Math.PI;

  const points: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = startParam + (sweep * i) / segments;
    const x = major * Math.cos(t);
    const y = minor * Math.sin(t);
    points.push({
      x: center.x + x * cosR - y * sinR,
      y: center.y + x * sinR + y * cosR,
    });
  }
  return points;
}
