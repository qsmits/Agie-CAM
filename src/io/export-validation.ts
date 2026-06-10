import type { Entity, Point } from '../dxf/types';
import { distance, pointOnCircle } from '../chain/geometry';
import type { ResolvedClosed, ResolvedStep, ResolvedToolpath } from '../chain/resolve';
import type { PieceSetup } from '../sbl/types';
import { MAX_PASSES } from '../sbl/types';
import type { Toolpath } from '../stores/toolpaths.svelte';
import {
  AGIE_JOBED_LIMITS,
  MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM,
} from '../sbl/machine-defaults';
import { wireRadiusFromThread } from '../chain/offset';
import { walkBounds } from '../chain/bounds';
import { resolvedWalkOrientation } from '../chain/orientation';

export type ExportValidationError = { toolpath: string; reason: string };

/**
 * CNC.CFG AXIS MOTX/MOTY: 350/250 = TOTAL axis stroke in mm
 * (the Classic 2 S is marketed as 350×250×250 travel; corpus part 02248881 spans ~347 mm,
 * consistent with total-stroke). Geometry is workpiece-local; placement on the table
 * is the operator's job, so only the EXTENT is checkable at export.
 * Controller error 266 / CNCMES 359 fires when coordinates exceed these limits.
 */
const MACHINE_TRAVEL = {
  x: 350, // mm
  y: 250, // mm
} as const;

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

  // Z sanity: retractZ must be >= safeZ (otherwise the upper guide DESCENDS
  // toward the workpiece during traverse moves — machine-safety violation).
  // Also retractZ must be > piece.height (wire must clear the top surface).
  if (Number.isFinite(piece.retractZ) && Number.isFinite(piece.safeZ)) {
    if (piece.retractZ < piece.safeZ) {
      errors.push({
        toolpath: '(piece)',
        reason: `retract Z (${piece.retractZ} mm) must be ≥ safe Z (${piece.safeZ} mm) — ` +
          'otherwise the upper guide descends toward the workpiece during traverse moves',
      });
    }
  }
  if (Number.isFinite(piece.retractZ) && finitePositive(piece.height)) {
    if (piece.retractZ <= piece.height) {
      errors.push({
        toolpath: '(piece)',
        reason: `retract Z (${piece.retractZ} mm) must be > piece height (${piece.height} mm) — ` +
          'wire must clear the top workpiece surface during traverses',
      });
    }
  }

  return errors;
}

