// src/chain/contain.ts
/**
 * Containment helpers for closed contours.
 *
 * These functions are used by autoPiercePoint (pierce.ts) to verify that a
 * candidate pierce point lies on the correct side of a closed cut line, and
 * by export-validation (io/export-validation.ts) to enforce the same rule at
 * export time.
 *
 * Layering: src/chain/ → no imports from src/io/.
 */
import type { Point } from '../dxf/types';
import type { Entity } from '../dxf/types';
import type { ResolvedClosed, ResolvedStep } from './resolve';
import { distance, pointOnCircle } from './geometry';

// ---------------------------------------------------------------------------
// Polygon sampling — tessellate a closed resolved walk into a polygon
// ---------------------------------------------------------------------------

function normalizedSweep(from: number, to: number, ccw: boolean): number {
  let sweep = to - from;
  if (ccw) {
    while (sweep < 0) sweep += 2 * Math.PI;
  } else {
    while (sweep > 0) sweep -= 2 * Math.PI;
  }
  return sweep;
}

function sampleArc(
  center: Point,
  radius: number,
  startAngle: number,
  endAngle: number,
  reversed: boolean,
): Point[] {
  const from = reversed ? endAngle : startAngle;
  const to = reversed ? startAngle : endAngle;
  const sweep = normalizedSweep(from, to, !reversed);
  const steps = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 18)));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    points.push(pointOnCircle(center, radius, from + sweep * (i / steps)));
  }
  return points;
}

function sampleCircle(center: Point, radius: number): Point[] {
  const points: Point[] = [];
  const steps = 72;
  for (let i = 0; i < steps; i++) {
    points.push(pointOnCircle(center, radius, (2 * Math.PI * i) / steps));
  }
  return points;
}

export function sampleStep(step: ResolvedStep): Point[] {
  const e = step.entity;
  switch (e.type) {
    case 'LINE':
      return step.reversed ? [e.end, e.start] : [e.start, e.end];
    case 'ARC':
      return sampleArc(e.center, e.radius, e.startAngle, e.endAngle, step.reversed);
    case 'CIRCLE':
      return sampleCircle(e.center, e.radius);
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const vertices = e.vertices.map((v) => ({ x: v.x, y: v.y }));
      return step.reversed ? vertices.reverse() : vertices;
    }
  }
}

/**
 * Tessellate a closed resolved walk into a deduplicated polygon.
 * Arc and circle steps are sampled at 10° intervals (min 4 points per arc).
 * The closing duplicate vertex (if any) is removed.
 */
export function sampleClosedContour(resolved: ResolvedClosed): Point[] {
  const points: Point[] = [];
  for (const step of resolved.walk) {
    const stepPoints = sampleStep(step);
    for (const p of stepPoints) {
      const prev = points[points.length - 1];
      if (!prev || distance(prev, p) > 1e-9) points.push(p);
    }
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first && last && distance(first, last) <= 1e-9) points.pop();
  return points;
}

// ---------------------------------------------------------------------------
// Point-in-polygon (ray-casting) and distance helpers
// ---------------------------------------------------------------------------

export function pointInPolygon(p: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = (a.y > p.y) !== (b.y > p.y);
    if (crosses) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function distanceToPolygon(p: Point, polygon: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    best = Math.min(best, distancePointToSegment(p, polygon[i], polygon[(i + 1) % polygon.length]));
  }
  return best;
}

// ---------------------------------------------------------------------------
// Lone-circle fast path
// ---------------------------------------------------------------------------

export function loneCircle(
  resolved: ResolvedClosed,
): Extract<Entity, { type: 'CIRCLE' }> | null {
  if (resolved.walk.length !== 1) return null;
  const entity = resolved.walk[0].entity;
  return entity.type === 'CIRCLE' ? entity : null;
}

// ---------------------------------------------------------------------------
// High-level containment test
// ---------------------------------------------------------------------------

/**
 * Return true if `p` is INSIDE the closed contour defined by `resolved`.
 *
 * For a lone CIRCLE this uses the exact circle test.
 * For all other chains the contour is tessellated and the ray-casting
 * point-in-polygon algorithm is applied.
 *
 * Returns null when the contour cannot be sampled (fewer than 3 vertices
 * after tessellation) — callers should treat null as "unknown" and not
 * apply containment filtering.
 */
export function isInsideClosedChain(
  p: Point,
  resolved: ResolvedClosed,
): boolean | null {
  const circle = loneCircle(resolved);
  if (circle) {
    return distance(circle.center, p) < circle.radius;
  }

  const polygon = sampleClosedContour(resolved);
  if (polygon.length < 3) return null;
  return pointInPolygon(p, polygon);
}
