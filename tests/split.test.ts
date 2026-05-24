import { describe, it, expect } from 'vitest';
import { expandClosedEntities } from '../src/chain/split';
import type { Entity } from '../src/dxf/types';

describe('expandClosedEntities', () => {
  it('leaves lone closed entities alone', () => {
    const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 };
    expect(expandClosedEntities([c], 0.01)).toEqual([c]);
  });

  it('leaves closed entity unchanged if no touch points', () => {
    const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 };
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 100, y: 0 }, end: { x: 110, y: 0 },
    };
    const r = expandClosedEntities([c, line], 0.01);
    expect(r).toHaveLength(2);
    expect(r[0].type).toBe('CIRCLE');
  });

  it('splits a CIRCLE into 2 arcs for the flexure-slot case', () => {
    // Circle radius 5 centered at origin; two LINEs touch it at angles 0 and pi.
    const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 };
    const lineA: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 10, y: 0 }, end: { x: 5, y: 0 },
    };
    const lineB: Entity = {
      id: 'L2', type: 'LINE', layer: '0',
      start: { x: -10, y: 0 }, end: { x: -5, y: 0 },
    };
    const r = expandClosedEntities([c, lineA, lineB], 0.01);
    // Expect: 2 arcs + 2 lines.
    expect(r).toHaveLength(4);
    const arcs = r.filter((e) => e.type === 'ARC');
    expect(arcs).toHaveLength(2);
    // First arc: from angle 0 to pi (upper half); second: pi to 2pi (lower half).
    if (arcs[0].type !== 'ARC' || arcs[1].type !== 'ARC') throw new Error();
    expect(arcs[0].startAngle).toBeCloseTo(0);
    expect(arcs[0].endAngle).toBeCloseTo(Math.PI);
    expect(arcs[1].startAngle).toBeCloseTo(Math.PI);
    expect(arcs[1].endAngle).toBeCloseTo(2 * Math.PI);
  });

  it('splits a closed POLYLINE at vertices touched by other entities', () => {
    // Closed 4-vertex square; one LINE attaches at vertex 0, another at vertex 2.
    const sq: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
      ],
      closed: true,
    };
    const lineA: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: -5, y: 0 }, end: { x: 0, y: 0 },     // touches vertex 0
    };
    const lineB: Entity = {
      id: 'L2', type: 'LINE', layer: '0',
      start: { x: 10, y: 10 }, end: { x: 15, y: 10 },  // touches vertex 2
    };
    const r = expandClosedEntities([sq, lineA, lineB], 0.01);
    expect(r).toHaveLength(4);   // 2 sub-polylines + 2 lines

    const subs = r.filter((e) => e.type === 'LWPOLYLINE');
    expect(subs).toHaveLength(2);
    if (subs[0].type !== 'LWPOLYLINE' || subs[1].type !== 'LWPOLYLINE') throw new Error();
    // Sub 0: vertices 0 -> 1 -> 2
    expect(subs[0].vertices.map((v) => [v.x, v.y])).toEqual([[0, 0], [10, 0], [10, 10]]);
    // Sub 1: vertices 2 -> 3 -> 0
    expect(subs[1].vertices.map((v) => [v.x, v.y])).toEqual([[10, 10], [0, 10], [0, 0]]);
    expect(subs[0].closed).toBe(false);
    expect(subs[1].closed).toBe(false);
  });

  it('splits an ARC at a mid-body tangent touch from a line', () => {
    // Arc from 0 to π centered at origin, radius 5 (upper half-circle).
    // A line ending at (0, 5) — the top of the arc, at angle π/2 — should
    // virtually split the arc into two halves.
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI,
    };
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 0, y: 10 }, end: { x: 0, y: 5 },
    };
    const r = expandClosedEntities([arc, line], 0.01);
    const arcs = r.filter((e) => e.type === 'ARC');
    expect(arcs.length).toBe(2);
    if (arcs[0].type !== 'ARC' || arcs[1].type !== 'ARC') throw new Error();
    expect(arcs[0].startAngle).toBeCloseTo(0);
    expect(arcs[0].endAngle).toBeCloseTo(Math.PI / 2);
    expect(arcs[1].startAngle).toBeCloseTo(Math.PI / 2);
    expect(arcs[1].endAngle).toBeCloseTo(Math.PI);
    // Line is kept as-is.
    expect(r.find((e) => e.id === 'L1')?.type).toBe('LINE');
  });

  it('does NOT split an ARC when touches are only at its existing endpoints', () => {
    // Arc from 0 to π; a line ends at (5, 0) which is the arc's start point.
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI,
    };
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 10, y: 0 }, end: { x: 5, y: 0 },
    };
    const r = expandClosedEntities([arc, line], 0.01);
    const arcs = r.filter((e) => e.type === 'ARC');
    expect(arcs.length).toBe(1);    // unchanged
    expect(arcs[0].id).toBe('A1');
  });

  it('splits an ARC at multiple mid-body touches', () => {
    // Arc 0 to π. Touches at π/3 and 2π/3 → split into 3 sub-arcs.
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI,
    };
    const lineA: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 5, y: 10 },
      end: { x: 5 * Math.cos(Math.PI / 3), y: 5 * Math.sin(Math.PI / 3) },
    };
    const lineB: Entity = {
      id: 'L2', type: 'LINE', layer: '0',
      start: { x: -5, y: 10 },
      end: { x: 5 * Math.cos(2 * Math.PI / 3), y: 5 * Math.sin(2 * Math.PI / 3) },
    };
    const r = expandClosedEntities([arc, lineA, lineB], 0.01);
    const arcs = r.filter((e) => e.type === 'ARC');
    expect(arcs.length).toBe(3);
  });

  it('preserves bulges when splitting a closed polyline', () => {
    // Slot-shape: 4 verts with bulge between v1 and v2 (half-circle on right).
    // Touched at v0 and v2.
    const slot: Entity = {
      id: 'P2', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0, bulge: 1 },   // bulge between v1 and v2
        { x: 10, y: 5 },
        { x: 0, y: 5 },
      ],
      closed: true,
    };
    const lineA: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: -5, y: 0 }, end: { x: 0, y: 0 },
    };
    const lineB: Entity = {
      id: 'L2', type: 'LINE', layer: '0',
      start: { x: 10, y: 5 }, end: { x: 15, y: 5 },
    };
    const r = expandClosedEntities([slot, lineA, lineB], 0.01);
    const subs = r.filter((e) => e.type === 'LWPOLYLINE');
    expect(subs).toHaveLength(2);
    if (subs[0].type !== 'LWPOLYLINE') throw new Error();
    // Sub 0: v0 (no bulge) -> v1 (bulge 1) -> v2.  Bulge preserved.
    expect(subs[0].vertices[0]).toEqual({ x: 0, y: 0 });
    expect(subs[0].vertices[1]).toEqual({ x: 10, y: 0, bulge: 1 });
    expect(subs[0].vertices[2]).toEqual({ x: 10, y: 5 });
  });
});
