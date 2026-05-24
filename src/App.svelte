<script lang="ts">
  import Toolbar from './components/Toolbar.svelte';
  import ToolpathList from './components/ToolpathList.svelte';
  import Viewer from './components/Viewer.svelte';
  import { documentStore } from './stores/document.svelte';
  import { toolpathsStore } from './stores/toolpaths.svelte';
  import { parseDxf } from './dxf/parse';

  let entityColors = $derived.by(() => {
    const map: Record<string, string> = {};
    for (const t of toolpathsStore.toolpaths) {
      for (const eid of t.entityIds) map[eid] = t.color;
    }
    return map;
  });

  function onEntityClick(entityId: string) {
    if (!toolpathsStore.active()) toolpathsStore.create();
    toolpathsStore.toggleEntity(entityId);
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
        <Viewer doc={documentStore.doc} toolpathColors={entityColors} {onEntityClick} />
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
  .viewer-pane { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 1rem; gap: 0.5rem; overflow: auto; }
  .empty { color: #888; font-size: 1.1rem; text-align: center; margin-top: 4rem; }
  .empty code { background: #eee; padding: 0 4px; border-radius: 3px; }
  .banner { background: #fff8e1; border: 1px solid #f0c46c; padding: 0.5rem 0.75rem; border-radius: 4px; color: #6b4d00; font-size: 0.9rem; }
</style>
