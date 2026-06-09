import type { Entity, Point } from '../dxf/types';
import { formatAxis } from './format';
import { pointOnCircle, bulgeToArc } from '../chain/geometry';
import { getProfile, type Profile } from './profile';

const GEOM_EPS = 1e-6; // mm — segments/radii below this are degenerate: skipped (chords) or rejected (radii)

export type OrderedEntity = { entity: Entity; reversed: boolean };

export type EmitOptions = {
  /** Angle on the circle where a lone CIRCLE toolpath starts.  Ignored otherwise. */
  circleStartAngle?: number;
  /** Post-processor profile.  Defaults to the project default. */
  profile?: Profile;
};

function gMove(
  code: 'G01' | 'G02' | 'G03',
  end: Point,
  profile: Profile,
  ij?: Point,
): string {
  const parts = [code, formatAxis('X', end.x, profile), formatAxis('Y', end.y, profile)];
  if (ij) parts.push(formatAxis('I', ij.x, profile), formatAxis('J', ij.y, profile));
  // Per-move strings end with a bare ';'.  emitFile rewrites the trailing
  // terminator according to the profile's `terminator` field when it
  // assembles the final document.
  return parts.join(' ') + ';';
}

function emitLine(_start: Point, end: Point, profile: Profile): string[] {
  return [gMove('G01', end, profile)];
}

function emitArc(
  center: Point, start: Point, end: Point, ccw: boolean, profile: Profile,
): string[] {
  const code = ccw ? 'G03' : 'G02';
  // I,J are center offset from arc START.
  const ij: Point = { x: center.x - start.x, y: center.y - start.y };
  // Guard against degenerate (sub-GEOM_EPS) radii.
  const radius = Math.hypot(ij.x, ij.y);
  if (radius < GEOM_EPS) {
    throw new Error(`Degenerate arc radius: ${radius} (< ${GEOM_EPS} mm)`);
  }
  return [gMove(code, end, profile, ij)];
}

function emitArcEntity(
  e: Extract<Entity, { type: 'ARC' }>, reversed: boolean, profile: Profile,
): string[] {
  const s = pointOnCircle(e.center, e.radius, e.startAngle);
  const eEnd = pointOnCircle(e.center, e.radius, e.endAngle);
  // DXF ARCs are CCW from startAngle to endAngle.
  // Forward traversal is CCW; reversed is CW (and swap start/end).
  if (!reversed) return emitArc(e.center, s, eEnd, true, profile);
  return emitArc(e.center, eEnd, s, false, profile);
}

function emitCircle(
  e: Extract<Entity, { type: 'CIRCLE' }>,
  reversed: boolean,
  startAngle: number,
  profile: Profile,
): string[] {
  // Split into two halves: start -> opposite -> start.
  const ccw = !reversed;
  const start = pointOnCircle(e.center, e.radius, startAngle);
  const opposite = pointOnCircle(e.center, e.radius, startAngle + Math.PI);
  return [
    ...emitArc(e.center, start, opposite, ccw, profile),
    ...emitArc(e.center, opposite, start, ccw, profile),
  ];
}

