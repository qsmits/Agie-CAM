import type { Entity, Point, PolylineVertex } from '../dxf/types';
import { distance, pointOnCircle, angleOfPoint, normalizeSweep, bulgeToArc } from './geometry';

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

// ── Types shared with resolve.ts ─────────────────────────────────────────────

export type ResolvedStepLike = { entity: Entity; reversed: boolean };

export type ProjectionResult = {
  stepIndex: number;
  /** Fraction along the TRAVERSAL direction (0 = start of traversal, 1 = end). */
  t: number;
  /** The nearest point on the walk geometry. */
  point: Point;
  /** Distance from p to point (mm). */
  distance: number;
};

// ── projectOntoWalk ───────────────────────────────────────────────────────────

/**
 * Find the nearest point on `walk` to query point `p`.
 *
 * Returns the step index, the traversal-direction fraction t ∈ [0,1],
 * the nearest world point, and the distance.  Ties go to the lower step index.
 */
export function projectOntoWalk(
  walk: ResolvedStepLike[],
  p: Point,
): ProjectionResult {
  let best: ProjectionResult = { stepIndex: 0, t: 0, point: { x: 0, y: 0 }, distance: Infinity };

  for (let i = 0; i < walk.length; i++) {
    const r = projectOntoStep(walk[i], p);
    if (r.distance < best.distance) {
      best = { stepIndex: i, t: r.t, point: r.point, distance: r.distance };
    }
  }
  return best;
}

type StepProjection = { t: number; point: Point; distance: number };

function projectOntoStep(step: ResolvedStepLike, p: Point): StepProjection {
  const e = step.entity;
  switch (e.type) {
    case 'LINE':    return projectOntoLine(e, step.reversed, p);
    case 'ARC':     return projectOntoArc(e, step.reversed, p);
    case 'CIRCLE':  return projectOntoCircleStep(e, step.reversed, p);
    case 'LWPOLYLINE':
    case 'POLYLINE': return projectOntoPolyline(e, step.reversed, p);
  }
}

function projectOntoLine(
  e: Extract<Entity, { type: 'LINE' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  const [start, end] = reversed ? [e.end, e.start] : [e.start, e.end];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) {
    const d = distance(start, p);
    return { t: 0, point: { x: start.x, y: start.y }, distance: d };
  }
  const t = Math.max(0, Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / lenSq));
  const nx = start.x + t * dx;
  const ny = start.y + t * dy;
  return { t, point: { x: nx, y: ny }, distance: Math.hypot(p.x - nx, p.y - ny) };
}

