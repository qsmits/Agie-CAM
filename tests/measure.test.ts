import { describe, it, expect } from 'vitest';
import {
  lineLength,
  arcLength,
  polylineLength,
  measureEntity,
} from '../src/chain/measure';
import type {
  LineEntity,
  ArcEntity,
  CircleEntity,
  PolylineEntity,
} from '../src/dxf/types';

const line = (start: { x: number; y: number }, end: { x: number; y: number }): LineEntity => ({
  id: 'l1',
  layer: '0',
  type: 'LINE',
  start,
  end,
});

const arc = (
  center: { x: number; y: number },
  radius: number,
  startAngle: number,
  endAngle: number,
): ArcEntity => ({
  id: 'a1',
  layer: '0',
  type: 'ARC',
  center,
  radius,
  startAngle,
  endAngle,
});

const circle = (center: { x: number; y: number }, radius: number): CircleEntity => ({
  id: 'c1',
  layer: '0',
  type: 'CIRCLE',
  center,
  radius,
});

const poly = (
  vertices: { x: number; y: number; bulge?: number }[],
  closed: boolean,
): PolylineEntity => ({
  id: 'p1',
  layer: '0',
  type: 'LWPOLYLINE',
  vertices,
  closed,
});

describe('lineLength', () => {
  it('3-4-5 triangle', () => {
    expect(lineLength(line({ x: 0, y: 0 }, { x: 3, y: 4 }))).toBe(5);
  });
});

describe('arcLength', () => {
  it('quarter arc r=5 from 0 to pi/2', () => {
    const a = arcLength(arc({ x: 0, y: 0 }, 5, 0, Math.PI / 2));
    expect(a.radius).toBe(5);
    expect(a.sweepRad).toBeCloseTo(Math.PI / 2);
    expect(a.length).toBeCloseTo((5 * Math.PI) / 2);
  });
});

describe('polylineLength', () => {
  it('open 3-vertex polyline (0,0)->(10,0)->(10,5)', () => {
    const p = poly([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ], false);
    expect(polylineLength(p)).toBeCloseTo(15);
  });

  it('closed 10x10 square', () => {
    const p = poly([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ], true);
    expect(polylineLength(p)).toBeCloseTo(40);
  });
});

// ─── CW bulge arc regression (T4) ────────────────────────────────────────────
// A 90° fillet with bulge = −tan(π/8) at radius ≈ 0.7071 should yield
// arc length ≈ π/2 · 0.7071 ≈ 1.1107, NOT 3.332 (which was the 270° complement).

describe('polylineLength - CW bulge (negative bulge)', () => {
  it('90° CW fillet with bulge=−tan(π/8) → length ≈ 1.1107 (not 3.332)', () => {
    // Bulge = tan(θ/4) → |bulge|=tan(π/8) ≈ 0.4142 → θ = π/2 (90°)
    // For chord = 1, radius = chord / (2 sin(θ/2)) = 1 / (2 sin(π/4)) = 1 / √2 ≈ 0.7071
    const bulge = -Math.tan(Math.PI / 8); // negative → CW arc
    const p = poly(
      [
        { x: 0, y: 0, bulge },
        { x: 1, y: 0 },
      ],
      false,
    );
    // The CW arc's sweep is 90°; length = (π/2) · (1/√2) ≈ 1.1107
    expect(polylineLength(p)).toBeCloseTo(Math.PI / 2 / Math.SQRT2, 3);
  });

  it('CCW bulge=+tan(π/8) still gives the same arc length (symmetric)', () => {
    const bulge = Math.tan(Math.PI / 8);
    const p = poly([{ x: 0, y: 0, bulge }, { x: 1, y: 0 }], false);
    expect(polylineLength(p)).toBeCloseTo(Math.PI / 2 / Math.SQRT2, 3);
  });
});

describe('measureEntity', () => {
  it('LINE format', () => {
    expect(measureEntity(line({ x: 0, y: 0 }, { x: 12.345, y: 0 })))
      .toBe('len 12.345 mm');
  });

  it('ARC format', () => {
    // r=4, sweep=pi/2 => length = 2π ≈ 6.283
    expect(measureEntity(arc({ x: 0, y: 0 }, 4, 0, Math.PI / 2)))
      .toBe('r 4.000 mm · arc 90.0° · len 6.283 mm');
  });

  it('CIRCLE format', () => {
    expect(measureEntity(circle({ x: 0, y: 0 }, 4)))
      .toBe('r 4.000 mm · ⌀ 8.000 mm');
  });

  it('POLYLINE format', () => {
    const p = poly([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ], false);
    // 2 segs, length 15
    expect(measureEntity(p)).toBe('len 15.000 mm · 2 segs');
  });
});
