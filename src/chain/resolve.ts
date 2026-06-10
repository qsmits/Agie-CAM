import type { Entity, Point } from '../dxf/types';
import type { WalkStep } from './ordering';
import { orderChain } from './ordering';
import { distance, pointOnCircle, angleOfPoint } from './geometry';
import { expandClosedEntities, projectOntoWalk, splitStepAt } from './split';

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
    // Project override onto the walk; if it lands within ε of a node → pure
    // rotation (today's behavior); otherwise split that step and rotate.
    const SPLIT_EPS = 1e-6; // mm — within this distance of a node, no split

    // Build a temporary ResolvedStep[] for projection (entity lookup available).
    const tempWalk = walk.map((s) => ({ entity: resolveEntity(s.entityId), reversed: s.reversed }));
    const proj = projectOntoWalk(tempWalk, input.startOverride);

    // Check if the projected point is within ε of any node.
    let nearNodeIdx = -1;
    for (let i = 0; i < nodePoints.length; i++) {
      if (distance(proj.point, nodePoints[i]) <= SPLIT_EPS) { nearNodeIdx = i; break; }
    }

    if (nearNodeIdx >= 0) {
      // Pure rotation: same as before.
      if (nearNodeIdx !== 0) {
        walk = walk.slice(nearNodeIdx).concat(walk.slice(0, nearNodeIdx));
        nodePoints = nodePoints.slice(nearNodeIdx).concat(nodePoints.slice(0, nearNodeIdx));
        startPoint = nodePoints[0];
      }
    } else {
      // Virtual split: synthesise two steps from the step containing the override.
      const si = proj.stepIndex;
      const origStep = tempWalk[si];
      const [stepA, stepB] = splitStepAt(origStep, proj.t);

      // Rotate walk so it begins at stepB (traversal: split→end of original step).
      // Order: stepB, remaining steps after si, steps before si, stepA.
      const before = walk.slice(0, si);
      const after  = walk.slice(si + 1);
      // Synthetic WalkStep entries for split halves (entityId is the synthetic id).
      const synthA: WalkStep = { entityId: stepA.entity.id, reversed: stepA.reversed };
      const synthB: WalkStep = { entityId: stepB.entity.id, reversed: stepB.reversed };
      walk = [synthB, ...after, ...before, synthA];

      // Register synthetic entities in expandedById so resolveEntity can find them.
      expandedById.set(stepA.entity.id, stepA.entity);
      expandedById.set(stepB.entity.id, stepB.entity);

      // Recompute nodePoints: startPoint is the split point; remaining nodes
      // follow traversal order (stepB-end, then original nodes skipping si's boundaries).
      const splitPoint = proj.point;
      // Node after stepB (traversal-end of the original step at si):
      // Remaining nodes: from (si+1) wrapping to si (exclusive on both sides of the split).
      // nodePoints layout: walk is [stepB, after..., before..., stepA].
      // nodePoints should have length = walk.length (each entry = start of that step).
      // = [splitPt, nodes for after-steps..., nodes for before-steps..., nodePoints[si] (start of stepA)]
      // For closed resolved walk, nodePoints[i] = start of walk[i], and length = walk.length.
      const newNodePoints: Point[] = [splitPoint];
      // After stepB: the original nodes from si+1 onward, then si's start (before split).
      for (let k = si + 1; k < nodePoints.length; k++) newNodePoints.push(nodePoints[k]);
      for (let k = 0; k < si; k++) newNodePoints.push(nodePoints[k]);
      // Last node = si's original start = nodePoints[si]; this is the START of stepA in the new walk.
      newNodePoints.push(nodePoints[si]);
      // Final check: newNodePoints.length must equal walk.length.
      // 1 + (nodePoints.length - si - 1) + si + 1 = nodePoints.length + 1. ✓
      nodePoints = newNodePoints;
      startPoint = splitPoint;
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
