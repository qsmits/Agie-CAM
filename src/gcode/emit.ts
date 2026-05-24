import type { Entity, Point } from '../dxf/types';
import { formatAxis } from './format';
import { pointOnCircle, bulgeToArc } from '../chain/geometry';

export type OrderedEntity = { entity: Entity; reversed: boolean };

export type EmitOptions = {
  /** Angle on the circle where a lone CIRCLE toolpath starts.  Ignored otherwise. */
  circleStartAngle?: number;
};

function gMove(code: 'G01' | 'G02' | 'G03', end: Point, ij?: Point): string {
  const parts = [code, formatAxis('X', end.x), formatAxis('Y', end.y)];
  if (ij) parts.push(formatAxis('I', ij.x), formatAxis('J', ij.y));
  return parts.join(' ') + ';';
}

function emitLine(_start: Point, end: Point): string[] {
  return [gMove('G01', end)];
}

function emitArc(center: Point, start: Point, end: Point, ccw: boolean): string[] {
  const code = ccw ? 'G03' : 'G02';
  // I,J are center offset from arc START.
  const ij: Point = { x: center.x - start.x, y: center.y - start.y };
  return [gMove(code, end, ij)];
}

function emitArcEntity(e: Extract<Entity, { type: 'ARC' }>, reversed: boolean): string[] {
  const s = pointOnCircle(e.center, e.radius, e.startAngle);
  const eEnd = pointOnCircle(e.center, e.radius, e.endAngle);
  // DXF ARCs are CCW from startAngle to endAngle.
  // Forward traversal is CCW; reversed is CW (and swap start/end).
  if (!reversed) return emitArc(e.center, s, eEnd, true);
  return emitArc(e.center, eEnd, s, false);
}

function emitCircle(
  e: Extract<Entity, { type: 'CIRCLE' }>,
  reversed: boolean,
  startAngle: number,
): string[] {
  // Split into two halves: start -> opposite -> start.
  const ccw = !reversed;
  const start = pointOnCircle(e.center, e.radius, startAngle);
  const opposite = pointOnCircle(e.center, e.radius, startAngle + Math.PI);
  return [
    ...emitArc(e.center, start, opposite, ccw),
    ...emitArc(e.center, opposite, start, ccw),
  ];
}

function emitPolyline(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
): string[] {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const out: string[] = [];
  for (let i = 0; i < vs.length - 1; i++) {
    const a = vs[i];
    const b = vs[i + 1];
    // Bulge of a vertex applies to the segment leaving that vertex.
    // When reversed, the bulge sign flips and the relevant vertex is at the
    // ORIGINAL position of the new segment's end (i.e. vs[i+1] in reversed order
    // corresponds to the original next vertex).
    const rawBulge = reversed ? -(vs[i + 1].bulge ?? 0) : (a.bulge ?? 0);
    if (rawBulge === 0) {
      out.push(...emitLine(a, b));
    } else {
      const arc = bulgeToArc(a, b, rawBulge);
      out.push(...emitArc(arc.center, a, b, arc.ccw));
    }
  }
  if (e.closed && vs.length > 0) {
    const a = vs[vs.length - 1];
    const b = vs[0];
    const rawBulge = reversed ? -(vs[0].bulge ?? 0) : (a.bulge ?? 0);
    if (rawBulge === 0) out.push(...emitLine(a, b));
    else {
      const arc = bulgeToArc(a, b, rawBulge);
      out.push(...emitArc(arc.center, a, b, arc.ccw));
    }
  }
  return out;
}

export type Program = {
  start: Point;
  moves: string[];
};

export function emitFile(prog: Program): string {
  const lines: string[] = [];
  lines.push('');                              // leading blank line
  lines.push(`G90;`);                          // absolute
  lines.push(`G00 ${formatAxis('X', prog.start.x)} ${formatAxis('Y', prog.start.y)};`);
  for (const m of prog.moves) lines.push(m);
  lines.push('M02;');

  // Number every non-empty line starting at N5 step 2.
  let n = 5;
  return lines
    .map((line) => {
      if (line === '') return '';
      const out = `N${n} ${line} `;
      n += 2;
      return out;
    })
    .join('\n') + '\n';
}

export function emitMoves(path: OrderedEntity[], opts: EmitOptions = {}): string[] {
  const out: string[] = [];
  for (const { entity, reversed } of path) {
    switch (entity.type) {
      case 'LINE':
        out.push(...emitLine(
          reversed ? entity.end : entity.start,
          reversed ? entity.start : entity.end,
        ));
        break;
      case 'ARC':
        out.push(...emitArcEntity(entity, reversed));
        break;
      case 'CIRCLE':
        out.push(...emitCircle(entity, reversed, opts.circleStartAngle ?? 0));
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        out.push(...emitPolyline(entity, reversed));
        break;
    }
  }
  return out;
}
