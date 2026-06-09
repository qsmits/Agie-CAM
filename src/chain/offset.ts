import type { Entity, Point } from '../dxf/types';
import { pointOnCircle, bulgeToArc } from './geometry';

/** A geometric segment in the offset-preview path. */
export type OffsetSegment =
  | { kind: 'line'; start: Point; end: Point }
  | { kind: 'arc'; center: Point; radius: number; startAngle: number; endAngle: number; ccw: boolean };

/** Side of travel that the wire is on. */
export type WireSide = 'left' | 'right' | 'none';

/**
 * Parse a wire diameter (mm) out of a free-form thread description
 * like "Berco Cut 0.25", "Cobra Cut D 0.30 mm", "Cobra Cut 0.25 class 2", etc.
 * Returns the radius in mm, or 0.125 (= 0.25 mm wire) if nothing parseable.
 *
 * Strategy: scan all numbers in the string left-to-right and return the FIRST
 * one that falls in the plausible wire-diameter range [0.05, 0.5] mm.  This
 * avoids picking a trailing integer like "class 2" or "Ra07" as the diameter.
 */
export function wireRadiusFromThread(thread: string): number {
  const WIRE_MIN = 0.05; // mm — thinnest practical EDM wire
  const WIRE_MAX = 0.5;  // mm — thickest commonly used
  const matches = thread.match(/(\d+(?:\.\d+)?)/g);
  if (!matches || matches.length === 0) return 0.125;
  for (const m of matches) {
    const d = parseFloat(m);
    if (Number.isFinite(d) && d >= WIRE_MIN && d <= WIRE_MAX) return d / 2;
  }
  return 0.125;
}

/** Compute offset segments for every entity in a walk. */
export function offsetWalk(
  walk: { entity: Entity; reversed: boolean }[],
  side: WireSide,
  distance: number,
): OffsetSegment[] {
  if (side === 'none' || distance <= 0) return [];
  const out: OffsetSegment[] = [];
  for (const step of walk) {
    out.push(...offsetEntity(step.entity, step.reversed, side, distance));
  }
  return out;
}

function offsetEntity(e: Entity, reversed: boolean, side: WireSide, d: number): OffsetSegment[] {
  switch (e.type) {
    case 'LINE': {
      const start = reversed ? e.end : e.start;
      const end = reversed ? e.start : e.end;
      return [offsetLine(start, end, side, d)];
    }
    case 'ARC': {
      // DXF arcs go CCW from startAngle to endAngle.  When traversed forward
      // (not reversed) the wire travels CCW around center.  Reversed → CW.
      const cwTraversal = reversed;
      return [offsetArc(e.center, e.radius, e.startAngle, e.endAngle, cwTraversal, side, d)];
    }
    case 'CIRCLE': {
      // Lone CIRCLE; same rules as ARC, sweeping the full circle.
      // Direction comes from `reversed` (CCW unless reversed).
      const cwTraversal = reversed;
      return [offsetArc(e.center, e.radius, 0, 2 * Math.PI, cwTraversal, side, d)];
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const vs = reversed ? [...e.vertices].reverse() : e.vertices;
      const segs: OffsetSegment[] = [];
      for (let i = 0; i < vs.length - 1; i++) {
        const a = vs[i];
        const b = vs[i + 1];
        const bulge = reversed ? -(vs[i + 1].bulge ?? 0) : (a.bulge ?? 0);
        if (bulge === 0) {
          segs.push(offsetLine(a, b, side, d));
        } else {
          const arc = bulgeToArc(a, b, bulge);
          // bulgeToArc reports CCW when bulge>0.  Traversal direction here =
          // CCW iff arc.ccw, i.e. cwTraversal = !arc.ccw.
          segs.push(offsetArc(arc.center, arc.radius, arc.startAngle, arc.endAngle, !arc.ccw, side, d));
        }
      }
      if (e.closed && vs.length > 0) {
        const a = vs[vs.length - 1];
        const b = vs[0];
        const bulge = reversed ? -(vs[0].bulge ?? 0) : (a.bulge ?? 0);
        if (bulge === 0) {
          segs.push(offsetLine(a, b, side, d));
        } else {
          const arc = bulgeToArc(a, b, bulge);
          segs.push(offsetArc(arc.center, arc.radius, arc.startAngle, arc.endAngle, !arc.ccw, side, d));
        }
      }
      return segs;
    }
  }
}

function offsetLine(start: Point, end: Point, side: WireSide, d: number): OffsetSegment {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  // Left perpendicular of travel = rotate (dx,dy) by +90°.
  const px = -dy / len;
  const py =  dx / len;
  const sign = side === 'left' ? 1 : -1;
  return {
    kind: 'line',
    start: { x: start.x + sign * d * px, y: start.y + sign * d * py },
    end:   { x: end.x   + sign * d * px, y: end.y   + sign * d * py },
  };
}

function offsetArc(
  center: Point, radius: number, startAngle: number, endAngle: number,
  cwTraversal: boolean, side: WireSide, d: number,
): OffsetSegment {
  // CCW traversal: wire on left = inside (decrease radius), right = outside (increase).
  // CW traversal:  wire on left = outside (increase),       right = inside  (decrease).
  let delta: number;
  if (!cwTraversal) delta = side === 'left' ? -d : +d;
  else              delta = side === 'left' ? +d : -d;
  const newR = Math.max(radius + delta, 0.0001);
  return {
    kind: 'arc',
    center,
    radius: newR,
    startAngle,
    endAngle,
    ccw: !cwTraversal,
  };
}

// Re-export for callers needing endpoint geometry from the offset side.
export { pointOnCircle };
