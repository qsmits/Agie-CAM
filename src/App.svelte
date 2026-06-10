<script lang="ts">
  import Toolbar from './components/Toolbar.svelte';
  import PieceCard from './components/PieceCard.svelte';
  import ToolpathDialog from './components/ToolpathDialog.svelte';
  import PieceDialog from './components/PieceDialog.svelte';
  import LayerList from './components/LayerList.svelte';
  import ToolpathList from './components/ToolpathList.svelte';
  import Viewer from './components/Viewer.svelte';
  import { documentStore } from './stores/document.svelte';
  import { toolpathsStore } from './stores/toolpaths.svelte';
  import { layersStore } from './stores/layers.svelte';
  import { buildComponents } from './chain/components';
  import { distance, pointOnCircle } from './chain/geometry';
  import { offsetWalk, wireRadiusFromThread, type OffsetSegment } from './chain/offset';
  import { resolveCompSide } from './sbl/emit';
  import { resolvedWalkOrientation } from './chain/orientation';
  import { resolvePiercePoint, autoPiercePoint, tangentAtChainStart } from './chain/pierce';
  import { projectOntoWalk } from './chain/split';
  import { pieceStore } from './stores/piece.svelte';
  import { uiStore } from './stores/ui.svelte';
  import { autoSave } from './io/project';
  import { loadDxfFromText } from './io/load-dxf';
  import { tabMarkerPolyline } from './chain/tab-marker';
  import type { Entity, Point } from './dxf/types';

  let entityColors = $derived.by(() => {
    const map: Record<string, string> = {};
    for (const t of toolpathsStore.toolpaths) {
      for (const eid of t.entityIds) map[eid] = t.color;
    }
    return map;
  });

  type ViewerOverlay = {
    toolpathId?: string;
    color: string;
    start?: {
      point: Point;
      arrowTo?: Point;
      candidates: Point[];
      /** True only for closed chains — enables the drag handle on the start dot. */
      draggable?: boolean;
    };
    issuePoint?: Point;
    snapSource?: Point;
    offsetSegs?: OffsetSegment[];
    pierce?: { point: Point; diameter: number; autoPoint?: Point | null; isManual: boolean };
    leadIn?: {
      from: Point; to: Point;
      mode: 'perpendicular' | 'tangent' | 'library';
      tangent?: Point;
    };
    /** Polyline approximating the last sepCut mm of the contour (the tab). */
    tabMarker?: Point[] | null;
  } | null;

  /** Start point of an offset segment — the actual wire position there. */
  function offsetSegStart(seg: OffsetSegment): Point {
    if (seg.kind === 'line') return seg.start;
    return pointOnCircle(seg.center, seg.radius, seg.startAngle);
  }
  /** End point of an offset segment, used for the direction-arrow target. */
  function offsetSegEnd(seg: OffsetSegment): Point {
    if (seg.kind === 'line') return seg.end;
    return pointOnCircle(seg.center, seg.radius, seg.endAngle);
  }

  const SPARK_GAP_MM = 0.01;

  /** Compute a visual overlay for every toolpath that has at least one
   *  entity.  The active toolpath gets extra interactive bits (start
   *  candidate dots, snap source, issue marker); all others get just
   *  the visual indicators (start dot, direction arrow, pierce circle,
   *  dashed offset preview) — always visible, not just on selection. */
  let overlays = $derived.by((): ViewerOverlay[] => {
    const out: ViewerOverlay[] = [];
    const activeId = toolpathsStore.activeId;

    for (const t of toolpathsStore.toolpaths) {
      if (t.entityIds.length === 0) continue;
      const isActive = t.id === activeId;
      const resolved = toolpathsStore.resolveFull(t);

      if (resolved.kind === 'invalid') {
        if (isActive) {
          out.push({
            color: t.color,
            issuePoint: resolved.point,
            snapSource: snapSource?.point,
          });
        }
        continue;
      }

      // Candidate dots are interactive — show only on the active toolpath.
      // Candidates stay at DXF vertices because that's where the chain can
      // validly re-start; click handling resolves against the original
      // geometry, not the offset path.
      let candidates: Point[] = [];
      if (isActive) {
        if (resolved.kind === 'open') candidates = [resolved.startPoint, resolved.endPoint];
        else if (resolved.kind === 'closed') candidates = resolved.nodePoints;
      }

      // Wire-offset preview (dashed): always visible per toolpath when comp is
      // set, in the toolpath's own color.
      let offsetSegs: OffsetSegment[] | undefined;
      if (t.cut.comp !== 'none') {
        // Use arc-aware orientation for the visual; fall back to CCW when
        // the contour is open or degenerate (open chains use explicit left/right
        // comp anyway, so the fallback is safe for display purposes only).
        const ccw = resolved.kind === 'closed'
          ? (resolvedWalkOrientation(resolved)?.ccw ?? true)
          : true;
        const sblSide = resolveCompSide(t.cut.comp, ccw);
        const wireSide = sblSide === 'c_left' ? 'left'
                       : sblSide === 'c_right' ? 'right'
                       : 'none';
        const dist = wireRadiusFromThread(pieceStore.setup.thread) + SPARK_GAP_MM;
        const segs = offsetWalk(resolved.walk, wireSide, dist);
        if (segs.length > 0) offsetSegs = segs;
      }

      // When wire compensation is active the wire physically starts at the
      // OFFSET path's first point, not at the DXF chain start.  Use it as
      // the anchor for the start dot, direction arrow, and lead-in landing
      // so the visual matches what's actually going to be cut.
      const cutStart = offsetSegs ? offsetSegStart(offsetSegs[0]) : resolved.startPoint;

      // Direction arrow: from `cutStart`, pointing along the first cut
      // segment.  With compensation, that's the offset path's first segment;
      // without, the next chain node (or, for a lone CIRCLE, tangent to the
      // circle in the cut direction).
      let arrowTo: Point | undefined;
      if (offsetSegs) {
        arrowTo = offsetSegEnd(offsetSegs[0]);
      } else if (resolved.nodePoints.length >= 2) {
        arrowTo = resolved.nodePoints[1];
      } else if (resolved.kind === 'closed' && resolved.circleStartAngle !== undefined) {
        const dir = resolved.walk[0]?.reversed ? -1 : 1;
        const a = resolved.circleStartAngle + dir * Math.PI / 2;
        arrowTo = {
          x: cutStart.x + Math.cos(a),
          y: cutStart.y + Math.sin(a),
        };
      }

      // Pierce circle — always visible, in the toolpath's color.
      // Auto-placed from lead-in settings when piercePoint is null.
      const ccwForPierce = resolved.kind === 'closed'
        ? (resolvedWalkOrientation(resolved)?.ccw ?? true)
        : true;
      const resolvedPierce = resolvePiercePoint(resolved, t.cut, ccwForPierce, t.piercePoint ?? null);
      // Always compute the auto pierce position so the snap-to-auto drag works
      // even when the pierce is currently in auto mode (isManual = false).
      const autoPierce = autoPiercePoint(resolved, t.cut, ccwForPierce);
      const isManual = t.piercePoint !== null;
      const pierce = {
        point: resolvedPierce,
        diameter: t.cut.pierceDiameter,
        autoPoint: autoPierce,  // always set; ghost shown only when isManual
        isManual,
      };

      // Lead-in hint: from pierce to wherever the wire begins cutting (the
      // offset start when compensation is active, the chain start otherwise).
      // Only render when the two are meaningfully separated.
      const dx = resolvedPierce.x - cutStart.x;
      const dy = resolvedPierce.y - cutStart.y;
      let leadIn: (ViewerOverlay extends infer O ? O extends { leadIn?: infer L } ? L : never : never) | undefined = undefined;
      if (Math.hypot(dx, dy) > 1e-6 && resolved.walk.length > 0) {
        const tangent = t.cut.entry.mode === 'tangent'
          ? tangentAtChainStart(
              resolved.walk[0],
              resolved.kind === 'closed' ? resolved.circleStartAngle : undefined,
            )
          : undefined;
        leadIn = {
          from: resolvedPierce,
          to: cutStart,
          mode: t.cut.entry.mode,
          tangent,
        };
      }

      // Tab marker: visualise the last sepCut mm of the contour for closed cuts.
      let tabMarker: Point[] | null = null;
      if (
        resolved.kind === 'closed' &&
        t.cut.sepCut > 0 &&
        (t.cut.cutType === 'closed_contour' || t.cut.cutType === 'non_collar_contour')
      ) {
        tabMarker = tabMarkerPolyline(resolved, t.cut.sepCut);
      }

      out.push({
        toolpathId: t.id,
        color: t.color,
        start: { point: cutStart, arrowTo, candidates, draggable: resolved.kind === 'closed' },
        snapSource: isActive ? snapSource?.point : undefined,
        offsetSegs,
        pierce,
        leadIn,
        tabMarker,
      });
    }

    // If user is mid-snap but no toolpath is active, still show the snap source.
    if (snapSource && !out.some((o) => o?.snapSource)) {
      out.push({ color: '#888', snapSource: snapSource.point });
    }

    return out;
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
    toolpathsStore.autoDetectCutType(target.id);
    toolpathsStore.activeId = target.id;
  }

  function onEntityDblClick(entityId: string) {
    const existing = toolpathsStore.toolpaths.find((t) => t.entityIds.includes(entityId));
    if (existing) {
      toolpathsStore.activeId = existing.id;
      uiStore.openToolpath(existing.id);
    }
  }

  function onStartPick(p: Point) {
    const active = toolpathsStore.active();
    if (active) toolpathsStore.setStartOverride(active.id, p);
  }

  function onStartProject(cursorW: Point): Point {
    const active = toolpathsStore.active();
    if (!active) return cursorW;
    const resolved = toolpathsStore.resolveFull(active);
    if (resolved.kind !== 'closed') return cursorW;
    return projectOntoWalk(resolved.walk, cursorW).point;
  }

  function onPiercePick(p: Point) {
    const active = toolpathsStore.active();
    if (!active) return;
    // Snap to a POINT marker if there's one within ~2 mm of the click —
    // designers commonly drop POINTs exactly where they want pierce holes.
    const doc = documentStore.doc;
    if (doc?.points?.length) {
      const SNAP_MM = 2.0;
      let best: Point | null = null;
      let bestD = SNAP_MM;
      for (const pt of doc.points) {
        const d = Math.hypot(p.x - pt.position.x, p.y - pt.position.y);
        if (d <= bestD) { bestD = d; best = { x: pt.position.x, y: pt.position.y }; }
      }
      if (best) {
        toolpathsStore.setPiercePoint(active.id, best);
        return;
      }
    }
    toolpathsStore.setPiercePoint(active.id, p);
  }

  function onSelectToolpath(id: string) {
    toolpathsStore.activeId = id;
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

  let helpOpen = $state(false);

  function onKey(e: KeyboardEvent) {
    // '?' opens help regardless of input focus.
    if (e.key === '?') {
      helpOpen = true;
      e.preventDefault();
      return;
    }
    // All other shortcuts require focus outside inputs.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Escape') {
      if (helpOpen) { helpOpen = false; e.preventDefault(); return; }
      if (uiStore.closeTop()) { e.preventDefault(); return; }
      snapSource = null; e.preventDefault();
    }
    if (e.key === 'n' || e.key === 'N') { toolpathsStore.create(); e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') {
      const a = toolpathsStore.active();
      if (a) toolpathsStore.reverse(a.id);
      e.preventDefault();
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const a = toolpathsStore.active();
      if (a) toolpathsStore.delete(a.id);
      e.preventDefault();
    }
  }

  async function onDrop(e: DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && f.name.toLowerCase().endsWith('.dxf')) {
      const text = await f.text();
      await loadDxfFromText(f.name, text);
    }
  }

  // Auto-save every change to localStorage, keyed by the DXF's content hash.
  //
  // Restructured so the effect reads the FULL snapshot synchronously — any
  // field read inside the effect is tracked by Svelte as a dependency.
  // Previously safeZ, retractZ, profile, and nested cut edits were missing,
  // so editing only retractZ never triggered a save and a stale lower value
  // could be restored on next load.
  $effect(() => {
    const doc = documentStore.doc;
    const hash = documentStore.hash;
    if (!doc || !hash) return;

    // Read ALL piece fields so Svelte tracks each as a dependency.
    void pieceStore.setup.partName;
    void pieceStore.setup.height;
    void pieceStore.setup.material;
    void pieceStore.setup.thread;
    void pieceStore.setup.posX;
    void pieceStore.setup.posY;
    void pieceStore.setup.safeZ;
    void pieceStore.setup.retractZ;
    void pieceStore.setup.profile;

    // Read tolerance and layers.
    void toolpathsStore.tolerance;
    void layersStore.hidden;

    // Read toolpaths array and all nested cut fields so edits inside
    // expanded cut sections are tracked.  JSON.stringify walks the full
    // snapshot, which is exactly what serializeProject serializes.
    void JSON.stringify($state.snapshot(toolpathsStore.toolpaths));

    // Use a microtask to debounce simultaneous writes from cascading effects.
    queueMicrotask(() => autoSave(doc.filename, hash));
  });
