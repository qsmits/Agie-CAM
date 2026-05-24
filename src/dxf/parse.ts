import DxfParser from 'dxf-parser';
import type { DxfDocument, Entity, Point, Bounds, PolylineVertex } from './types';

const SUPPORTED = new Set(['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE']);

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
};

export function parseDxf(filename: string, text: string): DxfDocument {
  const parser = new DxfParser();
  const raw = parser.parseSync(text);
  if (!raw) throw new Error('failed to parse DXF');

  const entities: Entity[] = [];
  const skippedMap = new Map<string, number>();
  let counter = 0;
  const nextId = (handle?: string | number) => handle != null ? `h${handle}` : `e${++counter}`;

  for (const re of raw.entities as unknown as RawEntity[]) {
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
    }
  }

  return {
    filename,
    entities,
    bounds: computeBounds(entities),
    skipped: [...skippedMap.entries()].map(([type, count]) => ({ type, count })),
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