function projectOntoArc(
  e: Extract<Entity, { type: 'ARC' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  // DXF arc is CCW from startAngle to endAngle.
  // Traversal: forward = CCW (start→end), reversed = CW (end→start).
  const sweep = normalizeSweep(e.endAngle - e.startAngle); // always positive, CCW sweep of the DXF arc.
  const entryAngle = reversed ? e.endAngle : e.startAngle;

  // Angle of p relative to center, in [0, 2π).
  const pAngle = Math.atan2(p.y - e.center.y, p.x - e.center.x);

  // Find the offset from entryAngle in traversal direction.
  // For forward (CCW): offset = CCW angular distance from startAngle to pAngle.
  // For reversed (CW): offset = CW angular distance from endAngle to pAngle.
  let offset: number;
  if (!reversed) {
    offset = normalizeSweep(pAngle - e.startAngle);
  } else {
    offset = normalizeSweep(e.endAngle - pAngle);
  }

  if (offset <= sweep) {
    // p's projection falls within the arc span.
    const t = sweep > 0 ? offset / sweep : 0;
    const projAngle = reversed
      ? e.endAngle - t * sweep
      : e.startAngle + t * sweep;
    const px = e.center.x + e.radius * Math.cos(projAngle);
    const py = e.center.y + e.radius * Math.sin(projAngle);
    return { t, point: { x: px, y: py }, distance: Math.hypot(p.x - px, p.y - py) };
  }

  // Outside the arc span: return nearer endpoint.
  const startPt = pointOnCircle(e.center, e.radius, entryAngle);
  const exitAngle = reversed ? e.startAngle : e.endAngle;
  const endPt = pointOnCircle(e.center, e.radius, exitAngle);
  const dStart = distance(p, startPt);
  const dEnd = distance(p, endPt);
  if (dStart <= dEnd) {
    return { t: 0, point: startPt, distance: dStart };
  }
  return { t: 1, point: endPt, distance: dEnd };
}

function projectOntoCircleStep(
  e: Extract<Entity, { type: 'CIRCLE' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  // Full circle: every point projects to its nearest point on the circumference.
  const pAngle = Math.atan2(p.y - e.center.y, p.x - e.center.x);
  const entryAngle = reversed ? 0 : 0; // circle uses 0 as start
  let offset = normalizeSweep(reversed ? entryAngle - pAngle : pAngle - entryAngle);
  const t = offset / (2 * Math.PI);
  const projAngle = reversed ? entryAngle - t * 2 * Math.PI : entryAngle + t * 2 * Math.PI;
  const px = e.center.x + e.radius * Math.cos(projAngle);
  const py = e.center.y + e.radius * Math.sin(projAngle);
  return { t, point: { x: px, y: py }, distance: Math.hypot(p.x - px, p.y - py) };
}

function projectOntoPolyline(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
  p: Point,
): StepProjection {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const n = vs.length;
  if (n < 2) return { t: 0, point: { x: vs[0]?.x ?? 0, y: vs[0]?.y ?? 0 }, distance: Infinity };

  const segCount = e.closed ? n : n - 1;

  // Build cumulative arc-lengths.
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    // Convention (matches offset.ts:105): for reversed vs (already-reversed array),
    // the bulge for traversal segment vs[i]→vs[i+1] lives on vs[i+1], negated.
    const bulge = reversed ? -(vs[(i + 1) % n]?.bulge ?? 0) : (a.bulge ?? 0);
    segLens.push(segArcLen(a, b, bulge));
    total += segLens[i];
  }
  if (total < 1e-12) return { t: 0, point: { x: vs[0].x, y: vs[0].y }, distance: distance(p, vs[0]) };

  let best: StepProjection = { t: 0, point: { x: vs[0].x, y: vs[0].y }, distance: Infinity };
  let cum = 0;

  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    // Convention: for reversed vs, bulge for segment vs[i]→vs[i+1] lives on vs[i+1], negated.
    const bulge = reversed ? -(vs[(i + 1) % n]?.bulge ?? 0) : (a.bulge ?? 0);
    const segResult = bulge === 0
      ? projectOntoLineSegment(a, b, p)
      : projectOntoBulgeArc(a, b, bulge, p);
    const globalT = total > 0 ? (cum + segResult.t * segLens[i]) / total : 0;
    if (segResult.distance < best.distance) {
      best = { t: globalT, point: segResult.point, distance: segResult.distance };
    }
    cum += segLens[i];
  }
  return best;
}

function projectOntoLineSegment(
  a: { x: number; y: number },
  b: { x: number; y: number },
  p: Point,
): { t: number; point: Point; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) return { t: 0, point: { x: a.x, y: a.y }, distance: distance(p, a) };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const nx = a.x + t * dx;
  const ny = a.y + t * dy;
  return { t, point: { x: nx, y: ny }, distance: Math.hypot(p.x - nx, p.y - ny) };
}