</script>

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="root"
  ondragover={(e) => e.preventDefault()}
  ondrop={onDrop}
>
  <Toolbar helpOpen={helpOpen} onHelpOpen={() => helpOpen = true} onHelpClose={() => helpOpen = false} />
  <div class="layout">
    <div class="viewer-pane">
      <!-- Floating sidebar overlay — top-left, over canvas -->
      <div class="float-col">
        <div class="float-block">
          <PieceCard />
        </div>
        <div class="float-block">
          <ToolpathList {onLocateIssue} />
        </div>
        <div class="float-block">
          <LayerList />
        </div>
      </div>

      {#each uiStore.openDialogs.filter((d) => d.kind === 'toolpath') as ref (ref.key)}
        <ToolpathDialog toolpathId={ref.toolpathId!} />
      {/each}
      <PieceDialog />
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
          {overlays}
          {focusTarget}
          activeEntityIds={toolpathsStore.active()?.entityIds}
          activeHaloColor={toolpathsStore.active()?.color}
          activeToolpathId={toolpathsStore.activeId}
          onPierceSet={(p) => {
            try {
              const active = toolpathsStore.active();
              if (active) toolpathsStore.setPiercePoint(active.id, p);
            } catch (err) {
              // Surface commit errors to the console; the Viewer already cleared
              // its drag state before invoking this callback.
              console.error('[onPierceSet] commit failed:', err);
            }
          }}
          onStartSet={(p) => {
            try {
              const active = toolpathsStore.active();
              if (active) toolpathsStore.setStartOverride(active.id, p);
            } catch (err) {
              // Surface commit errors to the console; the Viewer already cleared
              // its drag state before invoking this callback.
              console.error('[onStartSet] commit failed:', err);
            }
          }}
          onEntityClick={onEntityClickWithModifiers}
          {onEntityDelete}
          {onStartPick}
          {onPiercePick}
          {onSelectToolpath}
          {onEntityDblClick}
          {onStartProject}
        />
        {#if snapSource}
          <div class="snap-hint">
            click second endpoint to snap · <strong>Esc</strong> to cancel
          </div>
        {/if}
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

  /* Canvas takes full width; sidebar blocks float over it */
  .viewer-pane {
    flex: 1; overflow: hidden; overscroll-behavior: contain;
    min-width: 0; position: relative;
  }

  /* Floating sidebar overlay column — top-left, pointer-events pass-through on gaps */
  .float-col {
    position: absolute;
    top: 12px; left: 12px;
    width: 300px;
    max-height: calc(100% - 24px);
    overflow-y: auto;
    overflow-x: hidden;
    display: flex; flex-direction: column; gap: 8px;
    pointer-events: none;
    z-index: 10;
    /* Scrollbar only when needed; hide it visually so it doesn't intrude */
    scrollbar-width: thin;
  }
  .float-col::-webkit-scrollbar { width: 4px; }
  .float-col::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.15); border-radius: 2px; }

  /* Each floating block: translucent frosted-glass card */
  .float-block {
    pointer-events: auto;
    background: rgba(252, 252, 253, 0.82);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 8px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08);
    min-width: 0;
    overflow: hidden;
  }

  .empty { color: #888; font-size: 1.1rem; text-align: center; margin-top: 4rem; }
  .empty code { background: #eee; padding: 0 4px; border-radius: 3px; }

  /* Skipped-entities banner: top-center, translucent, floats over canvas */
  .banner {
    position: absolute; top: 12px; left: 50%; transform: translateX(-50%);
    z-index: 10;
    background: rgba(255, 248, 225, 0.9);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    border: 1px solid rgba(240, 196, 108, 0.7);
    padding: 0.4rem 0.9rem; border-radius: 6px;
    color: #6b4d00; font-size: 0.85rem;
    white-space: nowrap;
    pointer-events: none;
  }

  .snap-hint {
    position: absolute; bottom: 1.5rem; left: 50%; transform: translateX(-50%);
    background: rgba(240, 184, 0, 0.92); color: #3a2a00;
    padding: 0.35rem 0.9rem; border-radius: 4px;
    font-size: 0.8rem; pointer-events: none; white-space: nowrap;
    z-index: 10;
  }
  .snap-hint strong { font-weight: 700; }
</style>