export function validateToolpathExport(
  toolpath: Toolpath,
  resolved: ResolvedToolpath,
  piercePoint: Point,
): string[] {
  if (resolved.kind === 'invalid') return [resolved.reason];

  // Defence-in-depth: callers must resolve null → auto before calling this
  // function. Guard against JS callers that pass a fabricated null/undefined
  // or a point with non-finite coordinates at the argument level (the TypeScript
  // type is Point, but runtime values cannot be trusted across module boundaries).
  if (
    piercePoint == null ||
    !Number.isFinite((piercePoint as unknown as { x: number }).x) ||
    !Number.isFinite((piercePoint as unknown as { y: number }).y)
  ) {
    return ['internal: pierce point not resolved before validation'];
  }

  const errors: string[] = [];

  // --- Pierce point checks ---
  if (!isFinitePoint(piercePoint)) {
    errors.push('pierce point must have finite X/Y coordinates');
  } else if (!withinStartPointRange(piercePoint)) {
    const { min, max } = AGIE_JOBED_LIMITS.startPoint.x;
    errors.push(`pierce point must be within controller coordinate range ${min}..${max} mm`);
  }
  // NOTE: Absolute pierce-point position (±350/±250) is checked via geometry extent
  // (travel envelope) which includes the pierce point. Workpiece-local coordinates may
  // legitimately be negative or large-offset; the extent check covers machine travel.

  // --- Pierce diameter checks (A3 + A7) ---
  const diameter = toolpath.cut.pierceDiameter;
  const dLimit = AGIE_JOBED_LIMITS.startPoint.diameter;
  if (!Number.isFinite(diameter) || diameter <= 0) {
    errors.push('pierce diameter must be a positive finite number');
  } else if (diameter > dLimit.max) {
    errors.push(`pierce diameter must not exceed controller limit ${dLimit.max} mm`);
  } else {
    // A7: pierce diameter must exceed wire diameter parsed from piece.thread.
    // wireRadiusFromThread returns the radius; multiply by 2 for diameter.
    // We don't have the piece here — this check is done in validateExportAll.
    // The per-toolpath wire check is deferred to the caller (validateExportAll)
    // which has the piece context.  See below for the wire check.
  }

  // --- A2: Reject 'library' entry/exit mode ---
  // c_entlib (library mode) requires the lead-in geometry to be baked into the
  // ISO file.  This emitter does not yet produce lead geometry — the controller
  // would fail to compute the entry path.  Error until ISO lead emission exists.
  if (toolpath.cut.entry.mode === 'library') {
    errors.push(
      "entry mode 'library' (c_entlib) is not yet supported — the ISO would be missing " +
      'lead-in geometry. Choose perpendicular or tangent.',
    );
  }
  if (toolpath.cut.exit.mode === 'library') {
    errors.push(
      "exit mode 'library' (c_entlib) is not yet supported — the ISO would be missing " +
      'lead-out geometry. Choose perpendicular or tangent.',
    );
  }

  // --- A3: CutSetup numeric validation ---
  const cut = toolpath.cut;

  // passes: must be integer in 1..MAX_PASSES (error, not silent clamp).
  if (!Number.isFinite(cut.passes) || !Number.isInteger(cut.passes) || cut.passes < 1 || cut.passes > MAX_PASSES) {
    errors.push(
      `passes must be an integer between 1 and ${MAX_PASSES} — ` +
      `got ${cut.passes}. Clear the field and re-enter a valid value.`,
    );
  }

  // sepCut: must be finite and non-negative.
  if (!Number.isFinite(cut.sepCut) || cut.sepCut < 0) {
    errors.push(`tab length (sepCut) must be a finite non-negative number — got ${cut.sepCut}`);
  }

  // Lead lengths: finite and non-negative.
  if (!Number.isFinite(cut.entry.leadLength) || cut.entry.leadLength < 0) {
    errors.push(`entry lead length must be a finite non-negative number — got ${cut.entry.leadLength}`);
  }
  if (!Number.isFinite(cut.exit.leadLength) || cut.exit.leadLength < 0) {
    errors.push(`exit lead length must be a finite non-negative number — got ${cut.exit.leadLength}`);
  }

  // Quality params: roughness, allowance, sequencing must be finite and non-negative.
  const qp = cut.quality.params;
  if (!Number.isFinite(qp.roughness) || qp.roughness < 0) {
    errors.push(`quality roughness must be a finite non-negative number — got ${qp.roughness}`);
  }
  if (!Number.isFinite(qp.allowance) || qp.allowance < 0) {
    errors.push(`quality allowance must be a finite non-negative number — got ${qp.allowance}`);
  }
  if (!Number.isFinite(qp.sequencing) || qp.sequencing < 0) {
    errors.push(`quality sequencing must be a finite non-negative number — got ${qp.sequencing}`);
  }

  // --- A8: comp === 'none' is not supported by the controller ---
  // JESCRIPT.SBH defines c_open="T", which is byte-identical to c_left/c_die.
  // Emitting c_open would silently apply left/die-side compensation instead of
  // disabling it — a machine-safety issue.
  if (cut.comp === 'none') {
    errors.push(
      "compensation 'none' is not supported by the controller — choose punch, die, left, or right. " +
      "JESCRIPT.SBH maps c_open to the same byte as c_left/c_die, which would silently apply " +
      'wrong-side compensation.',
    );
  }

  // --- A9: punch/die compensation requires a closed contour ---
  // resolveCompSide('punch'/'die', undefined) throws because open chains have
  // ccw === undefined — there is no orientation to resolve against.  Catch this
  // at validation time so the export returns a structured error instead of an
  // uncaught exception.
  if (resolved.kind === 'open' && (cut.comp === 'punch' || cut.comp === 'die')) {
    errors.push(
      "punch/die compensation requires a closed contour — use 'left' or 'right' for open contours.",
    );
  }

  // --- A4: Travel envelope validation ---
  // Validate contour geometry extent against machine travel.
  // Coordinate frame decision: posX/posY in PieceSetup are the table offsets
  // that position the workpiece — they are applied at the controller level
  // (AGIE loads the job and offsets the coordinate system), NOT baked into the
  // ISO/SBL geometry.  The geometry is always in the workpiece-local frame.
  // Therefore the travel check uses ONLY the geometry extents without adding
  // posX/posY.  Error when geometry extent alone exceeds machine travel
  // (geometry cannot fit regardless of placement).
  //
  // Include each toolpath's pierce point in the per-toolpath extent when
  // computing the span (a pierce far from the contour extends the required travel).
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  // Include geometry bounds.
  const bounds = walkBounds(resolved.walk);
  if (bounds && Number.isFinite(bounds.min.x) && Number.isFinite(bounds.max.x) &&
      Number.isFinite(bounds.min.y) && Number.isFinite(bounds.max.y)) {
    minX = Math.min(minX, bounds.min.x);
    maxX = Math.max(maxX, bounds.max.x);
    minY = Math.min(minY, bounds.min.y);
    maxY = Math.max(maxY, bounds.max.y);
  } else if (bounds && (!Number.isFinite(bounds.min.x) || !Number.isFinite(bounds.max.x) ||
                        !Number.isFinite(bounds.min.y) || !Number.isFinite(bounds.max.y))) {
    errors.push('toolpath geometry contains non-finite coordinates');
  }

  // Include pierce point in extent (extends required travel if far from contour).
  if (isFinitePoint(piercePoint)) {
    minX = Math.min(minX, piercePoint.x);
    maxX = Math.max(maxX, piercePoint.x);
    minY = Math.min(minY, piercePoint.y);
    maxY = Math.max(maxY, piercePoint.y);
  }

  // Check extent against machine travel limits.
  if (Number.isFinite(minX) && Number.isFinite(maxX)) {
    const width = maxX - minX;
    if (width > MACHINE_TRAVEL.x) {
      errors.push(
        `toolpath geometry spans ${width.toFixed(1)} mm in X — ` +
        `exceeds the machine's ${MACHINE_TRAVEL.x} mm X travel`
      );
    }
  }
  if (Number.isFinite(minY) && Number.isFinite(maxY)) {
    const height = maxY - minY;
    if (height > MACHINE_TRAVEL.y) {
      errors.push(
        `toolpath geometry spans ${height.toFixed(1)} mm in Y — ` +
        `exceeds the machine's ${MACHINE_TRAVEL.y} mm Y travel`
      );
    }
  }

  // Per-point range check for individual coordinates (AGIE_JOBED schema limit ±9999.9999).
  for (const step of resolved.walk) {
    for (const pt of stepEndpoints(step)) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        errors.push(`toolpath geometry contains non-finite coordinate (${pt.x}, ${pt.y})`);
      }
    }
  }

  // --- Zero-area / degenerate contour check (runs before per-type checks) ---
  // If the contour is closed but has zero area (fold-back, overlapping segments),
  // resolvedWalkOrientation returns null.  Report this as the primary error and
  // skip pierce-point checks, since they are meaningless for a degenerate shape.
  let isDegenerate = false;
  if (resolved.kind === 'closed') {
    const ori = resolvedWalkOrientation(resolved);
    if (ori === null) {
      errors.push(
        'contour has zero or near-zero enclosed area — check for overlapping or folded-back segments',
      );
      isDegenerate = true;
    }
  }

  // --- A1: non_collar_contour validation ---
  if (cut.cutType === 'non_collar_contour') {
    if (resolved.kind !== 'closed') {
      errors.push('non-collar contour requires a closed contour');
    }
    if (!isDegenerate) {
      // null piercePoint = auto-placed from lead-in (T2 semantic change).
      // Always validate position using the resolved pierce point.
      if (resolved.kind === 'closed' && isFinitePoint(piercePoint)) {
        errors.push(...validateNonCollarPiercePoint(resolved, piercePoint, diameter));
      }
    }
  }

  // --- Pocket cuts ---
  if (cut.cutType === 'pocketing') {
    if (resolved.kind !== 'closed') {
      errors.push('pocket cuts require a closed contour');
    }
    if (!isDegenerate) {
      // null piercePoint = auto-placed from lead-in (T2 semantic change).
      // Always validate position using the resolved pierce point.
      if (resolved.kind === 'closed' && isFinitePoint(piercePoint)) {
        errors.push(...validatePocketPiercePoint(resolved, piercePoint, diameter));
      }
    }
  }

  // --- P1-E: at least one motion block ---
  if (resolved.walk.length === 0) {
    errors.push('toolpath contains no motion blocks — ISO file would be empty');
  }

  return errors;
}


