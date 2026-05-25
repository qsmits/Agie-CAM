import type { Entity, Point } from '../dxf/types';
import type { WalkStep } from './ordering';
import { orderChain } from './ordering';
import { distance, pointOnCircle, angleOfPoint } from './geometry';
import { expandClosedEntities } from './split';

export type ResolvedStep = { entity: Entity; reversed: boolean };

export type ResolvedOpen = {
  kind: 'open';
  /** Walk steps include the resolved Entity inline (synthetic entities from
   * virtual-split are not in the original Document). */
  walk: ResolvedStep[];
  startPoint: Point;
  endPoint: Point;
  /** Points along the walk; length = walk.length + 1. nodePoints[0] = startPoint. */
  nodePoints: Point[];
};

export type ResolvedClosed = {
  kind: 'closed';
  walk: ResolvedStep[];
  startPoint: Point;
  /** Length = walk.length. nodePoints[0] = startPoint; after the last step the walk loops to [0]. */
  nodePoints: Point[];
  /** Set only when the toolpath is a single CIRCLE entity. */
  circleStartAngle?: number;
};

export type ResolvedInvalid = { kind: 'invalid'; reason: string; point?: Point };
// (suggestedTolerance removed — per-toolpath tolerance bridging is no longer
//  exposed; geometry fixes belong in CAD.)

export type ResolvedToolpath = ResolvedOpen | ResolvedClosed | ResolvedInvalid;

export type ResolveInput = {
  entities: Entity[];
  tolerance: number;
  startOverride?: Point;
  direction: 'forward' | 'reverse';
};

/** Apply startOverride and direction on top of the base chain ordering. */
export function resolveToolpath(input: ResolveInput): ResolvedToolpath {
  // Virtual-split closed entities (CIRCLE, closed POLYLINE) at touch points
  // with other selected entities, so they participate in the chain.
  const expanded = expandClosedEntities(input.entities, input.tolerance);
  const expandedById = new Map(expanded.map((e) => [e.id, e]));

  const chain = orderChain(expanded, input.tolerance);
  if (chain.kind === 'invalid') return chain;

  const resolveEntity = (id: string): Entity => {
    const e = expandedById.get(id);
    if (!e) throw new Error(`resolveToolpath: missing entity ${id}`);
    return e;
  };

  // Lone CIRCLE: startOverride sets the angle; nodePoints have no meaning here.
  const loneCircle =
    expanded.length === 1 && expanded[0].type === 'CIRCLE'
      ? (expanded[0] as Extract<Entity, { type: 'CIRCLE' }>)
      : null;

  if (loneCircle) {
    let angle = 0;
    if (input.startOverride) {
      angle = angleOfPoint(loneCircle.center, input.startOverride);
    }
    const startPoint = pointOnCircle(loneCircle.center, loneCircle.radius, angle);
    return {
      kind: 'closed',
      walk: chain.walk.map((s) => ({ entity: resolveEntity(s.entityId), reversed: input.direction === 'reverse' })),
      startPoint,
      nodePoints: [startPoint],
      circleStartAngle: angle,
    };
  }

  // Plain open/closed chains.
  let walk = chain.walk.slice();
  let nodePoints = chain.nodePoints.slice();
  let startPoint = chain.startPoint;
  let endPoint = chain.kind === 'open' ? chain.endPoint : startPoint;

  if (chain.kind === 'open' && input.startOverride) {
    const dStart = distance(input.startOverride, chain.startPoint);
    const dEnd = distance(input.startOverride, chain.endPoint);
    if (dEnd < dStart) {
      ({ walk, nodePoints } = reverseOpen(walk, nodePoints));
      startPoint = nodePoints[0];
      endPoint = nodePoints[nodePoints.length - 1];
    }
  }

  if (chain.kind === 'closed' && input.startOverride) {
    // Snap to nearest node.
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < nodePoints.length; i++) {
      const d = distance(input.startOverride, nodePoints[i]);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    if (bestIdx !== 0) {
      walk = walk.slice(bestIdx).concat(walk.slice(0, bestIdx));
      nodePoints = nodePoints.slice(bestIdx).concat(nodePoints.slice(0, bestIdx));
      startPoint = nodePoints[0];
    }
  }

  if (input.direction === 'reverse') {
    if (chain.kind === 'open') {
      ({ walk, nodePoints } = reverseOpen(walk, nodePoints));
      startPoint = nodePoints[0];
      endPoint = nodePoints[nodePoints.length - 1];
    } else {
      // Closed: keep startPoint, reverse traversal direction.
      ({ walk, nodePoints } = reverseClosed(walk, nodePoints));
    }
  }

  const orderedWalk: ResolvedStep[] = walk.map((s) => ({
    entity: resolveEntity(s.entityId),
    reversed: s.reversed,
  }));
  if (chain.kind === 'open') {
    return { kind: 'open', walk: orderedWalk, startPoint, endPoint, nodePoints };
  }
  return { kind: 'closed', walk: orderedWalk, startPoint, nodePoints };
}

function reverseOpen(walk: WalkStep[], nodePoints: Point[]) {
  const newWalk: WalkStep[] = walk
    .slice()
    .reverse()
    .map((s) => ({ entityId: s.entityId, reversed: !s.reversed }));
  return { walk: newWalk, nodePoints: nodePoints.slice().reverse() };
}

function reverseClosed(walk: WalkStep[], nodePoints: Point[]) {
  // Closed: keep nodePoints[0] as start, reverse the rest.
  const newWalk: WalkStep[] = walk
    .slice()
    .reverse()
    .map((s) => ({ entityId: s.entityId, reversed: !s.reversed }));
  const np = nodePoints.length === 1
    ? nodePoints.slice()
    : [nodePoints[0], ...nodePoints.slice(1).reverse()];
  return { walk: newWalk, nodePoints: np };
}
