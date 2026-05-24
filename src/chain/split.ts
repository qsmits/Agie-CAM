import type { Entity, Point, PolylineVertex } from '../dxf/types';
import { distance, pointOnCircle, angleOfPoint } from './geometry';

/**
 * Expand entities with touch points along their body into smaller sub-entities,
 * so they can participate in chain detection at the touch positions.
 *
 *   - CIRCLE: split into N arcs at touch points on the circumference
 *   - closed POLYLINE: split into N sub-polylines at touched vertices
 *   - ARC: split into N+1 sub-arcs at touch points along the arc body
 *     (touches at the arc's own startAngle/endAngle are ignored — those are
 *     already chain-connectable endpoints)
 *
 * Caller contract:
 *   - If `entities` is a single entity (lone), it is returned unchanged
 *     (handled as a lone closed chain or trivially as a single open entity).
 *   - A CIRCLE / closed POLYLINE with fewer than 2 touch points is returned
 *     unchanged; orderChain will surface it as invalid.
 *   - Touch points on closed POLYLINEs are assumed to snap to existing vertices
 *     within tolerance. Mid-edge polyline touches are not yet supported.
 */
export function expandClosedEntities(entities: Entity[], tolerance: number): Entity[] {
  if (entities.length <= 1) return entities;

  type EP = { ownerId: string; point: Point };
  const openEndpoints: EP[] = [];
  for (const e of entities) {
    if (isClosed(e)) continue;
    for (const p of endpointsOfOpen(e)) openEndpoints.push({ ownerId: e.id, point: p });
  }

  const out: Entity[] = [];
  for (const e of entities) {
    if (e.type === 'CIRCLE') {
      const touchAngles: number[] = [];
      for (const ep of openEndpoints) {
        if (Math.abs(distance(ep.point, e.center) - e.radius) <= tolerance) {
          touchAngles.push(normalizeAngle(angleOfPoint(e.center, ep.point)));
        }
      }
      const uniq = uniqueByTolerance(touchAngles, tolerance / e.radius);
      if (uniq.length < 2) {
        out.push(e);
      } else {
        out.push(...splitCircle(e, uniq));
      }
      continue;
    }
    if (e.type === 'ARC') {
      // Collect touches strictly INSIDE the arc body (excluding its endpoints).
      const arcStart = normalizeAngle(e.startAngle);
      const arcEnd = normalizeAngle(e.endAngle);
      const angleTol = tolerance / Math.max(e.radius, 1e-9);
      const interiorTouches: number[] = [];
      for (const ep of openEndpoints) {
        if (Math.abs(distance(ep.point, e.center) - e.radius) > tolerance) continue;
        const a = normalizeAngle(angleOfPoint(e.center, ep.point));
        // Skip if this touch is at (within angle-tolerance of) either arc endpoint.
        if (angleClose(a, arcStart, angleTol) || angleClose(a, arcEnd, angleTol)) continue;
        // Skip if outside the arc's swept range.
        if (!angleInArc(a, arcStart, arcEnd, angleTol)) continue;
        interiorTouches.push(a);
      }
      const uniq = uniqueByTolerance(interiorTouches, angleTol);
      if (uniq.length === 0) {
        out.push(e);
      } else {
        out.push(...splitArcAtInteriorTouches(e, uniq));
      }
      continue;
    }
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed) {
      const indices: number[] = [];
      for (const ep of openEndpoints) {
        for (let i = 0; i < e.vertices.length; i++) {
          const v = e.vertices[i];
          if (distance(ep.point, v) <= tolerance) {
            indices.push(i);
            break;
          }
        }
      }
      const uniq = [...new Set(indices)].sort((a, b) => a - b);
      if (uniq.length < 2) {
        out.push(e);
      } else {
        out.push(...splitClosedPolyline(e, uniq));
      }
      continue;
    }
    out.push(e);
  }
  return out;
}

function isClosed(e: Entity): boolean {
  if (e.type === 'CIRCLE') return true;
  if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed) return true;
  return false;
}

