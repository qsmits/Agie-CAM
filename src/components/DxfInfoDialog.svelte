<script lang="ts">
  import { documentStore } from '../stores/document.svelte';
  import type { Entity } from '../dxf/types';

  let { open = false, onClose }: { open?: boolean; onClose?: () => void } = $props();

  function onKey(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose?.();
  }

  /** Pretty entity-type label. */
  function typeLabel(t: Entity['type']): string {
    switch (t) {
      case 'LWPOLYLINE': return 'Polylines (LWPOLYLINE)';
      case 'POLYLINE':   return 'Polylines (POLYLINE)';
      default:           return t.charAt(0) + t.slice(1).toLowerCase() + 's';
    }
  }

  let info = $derived.by(() => {
    const doc = documentStore.doc;
    if (!doc) return null;
    const counts = new Map<Entity['type'], number>();
    for (const e of doc.entities) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    const layerCounts = new Map<string, number>();
    for (const e of doc.entities) layerCounts.set(e.layer, (layerCounts.get(e.layer) ?? 0) + 1);
    return {
      filename: doc.filename,
      hash: documentStore.hash ?? '',
      totalEntities: doc.entities.length,
      countsByType: [...counts.entries()].sort((a, b) => b[1] - a[1]),
      layerCount: layerCounts.size,
      layerBreakdown: [...layerCounts.entries()].sort((a, b) => b[1] - a[1]),
      skipped: doc.skipped,
      annotations: doc.annotations?.length ?? 0,
      points: doc.points?.length ?? 0,
      rawSize: documentStore.rawText?.length ?? 0,
      units: doc.units ?? null,
    };
  });
</script>

<svelte:window onkeydown={onKey} />

{#if open && info}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={onClose}>
    <div class="dialog" onclick={(e) => e.stopPropagation()}>
      <header>
        <h2>DXF load info</h2>
        <button class="close" onclick={onClose} title="Close (Esc)">×</button>
      </header>

      <section>
        <h3>File</h3>
        <dl>
          <dt>name</dt><dd><code>{info.filename}</code></dd>
          <dt>size</dt><dd>{(info.rawSize / 1024).toFixed(1)} KB</dd>
          <dt>hash</dt><dd><code title={info.hash}>{info.hash.slice(0, 16)}…</code></dd>
          <dt>units</dt><dd>
            {#if info.units}
              <code>{info.units}</code> — all coordinates scaled to mm
            {:else}
              <span class="warn">unknown ($INSUNITS missing) — assumed mm</span>
            {/if}
          </dd>
        </dl>
      </section>

      <section>
        <h3>Parsed entities ({info.totalEntities})</h3>
        {#if info.countsByType.length === 0}
          <p class="empty">No supported entities were parsed.</p>
        {:else}
          <table>
            <thead><tr><th>Type</th><th class="num">Count</th></tr></thead>
            <tbody>
              {#each info.countsByType as [type, count] (type)}
                <tr><td>{typeLabel(type)}</td><td class="num">{count}</td></tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </section>

      {#if info.annotations > 0 || info.points > 0}
        <section>
          <h3>Annotations</h3>
          <dl>
            {#if info.annotations > 0}<dt>DIMENSION</dt><dd>{info.annotations} rendered as grey labels</dd>{/if}
            {#if info.points > 0}<dt>POINT</dt><dd>{info.points} rendered as × markers (pierce-target snap candidates)</dd>{/if}
          </dl>
        </section>
      {/if}

      <section>
        <h3>Layers ({info.layerCount})</h3>
        <table>
          <thead><tr><th>Layer</th><th class="num">Entities</th></tr></thead>
          <tbody>
            {#each info.layerBreakdown as [layer, count] (layer)}
              <tr><td><code>{layer}</code></td><td class="num">{count}</td></tr>
            {/each}
          </tbody>
        </table>
      </section>

      <section>
        <h3>Skipped</h3>
        {#if info.skipped.length === 0}
          <p class="empty">Nothing was skipped — every entity in the file is either parsed or rendered as an annotation.</p>
        {:else}
          <p class="note">Entities or conditions skipped during parsing — unsupported types (TEXT, ATTRIB, 3D-only), malformed entities, and unit/orientation warnings. None of these render or cut.</p>
          <table>
            <thead><tr><th>Type</th><th class="num">Count</th></tr></thead>
            <tbody>
              {#each info.skipped as s (s.type)}
                <tr><td><code>{s.type}</code></td><td class="num">{s.count}</td></tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </section>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed; inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex; align-items: center; justify-content: center;
    z-index: 100;
  }
  .dialog {
    background: white; color: #222;
    max-width: 600px; max-height: 90vh;
    width: calc(100% - 2rem);
    overflow-y: auto;
    border-radius: 8px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
    padding: 0 1.5rem 1.5rem;
    font-size: 0.9rem;
    line-height: 1.4;
  }
  header {
    position: sticky; top: 0; background: white;
    display: flex; align-items: center; justify-content: space-between;
    padding: 1rem 0 0.5rem; border-bottom: 1px solid #eee;
    margin-bottom: 0.75rem;
  }
  h2 { margin: 0; font-size: 1.15rem; }
  .close { border: none; background: none; font-size: 1.5rem; cursor: pointer; color: #888; padding: 0 0.5rem; line-height: 1; }
  .close:hover { color: #222; }
  section { margin-bottom: 1rem; }
  h3 { font-size: 0.95rem; margin: 0.75rem 0 0.4rem; color: #333; border-bottom: 1px solid #eee; padding-bottom: 0.2rem; }
  dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 0.2rem 0.75rem; }
  dt { font-weight: 600; color: #555; }
  dd { margin: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
  th, td { padding: 0.2rem 0.5rem; text-align: left; border-bottom: 1px solid #eee; }
  th { background: #f6f6f6; font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  code { background: #f0f0f0; padding: 0 4px; border-radius: 3px; font-family: ui-monospace, monospace; font-size: 0.85em; }
  .empty { color: #666; font-style: italic; font-size: 0.85rem; }
  .note { color: #666; font-size: 0.8rem; margin: 0.2rem 0 0.4rem; }
  .warn { color: #c07000; font-weight: 600; }
</style>
