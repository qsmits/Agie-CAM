import { describe, it, expect } from 'vitest';
import { orderChain, type ChainResult } from '../src/chain/ordering';
import type { Entity } from '../src/dxf/types';

const line = (id: string, sx: number, sy: number, ex: number, ey: number): Entity => ({
  id, type: 'LINE', layer: '0',
  start: { x: sx, y: sy }, end: { x: ex, y: ey },
});

describe('orderChain - happy paths', () => {
  it('handles single LINE as open chain', () => {
    const r = orderChain([line('L1', 0, 0, 10, 0)], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.walk).toEqual([{ entityId: 'L1', reversed: false }]);
  });

  it('handles two end-to-end LINEs', () => {
    const r = orderChain([
      line('L1', 0, 0, 10, 0),
      line('L2', 10, 0, 10, 10),
    ], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.walk.length).toBe(2);
  });

  it('handles a closed square', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 10, 0, 10, 10),
      line('C', 10, 10, 0, 10),
      line('D', 0, 10, 0, 0),
    ], 0.01);
    expect(r.kind).toBe('closed');
  });

  it('handles a chain that needs reversal (clicked out of order)', () => {
    const r = orderChain([
      line('L1', 0, 0, 10, 0),
      line('L2', 20, 0, 10, 0),   // reversed direction; touches L1 at (10,0)
    ], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.walk.length).toBe(2);
  });
});

describe('orderChain - invalid', () => {
  it('reports empty', () => {
    const r = orderChain([], 0.01);
    expect(r.kind).toBe('invalid');
  });

  it('reports disconnected pair', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 100, 0, 110, 0),
    ], 0.01) as Extract<ChainResult, { kind: 'invalid' }>;
    expect(r.kind).toBe('invalid');
    expect(r.reason).toMatch(/separate chains|disconnected/i);
  });

  it('reports a branch (Y-junction)', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 10, 0, 20, 0),
      line('C', 10, 0, 10, 10),   // branches at (10,0)
    ], 0.01) as Extract<ChainResult, { kind: 'invalid' }>;
    expect(r.kind).toBe('invalid');
    expect(r.reason).toMatch(/branch/i);
  });

  it('reports near-miss with gap distance', () => {
    const r = orderChain([
      line('A', 0, 0, 10, 0),
      line('B', 10.03, 0, 20, 0),   // 0.03 gap, tolerance 0.01
    ], 0.01) as Extract<ChainResult, { kind: 'invalid' }>;
    expect(r.kind).toBe('invalid');
    expect(r.reason).toMatch(/gap.*0\.03/);
  });
});

describe('orderChain - default start picker', () => {
  it('open chain starts at lower-X degree-1 endpoint', () => {
    const r = orderChain([
      line('A', 5, 0, 0, 0),    // endpoints (5,0) and (0,0)
      line('B', 5, 0, 10, 0),   // endpoints (5,0) and (10,0)
    ], 0.01) as Extract<ChainResult, { kind: 'open' }>;
    expect(r.kind).toBe('open');
    expect(r.startPoint.x).toBeCloseTo(0);
  });
});

describe('orderChain - lone closed entities', () => {
  it('lone CIRCLE -> closed chain with startPoint at angle 0', () => {
    const c: Entity = { id: 'C1', type: 'CIRCLE', layer: '0', center: { x: 5, y: 7 }, radius: 3 };
    const r = orderChain([c], 0.01) as Extract<ChainResult, { kind: 'closed' }>;
    expect(r.kind).toBe('closed');
    expect(r.startPoint.x).toBeCloseTo(8);   // 5 + 3
    expect(r.startPoint.y).toBeCloseTo(7);
  });

  it('lone closed POLYLINE -> closed chain with startPoint at vertex 0', () => {
    const p: Entity = {
      id: 'P1', type: 'LWPOLYLINE', layer: '0',
      vertices: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 0 }],
      closed: true,
    };
    const r = orderChain([p], 0.01) as Extract<ChainResult, { kind: 'closed' }>;
    expect(r.kind).toBe('closed');
    expect(r.startPoint).toEqual({ x: 1, y: 2 });
  });
});

// ─── Self-loop (near-closed arc) regression ───────────────────────────────────
// A lone ARC that is nearly a full circle (359.9°) forms a self-loop edge
// (firstNode === secondNode).  Previously, `reversed = next.edge.secondNode === cur`
// was always true for self-loops, ignoring the user's direction choice.
// After the fix: forward → reversed=false; reverse is handled upstream.

import { resolveToolpath } from '../src/chain/resolve';

describe('orderChain - self-loop ARC (near-closed 359.9°)', () => {
  // A 359.9° CCW arc centred at origin, radius 5.
  // startAngle just past 0, endAngle just before 2π: start/end nearly coincide.
  const ALMOST_2PI = (359.9 * Math.PI) / 180;
  const nearArc: Entity = {
    id: 'NA',
    type: 'ARC',
    layer: '0',
    center: { x: 0, y: 0 },
    radius: 5,
    startAngle: 0,
    endAngle: ALMOST_2PI,
  };

  it('forward → walk[0].reversed === false', () => {
    const r = resolveToolpath({
      entities: [nearArc],
      tolerance: 0.02,
      direction: 'forward',
    });
    if (r.kind !== 'closed') throw new Error(`expected closed, got ${r.kind}`);
    expect(r.walk[0].reversed).toBe(false);
  });

  it('reverse → walk[0].reversed === true', () => {
    const r = resolveToolpath({
      entities: [nearArc],
      tolerance: 0.02,
      direction: 'reverse',
    });
    if (r.kind !== 'closed') throw new Error(`expected closed, got ${r.kind}`);
    expect(r.walk[0].reversed).toBe(true);
  });
});
