import { describe, it, expect } from 'vitest';
import {
  distance,
  bulgeToArc,
  pointOnCircle,
  angleOfPoint,
} from '../src/chain/geometry';

describe('distance', () => {
  it('computes 2D distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('bulgeToArc', () => {
  it('bulge=1 is a 180-deg CCW arc (chord = diameter)', () => {
    const a = bulgeToArc({ x: 0, y: 0 }, { x: 1, y: 0 }, 1);
    expect(a.center.x).toBeCloseTo(0.5);
    expect(a.center.y).toBeCloseTo(0);
    expect(a.radius).toBeCloseTo(0.5);
    expect(a.ccw).toBe(true);
  });
  it('bulge=tan(pi/8) is a 90-deg CCW arc', () => {
    const b = Math.tan(Math.PI / 8);
    const a = bulgeToArc({ x: 0, y: 0 }, { x: 1, y: 0 }, b);
    expect(a.center.x).toBeCloseTo(0.5);
    expect(a.center.y).toBeCloseTo(0.5);
    expect(a.radius).toBeCloseTo(Math.SQRT1_2);
    expect(a.ccw).toBe(true);
  });
  it('negative bulge flips to CW (arc on -Y side)', () => {
    const a = bulgeToArc({ x: 0, y: 0 }, { x: 1, y: 0 }, -1);
    expect(a.center.x).toBeCloseTo(0.5);
    expect(a.center.y).toBeCloseTo(0);
    expect(a.ccw).toBe(false);
  });
});

describe('pointOnCircle', () => {
  it('returns point at angle 0', () => {
    const p = pointOnCircle({ x: 0, y: 0 }, 5, 0);
    expect(p.x).toBeCloseTo(5);
    expect(p.y).toBeCloseTo(0);
  });
  it('returns point at angle pi/2', () => {
    const p = pointOnCircle({ x: 0, y: 0 }, 5, Math.PI / 2);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(5);
  });
});

describe('angleOfPoint', () => {
  it('returns angle of point on unit circle', () => {
    expect(angleOfPoint({ x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(0);
    expect(angleOfPoint({ x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(Math.PI / 2);
  });
});
