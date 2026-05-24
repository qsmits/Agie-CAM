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

export type DxfDocument = {
  filename: string;
  entities: Entity[];
  bounds: Bounds;
  skipped: { type: string; count: number }[];
};