function projectOntoBulgeArc(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bulge: number,
  p: Point,
): { t: number; point: Point; distance: number } {
  const { center, radius, startAngle, endAngle, ccw } = bulgeToArc(a, b, bulge);
  const sweep = ccw
    ? normalizeSweep(endAngle - startAngle)
    : normalizeSweep(startAngle - endAngle);
  const entryAngle = startAngle; // bulgeToArc always gives startAngle at vertex a
  const pAngle = Math.atan2(p.y - center.y, p.x - center.x);
  const offset = ccw
    ? normalizeSweep(pAngle - entryAngle)
    : normalizeSweep(entryAngle - pAngle);
  if (offset <= sweep) {
    const t = sweep > 0 ? offset / sweep : 0;
    const projAngle = ccw ? entryAngle + t * sweep : entryAngle - t * sweep;
    const px = center.x + radius * Math.cos(projAngle);
    const py = center.y + radius * Math.sin(projAngle);
    return { t, point: { x: px, y: py }, distance: Math.hypot(p.x - px, p.y - py) };
  }
  const startPt = { x: a.x, y: a.y };
  const endPt = { x: b.x, y: b.y };
  const dA = distance(p, startPt);
  const dB = distance(p, endPt);
  return dA <= dB
    ? { t: 0, point: startPt, distance: dA }
    : { t: 1, point: endPt, distance: dB };
}

function segArcLen(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bulge: number,
): number {
  if (bulge === 0) return distance(a, b);
  const chord = distance(a, b);
  const half = chord / 2;
  const s = half * Math.abs(bulge);
  const r = (half * half + s * s) / (2 * s);
  return 4 * Math.atan(Math.abs(bulge)) * r;
}

// ── splitStepAt ───────────────────────────────────────────────────────────────

/**
 * Split a resolved walk step at traversal-direction fraction `t` (0 < t < 1).
 * Returns [stepA, stepB] where:
 *   - stepA traverses from the step's traversal start to the split point.
 *   - stepB traverses from the split point to the step's traversal end.
 * Synthesised entity ids: `<origId>#a` and `<origId>#b`.
 * CIRCLE steps are not supported and will throw.
 */
export function splitStepAt(
  step: ResolvedStepLike,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const e = step.entity;
  const rev = step.reversed;
  switch (e.type) {
    case 'LINE':    return splitLineStep(e, rev, t);
    case 'ARC':     return splitArcStep(e, rev, t);
    case 'CIRCLE':  throw new Error('splitStepAt: CIRCLE steps cannot be split (use lone-circle override path)');
    case 'LWPOLYLINE':
    case 'POLYLINE': return splitPolylineStep(e, rev, t);
  }
}

function splitLineStep(
  e: Extract<Entity, { type: 'LINE' }>,
  reversed: boolean,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const [start, end] = reversed ? [e.end, e.start] : [e.start, e.end];
  const splitPt: Point = {
    x: start.x + t * (end.x - start.x),
    y: start.y + t * (end.y - start.y),
  };
  if (!reversed) {
    const entA: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#a`, start: e.start, end: splitPt };
    const entB: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#b`, start: splitPt, end: e.end };
    return [{ entity: entA, reversed: false }, { entity: entB, reversed: false }];
  } else {
    // Reversed: traversal goes e.end → e.start.  Split at t means we travel t*len from e.end.
    // stepA: from e.end to splitPt (reversed traversal of the sub-line [splitPt→e.end]).
    // stepB: from splitPt to e.start (reversed traversal of [e.start→splitPt]).
    const entA: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#a`, start: splitPt, end: e.end };
    const entB: Extract<Entity, { type: 'LINE' }> = { ...e, id: `${e.id}#b`, start: e.start, end: splitPt };
    return [{ entity: entA, reversed: true }, { entity: entB, reversed: true }];
  }
}

function splitArcStep(
  e: Extract<Entity, { type: 'ARC' }>,
  reversed: boolean,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const sweep = normalizeSweep(e.endAngle - e.startAngle);
  // Split angle in DXF coordinates (CCW = positive angle direction).
  const splitAngle = reversed
    ? e.endAngle - t * sweep   // CW traversal: from endAngle stepping backwards
    : e.startAngle + t * sweep; // CCW traversal: from startAngle stepping forwards
  if (!reversed) {
    const entA: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#a`, startAngle: e.startAngle, endAngle: splitAngle };
    const entB: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#b`, startAngle: splitAngle, endAngle: e.endAngle };
    return [{ entity: entA, reversed: false }, { entity: entB, reversed: false }];
  } else {
    // CW traversal: stepA covers the CW segment from e.endAngle to splitAngle.
    // In DXF coords: entA's CCW arc is from splitAngle to e.endAngle (reversed gives CW traversal).
    const entA: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#a`, startAngle: splitAngle, endAngle: e.endAngle };
    const entB: Extract<Entity, { type: 'ARC' }> = { ...e, id: `${e.id}#b`, startAngle: e.startAngle, endAngle: splitAngle };
    return [{ entity: entA, reversed: true }, { entity: entB, reversed: true }];
  }
}

