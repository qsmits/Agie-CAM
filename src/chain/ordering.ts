import type { Entity, Point } from '../dxf/types';
import { distance, pointOnCircle } from './geometry';

export type WalkStep = { entityId: string; reversed: boolean };

export type ChainResult =
  | { kind: 'open';    walk: WalkStep[]; startPoint: Point; endPoint: Point; nodePoints: Point[] }
  | { kind: 'closed';  walk: WalkStep[]; startPoint: Point; nodePoints: Point[] }
  | { kind: 'invalid'; reason: string; point?: Point };

// nodePoints contract:
//   open:   length = walk.length + 1; [0]=start, [last]=end
//   closed: length = walk.length;     after [last] the walk loops to [0]

type Endpoint = { entityId: string; which: 'first' | 'second'; point: Point };

function endpointsOf(e: Entity): Endpoint[] {
  switch (e.type) {
    case 'LINE':
      return [
        { entityId: e.id, which: 'first', point: e.start },
        { entityId: e.id, which: 'second', point: e.end },
      ];
    case 'ARC': {
      const a = pointOnCircle(e.center, e.radius, e.startAngle);
      const b = pointOnCircle(e.center, e.radius, e.endAngle);
      return [
        { entityId: e.id, which: 'first', point: a },
        { entityId: e.id, which: 'second', point: b },
      ];
    }
    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (e.closed) return [];
      return [
        { entityId: e.id, which: 'first', point: e.vertices[0] },
        { entityId: e.id, which: 'second', point: e.vertices[e.vertices.length - 1] },
      ];
    case 'CIRCLE':
      return [];
  }
}

function keyOf(p: Point, tolerance: number): string {
  // Snap to grid cell of side = tolerance.
  const k = (v: number) => Math.round(v / tolerance);
  return `${k(p.x)},${k(p.y)}`;
}

export function orderChain(entities: Entity[], tolerance: number): ChainResult {
  if (entities.length === 0) return { kind: 'invalid', reason: 'no entities selected' };

  if (entities.length === 1) {
    const e = entities[0];
    if (e.type === 'CIRCLE') {
      const sp = pointOnCircle(e.center, e.radius, 0);
      return {
        kind: 'closed',
        walk: [{ entityId: e.id, reversed: false }],
        startPoint: sp,
        nodePoints: [sp],
      };
    }
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed) {
      const sp = { x: e.vertices[0].x, y: e.vertices[0].y };
      return {
        kind: 'closed',
        walk: [{ entityId: e.id, reversed: false }],
        startPoint: sp,
        nodePoints: [sp],
      };
    }
  }

  // A closed entity reaching orderChain *with* other entities means the upstream
  // virtual-split couldn't split it (not enough touch points with the rest of
  // the selection). Surface that directly.
  for (const e of entities) {
    if (e.type === 'CIRCLE' && entities.length > 1) {
      return { kind: 'invalid', reason: `circle ${e.id} doesn't share at least 2 connection points with the rest of the selection` };
    }
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed && entities.length > 1) {
      return { kind: 'invalid', reason: `closed polyline ${e.id} doesn't share at least 2 connection points (vertices touching another entity) with the rest of the selection` };
    }
  }

  const endpoints = entities.flatMap(endpointsOf);

  const buckets = new Map<string, Endpoint[]>();
  for (const ep of endpoints) {
    const k = keyOf(ep.point, tolerance);
    let list = buckets.get(k);
    if (!list) { list = []; buckets.set(k, list); }
    list.push(ep);
  }

  const endpointNode = new Map<Endpoint, string>();
  for (const [k, eps] of buckets) {
    for (const ep of eps) endpointNode.set(ep, k);
  }

  type Edge = { entityId: string; firstNode: string; secondNode: string };
  const edges: Edge[] = [];
  const entityToEndpoints = new Map<string, Endpoint[]>();
  for (const ep of endpoints) {
    let arr = entityToEndpoints.get(ep.entityId);
    if (!arr) { arr = []; entityToEndpoints.set(ep.entityId, arr); }
    arr.push(ep);
  }
  for (const [eid, eps] of entityToEndpoints) {
    const first = eps.find((e) => e.which === 'first')!;
    const second = eps.find((e) => e.which === 'second')!;
    edges.push({
      entityId: eid,
      firstNode: endpointNode.get(first)!,
      secondNode: endpointNode.get(second)!,
    });
  }

  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.firstNode, (degree.get(e.firstNode) ?? 0) + 1);
    degree.set(e.secondNode, (degree.get(e.secondNode) ?? 0) + 1);
  }

  const adj = new Map<string, { node: string; edge: Edge }[]>();
  for (const e of edges) {
    if (!adj.has(e.firstNode)) adj.set(e.firstNode, []);
    if (!adj.has(e.secondNode)) adj.set(e.secondNode, []);
    adj.get(e.firstNode)!.push({ node: e.secondNode, edge: e });
    adj.get(e.secondNode)!.push({ node: e.firstNode, edge: e });
  }

  // Connectivity via BFS from the first edge's first node.
  const visitedEdges = new Set<Edge>();
  const startNode = edges[0].firstNode;
  {
    const q = [startNode];
    const seen = new Set<string>([startNode]);
    while (q.length) {
      const n = q.shift()!;
      for (const { node, edge } of adj.get(n) ?? []) {
        visitedEdges.add(edge);
        if (!seen.has(node)) { seen.add(node); q.push(node); }
      }
    }
  }
  // Collect degree-1 nodes (loose ends) and branch nodes up front, so we can
  // run the near-miss check before reporting connectivity failures.
  const degree1: string[] = [];
  const branchNodes: string[] = [];
  for (const [node, d] of degree) {
    if (d === 1) degree1.push(node);
    else if (d > 2) branchNodes.push(node);
  }

  if (visitedEdges.size !== edges.length) {
    const gap = findNearestGap(degree1, buckets, tolerance);
    if (gap) {
      return {
        kind: 'invalid',
        reason: `gap of ${gap.distance.toFixed(3)} mm between ${gap.a} and ${gap.b} — raise tolerance or fix in CAD`,
      };
    }
    return { kind: 'invalid', reason: `selected entities form ${countComponents(adj, edges)} separate chains` };
  }
  if (branchNodes.length > 0) {
    const p = nodePoint(branchNodes[0], buckets);
    return { kind: 'invalid', reason: `selected entities branch at (${p.x.toFixed(3)}, ${p.y.toFixed(3)}) — right-click the offending entity to delete it, or shift+click to remove it from the toolpath`, point: p };
  }
  if (degree1.length !== 0 && degree1.length !== 2) {
    const gap = findNearestGap(degree1, buckets, tolerance);
    if (gap) {
      const ga = nodePoint(degree1[0], buckets);
      return {
        kind: 'invalid',
        reason: `gap of ${gap.distance.toFixed(3)} mm between ${gap.a} and ${gap.b} — raise tolerance or fix in CAD`,
        point: ga,
      };
    }
    return { kind: 'invalid', reason: `unexpected endpoint count (${degree1.length} loose ends)` };
  }

  // Near-miss check even when degree1 looks correct? No — if degree1.length === 2 we have an open chain.
  // But if degree1.length === 0 it's closed; we still need to flag near-miss between loose ends... they
  // wouldn't exist here. Skip.

  const isClosed = degree1.length === 0;
  const startWalkNode = isClosed
    ? lowerXNode([...degree.keys()], buckets)
    : lowerXNode(degree1, buckets);

  const walked = new Set<Edge>();
  const walk: WalkStep[] = [];
  const nodePoints: Point[] = [nodePoint(startWalkNode, buckets)];
  let cur = startWalkNode;
  for (let i = 0; i < edges.length; i++) {
    const next = (adj.get(cur) ?? []).find(({ edge }) => !walked.has(edge));
    if (!next) break;
    walked.add(next.edge);
    // Self-loop edges (firstNode === secondNode, e.g. a near-closed arc) are
    // always reached from cur === firstNode === secondNode, so the naive check
    // `secondNode === cur` is always true and would always emit reversed=true,
    // ignoring the user's direction choice.  For self-loops set reversed=false
    // (the natural/forward direction) and let resolveToolpath flip it for 'reverse'.
    const isSelfLoop = next.edge.firstNode === next.edge.secondNode;
    const reversed = isSelfLoop ? false : next.edge.secondNode === cur;
    walk.push({ entityId: next.edge.entityId, reversed });
    cur = next.node;
    nodePoints.push(nodePoint(cur, buckets));
  }

  const startPoint = nodePoints[0];
  if (isClosed) {
    // For closed walks, the last nodePoint equals the first; drop it.
    return { kind: 'closed', walk, startPoint, nodePoints: nodePoints.slice(0, -1) };
  }
  const endPoint = nodePoints[nodePoints.length - 1];
  return { kind: 'open', walk, startPoint, endPoint, nodePoints };
}

