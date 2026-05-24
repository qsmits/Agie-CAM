import { describe, it, expect } from 'vitest';
import { resolveToolpath } from '../src/chain/resolve';
import type { Entity } from '../src/dxf/types';

const line = (id: string, sx: number, sy: number, ex: number, ey: number): Entity => ({
  id, type: 'LINE', layer: '0',
  start: { x: sx, y: sy }, end: { x: ex, y: ey },
});

describe('resolveToolpath - open chain', () => {
  const chain = [
    line('A', 0, 0, 10, 0),
    line('B', 10, 0, 10, 10),
  ];

  it('uses default start when no override', () => {
    const r = resolveToolpath({ entities: chain, tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'open') throw new Error('expected open');
    expect(r.startPoint).toEqual({ x: 0, y: 0 });
    expect(r.endPoint).toEqual({ x: 10, y: 10 });
  });

  it('reverses when override is closer to the end', () => {
    const r = resolveToolpath({
      entities: chain, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 10, y: 10 },
    });
    if (r.kind !== 'open') throw new Error('expected open');
    expect(r.startPoint).toEqual({ x: 10, y: 10 });
    expect(r.endPoint).toEqual({ x: 0, y: 0 });
    expect(r.walk.map((s) => s.entity.id)).toEqual(['B', 'A']);
  });

  it('direction=reverse flips an open chain', () => {
    const r = resolveToolpath({ entities: chain, tolerance: 0.01, direction: 'reverse' });
    if (r.kind !== 'open') throw new Error('expected open');
    expect(r.startPoint).toEqual({ x: 10, y: 10 });
    expect(r.endPoint).toEqual({ x: 0, y: 0 });
  });
});

describe('resolveToolpath - closed square', () => {
  const sq = [
    line('A', 0, 0, 10, 0),
    line('B', 10, 0, 10, 10),
    line('C', 10, 10, 0, 10),
    line('D', 0, 10, 0, 0),
  ];

  it('rotates to start at the nearest node to override', () => {
    const r = resolveToolpath({
      entities: sq, tolerance: 0.01, direction: 'forward',
      startOverride: { x: 10, y: 5 },   // closest to corner (10,10) or (10,0)?
    });
    if (r.kind !== 'closed') throw new Error('expected closed');
    // Both (10,0) and (10,10) are 5 units away; tie goes to first found.
    // Just verify it's at one of those corners.
    expect([0, 10]).toContain(r.startPoint.y);
    expect(r.startPoint.x).toBe(10);
  });

  it('direction=reverse keeps the same start but reverses the walk', () => {
    const fwd = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'forward' });
    const rev = resolveToolpath({ entities: sq, tolerance: 0.01, direction: 'reverse' });
    if (fwd.kind !== 'closed' || rev.kind !== 'closed') throw new Error();
    expect(rev.startPoint).toEqual(fwd.startPoint);
    expect(rev.walk.map((s) => s.entity.id)).toEqual(fwd.walk.map((s) => s.entity.id).slice().reverse());
  });
});

describe('resolveToolpath - lone CIRCLE', () => {
  const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 0, y: 0 }, radius: 5 };

  it('defaults to angle 0', () => {
    const r = resolveToolpath({ entities: [c], tolerance: 0.01, direction: 'forward' });
    if (r.kind !== 'closed') throw new Error();
    expect(r.startPoint.x).toBeCloseTo(5);
    expect(r.startPoint.y).toBeCloseTo(0);
    expect(r.circleStartAngle).toBeCloseTo(0);
  });

  it('uses override angle from override point', () => {
    const r = resolveToolpath({
      entities: [c], tolerance: 0.01, direction: 'forward',
      startOverride: { x: 0, y: 5 },     // top of circle
    });
    if (r.kind !== 'closed') throw new Error();
    expect(r.startPoint.x).toBeCloseTo(0);
    expect(r.startPoint.y).toBeCloseTo(5);
    expect(r.circleStartAngle).toBeCloseTo(Math.PI / 2);
  });
});
