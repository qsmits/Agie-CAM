import DxfParser from 'dxf-parser';
import type { DxfDocument, Entity, Point, Bounds, PolylineVertex, DimensionAnnotation, PointMarker } from './types';
import { tessellateSpline, tessellatePeriodicSpline, tessellateEllipse } from './tessellate';

const SUPPORTED = new Set([
  'LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE',
  'SPLINE', 'ELLIPSE', 'INSERT',
]);

// dxf-parser returns entities with various shapes depending on type; rather
// than fight its types we accept `any` here and validate at use-sites.
type RawEntity = {
  type: string;
  layer?: string;
  handle?: string | number;
  vertices?: { x: number; y: number; bulge?: number }[];
  // LINE can be returned as { type, vertices: [start, end] } OR { start, end }.
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  center?: { x: number; y: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  shape?: boolean;      // closed (LWPOLYLINE / POLYLINE)
  closed?: boolean;     // closed (POLYLINE / SPLINE)
  periodic?: boolean;   // periodic (SPLINE)
  rational?: boolean;   // rational (SPLINE flag bit 2)
  // SPLINE
  controlPoints?: { x: number; y: number }[];
  knotValues?: number[];
  degreeOfSplineCurve?: number;
  // ELLIPSE — dxf-parser uses startAngle/endAngle for group codes 41/42 (raw radians)
  majorAxisEndPoint?: { x: number; y: number };
  axisRatio?: number;
  // Note: dxf-parser field name is startAngle/endAngle for ELLIPSE (group 41/42)
  // startParameter / endParameter are NOT what dxf-parser emits.
  // INSERT (block reference)
  name?: string;
  position?: { x: number; y: number };
  rotation?: number;      // degrees
  xScale?: number;
  yScale?: number;
  // MINSERT grid
  columnCount?: number;
  rowCount?: number;
  columnSpacing?: number;
  rowSpacing?: number;
  // OCS extrusion — ARC/LWPOLYLINE have separate X/Y/Z fields;
  // LINE/POLYLINE/INSERT have an object.
  extrusionDirectionX?: number;
  extrusionDirectionY?: number;
  extrusionDirectionZ?: number;
  extrusionDirection?: { x?: number; y?: number; z?: number };
  // DIMENSION (annotation, not a cut path).  dxf-parser uses `anchorPoint`
  // for the definition point and `middleOfText` for the text placement.
  anchorPoint?: { x: number; y: number; z?: number };
  middleOfText?: { x: number; y: number; z?: number };
  textPoint?: { x: number; y: number; z?: number };
  textMidPoint?: { x: number; y: number; z?: number };
  dimensionType?: number;
  text?: string;
  defaultMeasurement?: number;
};

type RawBlock = {
  name: string;
  entities: RawEntity[];
  position?: { x: number; y: number };  // block insertion base point
};

// ---------------------------------------------------------------------------
// $INSUNITS → scale factor (to millimetres)
// ---------------------------------------------------------------------------
const INSUNITS_SCALE: Record<number, number> = {
  1: 25.4,       // inch
  2: 304.8,      // foot
  4: 1,          // mm (no conversion)
  5: 10,         // cm
  6: 1000,       // metre
  7: 1000000,    // kilometre (unlikely but defined)
  8: 2.54e-5,    // microinch
  9: 25.4e-3,    // mil (thou)
  10: 1e-7,      // angstrom
  11: 1e-6,      // nanometre
  12: 1e-3,      // micrometre
  13: 100,       // decimetre
  14: 10000,     // decametre
  15: 1e5,       // hectometre
  16: 1e12,      // gigametre
  17: 1.496e11,  // astronomical unit (impractical)
  18: 9.461e15,  // light-year
  19: 3.086e16,  // parsec
};

const INSUNITS_NAME: Record<number, string> = {
  0: 'unitless', 1: 'inch', 2: 'foot', 4: 'mm', 5: 'cm', 6: 'm',
};

function getUnitScale(insunits: number | undefined): { scale: number; name: string | undefined } {
  if (insunits == null || insunits === 0) return { scale: 1, name: undefined };
  const scale = INSUNITS_SCALE[insunits] ?? 1;
  const name = INSUNITS_NAME[insunits] ?? `insunits-${insunits}`;
  return { scale, name };
}

// ---------------------------------------------------------------------------
// OCS extrusion helpers
// ---------------------------------------------------------------------------

/** Get the normalised extrusion Z from a raw entity (covers both field styles). */
function extrusionZ(re: RawEntity): number {
  if (re.extrusionDirectionZ != null) return re.extrusionDirectionZ;
  if (re.extrusionDirection?.z != null) return re.extrusionDirection.z;
  return 1; // default WCS (no extrusion group = Z=1)
}

function extrusionX(re: RawEntity): number {
  if (re.extrusionDirectionX != null) return re.extrusionDirectionX;
  if (re.extrusionDirection?.x != null) return re.extrusionDirection.x;
  return 0;
}

function extrusionY(re: RawEntity): number {
  if (re.extrusionDirectionY != null) return re.extrusionDirectionY;
  if (re.extrusionDirection?.y != null) return re.extrusionDirection.y;
  return 0;
}

/** Returns true when the OCS extrusion is non-standard and non-invertible. */
function ocsIsNonZ(re: RawEntity): boolean {
  const ez = extrusionZ(re);
  const ex = extrusionX(re);
  const ey = extrusionY(re);
  // Standard WCS (no group 210 → defaults 0,0,1 — treated as normal).
  if (Math.abs(ez - 1) < 1e-9 && Math.abs(ex) < 1e-9 && Math.abs(ey) < 1e-9) return false;
  // OCS Z ≈ ±1 is handled (mirror for -1).
  if (Math.abs(Math.abs(ez) - 1) < 1e-6 && Math.abs(ex) < 1e-6 && Math.abs(ey) < 1e-6) return false;
  // Non-±Z normal — skip.
  return true;
}

/** Returns true when the OCS extrusion is Z ≈ -1 (requires X-mirror + angle-flip). */
function ocsIsNegZ(re: RawEntity): boolean {
  const ez = extrusionZ(re);
  const ex = extrusionX(re);
  const ey = extrusionY(re);
  return Math.abs(ez + 1) < 1e-6 && Math.abs(ex) < 1e-6 && Math.abs(ey) < 1e-6;
}

/** Apply OCS Z=-1 mirror to an angle: negate and normalize to [0, 2π). */
function mirrorAngle(a: number): number {
  let r = -a;
  while (r < 0) r += 2 * Math.PI;
  while (r >= 2 * Math.PI) r -= 2 * Math.PI;
  return r;
}

/** Negate X coordinate (OCS Z=-1 mirror). */
function mirrorX(p: { x: number; y: number }): { x: number; y: number } {
  return { x: -p.x, y: p.y };
}

/**
 * Apply OCS Z=-1 mirror to a raw entity, returning a transformed copy.
 * For ARC: negate center.x, swap and negate startAngle/endAngle.
 * For LINE/CIRCLE: negate X coordinates.
 * For LWPOLYLINE/POLYLINE: negate X coordinates and negate bulges.
 * For ELLIPSE: negate center.x and majorAxisEndPoint.x.
 */
function applyOcsMirror(re: RawEntity): RawEntity {
  const out: RawEntity = { ...re };
  switch (re.type) {
    case 'LINE': {
      if (re.start) out.start = mirrorX(re.start);
      if (re.end) out.end = mirrorX(re.end);
      if (re.vertices) out.vertices = re.vertices.map((v) => ({ ...v, x: -v.x }));
      break;
    }
    case 'ARC': {
      if (re.center) out.center = mirrorX(re.center);
      // Mirror angles: negate and swap start/end so arc still sweeps CCW.
      const sa = re.startAngle ?? 0;
      const ea = re.endAngle ?? 0;
      out.startAngle = mirrorAngle(ea);
      out.endAngle = mirrorAngle(sa);
      break;
    }
    case 'CIRCLE': {
      if (re.center) out.center = mirrorX(re.center);
      break;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      out.vertices = (re.vertices ?? []).map((v) => ({
        ...v,
        x: -v.x,
        ...(v.bulge != null ? { bulge: -v.bulge } : {}),
      }));
      break;
    }
    case 'ELLIPSE': {
      if (re.center) out.center = mirrorX(re.center);
      if (re.majorAxisEndPoint) out.majorAxisEndPoint = mirrorX(re.majorAxisEndPoint);
      // Mirror start/end angles too.
      const sa = re.startAngle ?? 0;
      const ea = re.endAngle ?? 2 * Math.PI;
      out.startAngle = mirrorAngle(ea);
      out.endAngle = mirrorAngle(sa);
      break;
    }
    case 'INSERT': {
      if (re.position) out.position = mirrorX(re.position);
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// INSERT transform
// ---------------------------------------------------------------------------

/**
 * Apply a transform (built from an INSERT) to a single RawEntity, returning a
 * NEW entity with transformed coordinates.  `xform` translates+rotates+scales
 * positional points; `rotRad` is the insert rotation in radians; `sx`/`sy`
 * are the insert's scale factors.
 *
 * Mirrored inserts (sx*sy < 0):
 *   - Radius → |r·|sx|| (always positive).
 *   - ARC angles → transform center point, recompute angles from transformed
 *     endpoint vectors, swap start/end where handedness flips.
 *   - LWPOLYLINE/POLYLINE bulges → multiplied by sign(sx·sy).
 */
function transformEntity(
  e: RawEntity,
  xform: (p: { x: number; y: number }) => { x: number; y: number },
  rotRad: number,
  sx: number,
  sy: number,
): RawEntity {
  const handedness = Math.sign(sx * sy); // +1 or -1
  switch (e.type) {
    case 'LINE': {
      const out: RawEntity = { ...e };
      const s = e.start ?? e.vertices?.[0];
      const en = e.end ?? e.vertices?.[1];
      if (s) out.start = xform(s);
      if (en) out.end = xform(en);
      if (e.vertices && e.vertices.length >= 2) {
        out.vertices = e.vertices.map((v) => ({ ...v, ...xform(v) }));
      }
      return out;
    }
    case 'ARC': {
      const out: RawEntity = { ...e };
      if (e.center) out.center = xform(e.center);
      // Radius: use |sx| (positive regardless of mirror).
      if (e.radius != null) out.radius = Math.abs(e.radius * sx);

      if (e.startAngle != null && e.endAngle != null) {
        if (handedness >= 0) {
          // Normal (no mirror): just rotate angles.
          out.startAngle = e.startAngle + rotRad;
          out.endAngle = e.endAngle + rotRad;
        } else {
          // Mirrored: we need to transform the actual start/end direction vectors
          // through the full transform (scaling + rotation) and recompute angles.
          // For the ARC, the angle direction vector (unit vector from center) is
          // (cos θ, sin θ) in local block space.  The insert xform applies sx*cos,
          // sy*sin plus rotation.  We apply the linear part (no translation) to
          // each angle vector and recompute atan2, then swap start/end.
          const cos = Math.cos(rotRad), sin = Math.sin(rotRad);
          const angXform = (angle: number) => {
            const lx = Math.cos(angle) * sx;
            const ly = Math.sin(angle) * sy;
            return Math.atan2(lx * sin + ly * cos, lx * cos - ly * sin);
          };
          const ta = angXform(e.startAngle);
          const tb = angXform(e.endAngle);
          // Swap: mirrored arc reverses sweep direction.
          out.startAngle = tb;
          out.endAngle = ta;
        }
      }
      return out;
    }
    case 'CIRCLE': {
      const out: RawEntity = { ...e };
      if (e.center) out.center = xform(e.center);
      if (e.radius != null) out.radius = Math.abs(e.radius * sx);
      return out;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const out: RawEntity = { ...e };
      out.vertices = (e.vertices ?? []).map((v) => {
        const p = xform(v);
        const newBulge = v.bulge != null ? v.bulge * handedness : undefined;
        return {
          x: p.x, y: p.y,
          ...(newBulge != null && newBulge !== 0 ? { bulge: newBulge } : {}),
        };
      });
      return out;
    }
    case 'SPLINE': {
      const out: RawEntity = { ...e };
      out.controlPoints = (e.controlPoints ?? []).map((p) => xform(p));
      return out;
    }
    case 'ELLIPSE': {
      const out: RawEntity = { ...e };
      if (e.center) out.center = xform(e.center);
      if (e.majorAxisEndPoint) {
        const cos = Math.cos(rotRad), sin = Math.sin(rotRad);
        const mx = e.majorAxisEndPoint.x * sx;
        const my = e.majorAxisEndPoint.y * sy;
        out.majorAxisEndPoint = {
          x: mx * cos - my * sin,
          y: mx * sin + my * cos,
        };
      }
      return out;
    }
    case 'DIMENSION': {
      const out: RawEntity = { ...e };
      if (e.middleOfText) out.middleOfText = xform(e.middleOfText);
      if (e.anchorPoint) out.anchorPoint = xform(e.anchorPoint);
      if (e.textPoint) out.textPoint = xform(e.textPoint);
      if (e.textMidPoint) out.textMidPoint = xform(e.textMidPoint);
      return out;
    }
    case 'POINT': {
      const out: RawEntity = { ...e };
      if (e.position) out.position = xform(e.position);
      return out;
    }
    default:
      return { ...e };
  }
}

export function parseDxf(filename: string, text: string): DxfDocument {
  const parser = new DxfParser();
  const raw = parser.parseSync(text);
  if (!raw) throw new Error('failed to parse DXF');

  const entities: Entity[] = [];
  const annotations: DimensionAnnotation[] = [];
  const points: PointMarker[] = [];
  const skippedMap = new Map<string, number>();
  let counter = 0;
  const nextId = (handle?: string | number) => handle != null ? `h${handle}` : `e${++counter}`;
  let annCounter = 0;
  const nextAnnId = (handle?: string | number) => handle != null ? `dim-h${handle}` : `dim-${++annCounter}`;
  let ptCounter = 0;
  const nextPtId = (handle?: string | number) => handle != null ? `pt-h${handle}` : `pt-${++ptCounter}`;

  const skip = (type: string) => skippedMap.set(type, (skippedMap.get(type) ?? 0) + 1);

  // ---------------------------------------------------------------------------
  // Units: read $INSUNITS from header and compute scale factor.
  // ---------------------------------------------------------------------------
  const rawHeader = (raw as unknown as { header?: Record<string, unknown> }).header ?? {};
  const insunits = typeof rawHeader['$INSUNITS'] === 'number'
    ? rawHeader['$INSUNITS'] as number
    : undefined;
  const { scale: unitScale, name: unitName } = getUnitScale(insunits);
  const hasUnits = insunits != null && insunits !== 0;
  if (!hasUnits) {
    // Surface a warning — caller (load-info dialog) will display it.
    skip('unknown/missing $INSUNITS (assuming mm)');
  }

  /** Scale a coordinate value from file units to mm. */
  const sc = (v: number) => v * unitScale;
  /** Scale a point from file units to mm. */
  const scP = (p: { x: number; y: number }) => ({ x: sc(p.x), y: sc(p.y) });

  // ---------------------------------------------------------------------------
  // Block table: blockName → raw entities of that block. Used by INSERT.
  // ---------------------------------------------------------------------------
  const blocks = new Map<string, RawBlock>();
  const rawBlocks = (raw as unknown as { blocks?: Record<string, RawBlock> }).blocks;
  if (rawBlocks) {
    for (const [name, b] of Object.entries(rawBlocks)) {
      blocks.set(name.toUpperCase(), { ...b, name });
    }
  }

  /** Recursively expand an INSERT into its block's transformed entities. */
  function expandInsert(insert: RawEntity, depth = 0): RawEntity[] {
    if (depth > 10) return []; // guard against pathological recursion
    if (!insert.name) return [];
    const block = blocks.get(insert.name.toUpperCase());
    if (!block) return [];
    const tx = insert.position?.x ?? 0;
    const ty = insert.position?.y ?? 0;
    const sx = insert.xScale ?? 1;
    const sy = insert.yScale ?? 1;
    const rotRad = ((insert.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rotRad), sin = Math.sin(rotRad);
    // Block has its own insertion base point (often 0,0 but not always).
    const bx = block.position?.x ?? 0;
    const by = block.position?.y ?? 0;

    function xform(p: { x: number; y: number }): { x: number; y: number } {
      // Translate by -basePoint, scale, rotate, translate to insert position.
      const px = (p.x - bx) * sx;
      const py = (p.y - by) * sy;
      return { x: tx + px * cos - py * sin, y: ty + px * sin + py * cos };
    }

    // MINSERT: expand across column×row grid.
    const colCount = Math.max(1, insert.columnCount ?? 1);
    const rowCount = Math.max(1, insert.rowCount ?? 1);
    const colSpacing = insert.columnSpacing ?? 0;
    const rowSpacing = insert.rowSpacing ?? 0;

    const out: RawEntity[] = [];
    for (let row = 0; row < rowCount; row++) {
      for (let col = 0; col < colCount; col++) {
        // Grid offsets are in the insert's local (pre-rotation) block-local frame.
        const gridDx = col * colSpacing;
        const gridDy = row * rowSpacing;

        for (const e of block.entities) {
          if (e.type === 'INSERT') {
            // Recurse: nested inserts.
            const nestedInsert: RawEntity = { ...e };
            // Apply our transform to the nested insert's position.
            const np = e.position
              ? { x: e.position.x + gridDx, y: e.position.y + gridDy }
              : { x: gridDx, y: gridDy };
            nestedInsert.position = xform(np);
            nestedInsert.rotation = (e.rotation ?? 0) + (insert.rotation ?? 0);
            nestedInsert.xScale = (e.xScale ?? 1) * sx;
            nestedInsert.yScale = (e.yScale ?? 1) * sy;
            out.push(...expandInsert(nestedInsert, depth + 1));
            continue;
          }

          // For MINSERT grid cells beyond (0,0): translate entity before transforming.
          let entity = e;
          if (gridDx !== 0 || gridDy !== 0) {
            entity = shiftEntity(e, gridDx, gridDy);
          }
          out.push(transformEntity(entity, xform, rotRad, sx, sy));
        }
      }
    }
    return out;
  }

  /** Shift a raw entity's positions by (dx, dy) in block-local space (for MINSERT). */
  function shiftEntity(e: RawEntity, dx: number, dy: number): RawEntity {
    const out: RawEntity = { ...e };
    const shift = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
    switch (e.type) {
      case 'LINE':
        if (e.start) out.start = shift(e.start);
        if (e.end) out.end = shift(e.end);
        if (e.vertices) out.vertices = e.vertices.map((v) => ({ ...v, ...shift(v) }));
        break;
      case 'ARC':
      case 'CIRCLE':
        if (e.center) out.center = shift(e.center);
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        if (e.vertices) out.vertices = e.vertices.map((v) => ({ ...v, ...shift(v) }));
        break;
      case 'ELLIPSE':
        if (e.center) out.center = shift(e.center);
        break;
      case 'SPLINE':
        if (e.controlPoints) out.controlPoints = e.controlPoints.map(shift);
        break;
      case 'DIMENSION':
        if (e.middleOfText) out.middleOfText = shift(e.middleOfText);
        if (e.anchorPoint) out.anchorPoint = shift(e.anchorPoint);
        break;
      case 'POINT':
        if (e.position) out.position = shift(e.position);
        break;
    }
    return out;
  }

  // Pre-pass: expand INSERTs in the top-level entity list.
  const rawEntities = (raw.entities as unknown as RawEntity[]).flatMap((re) =>
    re.type === 'INSERT' ? expandInsert(re) : [re]
  );

  for (const re of rawEntities) {
    // DIMENSION → viewer annotation.  Not a cut path; not "skipped" either,
    // since we DO render it (just as a grey label rather than as toolpath
    // geometry).
    if (re.type === 'DIMENSION') {
      const tp = re.middleOfText ?? re.textPoint ?? re.textMidPoint;
      if (!tp) continue; // no placement point → can't render
      const rawText = re.text ?? '';
      const text = rawText !== ''
        ? rawText
        : (typeof re.defaultMeasurement === 'number'
            ? re.defaultMeasurement.toFixed(2)
            : '');
      const ann: DimensionAnnotation = {
        id: nextAnnId(re.handle),
        layer: re.layer ?? '0',
        textPosition: scP(tp),
        text,
      };
      if (re.anchorPoint) ann.anchorPoint = scP(re.anchorPoint);
      annotations.push(ann);
      continue;
    }
    // POINT → small × marker (commonly used to mark pierce centers or
    // feature midpoints).  Not a cut path.  dxf-parser returns it with
    // a `position` field.
    if (re.type === 'POINT') {
      const p = re.position ?? re.center;   // be defensive
      if (!p) continue;
      points.push({
        id: nextPtId(re.handle),
        layer: re.layer ?? '0',
        position: scP(p),
      });
      continue;
    }
    if (!SUPPORTED.has(re.type)) {
      skip(re.type);
      continue;
    }

    // ---------------------------------------------------------------------------
    // OCS extrusion handling.
    // ---------------------------------------------------------------------------
    // Check for non-±Z OCS normals first; if found, skip the entity.
    if (ocsIsNonZ(re)) {
      skip(`OCS-non-Z-skipped (${re.type})`);
      continue;
    }

    // Apply OCS Z=-1 mirror if needed.
    const entity = ocsIsNegZ(re) ? applyOcsMirror(re) : re;

    const layer = entity.layer ?? '0';
    const id = nextId(entity.handle);
    switch (entity.type) {
      case 'LINE': {
        // Support both shapes returned by dxf-parser.
        let s: { x: number; y: number } | undefined = entity.start;
        let e: { x: number; y: number } | undefined = entity.end;
        if (!s || !e) {
          const v = entity.vertices ?? [];
          if (v.length < 2) {
            skip('LINE (too few vertices)');
            continue;
          }
          s = v[0];
          e = v[1];
        }
        entities.push({
          id, type: 'LINE', layer,
          start: scP(s),
          end:   scP(e),
        });
        break;
      }
      case 'ARC': {
        if (!entity.center) {
          skip('ARC (missing center)');
          continue;
        }
        if (entity.radius == null) {
          skip('ARC (missing radius)');
          continue;
        }
        if (entity.startAngle == null || entity.endAngle == null) {
          skip('ARC (missing start/end angle)');
          continue;
        }
        entities.push({
          id, type: 'ARC', layer,
          center: scP(entity.center),
          radius: Math.abs(entity.radius) * unitScale,
          // dxf-parser returns angles in radians per its source.
          startAngle: entity.startAngle,
          endAngle: entity.endAngle,
        });
        break;
      }
      case 'CIRCLE': {
        if (!entity.center) {
          skip('CIRCLE (missing center)');
          continue;
        }
        if (entity.radius == null) {
          skip('CIRCLE (missing radius)');
          continue;
        }
        entities.push({
          id, type: 'CIRCLE', layer,
          center: scP(entity.center),
          radius: Math.abs(entity.radius) * unitScale,
        });
        break;
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const rawVerts = entity.vertices ?? [];
        const verts: PolylineVertex[] = rawVerts.map((v) => ({
          x: sc(v.x), y: sc(v.y),
          ...(v.bulge != null && v.bulge !== 0 ? { bulge: v.bulge } : {}),
        }));
        // A 2-vertex closed polyline is kept closed only when at least one
        // vertex has a non-zero bulge (i.e., it's a circle drawn as two
        // semicircles).  A 2-vertex straight polyline (no bulge) is
        // force-opened to avoid degenerate back-and-forth sub-paths.
        const declaredClosed = !!(entity.shape ?? entity.closed);
        let closed: boolean;
        if (declaredClosed && verts.length === 2) {
          const hasBulge = verts.some((v) => v.bulge != null && v.bulge !== 0);
          closed = hasBulge;
        } else {
          closed = declaredClosed && verts.length >= 3;
        }
        entities.push({
          id, type: entity.type as 'LWPOLYLINE' | 'POLYLINE', layer,
          vertices: verts,
          closed,
        });
        break;
      }
      case 'SPLINE': {
        const cps = entity.controlPoints ?? [];
        const knots = entity.knotValues ?? [];
        const degree = entity.degreeOfSplineCurve ?? 3;

        // Item 9: rational spline warning.
        if (entity.rational) {
          skip('SPLINE (rational — approximate tessellation, weights ignored)');
          // Continue tessellating anyway (flagged approximate).
        }

        if (cps.length < 2) {
          // Fit-points-only splines fall through here.
          skip('SPLINE (controlPoints < 2, fit-points-only not supported)');
          continue;
        }

        // Item 6: closed/periodic spline — wrap control points.
        const scaledCps = cps.map((p) => ({ x: sc(p.x), y: sc(p.y) }));
        let workCps: { x: number; y: number }[];
        let workKnots = knots;
        let splineClosed = false;
        let isPeriodic = false;

        if (entity.closed || entity.periodic) {
          splineClosed = true;
          isPeriodic = true;
          // For a periodic spline with n control points and degree d:
          // wrap the first `degree` control points to the end.
          workCps = scaledCps.concat(scaledCps.slice(0, degree));
        } else {
          workCps = scaledCps;
          workKnots = knots;
        }

        // Compute adaptive segment count from control polygon extent.
        const extent = workCps.reduce((maxDist, p, i, arr) => {
          if (i === 0) return maxDist;
          return Math.max(maxDist, Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y));
        }, 0);
        const totalLen = workCps.reduce((sum, p, i, arr) => {
          if (i === 0) return sum;
          return sum + Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y);
        }, 0);
        const R = extent || totalLen / (workCps.length - 1) || 1;
        const sagTarget = 0.002; // mm
        const thetaPerSeg = Math.sqrt(8 * sagTarget / R);
        const baseSegs = Math.min(Math.max(Math.ceil(Math.PI * 2 / thetaPerSeg), 32), 4096);
        const segments = Math.max(baseSegs, workCps.length * 8);

        let samples: { x: number; y: number }[] | null;
        if (isPeriodic) {
          // Use uniform unclamped knot vector — guarantees geometric closure.
          samples = tessellatePeriodicSpline(workCps, degree, segments);
        } else {
          samples = tessellateSpline(workCps, workKnots, degree, segments);
        }
        if (samples === null) {
          skip('SPLINE (malformed, cannot tessellate)');
          continue;
        }

        entities.push({
          id, type: 'LWPOLYLINE', layer,
          vertices: samples.map((p) => ({ x: p.x, y: p.y })),
          closed: splineClosed,
        });
        break;
      }
      case 'ELLIPSE': {
        if (!entity.center || !entity.majorAxisEndPoint) {
          skip('ELLIPSE (missing center or major axis)');
          continue;
        }
        const ratio = entity.axisRatio ?? 1;
        // dxf-parser stores ELLIPSE start/end parameters in `startAngle`/`endAngle`
        // (group codes 41/42, raw radians — not degree-converted like ARC).
        const sp = entity.startAngle ?? 0;
        const ep = entity.endAngle ?? 2 * Math.PI;

        // Scale center and major axis end point.
        const scaledCenter = scP(entity.center);
        const scaledMajorEnd = scP(entity.majorAxisEndPoint);

        const { points: samples, isClosed } = tessellateEllipse(
          scaledCenter, scaledMajorEnd, ratio, sp, ep,
        );
        entities.push({
          id, type: 'LWPOLYLINE', layer,
          vertices: samples.map((p) => ({ x: p.x, y: p.y })),
          closed: isClosed,
        });
        break;
      }
      case 'INSERT':
        // Already expanded in the pre-pass; if we still see it here something
        // went wrong (unknown block).  Count it as skipped so it shows in the
        // banner.
        skip('INSERT (unknown block)');
        break;
    }
  }

  return {
    filename,
    entities,
    bounds: computeBounds(entities),
    skipped: [...skippedMap.entries()].map(([type, count]) => ({ type, count })),
    annotations,
    points,
    units: unitName,
  };
}

function computeBounds(entities: Entity[]): Bounds {
  if (entities.length === 0) return { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };
  let minX = +Infinity, minY = +Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (p: Point) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };
  for (const e of entities) {
    switch (e.type) {
      case 'LINE': expand(e.start); expand(e.end); break;
      case 'ARC':
      case 'CIRCLE':
        expand({ x: e.center.x - e.radius, y: e.center.y - e.radius });
        expand({ x: e.center.x + e.radius, y: e.center.y + e.radius });
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE':
        for (const v of e.vertices) expand(v);
        break;
    }
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}
