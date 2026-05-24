import type { Entity, Point, PolylineVertex } from '../dxf/types';
import { distance, pointOnCircle, angleOfPoint } from './geometry';

/**
 * Expand closed entities (CIRCLE, closed POLYLINE) into open arcs / sub-polylines
 * at every point where another selected entity's endpoint touches their boundary.
 *
 * Caller contract:
 *   - If `entities` is a single closed entity (lone), it is returned unchanged
 *     (handled as a lone closed chain by orderChain).
 *   - A closed entity with fewer than 2 touch points is also returned unchanged;
 *     orderChain will then surface it as invalid.
 *   - Touch points are assumed to snap to existing polyline vertices within
 *     tolerance. Touches mid-edge are not supported in v1.1.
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
