<!--
  ToolpathDialog.svelte
  Floating settings dialog for one toolpath. Wraps FloatingDialog.
  All edits are live-applied via store mutation (no OK/Cancel).
-->
<script lang="ts">
  import FloatingDialog from './FloatingDialog.svelte';
  import { toolpathsStore } from '../stores/toolpaths.svelte';
  import { uiStore } from '../stores/ui.svelte';
  import { QUALITY_PRESETS } from '../sbl/types';
  import { autoPiercePoint } from '../chain/pierce';
  import { resolvedWalkOrientation } from '../chain/orientation';
  import { defaultSepCutForCutType } from '../sbl/tab-defaults';

  /**
   * Extract the pass-count portion of a quality preset hint string.
   * QUALITY_PRESETS hints are like "4 passes · heights 15–80mm (Berco) / …".
   * Returns the leading "N passes" fragment (before ·), or null if:
   *   - the preset has no hint, OR
   *   - the hint has no '·' separator (guard: avoid rendering the whole hint
   *     as the pass fragment if a future preset omits the separator).
   */
  function presetPassHint(qualityName: string): string | null {
    const preset = QUALITY_PRESETS[qualityName];
    if (!preset?.hint) return null;
    if (!preset.hint.includes('·')) return null;
    const m = preset.hint.match(/^([^·]+)/);
    return m ? m[1].trim() : null;
  }

  /** ID of the toolpath this instance displays. */
  let { toolpathId }: { toolpathId: string } = $props();

  const store = toolpathsStore;
  const PRESET_NAMES = Object.keys(QUALITY_PRESETS);

  let dialogKey = $derived(`tp:${toolpathId}`);
  let t = $derived(store.toolpaths.find((x) => x.id === toolpathId) ?? null);

  // Deleting the toolpath must also drop the dialog's entry in the ui store,
  // or a hidden "zombie" ref keeps eating Esc presses and z-index slots.
  $effect(() => { if (!t) uiStore.close(dialogKey); });

  /** Pass-count fragment for the active quality preset (null for custom or no-separator hints). */
  let passHint = $derived(t ? presetPassHint(t.cut.quality.name) : null);

  /** The auto pierce position for the current toolpath (used in 'reset to auto' hint). */
  let autoPierceDisplay = $derived.by(() => {
    if (!t) return null;
    const resolved = store.resolveFull(t);
    if (resolved.kind === 'invalid') return null;
    const ccw = resolved.kind === 'closed'
      ? (resolvedWalkOrientation(resolved)?.ccw ?? true)
      : true;
    const ap = autoPiercePoint(resolved, t.cut, ccw);
    return ap;
  });
</script>

<FloatingDialog
  {dialogKey}
  title={t ? (t.name || 'Toolpath') + ' — settings' : 'Toolpath settings'}
  open={t !== null}
  onClose={() => uiStore.close(dialogKey)}
