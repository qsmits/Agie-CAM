import { describe, it, expect } from 'vitest';
import { entityBounds, walkBounds } from '../src/chain/bounds';
import type {
  ArcEntity,
  CircleEntity,
  LineEntity,
  PolylineEntity,
} from '../src/dxf/types';

describe('entityBounds', () => {
  it('LINE from (0,0) to (10,5)', () => {
    const e: LineEntity = {
      id: 'l1', layer: '0', type: 'LINE',
      start: { x: 0, y: 0 }, end: { x: 10, y: 5 },
    };
    const b = entityBounds(e);
    expect(b.min).toEqual({ x: 0, y: 0 });
    expect(b.max).toEqual({ x: 10, y: 5 });
  });

  it('CIRCLE at (5,5) r=3', () => {
    const e: CircleEntity = {
      id: 'c1', layer: '0', type: 'CIRCLE',
      center: { x: 5, y: 5 }, radius: 3,
    };
    const b = entityBounds(e);
    expect(b.min.x).toBeCloseTo(2);
    expect(b.min.y).toBeCloseTo(2);
    expect(b.max.x).toBeCloseTo(8);
    expect(b.max.y).toBeCloseTo(8);
  });

  it('90-deg ARC at origin r=5 sweep 0..π/2 covers (5,0)-(0,5)', () => {
    const e: ArcEntity = {
      id: 'a1', layer: '0', type: 'ARC',
      center: { x: 0, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI / 2,
    };
    const b = entityBounds(e);
    expect(b.min.x).toBeCloseTo(0);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.x).toBeCloseTo(5);
    expect(b.max.y).toBeCloseTo(5);
    // Width / height both 5.
    expect(b.max.x - b.min.x).toBeCloseTo(5);
    expect(b.max.y - b.min.y).toBeCloseTo(5);
  });

  it('full circle expressed as ARC 0..2π includes all cardinals', () => {
    const r = 4;
    const e: ArcEntity = {
      id: 'a2', layer: '0', type: 'ARC',
      center: { x: 1, y: 2 }, radius: r,
      startAngle: 0, endAngle: 2 * Math.PI,
    };
    const b = entityBounds(e);
    expect(b.min.x).toBeCloseTo(1 - r);
    expect(b.min.y).toBeCloseTo(2 - r);
    expect(b.max.x).toBeCloseTo(1 + r);
    expect(b.max.y).toBeCloseTo(2 + r);
    expect(b.max.x - b.min.x).toBeCloseTo(2 * r);
    expect(b.max.y - b.min.y).toBeCloseTo(2 * r);
  });

  it('ARC sweep that crosses 0 (e.g. 3π/2..π/2 CCW) wraps around', () => {
    const e: ArcEntity = {
      id: 'a3', layer: '0', type: 'ARC',
      center: { x: 0, y: 0 }, radius: 1,
      startAngle: (3 * Math.PI) / 2, endAngle: Math.PI / 2,
    };
    const b = entityBounds(e);
    // Sweep includes angle 0 (cardinal +X) but NOT π or 3π/2 (those are endpoints).
    // Endpoints contribute (0,-1) and (0,1); cardinal 0 contributes (1,0).
    expect(b.max.x).toBeCloseTo(1);
    expect(b.min.x).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(1);
    expect(b.min.y).toBeCloseTo(-1);
  });

  it('LWPOLYLINE uses vertices', () => {
    const e: PolylineEntity = {
      id: 'p1', layer: '0', type: 'LWPOLYLINE',
      vertices: [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 0, y: 4 },
      ],
      closed: true,
    };
    const b = entityBounds(e);
    expect(b.min).toEqual({ x: 0, y: 0 });
    expect(b.max).toEqual({ x: 10, y: 4 });
  });
});

describe('walkBounds', () => {
  it('combines multiple entities', () => {
    const l1: LineEntity = {
      id: 'l1', layer: '0', type: 'LINE',
      start: { x: 0, y: 0 }, end: { x: 10, y: 0 },
    };
    const l2: LineEntity = {
      id: 'l2', layer: '0', type: 'LINE',
      start: { x: 10, y: 0 }, end: { x: 10, y: 5 },
    };
    const b = walkBounds([{ entity: l1 }, { entity: l2 }]);
    expect(b).not.toBeNull();
    expect(b!.min).toEqual({ x: 0, y: 0 });
    expect(b!.max).toEqual({ x: 10, y: 5 });
  });

  it('empty walk returns null', () => {
    expect(walkBounds([])).toBeNull();
  });
});