function splitPolylineStep(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
  t: number,
): [ResolvedStepLike, ResolvedStepLike] {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const n = vs.length;
  const segCount = e.closed ? n : n - 1;

  // Build cumulative lengths.
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = vs[i];
    const b = vs[(i + 1) % n];
    // Convention (matches offset.ts:105): for reversed vs (already-reversed array),
    // bulge for segment vs[i]→vs[i+1] lives on vs[i+1], negated.
    const bulge = reversed ? -(vs[(i + 1) % n]?.bulge ?? 0) : (a.bulge ?? 0);
    const len = segArcLen(a, b, bulge);
    segLens.push(len);
    total += len;
  }

  const targetLen = t * total;
  let cum = 0;
  let splitSegIdx = segCount - 1;
  let segT = 1;

  for (let i = 0; i < segCount; i++) {
    const next = cum + segLens[i];
    if (next >= targetLen || i === segCount - 1) {
      splitSegIdx = i;
      segT = segLens[i] > 0 ? (targetLen - cum) / segLens[i] : 0;
      break;
    }
    cum += segLens[i];
  }

  const segA = vs[splitSegIdx];
  const segB = vs[(splitSegIdx + 1) % n];
  // Convention: for reversed traversal, bulge for segment segA→segB lives on segB, negated.
  const bulge = reversed ? -(segB.bulge ?? 0) : (segA.bulge ?? 0);

  // Compute the geometric split point on this segment.
  let splitPt: { x: number; y: number; bulge?: number };
  let halfBulge: number;  // |bulge| for the first half

  if (bulge === 0) {
    splitPt = { x: segA.x + segT * (segB.x - segA.x), y: segA.y + segT * (segB.y - segA.y) };
    halfBulge = 0;
  } else {
    // Split a bulge arc at fraction segT.
    const arc = bulgeToArc(segA, segB, bulge);
    const arcSweep = arc.ccw
      ? normalizeSweep(arc.endAngle - arc.startAngle)
      : normalizeSweep(arc.startAngle - arc.endAngle);
    const splitArcAngle = arc.ccw
      ? arc.startAngle + segT * arcSweep
      : arc.startAngle - segT * arcSweep;
    const sx = arc.center.x + arc.radius * Math.cos(splitArcAngle);
    const sy = arc.center.y + arc.radius * Math.sin(splitArcAngle);
    splitPt = { x: sx, y: sy };
    // Bulge of each half: bulge = tan(theta/4), theta = included angle of half.
    // First half sweep = segT * arcSweep, second = (1 - segT) * arcSweep.
    const sign = arc.ccw ? 1 : -1;
    halfBulge = Math.tan(sign * segT * arcSweep / 4);
  }

  // Build vertex arrays for the two halves.
  // First half: vs[0..splitSegIdx] then splitPt.
  // Second half: splitPt then vs[splitSegIdx+1..end].

  // Vertices for partA (in traversal order, forward direction).
  const vertsA: Array<{ x: number; y: number; bulge?: number }> = [];
  for (let i = 0; i <= splitSegIdx; i++) {
    // Convention: for reversed vs, bulge for segment vs[i]→vs[i+1] lives on vs[i+1], negated.
    const bv = reversed ? -(vs[i + 1]?.bulge ?? 0) : (vs[i].bulge ?? 0);
    vertsA.push({ x: vs[i].x, y: vs[i].y, bulge: bv !== 0 ? bv : undefined });
  }
  // Override bulge of the segment being split: first half's bulge.
  if (bulge !== 0) {
    vertsA[vertsA.length - 1].bulge = halfBulge;
  } else {
    delete vertsA[vertsA.length - 1].bulge;
  }
  vertsA.push({ x: splitPt.x, y: splitPt.y });

  // Vertices for partB (in traversal order, forward direction).
  const secondHalfBulge = bulge !== 0
    ? (() => {
        const arc = bulgeToArc(segA, segB, bulge);
        const arcSweep = arc.ccw
          ? normalizeSweep(arc.endAngle - arc.startAngle)
          : normalizeSweep(arc.startAngle - arc.endAngle);
        const sign = arc.ccw ? 1 : -1;
        return Math.tan(sign * (1 - segT) * arcSweep / 4);
      })()
    : 0;

  const vertsB: Array<{ x: number; y: number; bulge?: number }> = [];
  vertsB.push({ x: splitPt.x, y: splitPt.y, bulge: secondHalfBulge !== 0 ? secondHalfBulge : undefined });
  if (e.closed && splitSegIdx === segCount - 1) {
    // Closing segment: the segment wraps from vs[n-1] → vs[0]. After splitting,
    // the remainder (splitPt → vs[0]) is the only vertex we need to add.
    // vs[0] in traversal order is the original polyline's start vertex.
    // The closing-segment bulge was already captured in secondHalfBulge (set on splitPt
    // above). vs[0] itself is a terminal vertex with no outgoing segment → bulge undefined.
    const v0 = vs[0];
    vertsB.push({ x: v0.x, y: v0.y });
  } else {
    for (let i = splitSegIdx + 1; i < n; i++) {
      // Convention (matches offset.ts:105): for reversed vs (already reversed array),
      // bulge for segment vs[i]→vs[i+1] lives on vs[i+1], negated.
      const bv = reversed ? -(vs[i + 1]?.bulge ?? 0) : (vs[i].bulge ?? 0);
      vertsB.push({ x: vs[i].x, y: vs[i].y, bulge: bv !== 0 ? bv : undefined });
    }
    if (e.closed) {
      // Closed polyline split on a non-closing segment: the loop above only covers
      // vs[splitSegIdx+1..n-1].  We must also traverse the closing segment
      // vs[n-1]→vs[0], so append vs[0] as the terminal vertex.
      // The closing-segment bulge is stored on vs[n-1] (already pushed above by the
      // loop), so vs[0] here is a terminal vertex with no outgoing segment — no bulge.
      const v0 = vs[0];
      vertsB.push({ x: v0.x, y: v0.y });
    }
  }

  // If reversed, we need to convert traversal-order vertices back to DXF order.
  // The traversal-order vertices are in forward-traversal coordinates (because
  // we reversed vs at the start). The resulting entities must store DXF
  // vertices (non-reversed) with reversed=true flag restored.
  const toEntityVerts = (tv: typeof vertsA): typeof vertsA =>
    reversed ? [...tv].reverse().map((v, i, arr) => {
      // DXF segment at index i (arr[i]→arr[i+1]) corresponds to traversal segment
      // T[k-i-1]→T[k-i] traversed backwards. Per the established convention
      // (offset.ts:105): for a reversed array the bulge for segment arr[i]→arr[i+1]
      // lives on arr[i+1] (the next DXF vertex), negated.
      // The last DXF vertex (terminal) has no outgoing segment → bulge=0.
      const dxfBulge = i < arr.length - 1 ? -(arr[i + 1].bulge ?? 0) : 0;
      return { x: v.x, y: v.y, bulge: dxfBulge !== 0 ? dxfBulge : undefined };
    }) : tv;

  const entA: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }> = {
    ...e, id: `${e.id}#a`,
    vertices: toEntityVerts(vertsA),
    closed: false,
  };
  const entB: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }> = {
    ...e, id: `${e.id}#b`,
    vertices: toEntityVerts(vertsB),
    closed: false,
  };
  return [
    { entity: entA, reversed },
    { entity: entB, reversed },
  ];
}
