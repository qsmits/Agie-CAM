<script lang="ts">
  import Toolbar from './components/Toolbar.svelte';
  import PieceSetup from './components/PieceSetup.svelte';
  import ToolpathList from './components/ToolpathList.svelte';
  import Viewer from './components/Viewer.svelte';
  import { documentStore } from './stores/document.svelte';
  import { toolpathsStore } from './stores/toolpaths.svelte';
  import { parseDxf } from './dxf/parse';
  import { buildComponents } from './chain/components';
  import { distance, pointOnCircle } from './chain/geometry';
  import { offsetWalk, wireRadiusFromThread, type OffsetSegment } from './chain/offset';
  import { resolveCompSide } from './sbl/emit';
  import { pieceStore } from './stores/piece.svelte';
  import { sha256, loadSaved, applyProject, autoSave } from './io/project';
  import type { Entity, Point } from './dxf/types';

  let entityColors = $derived.by(() => {
    const map: Record<string, string> = {};
    for (const t of toolpathsStore.toolpaths) {
      for (const eid of t.entityIds) map[eid] = t.color;
    }
    return map;
  });

  type ViewerOverlay = {
    color: string;
    start?: {
      point: Point;
      arrowTo?: Point;
      candidates: Point[];
    };
    issuePoint?: Point;
    snapSource?: Point;
    offsetSegs?: OffsetSegment[];
    pierce?: { point: Point; diameter: number; isOffContour: boolean };
  } | null;

  /** Shoelace signed area > 0 → CCW in math coords (DXF: Y up). */
  function pointsCCW(points: Point[]): boolean {
    let s = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      s += a.x * b.y - b.x * a.y;
    }
    return s > 0;
  }

  const SPARK_GAP_MM = 0.01;

  let activeOverlay = $derived.by((): ViewerOverlay => {
    const active = toolpathsStore.active();
    if (!active || active.entityIds.length === 0) {
      // Still show snap source if user is mid-snap, even without an active toolpath.
      return snapSource ? { color: '#888', snapSource: snapSource.point } : null;
    }
    const resolved = toolpathsStore.resolveFull(active);

    if (resolved.kind === 'invalid') {
      return {
        color: active.color,
        issuePoint: resolved.point,
        snapSource: snapSource?.point,
      };
    }

    // Direction arrow: from start, pointing toward the next node (or, for a lone
    // CIRCLE, tangent to the circle in the cut direction).
    let arrowTo: Point | undefined;
    if (resolved.nodePoints.length >= 2) {
      arrowTo = resolved.nodePoints[1];
    } else if (resolved.kind === 'closed' && resolved.circleStartAngle !== undefined) {
      const dir = resolved.walk[0]?.reversed ? -1 : 1;
      const t = resolved.circleStartAngle + dir * Math.PI / 2;
      arrowTo = {
        x: resolved.startPoint.x + Math.cos(t),
        y: resolved.startPoint.y + Math.sin(t),
      };
    }

    let candidates: Point[] = [];
    if (resolved.kind === 'open') {
      candidates = [resolved.startPoint, resolved.endPoint];
    } else if (resolved.kind === 'closed') {
      candidates = resolved.nodePoints;
    }

    // Wire-offset preview: a dashed parallel of the chain at the right side
    // and distance based on punch/die intent + chain direction + wire radius.
    let offsetSegs: OffsetSegment[] | undefined;
    if (active.cut.comp !== 'none') {
      const ccw = resolved.kind === 'closed' && resolved.nodePoints.length >= 3
        ? pointsCCW(resolved.nodePoints)
        : true;
      const sblSide = resolveCompSide(active.cut.comp, ccw);
      const wireSide = sblSide === 'c_left' ? 'left'
                     : sblSide === 'c_right' ? 'right'
                     : 'none';
      const dist = wireRadiusFromThread(pieceStore.setup.thread) + SPARK_GAP_MM;
      const segs = offsetWalk(resolved.walk, wireSide, dist);
      if (segs.length > 0) offsetSegs = segs;
    }

    // Effective pierce point: explicit override else chain start.
    const piercePoint = active.piercePoint ?? resolved.startPoint;
    const pierce = {
      point: piercePoint,
      diameter: active.cut.pierceDiameter,
      isOffContour: !!active.piercePoint,
    };

    return {
      color: active.color,
      start: { point: resolved.startPoint, arrowTo, candidates },
      snapSource: snapSource?.point,
      offsetSegs,
      pierce,
    };
  });

  // Cached component lookup — rebuilt when the document or tolerance changes.
  let componentOf = $derived.by(() => {
    const doc = documentStore.doc;
    if (!doc) return (id: string) => [id];
    return buildComponents(doc.entities, toolpathsStore.tolerance);
  });

  function onEntityClick(entityId: string, shiftKey: boolean) {
    const doc = documentStore.doc;
    if (!doc) return;

    // Shift+click: legacy manual mode — toggle this one entity in active toolpath.
    if (shiftKey) {
      if (!toolpathsStore.active()) toolpathsStore.create();
      toolpathsStore.toggleEntity(entityId);
      return;
    }

    // Plain click: operate on the entity's connected component.
    // 1) If already assigned, just activate that toolpath.
    const existing = toolpathsStore.toolpaths.find((t) => t.entityIds.includes(entityId));
    if (existing) {
      toolpathsStore.activeId = existing.id;
      return;
    }

    // 2) Find the unassigned subset of the connected component.
    const fullComponent = componentOf(entityId);
    const assigned = new Set(toolpathsStore.toolpaths.flatMap((t) => t.entityIds));
    const newIds = fullComponent.filter((id) => !assigned.has(id));
    if (newIds.length === 0) return;

    // 3) If the active toolpath is non-empty and shares its component with this
    //    one, add to active.  Otherwise create a new toolpath.
    const active = toolpathsStore.active();
    let target = active;
    if (active && active.entityIds.length > 0) {
      const activeComponent = new Set(componentOf(active.entityIds[0]));
      const sameComponent = newIds.some((id) => activeComponent.has(id));
      if (!sameComponent) target = toolpathsStore.create();
    } else if (!active) {
      target = toolpathsStore.create();
    }
    if (!target) target = toolpathsStore.create();
    for (const id of newIds) target.entityIds.push(id);
    toolpathsStore.activeId = target.id;
  }

  function onStartPick(p: Point) {
    const active = toolpathsStore.active();
    if (active) toolpathsStore.setStartOverride(active.id, p);
  }

  function onPiercePick(p: Point) {
    const active = toolpathsStore.active();
    if (active) toolpathsStore.setPiercePoint(active.id, p);
  }

  function onEntityDelete(entityId: string) {
    // Cascade: remove from every toolpath that referenced it.
    for (const t of toolpathsStore.toolpaths) {
      const idx = t.entityIds.indexOf(entityId);
      if (idx >= 0) t.entityIds.splice(idx, 1);
    }
    documentStore.deleteEntity(entityId);
  }

  // Endpoint-snap (alt+click) tool state.
  type EndpointRef = { entityId: string; which: 'first' | 'second'; point: Point };
  let snapSource = $state<EndpointRef | null>(null);

  /** Nearest MOVABLE endpoint of an entity (LINE / open POLYLINE only). */
  function nearestMovableEndpoint(e: Entity, near: Point): EndpointRef | null {
    if (e.type === 'LINE') {
      const dStart = distance(near, e.start);
      const dEnd = distance(near, e.end);
      return dStart <= dEnd
        ? { entityId: e.id, which: 'first', point: { x: e.start.x, y: e.start.y } }
        : { entityId: e.id, which: 'second', point: { x: e.end.x, y: e.end.y } };
    }
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && !e.closed) {
      const first = e.vertices[0];
      const last = e.vertices[e.vertices.length - 1];
      return distance(near, first) <= distance(near, last)
        ? { entityId: e.id, which: 'first', point: { x: first.x, y: first.y } }
        : { entityId: e.id, which: 'second', point: { x: last.x, y: last.y } };
    }
    return null;
  }

  /** Nearest endpoint POSITION of any entity (LINE/POLYLINE/ARC). Just a snap target. */
  function nearestEndpointTarget(e: Entity, near: Point): Point | null {
    if (e.type === 'LINE') {
      return distance(near, e.start) <= distance(near, e.end)
        ? { x: e.start.x, y: e.start.y }
        : { x: e.end.x, y: e.end.y };
    }
    if (e.type === 'ARC') {
      const a = pointOnCircle(e.center, e.radius, e.startAngle);
      const b = pointOnCircle(e.center, e.radius, e.endAngle);
      return distance(near, a) <= distance(near, b) ? a : b;
    }
    if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
      if (e.closed) return null;
      const first = e.vertices[0];
      const last = e.vertices[e.vertices.length - 1];
      return distance(near, first) <= distance(near, last)
        ? { x: first.x, y: first.y }
        : { x: last.x, y: last.y };
    }
    return null;   // CIRCLE — no natural endpoint
  }

  function handleAltClick(entityId: string, worldClick: Point) {
    const doc = documentStore.doc;
    if (!doc) return;
    const e = doc.entities.find((x) => x.id === entityId);
    if (!e) return;

    if (!snapSource) {
      // First click: need a MOVABLE endpoint (LINE or open POLYLINE).
      const ep = nearestMovableEndpoint(e, worldClick);
      if (!ep) return;   // ARC, CIRCLE, closed polyline — can't move these
      snapSource = ep;
      return;
    }

    // Second click: any entity's endpoint can serve as the target (including ARC).
    const targetPos = nearestEndpointTarget(e, worldClick);
    if (!targetPos) return;
    // If user clicked the source endpoint itself, cancel.
    if (distance(targetPos, snapSource.point) < 1e-9) {
      snapSource = null;
      return;
    }
    documentStore.moveEndpoint(snapSource.entityId, snapSource.which, targetPos);
    snapSource = null;
  }

  function onEntityClickWithModifiers(entityId: string, mods: { shift: boolean; alt: boolean }, worldClick: Point) {
    if (mods.alt) {
      handleAltClick(entityId, worldClick);
      return;
    }
    onEntityClick(entityId, mods.shift);
  }

  // Focus target sent to the viewer when the user clicks "find" on an invalid toolpath.
  let focusTarget = $state<Point | null>(null);
  function onLocateIssue(p: Point) {
    // New object reference each time so repeated clicks re-fire the viewer's pan effect.
    focusTarget = { x: p.x, y: p.y };
  }

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Escape') { snapSource = null; e.preventDefault(); }
    if (e.key === 'n' || e.key === 'N') { toolpathsStore.create(); e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') {
      const a = toolpathsStore.active();
      if (a) toolpathsStore.reverse(a.id);
      e.preventDefault();
    }
  }

  async function onDrop(e: DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && f.name.toLowerCase().endsWith('.dxf')) {
      const text = await f.text();
      await loadDxfText(f.name, text);
    }
  }

  /** Shared DXF-load path used by both Toolbar file picker and drop handler.
   *  Hashes the DXF content and auto-restores any saved project for it. */
  async function loadDxfText(name: string, text: string) {
    const hash = await sha256(text);
    documentStore.setDoc(parseDxf(name, text), hash);
    const saved = loadSaved(hash);
    if (saved) {
      applyProject(saved);
    } else {
      toolpathsStore.toolpaths = [];
      toolpathsStore.activeId = null;
    }
  }

  // Auto-save every change to localStorage, keyed by the DXF's content hash.
  $effect(() => {
    const doc = documentStore.doc;
    const hash = documentStore.hash;
    if (!doc || !hash) return;
    // Read these so Svelte tracks them as dependencies.
    void pieceStore.setup.partName;
    void pieceStore.setup.height;
    void pieceStore.setup.material;
    void pieceStore.setup.thread;
    void pieceStore.setup.posX;
    void pieceStore.setup.posY;
    void toolpathsStore.tolerance;
    void toolpathsStore.toolpaths;
    // Use a microtask to debounce simultaneous writes from cascading effects.
    queueMicrotask(() => autoSave(doc.filename, hash));
  });
