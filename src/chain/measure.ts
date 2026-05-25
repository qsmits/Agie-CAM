import type {
  Entity,
  LineEntity,
  ArcEntity,
  CircleEntity,
  PolylineEntity,
} from '../dxf/types';
import { distance, bulgeToArc } from './geometry';

export type Measurement = string;

const TAU = 2 * Math.PI;

/** Normalize an angle delta into [0, 2π).  A zero sweep stays zero. */
function normalizeSweep(delta: number): number {
  let s = delta % TAU;
  if (s < 0) s += TAU;
  return s;
}

export function lineLength(e: LineEntity): number {
  return distance(e.start, e.end);
}

export function arcLength(e: ArcEntity): {
  radius: number;
  sweepRad: number;
  length: number;
} {
  const sweepRad = normalizeSweep(e.endAngle - e.startAngle);
  return { radius: e.radius, sweepRad, length: sweepRad * e.radius };
}

export function polylineLength(e: PolylineEntity): number {
  const vs = e.vertices;
  if (vs.length < 2) return 0;
  let total = 0;
  const segLen = (i: number, j: number): number => {
    const a = vs[i];
    const b = vs[j];
    const bulge = a.bulge ?? 0;
    if (bulge === 0) return distance(a, b);
    const arc = bulgeToArc(a, b, bulge);
    const sweep = normalizeSweep(arc.endAngle - arc.startAngle);
    return sweep * arc.radius;
  };
  for (let i = 0; i < vs.length - 1; i++) total += segLen(i, i + 1);
  if (e.closed) total += segLen(vs.length - 1, 0);
  return total;
}

function fmtMM(n: number): string {
  return n.toFixed(3);
}

function fmtDeg(n: number): string {
  return n.toFixed(1);
}

export function measureEntity(e: Entity): Measurement {
  switch (e.type) {
    case 'LINE':
      return `len ${fmtMM(lineLength(e))} mm`;
    case 'ARC': {
      const { radius, sweepRad, length } = arcLength(e);
      const sweepDeg = (sweepRad * 180) / Math.PI;
      return `r ${fmtMM(radius)} mm · arc ${fmtDeg(sweepDeg)}° · len ${fmtMM(length)} mm`;
    }
    case 'CIRCLE': {
      const c = e as CircleEntity;
      return `r ${fmtMM(c.radius)} mm · ⌀ ${fmtMM(c.radius * 2)} mm`;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const segs = e.vertices.length - 1 + (e.closed ? 1 : 0);
      return `len ${fmtMM(polylineLength(e))} mm · ${segs} segs`;
    }
  }
}
