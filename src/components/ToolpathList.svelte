<script lang="ts">
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import type { Point } from '../dxf/types';
  const store = toolpathsStore;

  let { onLocateIssue }: { onLocateIssue?: (p: Point) => void } = $props();

  type Status = { ok: boolean; label: string; reason?: string; issuePoint?: Point };

  function statusOf(id: string): Status {
    const t = store.toolpaths.find((x) => x.id === id);
    if (!t) return { ok: false, label: 'gone' };
    if (t.entityIds.length === 0) return { ok: false, label: 'empty' };
    const r = store.resolve(t);
    if (r.kind === 'invalid') return { ok: false, label: '⚠', reason: r.reason, issuePoint: r.point };
    return { ok: true, label: r.kind === 'closed' ? 'closed' : 'open' };
  }
</script>

<aside>
  <header>
    <h2>Toolpaths</h2>
    <button onclick={() => store.create()}>+ New</button>
  </header>
  <ul>
    {#each store.toolpaths as t (t.id)}
      {@const s = statusOf(t.id)}
      <li class:active={store.activeId === t.id}>
        <span class="chip" style:background={t.color}></span>
        <input
          type="radio" name="active"
          checked={store.activeId === t.id}
          onchange={() => store.activeId = t.id}
          title="active"
        />
        <input
          type="checkbox"
          checked={t.selectedForExport}
          disabled={!s.ok}
          onchange={(e) => (t.selectedForExport = (e.currentTarget as HTMLInputElement).checked)}
          title="export"
        />
        <input
          type="text"
          placeholder="(unnamed)"
          bind:value={t.name}
          onfocus={() => (store.activeId = t.id)}
          class="name"
        />
        <span class="count">{t.entityIds.length}</span>
        <span class="status" class:bad={!s.ok} title={s.reason ?? ''}>{s.label}</span>
        {#if s.issuePoint}
          <button class="locate" onclick={() => onLocateIssue?.(s.issuePoint!)} title={s.reason}>find</button>
        {:else}
          <span></span>
        {/if}
        <button class="del" onclick={() => store.delete(t.id)} title="delete">×</button>
      </li>
    {/each}
  </ul>
  {#if store.toolpaths.length === 0}
    <p class="hint">Click a DXF entity to create your first toolpath, or press <kbd>N</kbd>.</p>
  {/if}
</aside>

<style>
  aside { border-right: 1px solid #ddd; padding: 1rem; min-width: 320px; max-width: 360px; }
  header { display: flex; align-items: center; gap: 1rem; }
  h2 { margin: 0; font-size: 1rem; }
  ul { list-style: none; padding: 0; margin: 1rem 0 0; }
  li { display: grid; grid-template-columns: 12px auto auto 1fr 2rem auto auto auto; gap: 0.4rem; align-items: center; padding: 0.25rem 0; }
  li.active { background: rgba(0, 0, 0, 0.04); border-radius: 4px; padding-left: 4px; padding-right: 4px; margin-left: -4px; margin-right: -4px; }
  .chip { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
  .name { width: 100%; }
  .count { text-align: right; font-variant-numeric: tabular-nums; color: #666; font-size: 0.85rem; }
  .status { font-size: 0.85rem; }
  .status.bad { color: darkorange; cursor: help; }
  .del { border: none; background: none; cursor: pointer; font-size: 1rem; color: #999; padding: 0 0.25rem; }
  .del:hover { color: crimson; }
  .locate { border: 1px solid crimson; background: white; color: crimson; cursor: pointer; font-size: 0.7rem; padding: 0 0.4rem; border-radius: 3px; }
  .locate:hover { background: crimson; color: white; }
  .hint { color: #888; font-size: 0.9rem; margin-top: 1rem; }
  kbd { background: #eee; border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; font-family: ui-monospace, monospace; font-size: 0.85em; }
</style>