function nodePoint(node: string, buckets: Map<string, Endpoint[]>): Point {
  const eps = buckets.get(node)!;
  let x = 0, y = 0;
  for (const ep of eps) { x += ep.point.x; y += ep.point.y; }
  return { x: x / eps.length, y: y / eps.length };
}

function lowerXNode(nodes: string[], buckets: Map<string, Endpoint[]>): string {
  let best = nodes[0];
  let bestX = nodePoint(best, buckets).x;
  for (const n of nodes.slice(1)) {
    const x = nodePoint(n, buckets).x;
    if (x < bestX) { best = n; bestX = x; }
  }
  return best;
}

function countComponents(adj: Map<string, { node: string }[]>, edges: { firstNode: string }[]): number {
  const seen = new Set<string>();
  let comps = 0;
  for (const e of edges) {
    if (seen.has(e.firstNode)) continue;
    comps++;
    const q = [e.firstNode];
    while (q.length) {
      const n = q.shift()!;
      if (seen.has(n)) continue;
      seen.add(n);
      for (const { node } of adj.get(n) ?? []) q.push(node);
    }
  }
  return comps;
}

function findNearestGap(
  loose: string[],
  buckets: Map<string, Endpoint[]>,
  tolerance: number,
): { distance: number; a: string; b: string } | null {
  let best: { distance: number; a: string; b: string } | null = null;
  for (let i = 0; i < loose.length; i++) {
    for (let j = i + 1; j < loose.length; j++) {
      const pa = nodePoint(loose[i], buckets);
      const pb = nodePoint(loose[j], buckets);
      const d = distance(pa, pb);
      if (d <= 5 * tolerance && (!best || d < best.distance)) {
        const epA = buckets.get(loose[i])![0];
        const epB = buckets.get(loose[j])![0];
        best = { distance: d, a: epA.entityId, b: epB.entityId };
      }
    }
  }
  return best;
}
