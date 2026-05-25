<script lang="ts">
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { walkBounds } from '../chain/bounds';
  import type { Bounds, Point } from '../dxf/types';
  const store = toolpathsStore;

  const PRESET_NAMES = Object.keys(QUALITY_PRESETS);

  let { onLocateIssue }: { onLocateIssue?: (p: Point) => void } = $props();

  // Per-toolpath UI state: which cards are expanded.  The active toolpath is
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
</script>

<aside>
  <header>
    <h2>Toolpaths</h2>
    <button class="new-btn" onclick={() => store.create()}>+ New</button>
  </header>

  <ul>
    {#each store.toolpaths as t (t.id)}
      {@const s = statusOf(t.id)}
      <li class="card" class:active={store.activeId === t.id} style:border-left-color={t.color}>
        <!-- Top row: active / export / name (large) / chevron / delete -->
        <div class="head">
          <input
            type="radio" name="active" class="radio"
            checked={store.activeId === t.id}
            onchange={() => store.activeId = t.id}
            title="Make active"
          />
          <input
            type="checkbox" class="export"
            checked={t.selectedForExport}
            disabled={!s.ok}
            onchange={(e) => (t.selectedForExport = (e.currentTarget as HTMLInputElement).checked)}
            title="Include in export"
          />
          <input
            type="text" class="name"
            placeholder="(unnamed)"
            bind:value={t.name}
            onfocus={() => (store.activeId = t.id)}
          />
          <button
            class="chevron"
            title={isExpanded(t.id) ? 'Collapse' : 'Expand'}
            aria-label={isExpanded(t.id) ? 'Collapse' : 'Expand'}
            onclick={(e) => { e.stopPropagation(); toggleExpanded(t.id); }}
          >{isExpanded(t.id) ? '▾' : '▸'}</button>
          <button class="del" onclick={() => store.delete(t.id)} title="Delete toolpath">×</button>
        </div>

        <!-- Secondary row: status + dims + find -->
        <div class="status-row">
          <span class="status" class:bad={!s.ok} title={s.reason ?? ''}>{s.label}</span>
          {#if s.bounds}
            <span class="dot">·</span>
            <span class="dims" title="bounding box of the resolved chain">{dimsOf(s.bounds)}</span>
          {/if}
          <span class="count" title="entities in this toolpath">{t.entityIds.length} {t.entityIds.length === 1 ? 'entity' : 'entities'}</span>
          {#if s.issuePoint}
            <button class="locate" onclick={() => onLocateIssue?.(s.issuePoint!)} title={s.reason}>find</button>
          {/if}
        </div>

        {#if isExpanded(t.id)}
          <!-- CUT SETTINGS -->
          <section class="group">
            <h4>Cut settings</h4>
            <div class="row">
              <label class="field">
                <span class="lbl">cut</span>
                <select bind:value={t.cut.cutType}>
                  <option value="open_contour">open contour</option>
                  <option value="pocketing">pocket</option>
                </select>
              </label>
              <label class="field" title="Punch = keep inside (wire outside contour). Die = keep outside (wire inside). c_left/c_right are derived from contour direction.">
                <span class="lbl">punch/die</span>
                <select bind:value={t.cut.comp}>
                  <option value="none">none</option>
                  <option value="punch">punch</option>
                  <option value="die">die</option>
                </select>
              </label>
            </div>
            <div class="row">
              <label class="field narrow" title="Diameter of the pierce hole you drill before running the EDM job.">
                <span class="lbl">pierce ⌀</span>
                <span class="with-unit">
                  <input type="number" step="0.1" min="0.1" bind:value={t.cut.pierceDiameter} />
                  <span class="unit">mm</span>
                </span>
              </label>
            </div>
          </section>

          <!-- PIERCE HOLE -->
          <section class="group">
            <h4>Pierce hole
              {#if t.piercePoint}
                <button class="link-reset" onclick={() => store.setPiercePoint(t.id, null)} title="Clear explicit coords and use the chain start instead.">reset</button>
              {/if}
            </h4>
            <div class="row">
              <label class="field" title="Pierce X (mm). Blank = use chain start. Cmd+click in viewer to place graphically.">
                <span class="lbl">X</span>
                <input
                  type="number" step="0.001" placeholder=""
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
              <label class="field" title="Pierce Y (mm). Blank = use chain start.">
                <span class="lbl">Y</span>
                <input
                  type="number" step="0.001" placeholder=""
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
            </div>
            {#if !t.piercePoint}
              <p class="hint-line">blank = use chain start</p>
            {/if}
          </section>

          <!-- SURFACE QUALITY -->
          <section class="group">
            <h4>Surface quality</h4>
            <label class="field" title="Surface-quality preset name. Selecting one fills the six numeric/flag fields below.">
              <span class="lbl">preset</span>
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
            <div class="row">
              <label class="field" title="Surface roughness target Ra (μm). Sample values: 0.04 (fine), 0.70 (rough).">
                <span class="lbl">roughness</span>
                <span class="with-unit">
                  <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.roughness} />
                  <span class="unit">μm</span>
                </span>
              </label>
              <label class="field" title="Machining allowance (μm) that drives multi-pass strategy. Sample values: 1.50 (fine), 12.50 (rough).">
                <span class="lbl">allowance</span>
                <span class="with-unit">
                  <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.allowance} />
                  <span class="unit">μm</span>
                </span>
              </label>
            </div>
            <div class="row">
              <label class="field narrow" title="Cut-sequencing parameter. Purpose not fully documented; observed values in samples: 1.00, 5.00.">
                <span class="lbl">sequencing</span>
                <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.sequencing} />
              </label>
            </div>
            <div class="flags">
              <label class="flag" title="Flag A — purpose not fully documented; observed value in samples: F."><input type="checkbox" bind:checked={t.cut.quality.params.flagA} />flag A</label>
              <label class="flag" title="Flag B — purpose not fully documented; observed value in samples: F."><input type="checkbox" bind:checked={t.cut.quality.params.flagB} />flag B</label>
              <label class="flag" title="Flag C — purpose not fully documented; observed value in samples: F."><input type="checkbox" bind:checked={t.cut.quality.params.flagC} />flag C</label>
            </div>
          </section>
        {/if}
      </li>
    {/each}
  </ul>

  {#if store.toolpaths.length === 0}
    <p class="hint">Click a DXF entity to create your first toolpath, or press <kbd>N</kbd>.</p>
  {/if}
</aside>

<style>
  aside { padding: 0.75rem 1rem; min-width: 0; }
  header { display: flex; align-items: center; gap: 0.75rem; margin-bottom: 0.5rem; }
  h2 { margin: 0; font-size: 1rem; }
  .new-btn {
    font-size: 0.8rem; padding: 0.15rem 0.5rem;
    background: white; color: #222;
    border: 1px solid #aaa; border-radius: 3px; cursor: pointer;
  }
  .new-btn:hover { background: #eee; }
  ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.4rem; }

  /* Card layout: each toolpath is a visually distinct block */
  .card {
    padding: 0.4rem 0.5rem 0.4rem 0.55rem;
    border-left: 4px solid transparent;
    border-radius: 3px;
    background: transparent;
    min-width: 0;
  }
  .card.active {
    background: rgba(74, 111, 204, 0.06);
    border-left-width: 5px;
    padding-left: 0.45rem;        /* keep total visual width the same */
  }

  /* Top row: radio · checkbox · name (large) · chevron · delete */
  .head {
    display: grid;
    grid-template-columns: auto auto 1fr auto auto;
    gap: 0.4rem;
    align-items: center;
  }
  .head .radio, .head .export { margin: 0; }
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
  .name:focus { border-color: #4a6fcc; outline: none; background: white; color: #222; }
  .chevron {
    background: none; border: none; padding: 0 0.25rem;
    color: #888; font-size: 0.85rem; cursor: pointer; line-height: 1;
  }
  .chevron:hover { color: #222; }
  .del {
    border: none; background: none; cursor: pointer;
    font-size: 1.1rem; color: #999; padding: 0 0.25rem; line-height: 1;
  }
  .del:hover { color: crimson; }

  /* Secondary row: status · dims · count · find */
  .status-row {
    display: flex; align-items: center; gap: 0.4rem;
    margin-top: 0.2rem; padding-left: 1.8rem;   /* indent past the radio/checkbox */
    font-size: 0.75rem; color: #666;
  }
  .status { font-weight: 500; }
  .status.bad { color: darkorange; cursor: help; }
  .dot { color: #ccc; }
  .dims { font-variant-numeric: tabular-nums; }
  .count { margin-left: auto; color: #888; }
  .locate {
    margin-left: 0.4rem;
    border: 1px solid crimson; background: white; color: crimson;
    cursor: pointer; font-size: 0.7rem; padding: 0 0.4rem; border-radius: 3px;
  }
  .locate:hover { background: crimson; color: white; }

  /* Grouped expanded sections */
  .group { margin-top: 0.6rem; }
  .group h4 {
    font-size: 0.65rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #888;
    font-weight: 600;
    margin: 0 0 0.3rem;
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
  }
  .row {
    display: flex; gap: 0.5rem; align-items: flex-end;
    margin-bottom: 0.35rem;
  }
  .field {
    flex: 1 1 0; min-width: 0;
    display: flex; flex-direction: column; gap: 0.15rem;
  }
  .field.narrow { flex: 0 0 8rem; max-width: 8rem; }
  .lbl { font-size: 0.7rem; color: #666; }
  .field input, .field select {
    font-size: 0.85rem; padding: 0.2rem 0.35rem;
    width: 100%; min-width: 0; box-sizing: border-box;
  }

  /* Input + unit suffix (mm / μm) */
  .with-unit { display: flex; align-items: center; gap: 0.25rem; }
  .with-unit input { flex: 1; }
  .unit { font-size: 0.75rem; color: #888; }

  /* Pierce-hole hint */
  .hint-line { font-size: 0.7rem; color: #999; margin: 0.15rem 0 0; font-style: italic; }
  .link-reset {
    background: none; border: none; padding: 0;
    color: #b85510; font-size: 0.7rem; text-transform: none; letter-spacing: 0;
    cursor: pointer; font-weight: 500; text-decoration: underline;
  }
  .link-reset:hover { color: #8b3d0a; }

  /* Quality flags row */
  .flags { display: flex; gap: 1rem; margin-top: 0.4rem; }
  .flag {
    display: inline-flex; align-items: center; gap: 0.35rem;
    font-size: 0.8rem; color: #333; cursor: pointer;
  }
  .flag input[type="checkbox"] { margin: 0; }

  .hint { color: #888; font-size: 0.9rem; margin-top: 1rem; }
  kbd { background: #eee; border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; font-family: ui-monospace, monospace; font-size: 0.85em; }
</style>