function endpointsOfOpen(e: Entity): Point[] {
  switch (e.type) {
    case 'LINE': return [e.start, e.end];
    case 'ARC': return [
      pointOnCircle(e.center, e.radius, e.startAngle),
      pointOnCircle(e.center, e.radius, e.endAngle),
    ];
    case 'LWPOLYLINE':
    case 'POLYLINE':
      // (Caller filters out closed polylines.)
      return [e.vertices[0], e.vertices[e.vertices.length - 1]];
    case 'CIRCLE':
      return [];
  }
}

function normalizeAngle(a: number): number {
  let x = a % (2 * Math.PI);
  if (x < 0) x += 2 * Math.PI;
  return x;
}

function uniqueByTolerance(values: number[], epsilon: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]) > epsilon) out.push(v);
  }
  return out;
}

function splitCircle(
  circle: Extract<Entity, { type: 'CIRCLE' }>,
  sortedAngles: number[],
): Entity[] {
  const arcs: Entity[] = [];
  for (let i = 0; i < sortedAngles.length; i++) {
    const start = sortedAngles[i];
    let end = sortedAngles[(i + 1) % sortedAngles.length];
    if (end <= start) end += 2 * Math.PI;
    arcs.push({
      id: `${circle.id}.a${i}`,
      type: 'ARC',
      layer: circle.layer,
      center: circle.center,
      radius: circle.radius,
      startAngle: start,
      endAngle: end,
    });
  }
  return arcs;
}

function angleClose(a: number, b: number, eps: number): boolean {
  let d = Math.abs(a - b);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d <= eps;
}

/**
 * Is angle `a` (normalised to [0, 2π)) inside the CCW arc from `start` to `end`?
 * DXF arcs sweep CCW from startAngle to endAngle; wrap-around at 2π is allowed.
 */
function angleInArc(a: number, start: number, end: number, eps: number): boolean {
  const sweep = end >= start ? end - start : end + 2 * Math.PI - start;
  const offset = a >= start ? a - start : a + 2 * Math.PI - start;
  return offset >= -eps && offset <= sweep + eps;
}

function splitArcAtInteriorTouches(
  arc: Extract<Entity, { type: 'ARC' }>,
  interiorAngles: number[],
): Entity[] {
  // Walk the arc CCW from startAngle to endAngle, cutting at each interior touch.
  const start = arc.startAngle;
  const end = arc.endAngle;
  const sweep = end >= start ? end - start : end + 2 * Math.PI - start;

  // Map each interior touch to its offset from startAngle (in [0, sweep]).
  const offsets = interiorAngles
    .map((a) => {
      const offset = a >= start ? a - start : a + 2 * Math.PI - start;
      // If somehow >= 2π, wrap back.
      return ((offset % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    })
    .filter((o) => o > 0 && o < sweep)
    .sort((a, b) => a - b);

  const cutPoints: number[] = [0, ...offsets, sweep];
  const out: Entity[] = [];
  for (let i = 0; i < cutPoints.length - 1; i++) {
    out.push({
      id: `${arc.id}.a${i}`,
      type: 'ARC',
      layer: arc.layer,
      center: arc.center,
      radius: arc.radius,
      startAngle: start + cutPoints[i],
      endAngle: start + cutPoints[i + 1],
    });
  }
  return out;
}

function splitClosedPolyline(
  poly: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  sortedIndices: number[],
): Entity[] {
  const n = poly.vertices.length;
  const parts: Entity[] = [];
  for (let i = 0; i < sortedIndices.length; i++) {
    const startIdx = sortedIndices[i];
    const endIdx = sortedIndices[(i + 1) % sortedIndices.length];
    const subVerts: PolylineVertex[] = [];
    let k = startIdx;
    // Collect vertices walking forward through the polyline, wrapping at n.
    while (true) {
      subVerts.push(poly.vertices[k]);
      if (k === endIdx && subVerts.length > 1) break;
      k = (k + 1) % n;
      if (subVerts.length > n + 1) throw new Error('polyline split: infinite loop');
    }
    parts.push({
      id: `${poly.id}.s${i}`,
      type: poly.type,
      layer: poly.layer,
      vertices: subVerts,
      closed: false,
    });
  }
  return parts;
}
