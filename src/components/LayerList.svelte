<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import { layersStore } from '../stores/layers.svelte';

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
</script>

{#if documentStore.doc}
  <aside>
    <details open={layers.length > 1}>
      <summary>
        Layers ({layers.length})
        {#if hiddenCount > 0}
          <span class="hidden-tag">{hiddenCount} hidden</span>
        {/if}
      </summary>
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
    </details>
  </aside>
{/if}

<style>
  aside { padding: 0.5rem 0.75rem; border-bottom: 1px solid #eee; }
  summary { font-weight: 600; font-size: 0.9rem; cursor: pointer; user-select: none; }
  summary::marker { color: #888; }
  .hidden-tag {
    margin-left: 0.4rem;
    font-weight: 400;
    font-size: 0.75rem;
    color: #b07a00;
    background: #fff4d6;
    padding: 0 0.35rem;
    border-radius: 3px;
  }
  .body { margin-top: 0.4rem; }
  .actions { display: flex; justify-content: flex-end; margin-bottom: 0.3rem; }
  .actions button {
    font-size: 0.75rem; padding: 0.1rem 0.4rem; cursor: pointer;
    background: white; border: 1px solid #ccc; border-radius: 3px; color: #333;
  }
  .actions button:disabled { color: #aaa; cursor: default; background: #f6f6f6; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { padding: 0.15rem 0; font-size: 0.85rem; }
  li.hidden .name { color: #aaa; text-decoration: line-through; }
  label { display: flex; align-items: center; gap: 0.4rem; cursor: pointer; }
  .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { color: #888; font-variant-numeric: tabular-nums; font-size: 0.8rem; }
</style>
