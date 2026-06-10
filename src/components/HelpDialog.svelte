<script lang="ts">
  let { open = false, onClose }: { open?: boolean; onClose?: () => void } = $props();

  function onKey(e: KeyboardEvent) {
    if (open && e.key === 'Escape') onClose?.();
  }
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={onClose}>
    <div class="dialog" onclick={(e) => e.stopPropagation()}>
      <header>
        <h2>Settings reference</h2>
        <button class="close" onclick={onClose} title="Close (Esc)">×</button>
      </header>

      <section>
        <h3>How exports work</h3>
        <p>
          Each export produces a complete five-file bundle that the controller's
          "load workpiece" dialog can open directly — no manual re-entry of
          settings on the machine:
        </p>
        <ul>
          <li><code>&lt;name&gt;.MPF</code> — entry point. This is the file you
              select in the controller's load-workpiece dialog. Single line
              pointing at the <code>.SBR</code>.</li>
          <li><code>&lt;name&gt;.NCL</code> — manifest listing every file in the
              bundle (header <code>###NCL1.0</code> then one filename per line).</li>
          <li><code>&lt;name&gt;.SBR</code> — IMPORT directives mapping the
              <code>AGIE.USING_&lt;workname&gt;.ISO</code> logical names that the
              <code>.SBL</code> references to the physical <code>.ISO</code>
              filenames on disk.</li>
          <li><code>&lt;name&gt;.SBL</code> — JEScript that the controller runs. It
              sets up the piece (material, height, wire), creates one
              <code>WORK</code> block per toolpath × pass, and calls
              <code>JE_ClosePiece</code> at the end.</li>
          <li>One <code>&lt;workname&gt;.ISO</code> per toolpath (or per pass for
              multi-pass) — the pure G-code geometry.</li>
        </ul>
        <p>
          A <code>&lt;name&gt;-pierce-holes.txt</code> drilling sheet for the
          operator is included alongside (one entry per physical pierce hole,
          even when multi-pass causes multiple <code>WORK</code> blocks to share
          the same hole). Everything ships as a single <code>.zip</code>; copy
          the contents into one folder on the controller's USB/network drive
          and load the <code>.MPF</code>.
        </p>
      </section>

      <section>
        <h3>Piece setup (top of the sidebar)</h3>
        <dl>
          <dt>post-processor</dt>
          <dd>Controls the formatting flavour for the emitted
              <code>.ISO</code> files. The only current profile is
              <strong>Agie Classic</strong>: optional
              <code>( WORKNAME.ISO )</code> comment header, N-numbers
              start at <code>N0001</code> stepping by 1 (zero-padded to 4
              digits), compact coordinates with trailing zeros trimmed,
              lines end with <code>" ;"</code>.</dd>

          <dt>name</dt>
          <dd>Used as the <code>.SBL</code> filename and as the <code>ID_NOMEOBJ</code>
              attribute on the piece. The machine UI shows this as the job name.</dd>

          <dt>height (mm)</dt>
          <dd>Workpiece thickness. Maps to <code>ID_HEIGHT</code> on both the
              piece and each work block. The controller uses this for taper
              and feed-rate calculations.</dd>

          <dt>material</dt>
          <dd>Material code from the machine's technology database. The
              codes (<code>0001</code>, <code>0011</code>, …) come from
              <code>MACHINES.INI</code> on the controller. Common ones:
              <code>0001</code> cold-die steel · <code>0011</code> copper
              · <code>0021</code> graphite · <code>0031</code> tungsten
              carbide · <code>0041</code> aluminium. Maps to
              <code>ID_MATERIAL</code>.</dd>

          <dt>wire (thread)</dt>
          <dd>Free-text wire description, e.g. <code>"Berco Cut 0.25"</code>.
              The number is parsed as wire diameter (mm) for the offset
              preview. Maps to <code>ID_THREAD</code>.</dd>

          <dt>pos X / pos Y</dt>
          <dd>Where the workpiece sits on the machine table relative to the
              machine zero. Default 0/0 means the part's DXF origin is at
              the table zero. Maps to <code>ID_POSX</code> / <code>ID_POSY</code>.</dd>

          <dt>safe Z (mm)</dt>
          <dd>Upper-guide clearance above the workpiece <em>during a cut</em>.
              Sample SBLs use 2–3&nbsp;mm — close to the material for good
              flushing. Maps to <code>ID_VALSECP</code>.</dd>

          <dt>retract Z (mm)</dt>
          <dd>Upper-guide retract Z for traversal moves <em>between cuts</em>.
              Must clear the tallest fixture obstacle (vise jaw, clamp).
              Default 30&nbsp;mm. Maps to <code>ID_VALRETP</code>.</dd>
        </dl>
      </section>

      <section>
        <h3>Toolpath cut setup</h3>
        <dl>
          <dt>cut</dt>
          <dd>
            <strong>open contour</strong> — the wire enters from outside the
            workpiece (or from a pierce hole in scrap material outside the
            kept part). Use this when separating a part from surrounding
            stock.<br>
            <strong>pocket</strong> — the wire pierces inside a closed
            contour (in the slug). Use this when making a hole or cavity.
            The Agie controller uses different entry/exit sequencing for
            each. Maps to the <code>SORTOF</code> attribute
            (<code>c_normal</code> vs <code>c_pocketing</code>).
          </dd>

          <dt>punch/die</dt>
          <dd>
            Operator intent for wire-diameter compensation:
            <strong>punch</strong> = keep the inside of the contour (wire
            outside); <strong>die</strong> = keep the outside (wire inside);
            <strong>none</strong> = no compensation. The actual
            <code>ID_PUNCH</code> value emitted to the SBL is derived from
            this <em>plus</em> the chain traversal direction (CCW vs CW):
            <ul>
              <li>CCW + punch → <code>c_right</code> (= <code>c_punch</code> in JESCRIPT.SBH)</li>
              <li>CCW + die → <code>c_left</code> (= <code>c_die</code>)</li>
              <li>CW + punch → <code>c_left</code></li>
              <li>CW + die → <code>c_right</code></li>
            </ul>
            The dashed offset preview in the viewer shows which side the
            wire actually ends up on. If it's wrong, press <kbd>R</kbd> to
            reverse direction and the side flips automatically.
          </dd>

          <dt>pierce ⌀</dt>
          <dd>Diameter of the starter hole you drill before running the
              EDM job. Wire must be threaded through this hole. Maps to
              <code>ID_DIAMETER</code> on the start point. Also appears in
              the drilling sheet.</dd>

          <dt>pierce X / pierce Y</dt>
          <dd>Explicit pierce hole coordinates (DXF frame). Blank means
              "use the chain start." Filled means an off-contour pierce —
              the machine will lead in from this point to the contour via
              its <code>c_entlib</code> entry strategy.
              Cmd+click in the viewer also sets these.</dd>

          <dt>quality / params</dt>
          <dd>
            Surface-quality preset name plus six structured fields
            (three numbers + three T/F flags) that get serialised into a
            comma-separated string when the SBL is emitted. From the dump
            samples:
            <ul>
              <li><code>QN1</code> → <code>0.04,1.50,1.00,F,F,F</code> — fine finish</li>
              <li><code>Contour</code> → <code>0.04,1.50,1.00,F,F,F</code> — general open contour</li>
              <li><code>Ra07</code> → <code>0.70,12.50,5.00,F,F,F</code> — rough, larger machining allowance</li>
            </ul>
            Selecting a preset name fills all six fields; you can then
            tweak any individually for a one-off variant. The first number
            is roughness target Ra (μm), the second is the machining
            allowance (μm) that drives multi-pass strategy, the third
            controls cut sequencing. The three flags (A/B/C) and the
            sequencing field's full meaning are not documented in the
            sources we have — every sample SBL ships them as
            <code>1.00, F, F, F</code>. The machine's controller
            automatically generates rough + skim + finish passes from these
            parameters — we don't author them per pass.
          </dd>

        </dl>
      </section>

      <section>
        <h3>SBL constants quick reference</h3>
        <p class="note">
          Pulled from <code>JESCRIPT.SBH</code> on the machine dump. These
          are what the SBL emitter writes; the controller interprets them.
        </p>
        <table>
          <thead><tr><th>Constant</th><th>Value</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td><code>c_left</code></td><td>"T"</td><td>Wire on left of travel (= <code>c_die</code>, <code>c_open</code>)</td></tr>
            <tr><td><code>c_right</code></td><td>"F"</td><td>Wire on right of travel (= <code>c_punch</code>, <code>c_close</code>)</td></tr>
            <tr><td><code>c_punch</code></td><td>"F"</td><td>Operator-intent alias for right</td></tr>
            <tr><td><code>c_die</code></td><td>"T"</td><td>Operator-intent alias for left</td></tr>
            <tr><td><code>c_entlib</code></td><td>"1"</td><td>Auto entry/exit from library (default)</td></tr>
            <tr><td><code>c_entper</code></td><td>"2"</td><td>Perpendicular entry</td></tr>
            <tr><td><code>c_enttan</code></td><td>"3"</td><td>Tangential entry</td></tr>
            <tr><td><code>c_normal</code></td><td>"4"</td><td>Normal cut cycle (open contour)</td></tr>
            <tr><td><code>c_pocketing</code></td><td>"16"</td><td>Pocketing cycle</td></tr>
            <tr><td><code>c_work</code></td><td>"4"</td><td>Start-point mode: for the work itself</td></tr>
            <tr><td><code>c_radius_rm</code> / <code>_sv</code> / <code>_rf</code></td><td>"1"/"3"/"2"</td><td>Entry/exit radius types</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h3>Acknowledged unknowns</h3>
        <ul>
          <li>Detailed semantics of <code>ID_WORKCOND</code> (we emit <code>"1"</code>).</li>
          <li>Whether <code>ID_SEPCUT</code>'s value is mm of material to leave for a slug tab, or something else (we emit <code>"0"</code>).</li>
          <li>The full meaning of the quality-preset parameters past the first three values.</li>
        </ul>
        <p class="note">
          These will get clearer as we observe what works on the actual machine.
          If something looks wrong in the generated SBL, compare with a sample
          in <code>reference/sample-script-*.SBL</code>.
        </p>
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
    background: white;
    color: #222;
    max-width: 760px;
    max-height: 90vh;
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
  section { margin-bottom: 1.25rem; }
  h3 { font-size: 0.95rem; margin: 0.75rem 0 0.4rem; color: #333; border-bottom: 1px solid #eee; padding-bottom: 0.2rem; }
  dl { margin: 0; }
  dt { font-weight: 600; margin-top: 0.6rem; color: #2a4fac; }
  dd { margin: 0.15rem 0 0 0; padding-left: 1rem; }
  dd ul { margin: 0.3rem 0; padding-left: 1.2rem; }
  dd li { margin: 0.1rem 0; }
  ul { padding-left: 1.5rem; }
  table { width: 100%; border-collapse: collapse; margin: 0.5rem 0; font-size: 0.85rem; }
  th, td { padding: 0.25rem 0.5rem; text-align: left; border-bottom: 1px solid #eee; }
  th { background: #f4f4f4; }
  code { background: #f0f0f0; padding: 0 4px; border-radius: 3px; font-family: ui-monospace, monospace; font-size: 0.85em; }
  kbd { background: #eee; border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; font-family: ui-monospace, monospace; font-size: 0.85em; }
  .note { color: #666; font-size: 0.85em; font-style: italic; }
</style>
