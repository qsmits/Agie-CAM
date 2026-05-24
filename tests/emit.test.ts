import { describe, it, expect } from 'vitest';
import { emitMoves, emitFile, type Program } from '../src/gcode/emit';
import type { Entity } from '../src/dxf/types';

describe('emitMoves - LINE', () => {
  it('emits G01 for forward LINE', () => {
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 0, y: 0 }, end: { x: 25, y: -10 },
    };
    const moves = emitMoves([{ entity: line, reversed: false }]);
    expect(moves).toEqual(['G01 X 25.000000 Y-10.000000;']);
  });
  it('reverses a LINE', () => {
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 25, y: -10 }, end: { x: 0, y: 0 },
    };
    const moves = emitMoves([{ entity: line, reversed: true }]);
    expect(moves).toEqual(['G01 X 25.000000 Y-10.000000;']);
  });
});

describe('emitMoves - ARC', () => {
  it('emits G03 for forward CCW ARC', () => {
    // Arc centered at (10,0), radius 5, from angle 0 to pi/2.
    // forward (not reversed): start=(15,0), end=(10,5). Traversal CCW -> G03.
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 10, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI / 2,
    };
    const moves = emitMoves([{ entity: arc, reversed: false }]);
    // I,J are center offset from arc start: (10-15, 0-0) = (-5, 0)
    expect(moves).toEqual(['G03 X 10.000000 Y  5.000000 I -5.000000 J  0.000000;']);
  });
  it('emits G02 for reversed CCW ARC (traversal becomes CW)', () => {
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 10, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI / 2,
    };
    const moves = emitMoves([{ entity: arc, reversed: true }]);
    // start of traversal = (10,5), end = (15,0). I,J = (10-10, 0-5) = (0,-5)
    expect(moves).toEqual(['G02 X 15.000000 Y  0.000000 I  0.000000 J -5.000000;']);
  });
});

describe('emitMoves - CIRCLE (lone)', () => {
  it('emits two half-arcs CCW by default', () => {
    const circle: Entity = {
      id: 'C1', type: 'CIRCLE', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
    };
    const moves = emitMoves(
      [{ entity: circle, reversed: false }],
      { circleStartAngle: 0 },
    );
    // Start at (5,0), half-arc to (-5,0), then back to (5,0).
    // Both G03 (CCW); I,J = center offset from each half's start.
    expect(moves).toEqual([
      'G03 X -5.000000 Y  0.000000 I -5.000000 J  0.000000;',
      'G03 X  5.000000 Y  0.000000 I  5.000000 J  0.000000;',
    ]);
  });
  it('emits two half-arcs CW when reversed', () => {
    const circle: Entity = {
      id: 'C1', type: 'CIRCLE', layer: '0',
      center: { x: 0, y: 0 }, radius: 5,
    };
    const moves = emitMoves(
      [{ entity: circle, reversed: true }],
      { circleStartAngle: 0 },
    );
    expect(moves).toEqual([
      'G02 X -5.000000 Y  0.000000 I -5.000000 J  0.000000;',
      'G02 X  5.000000 Y  0.000000 I  5.000000 J  0.000000;',
    ]);
  });
});

describe('emitMoves - POLYLINE', () => {
  it('emits a G01 per straight segment', () => {
    const poly: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0 }, { x: 22.767021, y: -2.681294 },
      ],
      closed: false,
    };
    const moves = emitMoves([{ entity: poly, reversed: false }]);
    expect(moves).toEqual(['G01 X 22.767021 Y -2.681294;']);
  });
  it('expands a bulge segment into an arc', () => {
    // 180-deg CCW arc from (0,0) to (1,0) with bulge=1
    // center (0.5, 0), radius 0.5. I,J from start (0,0) to center = (0.5, 0)
    const poly: Entity = {
      id: 'P2', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0, bulge: 1 }, { x: 1, y: 0 },
      ],
      closed: false,
    };
    const moves = emitMoves([{ entity: poly, reversed: false }]);
    expect(moves).toEqual(['G03 X  1.000000 Y  0.000000 I  0.500000 J  0.000000;']);
  });
});

describe('emitFile', () => {
  it('produces a complete file with line numbers from N5 step 2', () => {
    const prog: Program = {
      start: { x: 0, y: -20 },
      moves: [
        'G01 X  0.000000 Y-18.000000;',
        'G01 X 22.767021 Y -2.681294;',
      ],
    };
    const text = emitFile(prog);
    expect(text).toBe(
      '\n' +
      'N5 G90; \n' +
      'N7 G00 X  0.000000 Y-20.000000; \n' +
      'N9 G01 X  0.000000 Y-18.000000; \n' +
      'N11 G01 X 22.767021 Y -2.681294; \n' +
      'N13 M02; \n'
    );
  });
});
