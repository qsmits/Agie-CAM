import DxfParser from 'dxf-parser';
import type { DxfDocument, Entity, Point, Bounds, PolylineVertex, DimensionAnnotation, PointMarker } from './types';
import { tessellateSpline, tessellateEllipse } from './tessellate';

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
  shape?: boolean;      // closed (LWPOLYLINE)
  closed?: boolean;     // closed (POLYLINE)
  // SPLINE
  controlPoints?: { x: number; y: number }[];
  knotValues?: number[];
  degreeOfSplineCurve?: number;
  // ELLIPSE
  majorAxisEndPoint?: { x: number; y: number };
  axisRatio?: number;
  startParameter?: number;
  endParameter?: number;
  // INSERT (block reference)
  name?: string;
  position?: { x: number; y: number };
  rotation?: number;      // degrees
  xScale?: number;
  yScale?: number;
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

/**
 * Apply a transform (built from an INSERT) to a single RawEntity, returning a
 * NEW entity with transformed coordinates.  `xform` translates+rotates+scales
 * positional points; `rotRad` is the insert rotation in radians; `sx`/`sy`
 * are the insert's scale factors.
 *
 * Limitation: non-uniform scale (sx !== sy) is not properly representable for
 * ARCs/CIRCLEs/ELLIPSEs as a simple radius multiply.  We use `sx` on radii
 * and the major-axis magnitude — callers that need true non-uniform scale on
 * curved primitives should pre-tessellate.
 */
