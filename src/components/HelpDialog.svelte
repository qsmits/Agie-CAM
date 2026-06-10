<!--
  HelpDialog.svelte (rework)
  Left-nav + content pages layout.
  Pages: Mouse & keyboard | Workflow | Settings reference | Machine notes
-->
<script lang="ts">
  type Page = 'keyboard' | 'workflow' | 'settings' | 'machine';
  let { open = false, onClose }: { open?: boolean; onClose?: () => void } = $props();
  let page = $state<Page>('keyboard');

</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={onClose}>
    <div class="dialog" onclick={(e) => e.stopPropagation()}>
      <div class="nav">
        <div class="nav-header">Help</div>
        <button class="nav-item" class:active={page === 'keyboard'} onclick={() => page = 'keyboard'}>Mouse &amp; keyboard</button>
        <button class="nav-item" class:active={page === 'workflow'} onclick={() => page = 'workflow'}>Workflow</button>
        <button class="nav-item" class:active={page === 'settings'} onclick={() => page = 'settings'}>Settings reference</button>
        <button class="nav-item" class:active={page === 'machine'} onclick={() => page = 'machine'}>Machine notes</button>
        <div class="nav-spacer"></div>
        <button class="close" onclick={onClose} title="Close (Esc)">×</button>
      </div>

      <div class="content">
        {#if page === 'keyboard'}
          <h3>Mouse &amp; keyboard</h3>
          <h4>Canvas mouse</h4>
          <table>
            <tbody>
              <tr><td><kbd>click</kbd> entity</td><td>Pick up its connected chain (creates toolpath if needed)</td></tr>
              <tr><td><kbd>click</kbd> start dot</td><td>Select that toolpath</td></tr>
              <tr><td><kbd>dbl-click</kbd> entity</td><td>Open toolpath settings dialog</td></tr>
              <tr><td><kbd>shift+click</kbd></td><td>Toggle single entity in active toolpath</td></tr>
              <tr><td><kbd>alt+click</kbd> twice</td><td>Snap endpoint (first click = source, second = target)</td></tr>
              <tr><td><kbd>cmd+click</kbd> background</td><td>Set pierce hole off-contour at cursor</td></tr>
              <tr><td><kbd>right-click</kbd> entity</td><td>Delete entity from document</td></tr>
              <tr><td><kbd>drag</kbd> background</td><td>Pan view</td></tr>
              <tr><td><kbd>wheel</kbd></td><td>Zoom</td></tr>
              <tr><td><kbd>drag</kbd> pierce circle</td><td>Set manual pierce location; drag near auto position to snap back</td></tr>
              <tr><td><kbd>drag</kbd> start dot</td><td>Slide cut start (and tab) along the closed contour; snaps to entity endpoints</td></tr>
            </tbody>
          </table>
          <h4>Keyboard shortcuts</h4>
          <table>
            <tbody>
              <tr><td><kbd>R</kbd></td><td>Reverse active toolpath direction</td></tr>
              <tr><td><kbd>N</kbd></td><td>New toolpath</td></tr>
              <tr><td><kbd>Del</kbd></td><td>Delete active toolpath</td></tr>
              <tr><td><kbd>Esc</kbd></td><td>Cancel snap / close dialog</td></tr>
              <tr><td><kbd>?</kbd></td><td>Open this help dialog (works even in input fields)</td></tr>
            </tbody>
          </table>

        {:else if page === 'workflow'}
          <h3>Workflow</h3>
          <ol>
            <li><strong>Open DXF</strong> — drop a <code>.dxf</code> file or use the Open DXF button.</li>
            <li><strong>Assign toolpaths</strong> — click an entity to pick up its connected chain. Each chain becomes one toolpath. Use the layer panel to hide construction geometry.</li>
            <li><strong>Settings</strong> — click a toolpath row (✎ or double-click) to open its floating settings dialog. Set cut type, compensation, lead-in, and quality. Click the Piece summary bar to open piece/machine settings.</li>
            <li><strong>Start hole</strong> — for pockets and non-collar cuts, the auto pierce point is placed from the lead-in direction and entry length. Drag the circle in the viewer or type coordinates in the dialog to override. "Reset to auto" restores auto placement.</li>
            <li><strong>Export</strong> — check the export checkbox on each toolpath you want, then click Export. A zip file with the full five-file bundle is downloaded. Open <code>PARTNAME.MPF</code> on the controller.</li>
            <li><strong>Pierce sheet</strong> — included in the zip as <code>PARTNAME-pierce-holes.txt</code>. Lists every hole with X/Y/diameter. Drill these before loading the job.</li>
            <li><strong>Save / Load project</strong> — Save Project creates a self-contained <code>.agp</code> file (DXF + all settings). Load Project restores it on any machine. Auto-save to browser storage is always active.</li>
          </ol>

        {:else if page === 'settings'}
          <h3>Settings reference</h3>
          <h4>How exports work</h4>
          <p>Each export produces a complete five-file bundle:</p>
          <ul>
            <li><code>&lt;name&gt;.MPF</code> — entry point; select this in the controller's load-workpiece dialog.</li>
            <li><code>&lt;name&gt;.NCL</code> — manifest listing every file in the bundle.</li>
            <li><code>&lt;name&gt;.SBR</code> — IMPORT directives mapping logical ISO names to physical filenames.</li>
            <li><code>&lt;name&gt;.SBL</code> — JEScript that the controller runs (piece setup + WORKs + JE_ClosePiece).</li>
            <li>One <code>&lt;workname&gt;.ISO</code> per toolpath (or per pass for multi-pass).</li>
          </ul>
          <h4>Piece setup</h4>
          <dl>
            <dt>post-processor</dt>
            <dd>Controls the formatting flavour for the emitted
                <code>.ISO</code> files. The only current profile is
                <strong>Agie Classic</strong>: optional
                <code>( WORKNAME.ISO )</code> comment header, N-numbers
                start at <code>N0001</code> stepping by 1 (zero-padded to 4
                digits), compact coordinates with trailing zeros trimmed,
                lines end with <code>" ;"</code>.</dd>

            <dt>name</dt><dd>Used as the .SBL filename and job name on the controller (ID_NOMEOBJ).</dd>
            <dt>height (mm)</dt><dd>Workpiece thickness (ID_HEIGHT). Used for taper and feed-rate calculations.</dd>
            <dt>material</dt><dd>Code from the machine technology database (ID_MATERIAL). E.g. 0001 = cold-die steel, 0011 = copper.</dd>
            <dt>wire (thread)</dt><dd>Wire description e.g. "Berco Cut 0.25". The number is parsed as wire diameter (mm) for offset preview (ID_THREAD).</dd>
            <dt>pos X / pos Y</dt><dd>Workpiece position on the table relative to machine zero (ID_POSX / ID_POSY).</dd>
            <dt>safe Z (mm)</dt><dd>Upper-guide clearance DURING a cut (ID_VALSECP). Typical 2–3 mm.</dd>
            <dt>retract Z (mm)</dt><dd>Upper-guide retract Z BETWEEN cuts (ID_VALRETP). Must clear the tallest fixture obstacle.</dd>
          </dl>
          <h4>Toolpath cut setup</h4>
          <dl>
            <dt>cut</dt><dd>open contour: wire enters from outside the workpiece. pocket: wire pierces inside a closed contour (slug inside discarded). non-collar: closed contour where the enclosed region is the kept part (c_punch).</dd>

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

            <dt>compensation</dt><dd>punch/die = intent-based (derived from chain direction). left/right = explicit pass-through. Refer to the offset preview dashes; press R to reverse direction and flip the side.</dd>
            <dt>tab (sepCut)</dt><dd>Slug-retention tab length in mm (ID_SEPCUT). 0 disables.</dd>
            <dt>passes</dt><dd>Read-only; derived from the quality preset's technology record. The controller's JE_GenerateCuts writes Main/Trim1/Trim2… records automatically. Pocketing always emits a rough WORK + finish WORK pair.</dd>
            <dt>entry / exit length</dt><dd>Overshoot length past contour entry/exit point in mm (ID_COMMPOINTENTRY / ID_COMMPOINTEXIT).</dd>

            <dt>pierce ⌀</dt>
            <dd>Diameter of the starter hole you drill before running the
                EDM job. Wire must be threaded through this hole. Maps to
                <code>ID_DIAMETER</code> on the start point. Also appears in
                the drilling sheet.</dd>

            <dt>pierce X / pierce Y</dt>
            <dd>Explicit pierce hole coordinates (DXF frame). Blank means
                AUTO-placed from lead-in settings (entry mode, direction,
                and length). Filled means an off-contour pierce —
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
          <h4>SBL constants quick reference</h4>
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

        {:else if page === 'machine'}
          <h3>Machine notes</h3>
          <h4>First-test checklist</h4>
          <p>Before running a full job, validate the machine setup with a single open-contour test:</p>
          <ol>
            <li>Generate a single open-contour SBL+ISO pair (one toolpath, open chain, perpendicular lead).</li>
            <li>Verify output file encoding: CRLF line endings, 8.3 uppercase filenames, no G90 block, N-numbers start at N0001.</li>
            <li>Load <code>PARTNAME.MPF</code> on the controller. Confirm the controller recognizes all logical ISO names from the SBR without error.</li>
            <li>Check G00 rapid to the pierce-hole coordinate matches what was drilled.</li>
            <li>Run in air (no workpiece) to verify the machine trajectory matches the viewer preview.</li>
          </ol>
          <h4>Bundle format notes</h4>
          <ul>
            <li><strong>MPF / NCL / SBR formats</strong> are experimental and unverified against real machine loads. The SBL + ISO are corpus-verified (47 real SBL and 256 ISO files).</li>
            <li>Multi-pass: trim passes (Main/Trim1/Trim2…) are run internally by the controller from the technology record matched by the quality preset — not authored per pass. The SBL emits one WORK per contour for standard cycles. Pockets are the exception: a rough WORK + finish WORK pair is always emitted, with a slug-removal pause between them.</li>
            <li>If a generated SBL doesn't load, compare it with a reference SBL in <code>reference/iso_corpus/*.SBL</code>.</li>
          </ul>
          <h4>Acknowledged unknowns</h4>
          <ul>
            <li>Detailed semantics of ID_WORKCOND (we emit "1").</li>
            <li>Whether ID_SEPCUT value is mm of remaining material or something else.</li>
            <li>Full meaning of quality-preset parameters past the first three values (flags A/B/C).</li>
          </ul>
        {/if}
      </div>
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
    max-width: 860px; max-height: 90vh;
    width: calc(100% - 2rem);
    border-radius: 8px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
    display: flex;
    overflow: hidden;
  }
  /* Left nav */
  .nav {
    width: 160px; flex-shrink: 0;
    background: #f4f4f4;
    border-right: 1px solid #ddd;
    display: flex; flex-direction: column;
    padding: 0.5rem 0;
  }
  .nav-header {
    font-size: 0.7rem; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.08em; color: #888;
    padding: 0.5rem 1rem 0.75rem;
  }
  .nav-item {
    text-align: left; background: none; border: none;
    padding: 0.5rem 1rem; font-size: 0.85rem; color: #444;
    cursor: pointer; border-radius: 0;
  }
  .nav-item:hover { background: #ebebeb; }
  .nav-item.active { background: white; color: #4a6fcc; font-weight: 600; border-right: 2px solid #4a6fcc; }
  .nav-spacer { flex: 1; }
  .close {
    border: none; background: none; font-size: 1.5rem;
    cursor: pointer; color: #888; padding: 0.5rem 1rem;
    text-align: left; line-height: 1;
  }
  .close:hover { color: #222; }
  /* Content area */
  .content {
    flex: 1; overflow-y: auto;
    padding: 1.25rem 1.5rem;
    font-size: 0.9rem; line-height: 1.5;
  }
  h3 { margin: 0 0 0.75rem; font-size: 1.05rem; color: #222; }
  h4 { font-size: 0.85rem; margin: 1rem 0 0.4rem; color: #333; border-bottom: 1px solid #eee; padding-bottom: 0.2rem; }
  table { width: 100%; border-collapse: collapse; margin: 0.5rem 0; font-size: 0.85rem; }
  td, th { padding: 0.3rem 0.5rem; text-align: left; border-bottom: 1px solid #eee; vertical-align: top; }
  th { background: #f4f4f4; font-weight: 600; }
  kbd {
    background: #f0f0f0; border: 1px solid #ccc; border-radius: 3px;
    padding: 0.05em 0.35em; font-family: ui-monospace, monospace;
    font-size: 0.85em; white-space: nowrap;
  }
  code { background: #f0f0f0; padding: 0 4px; border-radius: 3px; font-family: ui-monospace, monospace; font-size: 0.85em; }
  dl { margin: 0; }
  dt { font-weight: 600; color: #2a4fac; margin-top: 0.6rem; }
  dd { margin: 0.15rem 0 0 0; padding-left: 1rem; }
  ul, ol { padding-left: 1.5rem; }
  li { margin: 0.2rem 0; }
</style>