</script>

<svelte:window onkeydown={onKey} />

<div
  class="root"
  ondragover={(e) => e.preventDefault()}
  ondrop={onDrop}
>
  <Toolbar />
  <div class="layout">
    <div class="sidebar">
      <PieceSetup />
      <ToolpathList {onLocateIssue} />
    </div>
    <div class="viewer-pane">
      {#if documentStore.doc}
        {@const skipped = documentStore.doc.skipped}
        {#if skipped.length > 0}
          <div class="banner">
            Skipped: {skipped.map((s) => `${s.count}× ${s.type}`).join(', ')}
          </div>
        {/if}
        <Viewer
          doc={documentStore.doc}
          toolpathColors={entityColors}
          overlay={activeOverlay}
          {focusTarget}
          onEntityClick={onEntityClickWithModifiers}
          {onEntityDelete}
          {onStartPick}
          {onPiercePick}
        />
        <div class="hint">
          <strong>click</strong> entity → pick up its connected chain ·
          <strong>shift+click</strong> → toggle single entity ·
          <strong>alt+click</strong> twice → snap endpoint ·
          <strong>cmd+click</strong> background → set pierce hole off-contour ·
          <strong>right-click</strong> entity → delete ·
          <strong>drag</strong> background → pan ·
          <strong>wheel</strong> → zoom ·
          <strong>R</strong> → reverse · <strong>N</strong> → new toolpath ·
          <strong>Esc</strong> → cancel snap
        </div>
      {:else}
        <div class="empty">
          <p>Drop a <code>.dxf</code> file anywhere, or use <strong>Open DXF</strong>.</p>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  :global(body) { font-family: system-ui, sans-serif; }
  .root { height: 100vh; display: flex; flex-direction: column; }
  .layout { display: flex; flex: 1; min-height: 0; }
  .sidebar { display: flex; flex-direction: column; min-width: 340px; max-width: 380px; overflow-y: auto; border-right: 1px solid #ddd; }
  .viewer-pane { flex: 1; display: flex; flex-direction: column; padding: 0.5rem; gap: 0.25rem; overflow: hidden; overscroll-behavior: contain; min-width: 0; }
  .empty { color: #888; font-size: 1.1rem; text-align: center; margin-top: 4rem; }
  .empty code { background: #eee; padding: 0 4px; border-radius: 3px; }
  .banner { background: #fff8e1; border: 1px solid #f0c46c; padding: 0.5rem 0.75rem; border-radius: 4px; color: #6b4d00; font-size: 0.9rem; }
  .hint { font-size: 0.8rem; color: #777; margin-top: 0.5rem; text-align: center; }
  .hint strong { color: #444; font-weight: 600; }
</style>
