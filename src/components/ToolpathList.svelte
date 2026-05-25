<script lang="ts">
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { walkBounds } from '../chain/bounds';
  import type { Bounds, Point } from '../dxf/types';
  const store = toolpathsStore;

  const PRESET_NAMES = Object.keys(QUALITY_PRESETS);

  let { onLocateIssue }: { onLocateIssue?: (p: Point) => void } = $props();

  // Per-toolpath UI state: which rows are expanded.  The active toolpath is
  // always shown expanded (whether or not its id is in this set).
  let manuallyExpanded = $state<Set<string>>(new Set());
  function isExpanded(id: string): boolean {
    return id === store.activeId || manuallyExpanded.has(id);
  }
  function toggleExpanded(id: string) {
    const next = new Set(manuallyExpanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    manuallyExpanded = next;
  }

  type Status = { ok: boolean; label: string; reason?: string; issuePoint?: Point; suggestedTolerance?: number; bounds?: Bounds };

  function statusOf(id: string): Status {
    const t = store.toolpaths.find((x) => x.id === id);
    if (!t) return { ok: false, label: 'gone' };
    if (t.entityIds.length === 0) return { ok: false, label: 'empty' };
    const r = store.resolve(t);
    if (r.kind === 'invalid') {
      return { ok: false, label: '⚠', reason: r.reason, issuePoint: r.point, suggestedTolerance: r.suggestedTolerance };
    }
    const full = store.resolveFull(t);
    const bounds = full.kind === 'invalid' ? undefined : (walkBounds(full.walk) ?? undefined);
    return { ok: true, label: r.kind === 'closed' ? 'closed' : 'open', bounds };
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
        <button
          class="chevron"
          title={isExpanded(t.id) ? 'Collapse details' : 'Expand details'}
          aria-label={isExpanded(t.id) ? 'Collapse' : 'Expand'}
          onclick={(e) => { e.stopPropagation(); toggleExpanded(t.id); }}
        >{isExpanded(t.id) ? '▾' : '▸'}</button>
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
        {#if s.bounds}
          <span class="dims" title="bounding box of resolved chain">{(s.bounds.max.x - s.bounds.min.x).toFixed(1)} × {(s.bounds.max.y - s.bounds.min.y).toFixed(1)} mm</span>
        {:else}
          <span></span>
        {/if}
        {#if s.issuePoint}
          <button class="locate" onclick={() => onLocateIssue?.(s.issuePoint!)} title={s.reason}>find</button>
        {:else}
          <span></span>
        {/if}
        <button class="del" onclick={() => store.delete(t.id)} title="delete">×</button>
      </li>
      {#if isExpanded(t.id)}
      <li class="details" class:active={store.activeId === t.id}>
        <label class="cut-field" title="Per-toolpath tolerance — bridges small gaps without editing the DXF. Blank = use global ({store.tolerance} mm).">
          tolerance
          <span class="with-unit">
            <input
              type="number" step="0.001" min="0.0001" max="10"
              placeholder={store.tolerance.toString()}
              value={t.toleranceOverride ?? ''}
              onchange={(e) => {
                const raw = (e.currentTarget as HTMLInputElement).value.trim();
                const n = raw === '' ? null : Number(raw);
                store.setToleranceOverride(t.id, n != null && Number.isFinite(n) && n > 0 ? n : null);
              }}
            />
            <span class="unit">mm</span>
          </span>
        </label>
        {#if s.suggestedTolerance != null}
          <button
            class="bridge"
            title={`Set this toolpath's tolerance to ${s.suggestedTolerance.toFixed(3)} mm to bridge the gap without modifying the DXF`}
            onclick={() => store.setToleranceOverride(t.id, Number(s.suggestedTolerance!.toFixed(4)))}
          >bridge {s.suggestedTolerance.toFixed(3)}mm</button>
        {/if}
      </li>
      <li class="details" class:active={store.activeId === t.id}>
        <label class="cut-field">
          cut
          <select bind:value={t.cut.cutType}>
            <option value="open_contour">open contour</option>
            <option value="pocketing">pocket</option>
          </select>
        </label>
        <label class="cut-field" title="Punch = keep inside (wire outside contour). Die = keep outside (wire inside). c_left/c_right are derived from contour direction.">
          punch/die
          <select bind:value={t.cut.comp}>
            <option value="none">none</option>
            <option value="punch">punch</option>
            <option value="die">die</option>
          </select>
        </label>
        <label class="cut-field" title="Pierce hole diameter.">
          pierce ⌀
          <span class="with-unit">
            <input type="number" step="0.1" min="0.1" bind:value={t.cut.pierceDiameter} />
            <span class="unit">mm</span>
          </span>
        </label>
      </li>
      <li class="details" class:active={store.activeId === t.id}>
        <label class="cut-field" title="Pierce hole X (mm). Blank = use chain start. Cmd+click in viewer to place graphically.">
          pierce X
          <input
            type="number" step="0.001" placeholder="(chain start)"
            value={t.piercePoint?.x ?? ''}
            onchange={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              if (raw === '') { store.setPiercePoint(t.id, null); return; }
              const x = Number(raw);
              const y = t.piercePoint?.y ?? 0;
              if (Number.isFinite(x)) store.setPiercePoint(t.id, { x, y });
            }}
          />
        </label>
        <label class="cut-field" title="Pierce hole Y (mm). Blank = use chain start.">
          pierce Y
          <input
            type="number" step="0.001" placeholder="(chain start)"
            value={t.piercePoint?.y ?? ''}
            onchange={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              if (raw === '') { store.setPiercePoint(t.id, null); return; }
              const y = Number(raw);
              const x = t.piercePoint?.x ?? 0;
              if (Number.isFinite(y)) store.setPiercePoint(t.id, { x, y });
            }}
          />
        </label>
        {#if t.piercePoint}
          <button
            class="pierce-reset"
            title="Clear the explicit pierce coordinates and use the chain start instead."
            onclick={() => store.setPiercePoint(t.id, null)}
          >reset</button>
        {/if}
      </li>
      <li class="details" class:active={store.activeId === t.id}>
        <label class="cut-field" title="Surface quality preset name. Selecting one fills all six fields below.">
          quality
          <select
            value={PRESET_NAMES.includes(t.cut.quality.name) ? t.cut.quality.name : ''}
            onchange={(e) => {
              const v = (e.currentTarget as HTMLSelectElement).value;
              if (v) {
                t.cut.quality.name = v;
                t.cut.quality.params = { ...QUALITY_PRESETS[v] };
              }
            }}
          >
            {#if !PRESET_NAMES.includes(t.cut.quality.name)}
              <option value="" disabled>(custom: {t.cut.quality.name})</option>
            {/if}
            {#each PRESET_NAMES as n (n)}
              <option value={n}>{n}</option>
            {/each}
          </select>
        </label>
      </li>
      <li class="details" class:active={store.activeId === t.id}>
        <label class="cut-field" title="Surface roughness target Ra (μm). Sample values: 0.04 (fine), 0.70 (rough).">
          roughness
          <span class="with-unit">
            <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.roughness} />
            <span class="unit">μm</span>
          </span>
        </label>
        <label class="cut-field" title="Machining allowance (μm) that drives multi-pass strategy. Sample values: 1.50 (fine), 12.50 (rough).">
          allowance
          <span class="with-unit">
            <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.allowance} />
            <span class="unit">μm</span>
          </span>
        </label>
        <label class="cut-field" title="Cut-sequencing parameter. Purpose not fully documented; observed values in samples: 1.00, 5.00.">
          sequencing
          <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.sequencing} />
        </label>
      </li>
      <li class="details flags-row" class:active={store.activeId === t.id}>
        <label class="cut-field flag-field" title="Flag A — purpose not fully documented; observed value in samples: F.">
          <span class="flag-label">
            <input type="checkbox" bind:checked={t.cut.quality.params.flagA} />
            flag A
          </span>
        </label>
        <label class="cut-field flag-field" title="Flag B — purpose not fully documented; observed value in samples: F.">
          <span class="flag-label">
            <input type="checkbox" bind:checked={t.cut.quality.params.flagB} />
            flag B
          </span>
        </label>
        <label class="cut-field flag-field" title="Flag C — purpose not fully documented; observed value in samples: F.">
          <span class="flag-label">
            <input type="checkbox" bind:checked={t.cut.quality.params.flagC} />
            flag C
          </span>
        </label>
      </li>
      {/if}
    {/each}
  </ul>
  {#if store.toolpaths.length === 0}
    <p class="hint">Click a DXF entity to create your first toolpath, or press <kbd>N</kbd>.</p>
  {/if}
</aside>

<style>
  aside { padding: 0.75rem 1rem; }
  header { display: flex; align-items: center; gap: 1rem; }
  h2 { margin: 0; font-size: 1rem; }
  ul { list-style: none; padding: 0; margin: 1rem 0 0; }

  /* MAIN row: chevron + chip + radio + checkbox + name + count + status + dims + find + delete */
  li:not(.details) {
    display: grid;
    grid-template-columns: 14px 12px auto auto 1fr 2rem auto auto auto auto;
    gap: 0.4rem;
    align-items: center;
    padding: 0.25rem 0;
  }
  .chevron {
    background: none; border: none; padding: 0;
    color: #888; font-size: 0.75rem; cursor: pointer; line-height: 1;
  }
  .chevron:hover { color: #222; }
  li.active { background: rgba(0, 0, 0, 0.04); border-radius: 4px; padding-left: 4px; padding-right: 4px; margin-left: -4px; margin-right: -4px; }

  /* DETAIL rows: flex layout with equal-width fields, consistent indent */
  li.details {
    display: flex;
    align-items: flex-end;
    gap: 0.5rem;
    padding: 0.1rem 0 0.3rem 16px;   /* 16px ≈ chip width + initial gap */
  }
  li.details.active { padding-left: 20px; }

  .cut-field {
    flex: 1 1 0;
    min-width: 0;
    display: flex; flex-direction: column;
    font-size: 0.7rem; color: #666; gap: 0.15rem;
  }
  .cut-field select, .cut-field input {
    font-size: 0.8rem; padding: 0.15rem 0.3rem;
    width: 100%; min-width: 0; box-sizing: border-box;
  }
  .flag-field { flex: 1 1 0; }
  .flag-field .flag-label {
    display: inline-flex; align-items: center; gap: 0.35rem;
    font-size: 0.8rem; color: #333;
  }
  .flag-field input[type="checkbox"] {
    width: auto; min-width: 0; padding: 0;
    margin: 0;
  }

  /* Input + unit suffix (mm) as one combined field */
  .with-unit { display: flex; align-items: center; gap: 0.25rem; }
  .with-unit input { flex: 1; }
  .unit { font-size: 0.75rem; color: #888; }

  /* Action buttons appended at the end of detail rows */
  .bridge {
    flex: 0 0 auto; align-self: flex-end;
    font-size: 0.75rem; padding: 0.2rem 0.5rem;
    background: #e8f0ff; border: 1px solid #4a6fcc; color: #2a4fac;
    border-radius: 3px; cursor: pointer;
  }
  .bridge:hover { background: #4a6fcc; color: white; }
  .pierce-reset {
    flex: 0 0 auto; align-self: flex-end;
    font-size: 0.7rem; padding: 0.2rem 0.5rem;
    background: #fff3e8; border: 1px solid #e8772a; color: #b85510;
    border-radius: 3px; cursor: pointer;
  }
  .pierce-reset:hover { background: #e8772a; color: white; }
  .chip { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
  .name { width: 100%; }
  .count { text-align: right; font-variant-numeric: tabular-nums; color: #666; font-size: 0.85rem; }
  .status { font-size: 0.85rem; }
  .status.bad { color: darkorange; cursor: help; }
  .dims { font-size: 0.75rem; color: #888; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .del { border: none; background: none; cursor: pointer; font-size: 1rem; color: #999; padding: 0 0.25rem; }
  .del:hover { color: crimson; }
  .locate { border: 1px solid crimson; background: white; color: crimson; cursor: pointer; font-size: 0.7rem; padding: 0 0.4rem; border-radius: 3px; }
  .locate:hover { background: crimson; color: white; }
  .hint { color: #888; font-size: 0.9rem; margin-top: 1rem; }
  kbd { background: #eee; border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; font-family: ui-monospace, monospace; font-size: 0.85em; }
</style>
