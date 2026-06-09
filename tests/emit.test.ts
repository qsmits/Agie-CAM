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
    expect(moves).toEqual(['G01 X25.0 Y-10.0;']);
  });
  it('reverses a LINE', () => {
    const line: Entity = {
      id: 'L1', type: 'LINE', layer: '0',
      start: { x: 25, y: -10 }, end: { x: 0, y: 0 },
    };
    const moves = emitMoves([{ entity: line, reversed: true }]);
    expect(moves).toEqual(['G01 X25.0 Y-10.0;']);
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
    expect(moves).toEqual(['G03 X10.0 Y5.0 I-5.0 J0.0;']);
  });
  it('emits G02 for reversed CCW ARC (traversal becomes CW)', () => {
    const arc: Entity = {
      id: 'A1', type: 'ARC', layer: '0',
      center: { x: 10, y: 0 }, radius: 5,
      startAngle: 0, endAngle: Math.PI / 2,
    };
    const moves = emitMoves([{ entity: arc, reversed: true }]);
    // start of traversal = (10,5), end = (15,0). I,J = (10-10, 0-5) = (0,-5)
    expect(moves).toEqual(['G02 X15.0 Y0.0 I0.0 J-5.0;']);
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
      'G03 X-5.0 Y0.0 I-5.0 J0.0;',
      'G03 X5.0 Y0.0 I5.0 J0.0;',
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
      'G02 X-5.0 Y0.0 I-5.0 J0.0;',
      'G02 X5.0 Y0.0 I5.0 J0.0;',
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
    expect(moves).toEqual(['G01 X22.76702 Y-2.68129;']);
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
    expect(moves).toEqual(['G03 X1.0 Y0.0 I0.5 J0.0;']);
  });
  it('skips zero-length closing segment when last vertex duplicates first', () => {
    // Closed polyline with explicit duplicate at end (a common DXF pattern).
    // When a closed polyline's last vertex equals the first, the closing edge is zero-length.
    const poly: Entity = {
      id: 'P4', type: 'LWPOLYLINE', layer: '0',
      vertices: [
        { x: 0, y: 0, bulge: 0.5 },
        { x: 1, y: 1 },
        { x: 0, y: 0 },  // duplicate of first vertex
      ],
      closed: true,
    };
    const moves = emitMoves([{ entity: poly, reversed: false }]);
    // Segment 0-1 has bulge (becomes arc), segment 1->0 is linear, closing 0->0 is zero-length (skipped).
    // G03 arc from (0,0) to (1,1) with I/J offsets (0.125, 0.875), then G01 back to (0,0).
    expect(moves).toEqual([
      'G03 X1.0 Y1.0 I0.125 J0.875;',
      'G01 X0.0 Y0.0;',
    ]);
  });
});

describe('emitFile (agie-classic default)', () => {
  it('emits comment header, N0001-step-1 sequence numbers, " ;" terminator', () => {
    const prog: Program = {
      start: { x: 0, y: -20 },
      moves: [
        'G01 X0.0 Y-18.0;',
        'G01 X22.76702 Y-2.68129;',
      ],
    };
    const text = emitFile(prog, undefined, 'TEST');
    expect(text).toBe(
      '(  TEST.ISO  )\r\n' +
      'N0001 G00 X0.0 Y-20.0 ;\r\n' +
      'N0002 G01 X0.0 Y-18.0 ;\r\n' +
      'N0003 G01 X22.76702 Y-2.68129 ;\r\n' +
      'N0004 M02 ;\r\n'
    );
  });
  it('strips parens from workname to prevent premature comment termination', () => {
    const prog: Program = {
      start: { x: 0, y: 0 },
      moves: [],
    };
    const text = emitFile(prog, undefined, 'part_(1)_01');
    // Parens should be stripped, resulting in "part_1_01"
    expect(text).toContain('(  part_1_01.ISO  )\r\n');
    expect(text).not.toContain('(  part_(1)_01.ISO  )');
  });
});
