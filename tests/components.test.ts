import { describe, it, expect } from 'vitest';
import { buildComponents } from '../src/chain/components';
import type { Entity } from '../src/dxf/types';

const line = (id: string, sx: number, sy: number, ex: number, ey: number): Entity => ({
  id, type: 'LINE', layer: '0',
  start: { x: sx, y: sy }, end: { x: ex, y: ey },
});

describe('buildComponents', () => {
  it('groups end-to-end LINEs into one component', () => {
    const comp = buildComponents(
      [
        line('A', 0, 0, 10, 0),
        line('B', 10, 0, 10, 10),
        line('C', 100, 100, 200, 100),  // disconnected
      ],
      0.01,
    );
    expect(comp('A').sort()).toEqual(['A', 'B']);
    expect(comp('B').sort()).toEqual(['A', 'B']);
    expect(comp('C')).toEqual(['C']);
  });

  it('treats a lone closed polyline as its own component', () => {
    const poly: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      closed: true,
    };
    const stray = line('L1', 100, 100, 200, 100);
    const comp = buildComponents([poly, stray], 0.01);
    expect(comp('P1')).toEqual(['P1']);
    expect(comp('L1')).toEqual(['L1']);
  });

  it('unions a closed polyline with a line that touches a vertex', () => {
    const poly: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      closed: true,
    };
    const lead: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: -5, y: 0 }, end: { x: 0, y: 0 },  // touches vertex 0
    };
    const comp = buildComponents([poly, lead], 0.01);
    expect(comp('P1').sort()).toEqual(['L1', 'P1']);
  });

  it('unions a CIRCLE with a line touching its circumference', () => {
    const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 };
    const l: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 5, y: 0 }, end: { x: 10, y: 0 },   // touches at angle 0
    };
    const comp = buildComponents([c, l], 0.01);
    expect(comp('C1').sort()).toEqual(['C1', 'L1']);
  });

  it('returns [id] for an unknown entity id', () => {
    const comp = buildComponents([line('A', 0, 0, 1, 0)], 0.01);
    expect(comp('does-not-exist')).toEqual(['does-not-exist']);
  });
});