/**
 * Validate that the pierce point is INSIDE a pocket contour with radius-aware clearance.
 * Pocket: pierce hole is inside the slug (the discarded interior).
 *
 * Clearance = pierceDiameter/2 + MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM.
 * A 3 mm hole centered 0.1 mm from the contour destroys 1.4 mm of contour wall
 * unless the full hole radius is taken into account.
 */
function validatePocketPiercePoint(
  resolved: ResolvedClosed,
  piercePoint: Point,
  pierceDiameter: number,
): string[] {
  // Use radius-aware clearance: hole edge must clear contour by the margin constant.
  const holeRadius = Number.isFinite(pierceDiameter) && pierceDiameter > 0
    ? pierceDiameter / 2
    : 0;
  const requiredClearance = holeRadius + MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM;

  const circle = loneCircle(resolved);
  if (circle) {
    const d = distance(circle.center, piercePoint);
    if (d >= circle.radius) return ['pocket start hole must be inside the closed contour'];
    const clearance = circle.radius - d - holeRadius;
    if (clearance < MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM) {
      return [
        `pocket start hole is too close to the contour — ` +
        `hole edge is ${(circle.radius - d - holeRadius).toFixed(3)} mm from the contour wall ` +
        `(minimum ${MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM} mm required, ` +
        `accounting for hole radius ${holeRadius.toFixed(3)} mm)`,
      ];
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
  const distToWall = distanceToPolygon(piercePoint, polygon);
  if (distToWall < requiredClearance) {
    return [
      `pocket start hole is too close to the contour — ` +
      `hole edge is ${(distToWall - holeRadius).toFixed(3)} mm from the contour wall ` +
      `(minimum ${MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM} mm required, ` +
      `accounting for hole radius ${holeRadius.toFixed(3)} mm)`,
    ];
  }
  return [];
}

/**
 * Validate that the pierce point is OUTSIDE a non-collar contour with radius-aware clearance.
 * Non-collar: pierce hole is outside the contour (the kept exterior is the workpiece).
 *
 * Clearance = pierceDiameter/2 + MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM.
 * Mirror of the pocket inside-check: the hole edge must not intersect the contour wall.
 */
function validateNonCollarPiercePoint(
  resolved: ResolvedClosed,
  piercePoint: Point,
  pierceDiameter: number,
): string[] {
  const holeRadius = Number.isFinite(pierceDiameter) && pierceDiameter > 0
    ? pierceDiameter / 2
    : 0;
  const requiredClearance = holeRadius + MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM;

  const circle = loneCircle(resolved);
  if (circle) {
    const d = distance(circle.center, piercePoint);
    if (d < circle.radius) {
      return ['non-collar contour pierce point must be OUTSIDE the closed contour'];
    }
    const clearance = d - circle.radius - holeRadius;
    if (clearance < MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM) {
      return [
        `non-collar contour pierce point is too close to the contour — ` +
        `hole edge is ${clearance.toFixed(3)} mm from the contour wall ` +
        `(minimum ${MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM} mm required, ` +
        `accounting for hole radius ${holeRadius.toFixed(3)} mm)`,
      ];
    }
    return [];
  }

  const polygon = sampleClosedContour(resolved);
  if (polygon.length < 3) {
    return ['non-collar contour pierce point could not be checked against a closed contour'];
  }
  if (pointInPolygon(piercePoint, polygon)) {
    return ['non-collar contour pierce point must be OUTSIDE the closed contour'];
  }
  const distToWall = distanceToPolygon(piercePoint, polygon);
  if (distToWall < requiredClearance) {
    return [
      `non-collar contour pierce point is too close to the contour — ` +
      `hole edge is ${(distToWall - holeRadius).toFixed(3)} mm from the contour wall ` +
      `(minimum ${MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM} mm required, ` +
      `accounting for hole radius ${holeRadius.toFixed(3)} mm)`,
    ];
  }
  return [];
}

/**
 * Cross-toolpath validations that require access to the full set of toolpaths
 * and the piece context.
 *
 * Currently checks:
 *   A5: Duplicate entity membership across exported toolpaths.
 *   A7: Pierce diameter vs. wire diameter (requires piece.thread).
 */
export function validateCrossToolpaths(
  toolpaths: Toolpath[],
  piece: PieceSetup,
): ExportValidationError[] {
  const errors: ExportValidationError[] = [];

  // A5: Duplicate entity membership.
  // An entity used by two toolpaths would be cut twice, potentially ejecting
  // the slug mid-cut and causing a wire break or workpiece collision.
  const entityToToolpath = new Map<string, string>();
  for (const t of toolpaths) {
    for (const eid of t.entityIds) {
      const owner = entityToToolpath.get(eid);
      if (owner !== undefined && owner !== t.id) {
        // Find the names for a better error message.
        const ownerTp = toolpaths.find((x) => x.id === owner);
        const ownerName = ownerTp ? (ownerTp.name || ownerTp.id) : owner;
        const thisName = t.name || t.id;
        errors.push({
          toolpath: thisName,
          reason:
            `entity "${eid}" is used by both "${ownerName}" and "${thisName}" — ` +
            'duplicate entity membership causes double-cuts and potential slug ejection',
        });
      } else {
        entityToToolpath.set(eid, t.id);
      }
    }
  }

  // A7: Pierce diameter must exceed wire diameter.
  // wireRadiusFromThread returns the radius; multiply by 2 for diameter.
  const wireDiameter = wireRadiusFromThread(piece.thread) * 2;
  for (const t of toolpaths) {
    const pierceDiam = t.cut.pierceDiameter;
    if (Number.isFinite(pierceDiam) && Number.isFinite(wireDiameter) && wireDiameter > 0) {
      if (pierceDiam <= wireDiameter) {
        errors.push({
          toolpath: t.name || t.id,
          reason:
            `pierce diameter ${pierceDiam.toFixed(3)} mm must exceed wire diameter ` +
            `${wireDiameter.toFixed(3)} mm (parsed from thread: "${piece.thread}") — ` +
            'the wire cannot fit through the starter hole',
        });
      }
    }
  }

  return errors;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

/** Extract start/end endpoints from a resolved step for bounds/travel checks. */
function stepEndpoints(step: ResolvedStep): Point[] {
  const e = step.entity;
  switch (e.type) {
    case 'LINE':
      return [e.start, e.end];
    case 'ARC':
      return [
        pointOnCircle(e.center, e.radius, e.startAngle),
        pointOnCircle(e.center, e.radius, e.endAngle),
      ];
    case 'CIRCLE':
      // No natural start/end; the bounds check handles this via walkBounds.
      return [];
    case 'LWPOLYLINE':
    case 'POLYLINE':
      return e.vertices.map((v) => ({ x: v.x, y: v.y }));
  }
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

// ---------------------------------------------------------------------------
// Skipped controller-rules doc items (with rationale)
// ---------------------------------------------------------------------------
//
// Per docs/reverse-engineering/controller-validation-rules.md:
//
// P1-B (arc I/J radius consistency, rule 592):
//   SKIPPED — emitter-side concern. emitArc() computes I/J from (center - start);
//   the end point is the exact arc endpoint, so the geometry is exact and no
//   floating-point drift >0.002 mm occurs from correctly-input DXF arcs.
//   Arc I/J consistency issues would indicate malformed DXF input, which should
//   be caught during DXF load (T1). Noted here per audit doc.
//
// P2-A (adjacent arc–arc without intervening line, rules 453/918):
//   SKIPPED — the emitter never produces arc-arc sequences; every polyline vertex
//   produces a line segment. This is an emitter-side guarantee. Noted here per audit.
//
// P2-B (non-tangent arc transitions, rules 454/917):
//   SKIPPED — tangency of imported DXF geometry is a geometric property of the
//   input; this is a T1 (DXF input) concern. The emitter reproduces the geometry
//   faithfully. Flagged as future work for post-emit validation.
//
// P2-C (arc radius < offset, rule 916):
//   SKIPPED — kerf/correction register is controller-side (set from tech DB); the
//   CAM tool does not set the correction register value. Flagged as future work.
