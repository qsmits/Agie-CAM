import type { Point } from '../dxf/types';

const TAU = 2 * Math.PI;

/**
 * Normalize an angular delta into [0, 2π).
 *
 * This is the canonical implementation shared by orientation.ts and measure.ts.
 * A zero sweep stays zero; any negative delta is wrapped up into [0, 2π).
 */
export function normalizeSweep(delta: number): number {
  let s = delta % TAU;
  if (s < 0) s += TAU;
  return s;
}

export function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function pointOnCircle(center: Point, r: number, angle: number): Point {
  return { x: center.x + r * Math.cos(angle), y: center.y + r * Math.sin(angle) };
}

export function angleOfPoint(center: Point, p: Point): number {
  return Math.atan2(p.y - center.y, p.x - center.x);
}

export type ArcGeometry = {
  center: Point;
  radius: number;
  startAngle: number;
  endAngle: number;
  ccw: boolean;
};

// Convert two vertices + bulge into arc geometry.  Bulge is the tangent of
// 1/4 of the included angle.  Positive bulge = CCW arc (left side of chord
// when looking from start to end).
export function bulgeToArc(start: Point, end: Point, bulge: number): ArcGeometry {
  const ccw = bulge > 0;
  const b = Math.abs(bulge);
  const chord = distance(start, end);
  const halfChord = chord / 2;
  // sagitta (height of arc above chord) = halfChord * b
  // radius from sagitta & halfChord: r = (halfChord^2 + s^2) / (2s)
  const s = halfChord * b;
  const radius = (halfChord * halfChord + s * s) / (2 * s);
  // Center is offset from chord midpoint along the perpendicular bisector.
  const mid: Point = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  // Distance from midpoint to center
  const d = radius - s;
  // Perpendicular direction (rotate chord 90 deg).  For CCW (bulge > 0), center
  // is on the LEFT of start->end direction.
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = chord || 1;
  const perpX = -dy / len;
  const perpY = dx / len;
  const sign = ccw ? 1 : -1;
  const center: Point = {
    x: mid.x + sign * d * perpX,
    y: mid.y + sign * d * perpY,
  };
  return {
    center,
    radius,
    startAngle: angleOfPoint(center, start),
    endAngle: angleOfPoint(center, end),
    ccw,
  };
}
