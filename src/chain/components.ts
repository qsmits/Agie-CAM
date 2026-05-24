import type { Entity, Point } from '../dxf/types';
import { distance, pointOnCircle } from './geometry';

/**
 * Compute connected-component grouping over a set of entities. Two entities
 * are connected if any of their natural connection points coincide within
 * the given tolerance:
 *   - open entities (LINE, ARC, open POLYLINE): connected via shared endpoints
 *   - closed entities (CIRCLE, closed POLYLINE): connected via "touch" — another
 *     entity's endpoint sits on their boundary (circle circumference or
 *     polyline vertex)
 *
 * Returns a function that, given an entityId, returns every entityId in its
 * component (including itself). Returns [entityId] if the entity is isolated
 * or not found.
 */
export function buildComponents(entities: Entity[], tolerance: number): (entityId: string) => string[] {
  // Union-Find
  const parent = new Map<string, string>();
  for (const e of entities) parent.set(e.id, e.id);
  const find = (id: string): string => {
    let r = id;
    while (parent.get(r) !== r) r = parent.get(r) as string;
    let cur = id;
    while (parent.get(cur) !== r) {
      const next = parent.get(cur) as string;
      parent.set(cur, r);
      cur = next;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  // Endpoint bucket for open entities (key = grid cell of size = tolerance).
  const key = (p: Point) => `${Math.round(p.x / tolerance)},${Math.round(p.y / tolerance)}`;
  const bucket = new Map<string, string[]>();
  const push = (p: Point, id: string) => {
    const k = key(p);
    let arr = bucket.get(k);
    if (!arr) { arr = []; bucket.set(k, arr); }
    arr.push(id);
  };

  for (const e of entities) {
    for (const p of openEndpoints(e)) push(p, e.id);
  }

  // Union entities that share a bucket (shared endpoint).
  for (const ids of bucket.values()) {
    for (let i = 1; i < ids.length; i++) union(ids[0], ids[i]);
  }

  // Closed entities: union with any other entity whose endpoint touches them.
  for (const e of entities) {
    if (!isClosed(e)) continue;
    for (const other of entities) {
      if (other.id === e.id) continue;
      const eps = openEndpoints(other);
      if (eps.length === 0) continue;
      if (touchesClosed(e, eps, tolerance)) union(e.id, other.id);
    }
  }

  return (entityId: string) => {
    if (!parent.has(entityId)) return [entityId];
    const r = find(entityId);
    const out: string[] = [];
    for (const e of entities) if (find(e.id) === r) out.push(e.id);
    return out;
  };
}

/** Return every connected component as an array of entity IDs.  Entities
 *  with no connections appear as singleton arrays. */
export function allComponents(entities: Entity[], tolerance: number): string[][] {
  const lookup = buildComponents(entities, tolerance);
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const e of entities) {
    if (seen.has(e.id)) continue;
    const ids = lookup(e.id);
    for (const id of ids) seen.add(id);
    groups.push(ids);
  }
  return groups;
}

function isClosed(e: Entity): boolean {
  if (e.type === 'CIRCLE') return true;
  if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed) return true;
  return false;
}

function openEndpoints(e: Entity): Point[] {
  switch (e.type) {
    case 'LINE': return [e.start, e.end];
    case 'ARC': return [
      pointOnCircle(e.center, e.radius, e.startAngle),
      pointOnCircle(e.center, e.radius, e.endAngle),
    ];
    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (e.closed) return [];
      return [e.vertices[0], e.vertices[e.vertices.length - 1]];
    case 'CIRCLE':
      return [];
  }
}

function touchesClosed(closed: Entity, points: Point[], tolerance: number): boolean {
  if (closed.type === 'CIRCLE') {
    for (const p of points) {
      if (Math.abs(distance(p, closed.center) - closed.radius) <= tolerance) return true;
    }
    return false;
  }
  if ((closed.type === 'LWPOLYLINE' || closed.type === 'POLYLINE') && closed.closed) {
    for (const p of points) {
      for (const v of closed.vertices) {
        if (distance(p, v) <= tolerance) return true;
      }
    }
    return false;
  }
  return false;
}
