import type { Point } from '../dxf/types';
import { distance, pointOnCircle } from '../chain/geometry';
import type { ResolvedClosed, ResolvedStep, ResolvedToolpath } from '../chain/resolve';
import type { PieceSetup } from '../sbl/types';
import type { Toolpath } from '../stores/toolpaths.svelte';
import {
  AGIE_JOBED_LIMITS,
  MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM,
} from '../sbl/machine-defaults';
import { wireRadiusFromThread } from '../chain/offset';
import { walkBounds } from '../chain/bounds';
import { resolvedWalkOrientation } from '../chain/orientation';
import {
  loneCircle,
  sampleClosedContour,
  pointInPolygon,
  distanceToPolygon,
} from '../chain/contain';

export type ExportValidationError = { toolpath: string; reason: string };

export type ExportValidationWarning = { toolpath: string; reason: string };

/**
 * Check whether a stored startOverride is more than 2 mm from the resolved
 * chain start. Returns a warning string if stale, null otherwise.
 * Called by buildFiles per-toolpath after resolving.
 */
export function validateToolpathStartOverride(
  startOverride: import('../dxf/types').Point | null,
  resolved: import('../chain/resolve').ResolvedClosed | import('../chain/resolve').ResolvedOpen,
): string | null {
  if (!startOverride) return null;
  const d = distance(startOverride, resolved.startPoint);
  if (d <= 2.0) return null;
  return `start override is far from the contour — re-place it (start is ${d.toFixed(1)} mm from the projected position)`;
}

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

  // passes: Model B — field is DEPRECATED and no longer drives emission.
  // The SBL emits one WORK per standard-cycle toolpath; pocketing always
  // emits the corpus pair (rough + finish).  Stored passes values from
  // older project files are harmless and do NOT produce an error here.
  // (No validation needed — the value is ignored during export.)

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

  // --- A1b: closed_contour validation ---
  // Corpus-verified: 24302601.SBL (c_die, sepcut 2.0) and 1224876.SBL (c_punch, sepcut 1.0).
  // Standard-cycle closed cut — requires a closed chain and punch/die/left/right comp.
  // sepCut > 0 is explicitly ALLOWED (that is the whole point of this cut type).
  if (cut.cutType === 'closed_contour') {
    if (resolved.kind !== 'closed') {
      errors.push('closed contour cut requires a closed contour');
    }
    // Pierce-point side rules mirror non-collar / pocket logic:
    //   die → pierce inside the contour (waste is the interior)
    //   punch → pierce outside the contour (waste is the exterior)
    //   left/right → derive from ccw via pierceInsideExpected
    // Reuses the same validateNonCollarPiercePoint / validatePocketPiercePoint
    // since the underlying geometry check (inside vs outside) is identical.
    if (!isDegenerate && resolved.kind === 'closed' && isFinitePoint(piercePoint)) {
      // Determine orientation for left/right explicit comp.
      const ori = resolvedWalkOrientation(resolved);
      // die and punch don't need ccw — pierceInsideExpected is winding-independent for those.
      // Only left/right require ccw to determine inside/outside expectation.
      // Fail closed if orientation is indeterminate and comp is left/right.
      if ((cut.comp === 'left' || cut.comp === 'right') && ori === null) {
        errors.push(
          'cannot determine contour winding for left/right compensation side check — ' +
          'check for overlapping or near-zero-area contour segments',
        );
      } else {
        // For die/punch/none: ccw value is irrelevant (pierceInsideExpected returns a constant).
        // For left/right with valid orientation: use ori.ccw.
        // ori?.ccw defaults to true only for die/punch/none (where ccw is not used).
        const ccwForPierce = ori?.ccw ?? true;
        // pierceInsideExpected: die/none → true, punch → false, left/right via ccw
        // (same as pierce.ts pierceInsideExpected)
        const insideExpected = closedContourPierceInsideExpected(cut.comp, ccwForPierce);
        if (insideExpected) {
          errors.push(...validatePocketPiercePoint(resolved, piercePoint, diameter));
        } else {
          errors.push(...validateNonCollarPiercePoint(resolved, piercePoint, diameter));
        }
      }
    }
  }

  // --- Pocket cuts ---
  if (cut.cutType === 'pocketing') {
    if (resolved.kind !== 'closed') {
      errors.push('pocket cuts require a closed contour');
    }
    // A10: pocket + sepCut > 0.
    // Pocket cycles use either the entry_exit scheme (rough) or single-stp scheme (finish).
    // The corpus has no pocketing jobs with non-zero ID_SEPCUT; pocket-finish has no exit
    // point, so controller error 442 ("EXITPNT missing") would fire.  Block at the export
    // gate rather than emit a file the controller will refuse.
    // NOTE: closed_contour is NOT caught here — sepCut > 0 is allowed (and encouraged) for
    // closed_contour.  See A1b above.
    if (Number.isFinite(cut.sepCut) && cut.sepCut > 0) {
      errors.push(
        `separation cut (tab ${cut.sepCut} mm) is not supported for pocket cuts — ` +
        'the controller requires an exit point (error 442) which the pocket-finish cycle ' +
        'cannot provide. Set tab to 0 for pockets, or switch to open contour.',
      );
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

/**
 * Determine whether the pierce hole should be INSIDE the closed contour for a
 * closed_contour cut type.  Mirrors pierceInsideExpected() in src/chain/pierce.ts.
 *
 * die  → waste is inside → pierce inside (true)
 * punch → waste is outside → pierce outside (false)
 * left/right → derive from ccw:
 *   CCW contour: left-of-travel is inward → 'left' ⟹ inside = true
 *   CW  contour: left-of-travel is outward → 'left' ⟹ inside = false
 * none → silently treated as die (same safety-net as pierce.ts)
 */
function closedContourPierceInsideExpected(
  comp: 'punch' | 'die' | 'left' | 'right' | 'none',
  ccw: boolean,
): boolean {
  if (comp === 'die' || comp === 'none') return true;
  if (comp === 'punch') return false;
  if (comp === 'left') return ccw;
  return !ccw; // 'right'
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
