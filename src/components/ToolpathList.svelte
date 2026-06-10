<script lang="ts">
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { uiStore } from '../stores/ui.svelte';
  import { walkBounds } from '../chain/bounds';
  import { passRowLabels } from '../lib/pass-rows';
  import type { Bounds, Point } from '../dxf/types';
  const store = toolpathsStore;

  let { onLocateIssue }: { onLocateIssue?: (p: Point) => void } = $props();

  type Status = { ok: boolean; label: string; reason?: string; issuePoint?: Point; bounds?: Bounds };

  function statusOf(id: string): Status {
    const t = store.toolpaths.find((x) => x.id === id);
    if (!t) return { ok: false, label: 'gone' };
    if (t.entityIds.length === 0) return { ok: false, label: 'empty' };
    const r = store.resolve(t);
    if (r.kind === 'invalid') {
      return { ok: false, label: '⚠', reason: r.reason, issuePoint: r.point };
    }
    const full = store.resolveFull(t);
    const bounds = full.kind === 'invalid' ? undefined : (walkBounds(full.walk) ?? undefined);
    return { ok: true, label: r.kind === 'closed' ? 'closed' : 'open', bounds };
  }

  function dimsOf(b: Bounds): string {
    return `${(b.max.x - b.min.x).toFixed(1)} × ${(b.max.y - b.min.y).toFixed(1)} mm`;
  }

  let collapsed = $derived(uiStore.isSidebarCollapsed('toolpaths'));
</script>

