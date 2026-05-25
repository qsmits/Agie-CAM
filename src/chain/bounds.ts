import type { Bounds, Entity, Point } from '../dxf/types';
import { pointOnCircle } from './geometry';

const TAU = Math.PI * 2;

/** Normalise an angle to [0, 2π). */
function norm(a: number): number {
  let x = a % TAU;
  if (x < 0) x += TAU;
  return x;
}

/** Is angle `a` (normalised) within the CCW sweep from `start` to `end`? */
function angleInSweep(a: number, start: number, end: number): boolean {
  const s = norm(start);
  const e = norm(end);
  const x = norm(a);
  // CCW sweep s -> e.  If s <= e, range is [s, e].  Otherwise wraps past 2π.
  if (s <= e) return x >= s && x <= e;
  return x >= s || x <= e;
}

function expand(bounds: Bounds, p: Point): void {
  if (p.x < bounds.min.x) bounds.min.x = p.x;
  if (p.y < bounds.min.y) bounds.min.y = p.y;
  if (p.x > bounds.max.x) bounds.max.x = p.x;
  if (p.y > bounds.max.y) bounds.max.y = p.y;
}

function emptyBounds(): Bounds {
  return {
    min: { x: Infinity, y: Infinity },
    max: { x: -Infinity, y: -Infinity },
  };
}

/** Cartesian extreme points of a single entity. */
export function entityBounds(e: Entity): Bounds {
  const b = emptyBounds();
  switch (e.type) {
    case 'LINE':
      expand(b, e.start);
      expand(b, e.end);
      break;
    case 'CIRCLE':
      expand(b, { x: e.center.x - e.radius, y: e.center.y });
      expand(b, { x: e.center.x + e.radius, y: e.center.y });
      expand(b, { x: e.center.x, y: e.center.y - e.radius });
      expand(b, { x: e.center.x, y: e.center.y + e.radius });
      break;
    case 'ARC': {
      const start = pointOnCircle(e.center, e.radius, e.startAngle);
      const end = pointOnCircle(e.center, e.radius, e.endAngle);
      expand(b, start);
      expand(b, end);
      const cardinals: { angle: number; pt: Point }[] = [
        { angle: 0, pt: { x: e.center.x + e.radius, y: e.center.y } },
        { angle: Math.PI / 2, pt: { x: e.center.x, y: e.center.y + e.radius } },
        { angle: Math.PI, pt: { x: e.center.x - e.radius, y: e.center.y } },
        { angle: (3 * Math.PI) / 2, pt: { x: e.center.x, y: e.center.y - e.radius } },
      ];
      // Sweep >= 2π is a full circle — every cardinal is in range.
      const sweep = e.endAngle - e.startAngle;
      if (sweep >= TAU - 1e-9 || sweep <= -TAU + 1e-9) {
        for (const c of cardinals) expand(b, c.pt);
      } else {
        for (const c of cardinals) {
          if (angleInSweep(c.angle, e.startAngle, e.endAngle)) expand(b, c.pt);
        }
      }
      break;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE':
      for (const v of e.vertices) expand(b, { x: v.x, y: v.y });
      break;
  }
  return b;
}

/** Combined bounds over a walk of resolved steps.  Returns null when empty. */
export function walkBounds(steps: { entity: Entity }[]): Bounds | null {
  if (steps.length === 0) return null;
  const b = emptyBounds();
  for (const s of steps) {
    const eb = entityBounds(s.entity);
    expand(b, eb.min);
    expand(b, eb.max);
  }
  if (!Number.isFinite(b.min.x) || !Number.isFinite(b.min.y)) return null;
  return b;
}
