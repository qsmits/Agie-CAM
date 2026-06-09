import type { Entity, Point } from '../dxf/types';
import { distance, pointOnCircle } from '../chain/geometry';
import type { ResolvedClosed, ResolvedStep, ResolvedToolpath } from '../chain/resolve';
import type { PieceSetup } from '../sbl/types';
import type { Toolpath } from '../stores/toolpaths.svelte';
import {
  AGIE_JOBED_LIMITS,
  MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM,
} from '../sbl/machine-defaults';

export type ExportValidationError = { toolpath: string; reason: string };

export function validatePieceSetup(piece: PieceSetup): ExportValidationError[] {
  const errors: ExportValidationError[] = [];
  const name = piece.partName.trim();
  if (!name) {
    errors.push({ toolpath: '(piece)', reason: 'part name is required' });
  } else {
    // OS/2 FAT16 8.3: stem must be uppercase [A-Z0-9_], max 8 chars.
    // We do NOT silently transform — the operator must know the exact bundle filename.
    const badChars = Array.from(new Set(name.split('').filter((c) => !/^[A-Z0-9_]$/.test(c))));
    if (badChars.length > 0) {
      errors.push({
        toolpath: '(piece)',
        reason: `part name must use only uppercase letters, digits, and underscores — invalid characters: ${badChars.map((c) => JSON.stringify(c)).join(', ')}`,
      });
    } else if (name.length > 8) {
      errors.push({
        toolpath: '(piece)',
        reason: `part name must be ≤ 8 characters for OS/2 FAT16 8.3 — "${name}" is ${name.length} characters`,
      });
    }
  }
  if (!finitePositive(piece.height)) {
    errors.push({ toolpath: '(piece)', reason: 'height must be a positive finite number' });
  }
  for (const [label, value] of [
    ['piece X', piece.posX],
    ['piece Y', piece.posY],
    ['safe Z', piece.safeZ],
    ['retract Z', piece.retractZ],
  ] as const) {
    if (!Number.isFinite(value)) errors.push({ toolpath: '(piece)', reason: `${label} must be finite` });
  }
  if (Number.isFinite(piece.safeZ) && piece.safeZ < 0) {
    errors.push({ toolpath: '(piece)', reason: 'safe Z must be zero or positive' });
  }
  if (Number.isFinite(piece.retractZ) && piece.retractZ < 0) {
    errors.push({ toolpath: '(piece)', reason: 'retract Z must be zero or positive' });
  }
  return errors;
}

export function validateToolpathExport(
  toolpath: Toolpath,
  resolved: ResolvedToolpath,
  piercePoint: Point,
): string[] {
  if (resolved.kind === 'invalid') return [resolved.reason];

  const errors: string[] = [];
  if (!isFinitePoint(piercePoint)) {
    errors.push('pierce point must have finite X/Y coordinates');
  } else if (!withinStartPointRange(piercePoint)) {
    const { min, max } = AGIE_JOBED_LIMITS.startPoint.x;
    errors.push(`pierce point must be within controller coordinate range ${min}..${max} mm`);
  }

  const diameter = toolpath.cut.pierceDiameter;
  const dLimit = AGIE_JOBED_LIMITS.startPoint.diameter;
  if (!Number.isFinite(diameter) || diameter <= 0) {
    errors.push('pierce diameter must be a positive finite number');
  } else if (diameter > dLimit.max) {
    errors.push(`pierce diameter must not exceed controller limit ${dLimit.max} mm`);
  }

  if (toolpath.cut.cutType === 'pocketing') {
    if (resolved.kind !== 'closed') {
      errors.push('pocket cuts require a closed contour');
    }
    if (!toolpath.piercePoint) {
      errors.push('pocket cuts require an explicit start-hole point inside the slug');
    } else if (resolved.kind === 'closed' && isFinitePoint(piercePoint)) {
      errors.push(...validatePocketPiercePoint(resolved, piercePoint));
    }
  }

  return errors;
}

function validatePocketPiercePoint(resolved: ResolvedClosed, piercePoint: Point): string[] {
  const circle = loneCircle(resolved);
  if (circle) {
    const d = distance(circle.center, piercePoint);
    if (d >= circle.radius) return ['pocket start hole must be inside the closed contour'];
    if (circle.radius - d < MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM) {
      return [`pocket start hole is too close to the contour (< ${MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM} mm)`];
    }
    return [];
  }

  const polygon = sampleClosedContour(resolved);
  if (polygon.length < 3) {
    return ['pocket start hole could not be checked against a closed contour'];
  }
  if (!pointInPolygon(piercePoint, polygon)) {
    return ['pocket start hole must be inside the closed contour'];
  }
  if (distanceToPolygon(piercePoint, polygon) < MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM) {
    return [`pocket start hole is too close to the contour (< ${MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM} mm)`];
  }
  return [];
}

function finitePositive(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

function isFinitePoint(p: Point): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function withinStartPointRange(p: Point): boolean {
  const x = AGIE_JOBED_LIMITS.startPoint.x;
  const y = AGIE_JOBED_LIMITS.startPoint.y;
  return p.x >= x.min && p.x <= x.max && p.y >= y.min && p.y <= y.max;
}

function loneCircle(resolved: ResolvedClosed): Extract<Entity, { type: 'CIRCLE' }> | null {
  if (resolved.walk.length !== 1) return null;
  const entity = resolved.walk[0].entity;
  return entity.type === 'CIRCLE' ? entity : null;
}

function sampleClosedContour(resolved: ResolvedClosed): Point[] {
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

function sampleStep(step: ResolvedStep): Point[] {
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

function sampleArc(center: Point, radius: number, startAngle: number, endAngle: number, reversed: boolean): Point[] {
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

function normalizedSweep(from: number, to: number, ccw: boolean): number {
  let sweep = to - from;
  if (ccw) {
    while (sweep < 0) sweep += 2 * Math.PI;
  } else {
    while (sweep > 0) sweep -= 2 * Math.PI;
  }
  return sweep;
}

function pointInPolygon(p: Point, polygon: Point[]): boolean {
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

function distanceToPolygon(p: Point, polygon: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    best = Math.min(best, distancePointToSegment(p, polygon[i], polygon[(i + 1) % polygon.length]));
  }
  return best;
}

function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}