>
  {#if t}
    <!-- CUT -->
    <section class="group">
      <h4>Cut</h4>
      <div class="row">
        <label class="field" title="Open contour = leaves wire in air at both ends. Pocket = closed loop, slug inside is the discard. Non-collar = closed loop, the contour encloses the kept part (wire automatically offset to the punch side).">
          <span class="lbl">cut</span>
          <select
            value={t.cut.cutType}
            onchange={(e) => {
              const next = (e.currentTarget as HTMLSelectElement).value as typeof t.cut.cutType;
              if (!t) return;
              t.cut.sepCut = defaultSepCutForCutType(t.cut.cutType, next, t.cut.sepCut);
              t.cut.cutType = next;
            }}
          >
            <option value="open_contour">open contour</option>
            <option value="closed_contour">closed contour</option>
            <option value="pocketing">pocket</option>
            <option value="non_collar_contour">non-collar contour</option>
          </select>
        </label>
        {#if t.cut.cutType !== 'non_collar_contour'}
          <label class="field" title="Wire-diameter compensation.">
            <span class="lbl">compensation</span>
            <select bind:value={t.cut.comp}>
              {#if t.cut.comp === 'none'}
                <option value="none" disabled>(legacy) none — not supported</option>
              {/if}
              <option value="punch">punch (intent)</option>
              <option value="die">die (intent)</option>
              <option value="left">left (explicit)</option>
              <option value="right">right (explicit)</option>
            </select>
          </label>
        {:else}
          <div class="field" title="Non-collar contours always emit c_punch.">
            <span class="lbl">punch/die</span>
            <span class="fixed-value">c_punch (auto)</span>
          </div>
        {/if}
      </div>
      <div class="row">
        <label class="field narrow" title="Tab width holding the slug. 2 mm default — machine pauses before cutting it (AESF mode permitting). 0 = no tab, slug falls free.">
          <span class="lbl">tab (sepCut)</span>
          <span class="with-unit">
            <input type="number" step="0.1" min="0" bind:value={t.cut.sepCut} />
            <span class="unit">mm</span>
          </span>
        </label>
        <div class="field narrow" title="Pass count is determined by the machine's technology record (matched from the quality preset). The SBL emits one WORK per standard-cycle contour; pocketing always emits rough + finish. Trims are written by JE_GenerateCuts ASAGIE.">
          <span class="lbl">passes</span>
          {#if passHint}
            <span class="fixed-value passes-info">{passHint} · from tech record</span>
          {:else}
            <span class="fixed-value passes-info">from tech record</span>
          {/if}
        </div>
      </div>
    </section>

    <!-- START HOLE -->
    <section class="group">
      <h4>
        Start hole
        {#if t.cut.cutType === 'open_contour'}
          <span class="optional-tag">optional for open contours</span>
        {:else}
          <span class="required-tag">required</span>
        {/if}
        {#if !t.piercePoint}
          <span class="auto-tag">(auto)</span>
        {:else}
          <button
            class="link-reset"
            onclick={() => store.setPiercePoint(t!.id, null)}
            title="Reset to auto-placed position based on lead-in settings."
          >reset to auto</button>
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
        <label class="field" title="Start-hole X (mm). Blank = auto from lead-in.">
          <span class="lbl">X</span>
          <input
            type="number" step="0.001"
            value={t.piercePoint !== null
              ? t.piercePoint.x
              : autoPierceDisplay !== null
                ? Math.round(autoPierceDisplay.x * 1000) / 1000
                : ''}
            onchange={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              if (raw === '') { store.setPiercePoint(t!.id, null); return; }
              const x = Number(raw);
              const y = t!.piercePoint?.y ?? autoPierceDisplay?.y ?? 0;
              if (Number.isFinite(x)) store.setPiercePoint(t!.id, { x, y });
            }}
          />
        </label>
        <label class="field" title="Start-hole Y (mm). Blank = auto from lead-in.">
          <span class="lbl">Y</span>
          <input
            type="number" step="0.001"
            value={t.piercePoint !== null
              ? t.piercePoint.y
              : autoPierceDisplay !== null
                ? Math.round(autoPierceDisplay.y * 1000) / 1000
                : ''}
            onchange={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              if (raw === '') { store.setPiercePoint(t!.id, null); return; }
              const y = Number(raw);
              const x = t!.piercePoint?.x ?? autoPierceDisplay?.x ?? 0;
              if (Number.isFinite(y)) store.setPiercePoint(t!.id, { x, y });
            }}
          />
        </label>
      </div>
    </section>

    <!-- LEAD-IN / LEAD-OUT -->
    <section class="group">
      <h4>Lead-in / lead-out</h4>
      <div class="row">
        <label class="field" title="Shape the controller draws between pierce and contour.">
          <span class="lbl">entry mode</span>
          <select bind:value={t.cut.entry.mode}>
            <option value="perpendicular">perpendicular</option>
            <option value="tangent">tangent</option>
            <option value="library">library (operator-defined)</option>
          </select>
        </label>
        <label class="field narrow" title="ID_COMMPOINTENTRY — overshoot length in mm past contour entry.">
          <span class="lbl">entry length</span>
          <span class="with-unit">
            <input type="number" step="0.1" min="0" bind:value={t.cut.entry.leadLength} />
            <span class="unit">mm</span>
          </span>
        </label>
      </div>
      <div class="row">
        <label class="field" title="Lead-out shape on exit from the contour.">
          <span class="lbl">exit mode</span>
          <select bind:value={t.cut.exit.mode}>
            <option value="perpendicular">perpendicular</option>
            <option value="tangent">tangent</option>
            <option value="library">library (operator-defined)</option>
          </select>
        </label>
        <label class="field narrow" title="ID_COMMPOINTEXIT — overshoot length in mm past contour exit.">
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
      <label class="field" title="Surface-quality preset.">
        <span class="lbl">preset</span>
        <select
          value={PRESET_NAMES.includes(t.cut.quality.name) ? t.cut.quality.name : ''}
          onchange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            if (v && t) {
              t.cut.quality.name = v;
              t.cut.quality.params = { ...QUALITY_PRESETS[v] };
            }
          }}
        >
          {#if !PRESET_NAMES.includes(t.cut.quality.name)}
            <option value="" disabled>(custom: {t.cut.quality.name})</option>
          {/if}
          {#each PRESET_NAMES as n (n)}
            <option value={n} title={QUALITY_PRESETS[n].hint ?? ''}>{n}</option>
          {/each}
        </select>
      </label>
      <div class="row">
        <label class="field" title="Surface roughness target Ra (μm).">
          <span class="lbl">roughness</span>
          <span class="with-unit">
            <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.roughness} />
            <span class="unit">μm</span>
          </span>
        </label>
        <label class="field" title="Target dimensional accuracy (μm) — a search key for the controller's technology database, not leftover stock. 1.5 ≈ the machine's best (~2 μm record class); raise it (e.g. 12.5) on rough cuts so faster few-pass records can match.">
          <span class="lbl">tolerance</span>
          <span class="with-unit">
            <input type="number" step="0.01" min="0" bind:value={t.cut.quality.params.allowance} />
            <span class="unit">μm</span>
          </span>
        </label>
      </div>
      <p class="quality-note">sequencing + machine flags are emitted from the preset (corpus-safe values).</p>
    </section>
  {/if}
</FloatingDialog>

<style>
  .group { margin-bottom: 0.75rem; }
  .group h4 {
    font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.06em;
    color: #888; font-weight: 600; margin: 0 0 0.35rem;
    display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap;
  }
  .optional-tag, .required-tag {
    text-transform: none; letter-spacing: 0; font-weight: 400;
    font-size: 0.65rem; padding: 0 0.35rem; border-radius: 8px;
  }
  .optional-tag { color: #888; background: #f0f0f0; }
  .required-tag { color: #b85510; background: #fff3e8; }
  .auto-tag { color: #999; text-transform: none; letter-spacing: 0; font-weight: 400; font-size: 0.65rem; }
  .row { display: flex; gap: 0.5rem; align-items: flex-end; margin-bottom: 0.35rem; }
  .field { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; }
  .field.narrow { flex: 0 0 8rem; max-width: 8rem; }
  .lbl { font-size: 0.7rem; color: #666; }
  .field input, .field select { font-size: 0.85rem; padding: 0.2rem 0.35rem; width: 100%; min-width: 0; box-sizing: border-box; }
  .with-unit { display: flex; align-items: center; gap: 0.25rem; }
  .with-unit input { flex: 1; }
  .unit { font-size: 0.75rem; color: #888; }
  .fixed-value { font-size: 0.85rem; padding: 0.2rem 0.35rem; background: #f4f4f4; border: 1px solid #ddd; border-radius: 3px; color: #555; font-style: italic; }
  .passes-info { font-size: 0.75rem; color: #777; }
  .quality-note { margin: 0.4rem 0 0; font-size: 0.68rem; color: #aaa; line-height: 1.3; }
.link-reset { background: none; border: none; padding: 0; color: #b85510; font-size: 0.7rem; text-transform: none; letter-spacing: 0; cursor: pointer; font-weight: 500; text-decoration: underline; }
  .link-reset:hover { color: #8b3d0a; }
</style>