<div class="block">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="block-header" onclick={() => uiStore.toggleSidebar('toolpaths')}>
    <span class="chevron" class:open={!collapsed}>›</span>
    <span class="title">Toolpaths ({store.toolpaths.length})</span>
    {#if !collapsed}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <button class="new-btn" onclick={(e) => { e.stopPropagation(); store.create(); }}>+ New</button>
    {/if}
  </div>

  {#if !collapsed}
    <div class="body">
      <ul>
        {#each store.toolpaths as t, i (t.id)}
          {@const s = statusOf(t.id)}
          {@const isFirst = i === 0}
          {@const isLast = i === store.toolpaths.length - 1}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li
            class="card"
            class:active={store.activeId === t.id}
            style="--card-color: {t.color}"
            onclick={() => store.activeId = t.id}
            ondblclick={() => { store.activeId = t.id; uiStore.openToolpath(t.id); }}
            onkeydown={(e) => { if (e.key === 'Enter') store.activeId = t.id; }}
          >
            <!-- Top row: edit · color · radio · export · name · reorder · delete -->
            <div class="head">
              <button
                class="edit-btn"
                title="Edit settings"
                aria-label="Edit toolpath settings"
                onclick={(e) => { e.stopPropagation(); uiStore.openToolpath(t.id); }}
              >✎</button>

              <span class="chip" aria-hidden="true"></span>

              <input
                type="radio" name="active" class="radio"
                checked={store.activeId === t.id}
                onchange={() => store.activeId = t.id}
                title="Active toolpath — the one viewer interactions (start picker, snap) target."
              />

              <label class="export-toggle" title="Include this toolpath in the next export. Toolpaths with a checkmark are bundled into the .zip when you click Export.">
                <input
                  type="checkbox"
                  checked={t.selectedForExport}
                  disabled={!s.ok}
                  onchange={(e) => (t.selectedForExport = (e.currentTarget as HTMLInputElement).checked)}
                />
                <span class="export-label">export</span>
              </label>

              <input
                type="text" class="name"
                placeholder="(unnamed)"
                bind:value={t.name}
                onfocus={() => (store.activeId = t.id)}
              />

              <div class="reorder">
                <button
                  class="reorder-btn"
                  disabled={isFirst}
                  title="Move up (cut earlier)"
                  aria-label="Move up"
                  onclick={(e) => { e.stopPropagation(); store.move(t.id, -1); }}
                >▲</button>
                <button
                  class="reorder-btn"
                  disabled={isLast}
                  title="Move down (cut later)"
                  aria-label="Move down"
                  onclick={(e) => { e.stopPropagation(); store.move(t.id, 1); }}
                >▼</button>
              </div>

              <button class="del" onclick={(e) => { e.stopPropagation(); store.delete(t.id); }} title="Delete toolpath">×</button>
            </div>

            <!-- Secondary row: count · status · dims · find -->
            <div class="status-row">
              <span class="num" title="cut order">{i + 1}</span>
              <span class="status" class:bad={!s.ok} title={s.reason ?? ''}>{s.label}</span>
              {#if s.bounds}
                <span class="dims" title="bounding box of the resolved chain">{dimsOf(s.bounds)}</span>
              {/if}
              <span class="ent-count" title="entities in this toolpath">{t.entityIds.length} {t.entityIds.length === 1 ? 'entity' : 'entities'}</span>
              {#if s.issuePoint}
                <button class="locate" onclick={(e) => { e.stopPropagation(); onLocateIssue?.(s.issuePoint!); }} title={s.reason}>find</button>
              {/if}
            </div>

            <!-- Pass child rows — Model B: count derived from cut type, not from stored passes -->
            {#each passRowLabels(t.cut.cutType) as label, pi (pi)}
              <div
                class="pass-row"
                role="button"
                tabindex="-1"
                onclick={() => store.activeId = t.id}
                onkeydown={(e) => { if (e.key === 'Enter') store.activeId = t.id; }}
              >
                <span class="pass-index">{label}</span>
              </div>
            {/each}
          </li>
        {/each}
      </ul>

      {#if store.toolpaths.length === 0}
        <p class="hint">Click a DXF entity to create your first toolpath, or press <kbd>N</kbd>.</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .block { padding: 0.5rem 0.75rem 0.6rem; }
  .block-header {
    display: flex; align-items: center; gap: 0.35rem;
    cursor: pointer; user-select: none;
    padding: 0.1rem 0 0.35rem;
  }
  .chevron {
    font-size: 0.9rem; color: #888;
    display: inline-block;
    transform: rotate(0deg);
    transition: transform 0.15s ease;
    line-height: 1;
    width: 0.8rem; text-align: center;
    flex-shrink: 0;
  }
  .chevron.open { transform: rotate(90deg); }
  .title { font-weight: 600; font-size: 0.9rem; flex: 1; color: #333; }
  .new-btn {
    font-size: 0.75rem; padding: 0.1rem 0.4rem;
    background: rgba(255,255,255,0.7); color: #222;
    border: 1px solid #aaa; border-radius: 3px; cursor: pointer;
    flex-shrink: 0;
  }
  .new-btn:hover { background: rgba(238,238,238,0.85); }
  .body { }
  ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.4rem; }

  /* Card layout: each toolpath is a visually distinct block.  The card-color
     CSS variable is set per-toolpath via inline style. */
  .card {
    padding: 0.4rem 0.5rem 0.5rem 0.55rem;
    border-left: 4px solid var(--card-color, #ccc);
    border-radius: 3px;
    background: transparent;
    min-width: 0;
    cursor: pointer;
  }
  .card.active {
    background: rgba(74, 111, 204, 0.06);
    border-left-width: 5px;
    padding-left: 0.45rem;
  }

  /* Top row */
  .head {
    display: grid;
    grid-template-columns: auto auto auto auto 1fr auto auto;
    gap: 0.35rem;
    align-items: center;
  }
  .head .radio, .head input[type="checkbox"] { margin: 0; }
  .chip {
    width: 12px; height: 12px;
    background: var(--card-color, #ccc);
    border-radius: 2px;
    display: inline-block;
  }
  .export-toggle {
    display: inline-flex; align-items: center; gap: 0.2rem;
    font-size: 0.7rem; color: #666; cursor: pointer; user-select: none;
  }
  .export-toggle input[disabled] + .export-label { color: #bbb; }
  .name {
    font-size: 0.95rem;
    padding: 0.25rem 0.4rem;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 3px;
    color: inherit;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
  .name:hover { border-color: #ccc; }
  .name:focus { border-color: #4a6fcc; outline: none; background: rgba(255,255,255,0.9); color: #222; }
  .reorder { display: flex; flex-direction: column; gap: 1px; }
  .reorder-btn {
    background: none; border: none; padding: 0;
    color: #888; cursor: pointer; line-height: 0.8;
    font-size: 0.55rem; width: 1rem; height: 0.85rem;
  }
  .reorder-btn:hover:not(:disabled) { color: #222; }
  .reorder-btn:disabled { color: #ddd; cursor: default; }
  .edit-btn {
    background: none; border: none; padding: 0 0.2rem;
    color: #888; font-size: 0.85rem; cursor: pointer; line-height: 1;
  }
  .edit-btn:hover { color: #4a6fcc; }
  .del {
    border: none; background: none; cursor: pointer;
    font-size: 1.1rem; color: #999; padding: 0 0.25rem; line-height: 1;
  }
  .del:hover { color: crimson; }

  /* Secondary row */
  .status-row {
    display: flex; align-items: center; gap: 0.6rem;
    margin-top: 0.25rem; padding-left: 0.4rem;
    font-size: 0.75rem; color: #666;
  }
  .num {
    background: rgba(0,0,0,0.06); color: #444;
    padding: 0 0.35rem; border-radius: 8px;
    font-weight: 600; font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
  .status { font-weight: 500; }
  .status.bad { color: darkorange; cursor: help; }
  .dims { font-variant-numeric: tabular-nums; }
  .ent-count { margin-left: auto; color: #888; }
  .locate {
    margin-left: 0.4rem;
    border: 1px solid crimson; background: rgba(255,255,255,0.7); color: crimson;
    cursor: pointer; font-size: 0.7rem; padding: 0 0.4rem; border-radius: 3px;
  }
  .locate:hover { background: crimson; color: white; }

  /* Pass child rows */
  .pass-row {
    display: flex; align-items: center; gap: 0.5rem;
    padding: 0.15rem 0.4rem 0.15rem 2.2rem;
    font-size: 0.72rem; color: #888;
    cursor: pointer;
  }
  .pass-row:hover { background: rgba(0,0,0,0.03); color: #444; }
  .pass-index { font-variant-numeric: tabular-nums; }

  .hint { color: #888; font-size: 0.9rem; margin-top: 0.75rem; }
  kbd { background: rgba(238,238,238,0.8); border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; font-family: ui-monospace, monospace; font-size: 0.85em; }
</style>
