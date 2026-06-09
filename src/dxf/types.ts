export type Point = { x: number; y: number };

export type PolylineVertex = { x: number; y: number; bulge?: number };

export type EntityBase = { id: string; layer: string };

export type LineEntity = EntityBase & {
  type: 'LINE';
  start: Point;
  end: Point;
};

export type ArcEntity = EntityBase & {
  type: 'ARC';
  center: Point;
  radius: number;
  startAngle: number; // radians, CCW
  endAngle: number;
};

export type CircleEntity = EntityBase & {
  type: 'CIRCLE';
  center: Point;
  radius: number;
};

export type PolylineEntity = EntityBase & {
  type: 'LWPOLYLINE' | 'POLYLINE';
  vertices: PolylineVertex[];
  closed: boolean;
};

export type Entity = LineEntity | ArcEntity | CircleEntity | PolylineEntity;

export type Bounds = { min: Point; max: Point };

/**
 * A DXF DIMENSION rendered as a viewer-only annotation.  Annotations are NOT
 * cut paths: they don't participate in chain detection, aren't selectable,
 * and don't appear in toolpaths.  v1 carries just the dimension's text label
 * and its placement point; full extension-line / arrowhead rendering is
 * deferred.
 */
export type DimensionAnnotation = {
  id: string;
  layer: string;
  textPosition: Point;
  anchorPoint?: Point;   // definition point if known
  text: string;
};

/** A DXF POINT entity, rendered as a small × marker for visual reference
 *  (commonly used by CAD designers to mark pierce-hole centers, feature
 *  midpoints, or other reference dots).  Not a cut path. */
export type PointMarker = {
  id: string;
  layer: string;
  position: Point;
};

export type DxfDocument = {
  filename: string;
  entities: Entity[];
  bounds: Bounds;
  skipped: { type: string; count: number }[];
  annotations: DimensionAnnotation[];
  points: PointMarker[];
  /** Detected unit system from $INSUNITS header, if present. */
  units?: string;
};
