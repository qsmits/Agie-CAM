<script lang="ts">
  import Toolbar from './components/Toolbar.svelte';
  import ToolpathList from './components/ToolpathList.svelte';
  import Viewer from './components/Viewer.svelte';
  import { documentStore } from './stores/document.svelte';
  import { toolpathsStore } from './stores/toolpaths.svelte';
  import { parseDxf } from './dxf/parse';
  import { buildComponents } from './chain/components';
  import type { Point } from './dxf/types';

  let entityColors = $derived.by(() => {
    const map: Record<string, string> = {};
    for (const t of toolpathsStore.toolpaths) {
      for (const eid of t.entityIds) map[eid] = t.color;
    }
    return map;
  });

  type ViewerOverlay = {
    color: string;
    startPoint: Point;
    arrowTo?: Point;
    candidates: Point[];
  } | null;

  let activeOverlay = $derived.by((): ViewerOverlay => {
    const active = toolpathsStore.active();
    if (!active || active.entityIds.length === 0) return null;
    const resolved = toolpathsStore.resolveFull(active);
    if (resolved.kind === 'invalid') return null;

    // Direction arrow: from start, pointing toward the next node (or, for a lone
    // CIRCLE, tangent to the circle in the cut direction).
    let arrowTo: Point | undefined;
    if (resolved.nodePoints.length >= 2) {
      arrowTo = resolved.nodePoints[1];
    } else if (resolved.kind === 'closed' && resolved.circleStartAngle !== undefined) {
      // lone CIRCLE: tangent
      const dir = resolved.walk[0]?.reversed ? -1 : 1; // CCW by default, CW if reversed
      const t = resolved.circleStartAngle + dir * Math.PI / 2;
      arrowTo = {
        x: resolved.startPoint.x + Math.cos(t),
        y: resolved.startPoint.y + Math.sin(t),
      };
    }

    // Candidate start points the user can click on:
    // - open chain: both endpoints
    // - closed chain: every node in the loop
    // - lone CIRCLE: just the current start (clicking the circle itself is not yet wired up)
    let candidates: Point[] = [];
    if (resolved.kind === 'open') {
      candidates = [resolved.startPoint, resolved.endPoint];
    } else if (resolved.kind === 'closed') {
      candidates = resolved.nodePoints;
    }

    return { color: active.color, startPoint: resolved.startPoint, arrowTo, candidates };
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

  function onEntityDelete(entityId: string) {
    // Cascade: remove from every toolpath that referenced it.
    for (const t of toolpathsStore.toolpaths) {
      const idx = t.entityIds.indexOf(entityId);
      if (idx >= 0) t.entityIds.splice(idx, 1);
    }
    documentStore.deleteEntity(entityId);
  }

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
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
      documentStore.setDoc(parseDxf(f.name, text));
      toolpathsStore.toolpaths = [];
      toolpathsStore.activeId = null;
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div
  class="root"
  ondragover={(e) => e.preventDefault()}
  ondrop={onDrop}
>
  <Toolbar />
  <div class="layout">
    <ToolpathList />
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
          {onEntityClick}
          {onEntityDelete}
          {onStartPick}
        />
        <div class="hint">
          <strong>click</strong> entity → pick up its connected chain ·
          <strong>shift+click</strong> → toggle single entity ·
          <strong>right-click</strong> entity → delete (reload DXF to restore) ·
          <strong>drag</strong> background or <strong>space+drag</strong> → pan ·
          <strong>wheel</strong> → zoom ·
          <strong>R</strong> → reverse direction ·
          <strong>N</strong> → new toolpath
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
  .viewer-pane { flex: 1; display: flex; flex-direction: column; padding: 0.5rem; gap: 0.25rem; overflow: hidden; overscroll-behavior: contain; min-width: 0; }
  .empty { color: #888; font-size: 1.1rem; text-align: center; margin-top: 4rem; }
  .empty code { background: #eee; padding: 0 4px; border-radius: 3px; }
  .banner { background: #fff8e1; border: 1px solid #f0c46c; padding: 0.5rem 0.75rem; border-radius: 4px; color: #6b4d00; font-size: 0.9rem; }
  .hint { font-size: 0.8rem; color: #777; margin-top: 0.5rem; text-align: center; }
  .hint strong { color: #444; font-weight: 600; }
</style>
