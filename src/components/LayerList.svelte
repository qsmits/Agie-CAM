<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import { layersStore } from '../stores/layers.svelte';
  import { uiStore } from '../stores/ui.svelte';

  /** Unique layer names in the loaded document with entity counts.
   *  Sorted alphabetically; layer '0' (DXF default) sorts first. */
  let layers = $derived.by(() => {
    const doc = documentStore.doc;
    if (!doc) return [] as { name: string; count: number }[];
    const counts = new Map<string, number>();
    for (const e of doc.entities) {
      counts.set(e.layer, (counts.get(e.layer) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if (a.name === '0' && b.name !== '0') return -1;
        if (b.name === '0' && a.name !== '0') return 1;
        return a.name.localeCompare(b.name);
      });
  });

  let hiddenCount = $derived(layersStore.hidden.size);
  let collapsed = $derived(uiStore.isSidebarCollapsed('layers'));
</script>

{#if documentStore.doc}
  <div class="block">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="block-header" onclick={() => uiStore.toggleSidebar('layers')}>
      <span class="chevron" class:open={!collapsed}>›</span>
      <span class="title">
        Layers ({layers.length})
        {#if hiddenCount > 0}
          <span class="hidden-tag">{hiddenCount} hidden</span>
        {/if}
      </span>
    </div>

    {#if !collapsed}
      <div class="body">
        <div class="actions">
          <button
            type="button"
            onclick={() => layersStore.showAll()}
            disabled={hiddenCount === 0}
          >show all</button>
        </div>
        <ul>
          {#each layers as l (l.name)}
            {@const visible = layersStore.isVisible(l.name)}
            <li class:hidden={!visible}>
              <label>
                <input
                  type="checkbox"
                  checked={visible}
                  onchange={() => layersStore.toggle(l.name)}
                />
                <span class="name" title={l.name}>{l.name}</span>
                <span class="count">{l.count}</span>
              </label>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </div>
{/if}

<style>
  .block { padding: 0.35rem 0.75rem 0.5rem; }
  .block-header {
    display: flex; align-items: center; gap: 0.35rem;
    cursor: pointer; user-select: none;
    padding: 0.1rem 0;
  }
  .chevron {
    font-size: 0.9rem; color: #888;
    display: inline-block;
    transform: rotate(0deg);
    transition: transform 0.15s ease;
    line-height: 1;
    width: 0.8rem; text-align: center;
  }
  .chevron.open { transform: rotate(90deg); }
  .title { font-weight: 600; font-size: 0.9rem; color: #333; }
  .hidden-tag {
    margin-left: 0.4rem;
    font-weight: 400;
    font-size: 0.75rem;
    color: #b07a00;
    background: rgba(255, 244, 214, 0.85);
    padding: 0 0.35rem;
    border-radius: 3px;
  }
  .body { margin-top: 0.4rem; }
  .actions { display: flex; justify-content: flex-end; margin-bottom: 0.3rem; }
  .actions button {
    font-size: 0.75rem; padding: 0.1rem 0.4rem; cursor: pointer;
    background: rgba(255,255,255,0.7); border: 1px solid #ccc; border-radius: 3px; color: #333;
  }
  .actions button:disabled { color: #aaa; cursor: default; background: rgba(246,246,246,0.7); }
  ul { list-style: none; padding: 0; margin: 0; }
  li { padding: 0.15rem 0; font-size: 0.85rem; }
  li.hidden .name { color: #aaa; text-decoration: line-through; }
  label { display: flex; align-items: center; gap: 0.4rem; cursor: pointer; }
  .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { color: #888; font-variant-numeric: tabular-nums; font-size: 0.8rem; }
</style>
