<script lang="ts">
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { walkBounds } from '../chain/bounds';
  import type { Bounds, Point } from '../dxf/types';
  const store = toolpathsStore;

  const PRESET_NAMES = Object.keys(QUALITY_PRESETS);

  let { onLocateIssue }: { onLocateIssue?: (p: Point) => void } = $props();

  // Per-toolpath expand state.  A toolpath auto-expands when it becomes the
  // active one, but can be manually collapsed via the chevron afterwards.
  let expanded = $state<Set<string>>(new Set());
  let lastAutoExpandedFor = $state<string | null>(null);
  $effect(() => {
    const id = store.activeId;
    if (!id) return;
    if (lastAutoExpandedFor === id) return;   // don't re-expand on every read
    lastAutoExpandedFor = id;
    if (!expanded.has(id)) {
      const next = new Set(expanded);
      next.add(id);
      expanded = next;
    }
  });
  function isExpanded(id: string): boolean {
    return expanded.has(id);
  }
  function toggleExpanded(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded = next;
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
    {#each store.toolpaths as t, i (t.id)}
      {@const s = statusOf(t.id)}
      {@const isFirst = i === 0}
      {@const isLast = i === store.toolpaths.length - 1}
      <li class="card" class:active={store.activeId === t.id} style="--card-color: {t.color}">
        <!-- Top row: chevron · color · radio · export · name · reorder · delete -->
        <div class="head">
          <button
            class="chevron"
            title={isExpanded(t.id) ? 'Collapse' : 'Expand'}
            aria-label={isExpanded(t.id) ? 'Collapse' : 'Expand'}
            onclick={(e) => { e.stopPropagation(); toggleExpanded(t.id); }}
          >{isExpanded(t.id) ? '▾' : '▸'}</button>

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

          <button class="del" onclick={() => store.delete(t.id)} title="Delete toolpath">×</button>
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
            <button class="locate" onclick={() => onLocateIssue?.(s.issuePoint!)} title={s.reason}>find</button>
          {/if}
        </div>

        {#if isExpanded(t.id)}
          <!-- CUT -->
          <section class="group">
            <h4>Cut</h4>
            <div class="row">
              <label class="field" title="Open contour = leaves wire in air at both ends. Pocket = closed loop, slug inside is the discard. Non-collar = closed loop, the contour encloses the kept part (wire automatically offset to the punch side).">
                <span class="lbl">cut</span>
                <select bind:value={t.cut.cutType}>
                  <option value="open_contour">open contour</option>
                  <option value="pocketing">pocket</option>
                  <option value="non_collar_contour">non-collar contour</option>
                </select>
              </label>
              {#if t.cut.cutType !== 'non_collar_contour'}
                <label class="field" title="Wire-diameter compensation. punch/die are operator-intent and derive c_left/c_right from chain direction. left/right pass through verbatim — useful when your controller UI uses left/right vocabulary. 'none' is not supported by the controller (JESCRIPT.SBH maps c_open to c_left — use an explicit side).">
                  <span class="lbl">compensation</span>
                  <select bind:value={t.cut.comp}>
                    {#if t.cut.comp === 'none'}
                      <!-- Legacy value from an old project: show it but mark as invalid so the operator
                           knows to fix it before export.  The validator will block export with 'none'. -->
                      <option value="none" disabled>(legacy) none — not supported, choose a side</option>
                    {/if}
                    <option value="punch">punch (intent)</option>
                    <option value="die">die (intent)</option>
                    <option value="left">left (explicit)</option>
                    <option value="right">right (explicit)</option>
                  </select>
                </label>
              {:else}
                <label class="field" title="Non-collar contours always emit ID_PUNCH=c_punch (wire on the outside of the enclosed part). Selection is not user-configurable for this cycle type.">
                  <span class="lbl">punch/die</span>
                  <span class="fixed-value">c_punch (auto)</span>
                </label>
              {/if}
            </div>
            <div class="row">
              <label class="field narrow" title="Slug-retention tab length in mm (ID_SEPCUT). The controller stops short of completing the contour by this many mm, leaving an uncut tab so the slug doesn't drop into the tank mid-cut. 0 = no tab.">
                <span class="lbl">tab (sepCut)</span>
                <span class="with-unit">
                  <input type="number" step="0.1" min="0" bind:value={t.cut.sepCut} />
                  <span class="unit">mm</span>
                </span>
              </label>
              <label class="field narrow" title="Number of cut passes (1-4). For pockets the first pass is the rough cycle (SORTOF c_pocketing1), later passes are finish/skim cycles (c_pocketing2). All passes share this toolpath's quality; tune per-pass parameters on the controller.">
                <span class="lbl">passes</span>
                <input type="number" step="1" min="1" max="4" bind:value={t.cut.passes} />
              </label>
            </div>
          </section>

          <!-- START HOLE -->
          <section class="group">
            <h4>
              Start hole
              {#if t.cut.cutType === 'open_contour'}
                <span class="optional-tag">optional for open contours</span>
              {:else}
                <span class="required-tag">required for pockets</span>
              {/if}
              {#if t.piercePoint}
                <button class="link-reset" onclick={() => store.setPiercePoint(t.id, null)} title="Clear explicit X/Y and fall back to chain start.">reset coords</button>
              {/if}
            </h4>
            <div class="row">
              <label class="field narrow" title="Drilled diameter of the starter hole (mm).">
                <span class="lbl">diameter</span>
                <span class="with-unit">
                  <input type="number" step="0.1" min="0.1" bind:value={t.cut.pierceDiameter} />
                  <span class="unit">mm</span>
                </span>
              </label>
            </div>
            <div class="row">
              <label class="field" title="Start-hole X (mm). Blank = chain start. Cmd+click in viewer to place graphically.">
                <span class="lbl">X</span>
                <input
                  type="number" step="0.001"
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
              <label class="field" title="Start-hole Y (mm). Blank = chain start.">
                <span class="lbl">Y</span>
                <input
                  type="number" step="0.001"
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

          <!-- LEAD-IN / LEAD-OUT -->
          <section class="group">
            <h4>Lead-in / lead-out</h4>
            <div class="row">
              <label class="field" title="Shape the controller draws between pierce and contour. Perpendicular = right-angle approach (Rechthoekig). Tangent = arc into contour (Tangentiaal). Library = the ISO contains the lead-in geometry already (Vrij).">
                <span class="lbl">entry mode</span>
                <select bind:value={t.cut.entry.mode}>
                  <option value="perpendicular">perpendicular</option>
                  <option value="tangent">tangent</option>
                  <option value="library">library (operator-defined)</option>
                </select>
              </label>
              <label class="field narrow" title="ID_COMMPOINTENTRY — overshoot / extension length in mm past the contour entry. Typical 0.0–3.0 mm.">
                <span class="lbl">entry length</span>
                <span class="with-unit">
                  <input type="number" step="0.1" min="0" bind:value={t.cut.entry.leadLength} />
                  <span class="unit">mm</span>
                </span>
              </label>
            </div>
            <div class="row">
              <label class="field" title="Lead-out shape on exit from the contour. Usually matches entry mode.">
                <span class="lbl">exit mode</span>
                <select bind:value={t.cut.exit.mode}>
                  <option value="perpendicular">perpendicular</option>
                  <option value="tangent">tangent</option>
                  <option value="library">library (operator-defined)</option>
                </select>
              </label>
              <label class="field narrow" title="ID_COMMPOINTEXIT — overshoot length in mm past the contour exit. 0 disables overshoot.">
                <span class="lbl">exit length</span>
                <span class="with-unit">
                  <input type="number" step="0.1" min="0" bind:value={t.cut.exit.leadLength} />
                  <span class="unit">mm</span>
                </span>
              </label>
            </div>
          </section>

          <!-- SURFACE QUALITY -->
          <section class="group">
            <h4>Surface quality</h4>
            <label class="field" title="Surface-quality preset. Selecting one fills the six numeric/flag fields below.">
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

  /* Card layout: each toolpath is a visually distinct block.  The card-color
     CSS variable is set per-toolpath via inline style. */
  .card {
    padding: 0.4rem 0.5rem 0.5rem 0.55rem;
    border-left: 4px solid var(--card-color, #ccc);
    border-radius: 3px;
    background: transparent;
    min-width: 0;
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
  .name:focus { border-color: #4a6fcc; outline: none; background: white; color: #222; }
  .reorder { display: flex; flex-direction: column; gap: 1px; }
  .reorder-btn {
    background: none; border: none; padding: 0;
    color: #888; cursor: pointer; line-height: 0.8;
    font-size: 0.55rem; width: 1rem; height: 0.85rem;
  }
  .reorder-btn:hover:not(:disabled) { color: #222; }
  .reorder-btn:disabled { color: #ddd; cursor: default; }
  .chevron {
    background: none; border: none; padding: 0 0.15rem;
    color: #888; font-size: 0.85rem; cursor: pointer; line-height: 1;
  }
  .chevron:hover { color: #222; }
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
    flex-wrap: wrap;
  }
  .optional-tag, .required-tag {
    text-transform: none;
    letter-spacing: 0;
    font-weight: 400;
    font-size: 0.65rem;
    padding: 0 0.35rem;
    border-radius: 8px;
  }
  .optional-tag { color: #888; background: #f0f0f0; }
  .required-tag { color: #b85510; background: #fff3e8; }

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

  .with-unit { display: flex; align-items: center; gap: 0.25rem; }
  .with-unit input { flex: 1; }
  .unit { font-size: 0.75rem; color: #888; }

  .fixed-value {
    font-size: 0.85rem; padding: 0.2rem 0.35rem;
    background: #f4f4f4; border: 1px solid #ddd; border-radius: 3px;
    color: #555; font-style: italic;
  }

  .hint-line { font-size: 0.7rem; color: #999; margin: 0.15rem 0 0; font-style: italic; }
  .link-reset {
    background: none; border: none; padding: 0;
    color: #b85510; font-size: 0.7rem; text-transform: none; letter-spacing: 0;
    cursor: pointer; font-weight: 500; text-decoration: underline;
  }
  .link-reset:hover { color: #8b3d0a; }

  .flags { display: flex; gap: 1rem; margin-top: 0.4rem; }
  .flag {
    display: inline-flex; align-items: center; gap: 0.35rem;
    font-size: 0.8rem; color: #333; cursor: pointer;
  }
  .flag input[type="checkbox"] { margin: 0; }

  .hint { color: #888; font-size: 0.9rem; margin-top: 1rem; }
  kbd { background: #eee; border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; font-family: ui-monospace, monospace; font-size: 0.85em; }
</style>
