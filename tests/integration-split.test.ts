import { describe, it, expect } from 'vitest';
import { resolveToolpath } from '../src/chain/resolve';
import { emitMoves, emitFile } from '../src/gcode/emit';
import type { Entity } from '../src/dxf/types';

describe('integration: lone closed polyline exports as a closed loop', () => {
  it('square exports forward', () => {
    const sq: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
      ],
      closed: true,
    };
    const r = resolveToolpath({ entities: [sq], tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'closed') throw new Error('expected closed');
    expect(r.startPoint).toEqual({ x: 0, y: 0 });
    const moves = emitMoves(r.walk);
    // Expect 4 segments: 3 along vertices + 1 closing.
    expect(moves).toEqual([
      'G01 X 10.000000 Y  0.000000;',
      'G01 X 10.000000 Y 10.000000;',
      'G01 X  0.000000 Y 10.000000;',
      'G01 X  0.000000 Y  0.000000;',
    ]);
    const text = emitFile({ start: r.startPoint, moves });
    expect(text).toMatch(/^\nN5 G90; \nN7 G00 X  0\.000000 Y  0\.000000; \n/);
    expect(text).toMatch(/M02; \n$/);
  });

  it('slot-shape polyline with bulge exports with G03 arcs', () => {
    // 4-vert polyline that's a slot: rect + half-circle on the right end.
    // Bulge=-1 between v1 and v2 = CW 180° arc.
    const slot: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0, bulge: -1 },
        { x: 10, y: 5 },
        { x: 0, y: 5 },
      ],
      closed: true,
    };
    const r = resolveToolpath({ entities: [slot], tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'closed') throw new Error('expected closed');
    const moves = emitMoves(r.walk);
    expect(moves.length).toBe(4);
    expect(moves[0]).toMatch(/^G01 /);    // v0→v1 line
    expect(moves[1]).toMatch(/^G02 /);    // v1→v2 bulge (CW)
    expect(moves[2]).toMatch(/^G01 /);    // v2→v3 line
    expect(moves[3]).toMatch(/^G01 /);    // closing v3→v0 line
  });
});

describe('integration: useful errors when chains don\'t form', () => {
  it('closed polyline plus a disconnected line: clear "not connected" message', () => {
    const sq: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
      ],
      closed: true,
    };
    const stray: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 100, y: 100 }, end: { x: 110, y: 100 },
    };
    const r = resolveToolpath({ entities: [sq, stray], tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'invalid') throw new Error('expected invalid');
    // The polyline doesn't share connection points with the stray line.
    expect(r.reason).toMatch(/closed polyline P1.*connection points/i);
  });
});