function transformEntity(
  e: RawEntity,
  xform: (p: { x: number; y: number }) => { x: number; y: number },
  rotRad: number,
  sx: number,
  // _sy is accepted for symmetry/future use even though it's not applied to
  // scalar radii — see limitation above.
  _sy: number,
): RawEntity {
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
      // TODO: non-uniform scale (sx !== sy) on arcs is not handled correctly;
      // we apply sx to the radius.
      const out: RawEntity = { ...e };
      if (e.center) out.center = xform(e.center);
      if (e.radius != null) out.radius = e.radius * sx;
      if (e.startAngle != null) out.startAngle = e.startAngle + rotRad;
      if (e.endAngle != null) out.endAngle = e.endAngle + rotRad;
      return out;
    }
    case 'CIRCLE': {
      // TODO: see ARC re: non-uniform scale.
      const out: RawEntity = { ...e };
      if (e.center) out.center = xform(e.center);
      if (e.radius != null) out.radius = e.radius * sx;
      return out;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const out: RawEntity = { ...e };
      out.vertices = (e.vertices ?? []).map((v) => {
        const p = xform(v);
        return { x: p.x, y: p.y, ...(v.bulge ? { bulge: v.bulge } : {}) };
      });
      return out;
    }
    case 'SPLINE': {
      const out: RawEntity = { ...e };
      out.controlPoints = (e.controlPoints ?? []).map((p) => xform(p));
      return out;
    }
    case 'ELLIPSE': {
      // TODO: non-uniform scale on the ellipse axes is not handled; we apply
      // sx to the major-axis vector magnitude.
      const out: RawEntity = { ...e };
      if (e.center) out.center = xform(e.center);
      if (e.majorAxisEndPoint) {
        const cos = Math.cos(rotRad), sin = Math.sin(rotRad);
        const mx = e.majorAxisEndPoint.x * sx;
        const my = e.majorAxisEndPoint.y * sx;
        out.majorAxisEndPoint = {
          x: mx * cos - my * sin,
          y: mx * sin + my * cos,
        };
      }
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

  // Block table: blockName → raw entities of that block. Used by INSERT.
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

    const out: RawEntity[] = [];
    for (const e of block.entities) {
      if (e.type === 'INSERT') {
        // Recurse: nested inserts. Apply our transform to the nested insert's
        // position so its eventual expansion happens at the right place.
        const nestedInsert: RawEntity = { ...e };
        if (e.position) nestedInsert.position = xform(e.position);
        nestedInsert.rotation = (e.rotation ?? 0) + (insert.rotation ?? 0);
        nestedInsert.xScale = (e.xScale ?? 1) * sx;
        nestedInsert.yScale = (e.yScale ?? 1) * sy;
        out.push(...expandInsert(nestedInsert, depth + 1));
        continue;
      }
      out.push(transformEntity(e, xform, rotRad, sx, sy));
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
        textPosition: { x: tp.x, y: tp.y },
        text,
      };
      if (re.anchorPoint) ann.anchorPoint = { x: re.anchorPoint.x, y: re.anchorPoint.y };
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
        position: { x: p.x, y: p.y },
      });
      continue;
    }
    if (!SUPPORTED.has(re.type)) {
      skippedMap.set(re.type, (skippedMap.get(re.type) ?? 0) + 1);
      continue;
    }
    const layer = re.layer ?? '0';
    const id = nextId(re.handle);
    switch (re.type) {
      case 'LINE': {
        // Support both shapes returned by dxf-parser.
        let s: { x: number; y: number } | undefined = re.start;
        let e: { x: number; y: number } | undefined = re.end;
        if (!s || !e) {
          const v = re.vertices ?? [];
          if (v.length < 2) continue;
          s = v[0];
          e = v[1];
        }
        entities.push({
          id, type: 'LINE', layer,
          start: { x: s.x, y: s.y },
          end:   { x: e.x, y: e.y },
        });
        break;
      }
      case 'ARC':
        if (!re.center || re.radius == null) continue;
        entities.push({
          id, type: 'ARC', layer,
          center: { x: re.center.x, y: re.center.y },
          radius: re.radius,
          // dxf-parser returns angles in radians per its source.
          startAngle: re.startAngle ?? 0,
          endAngle: re.endAngle ?? 0,
        });
        break;
      case 'CIRCLE':
        if (!re.center || re.radius == null) continue;
        entities.push({
          id, type: 'CIRCLE', layer,
          center: { x: re.center.x, y: re.center.y },
          radius: re.radius,
        });
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const verts: PolylineVertex[] = (re.vertices ?? []).map((v) => ({
          x: v.x, y: v.y, ...(v.bulge ? { bulge: v.bulge } : {}),
        }));
        // A polyline needs at least 3 vertices to enclose an area.  Sometimes
        // CAD writes 2-vertex polylines with closed=true (effectively just a
        // line marked as a degenerate loop) — treat those as open to avoid
        // virtual-split producing duplicate back-and-forth sub-paths.
        const declaredClosed = !!(re.shape ?? re.closed);
        const closed = declaredClosed && verts.length >= 3;
        entities.push({
          id, type: re.type as 'LWPOLYLINE' | 'POLYLINE', layer,
          vertices: verts,
          closed,
        });
        break;
      }
      case 'SPLINE': {
        const cps = re.controlPoints ?? [];
        const knots = re.knotValues ?? [];
        const degree = re.degreeOfSplineCurve ?? 3;
        if (cps.length < 2) continue;
        const samples = tessellateSpline(cps, knots, degree, Math.max(32, cps.length * 8));
        entities.push({
          id, type: 'LWPOLYLINE', layer,
          vertices: samples.map((p) => ({ x: p.x, y: p.y })),
          closed: false,
        });
        break;
      }
      case 'ELLIPSE': {
        if (!re.center || !re.majorAxisEndPoint) continue;
        const ratio = re.axisRatio ?? 1;
        const sp = re.startParameter ?? 0;
        const ep = re.endParameter ?? 2 * Math.PI;
        const samples = tessellateEllipse(re.center, re.majorAxisEndPoint, ratio, sp, ep);
        // Full ellipses (sweep ≈ 2π) wrap; mark closed if start≈end (mod 2π).
        const closed = Math.abs(((ep - sp) % (2 * Math.PI))) < 1e-6;
        entities.push({
          id, type: 'LWPOLYLINE', layer,
          vertices: samples.map((p) => ({ x: p.x, y: p.y })),
          closed,
        });
        break;
      }
      case 'INSERT':
        // Already expanded in the pre-pass; if we still see it here something
        // went wrong (unknown block).  Count it as skipped so it shows in the
        // banner.
        skippedMap.set('INSERT (unknown block)', (skippedMap.get('INSERT (unknown block)') ?? 0) + 1);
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