function emitPolyline(
  e: Extract<Entity, { type: 'LWPOLYLINE' | 'POLYLINE' }>,
  reversed: boolean,
  profile: Profile,
): string[] {
  const vs = reversed ? [...e.vertices].reverse() : e.vertices;
  const out: string[] = [];
  for (let i = 0; i < vs.length - 1; i++) {
    const a = vs[i];
    const b = vs[i + 1];
    // Skip zero-length segments (chord length < GEOM_EPS mm).
    const chordLength = Math.hypot(b.x - a.x, b.y - a.y);
    if (chordLength < GEOM_EPS) continue;

    // Bulge of a vertex applies to the segment leaving that vertex.
    // When reversed, the bulge sign flips and the relevant vertex is at the
    // ORIGINAL position of the new segment's end (i.e. vs[i+1] in reversed order
    // corresponds to the original next vertex).
    const rawBulge = reversed ? -(vs[i + 1].bulge ?? 0) : (a.bulge ?? 0);
    if (rawBulge === 0) {
      out.push(...emitLine(a, b, profile));
    } else {
      const arc = bulgeToArc(a, b, rawBulge);
      out.push(...emitArc(arc.center, a, b, arc.ccw, profile));
    }
  }
  if (e.closed && vs.length > 0) {
    const a = vs[vs.length - 1];
    const b = vs[0];
    // Skip zero-length closing segments.
    const chordLength = Math.hypot(b.x - a.x, b.y - a.y);
    if (chordLength >= GEOM_EPS) {
      const rawBulge = reversed ? -(vs[0].bulge ?? 0) : (a.bulge ?? 0);
      if (rawBulge === 0) out.push(...emitLine(a, b, profile));
      else {
        const arc = bulgeToArc(a, b, rawBulge);
        out.push(...emitArc(arc.center, a, b, arc.ccw, profile));
      }
    }
  }
  return out;
}

export type Program = {
  start: Point;
  moves: string[];
};

/**
 * Render the per-move strings into a fully numbered .iso document.
 *
 *  - profile: post-processor profile controlling header, sequence numbers,
 *    and line terminator.  Defaults to the project's default profile.
 *  - workname: optional substitution for `{workname}` in the profile's
 *    headerComment (the geometry filename stem, e.g. 'PART').
 */
export function emitFile(
  prog: Program,
  profile: Profile = getProfile(null),
  workname?: string,
): string {
  // Each move string here ends with a bare ';'.  We strip it and append the
  // profile's terminator when assembling lines.
  const stripTerm = (s: string): string => s.endsWith(';') ? s.slice(0, -1) : s;

  const bodies: string[] = [];
  bodies.push(`G00 ${formatAxis('X', prog.start.x, profile)} ${formatAxis('Y', prog.start.y, profile)}`);
  for (const m of prog.moves) bodies.push(stripTerm(m));
  bodies.push('M02');

  // Sequence numbers.
  const numbered = bodies.map((body, i) => {
    const n = profile.seqStart + i * profile.seqStep;
    const nStr = profile.seqPad > 0 ? String(n).padStart(profile.seqPad, '0') : String(n);
    return `N${nStr} ${body}${profile.terminator}`;
  });

  // Header: optional blank line + optional comment.  Header lines use the
  // same line ending as the body terminator (CRLF for the Agie controller).
  const headerLineEnd = profile.terminator.endsWith('\r\n') ? '\r\n' : '\n';
  const headerParts: string[] = [];
  if (profile.leadingBlankLine) headerParts.push(headerLineEnd);
  if (profile.headerComment) {
    // Strip/replace parens in workname to prevent premature comment termination.
    const safeName = (workname ?? '').replace(/[()]/g, '');
    // Adopt corpus header spacing: (  NAME.ISO  ) with two spaces each side.
    const comment = profile.headerComment.replace(/\{workname\}/g, safeName);
    // Ensure consistent spacing for headers with parens format, only if parenthesized.
    const formattedComment = comment.startsWith('(')
      ? comment
        .replace(/^\(\s*/, '(  ')
        .replace(/\s*\)$/, '  )')
      : comment;
    headerParts.push(formattedComment + headerLineEnd);
  }

  return headerParts.join('') + numbered.join('');
}

export function emitMoves(path: OrderedEntity[], opts: EmitOptions = {}): string[] {
  const profile = opts.profile ?? getProfile(null);
  const out: string[] = [];
  for (const { entity, reversed } of path) {
    switch (entity.type) {
      case 'LINE':
        out.push(...emitLine(
          reversed ? entity.end : entity.start,
          reversed ? entity.start : entity.end,
          profile,
        ));
        break;
      case 'ARC':
        out.push(...emitArcEntity(entity, reversed, profile));
        break;
      case 'CIRCLE':
        out.push(...emitCircle(entity, reversed, opts.circleStartAngle ?? 0, profile));
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        out.push(...emitPolyline(entity, reversed, profile));
        break;
    }
  }
  return out;
}
